import { StandbyReads } from './standby.ts';
import { workerData, type MessagePort } from 'node:worker_threads';
import { setTimeout as wait } from 'node:timers/promises';
import pg from 'pg';
import { readFileSync } from 'node:fs';

const { port, signal } = workerData as { port: MessagePort; signal: Int32Array };
pg.types.setTypeParser(20, value => {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new RangeError('Database integer outside safe range');
  return number;
});
const settings = {
  application_name: 'unfold',
  user: process.env.PGUSER,
  ...(process.env.PGSSLROOTCERT ? { ssl: { ca: readFileSync(process.env.PGSSLROOTCERT, 'utf8'), rejectUnauthorized: true } } : {}),
  connectionTimeoutMillis: 5000,
  statement_timeout: 15000,
  lock_timeout: 5000,
  idle_in_transaction_session_timeout: 30000,
  keepAlive: true,
  keepAliveInitialDelayMillis: 5000,
  options: '-c search_path=unfold,pg_catalog'
};

function connectable(replacement = false) {
  const session = new pg.Client({ ...settings, connectionTimeoutMillis: replacement ? 350 : settings.connectionTimeoutMillis });
  const disconnected = () => {
    if (client !== session) return;
    lastLoss = Date.now();
    lost = true;
    if (standby) standby.recovering = true;
  };
  session.on('error', disconnected);
  session.on('end', disconnected);
  return session;
}

let lastLoss = 0;
let lost = false;
let client = connectable();

let standby: StandbyReads | undefined;
let recovery: Promise<boolean> | undefined;
let unavailable = false;
let reconnecting = false;
let electionAfter = 0;
let fallbackReads = 0;
let waitingReads = 0;
let waitingWrites = 0;

async function confirmReplica() {
  const check = await client.query("SELECT current_setting('synchronous_commit') AS durability, current_setting('synchronous_standby_names') AS sync");
  if (check.rows[0].durability !== 'remote_apply' || !check.rows[0].sync) throw new Error('Connection lost');
  await client.query("SELECT pg_logical_emit_message(true, 'unfold', 'confirm-replica')");
}

async function restoreSession(elected: boolean) {
  const deadline = Date.now() + 8500;

  while (standby || Date.now() < deadline) {
    await client.end().catch(() => undefined);
    client = connectable(true);
    lost = false;
    try {
      await client.connect();
      const check = await client.query("SELECT 1 FROM pg_namespace WHERE nspname='unfold' AND obj_description(oid,'pg_namespace') ~ '^unfold-v1(:[0-9a-f-]{36})?$' AND NOT pg_is_in_recovery()");
      if (check.rowCount !== 1) throw new Error();
      if (elected && !(await client.query('SELECT pg_try_advisory_lock(840107, 2) AS elected')).rows[0].elected) break;
      if (standby) await confirmReplica();
      return true;
    } catch { await wait(Date.now() < deadline ? 80 : 400); }
  }
  return false;
}

function recover(elected: boolean) {
  if (recovery) return recovery;
  lastLoss = Date.now();
  reconnecting = true;
  if (standby) standby.recovering = true;
  recovery = restoreSession(elected).catch(() => false).then(restored => {
    unavailable = !restored;
    if (standby && restored && !elected) electionAfter = Date.now() + 4000;
    reconnecting = false;
    if (standby) standby.recovering = false;
    recovery = undefined;
    console.error(JSON.stringify({ event: 'postgres.recovery', restored, fallbackReads, waitingReads, waitingWrites }));
    fallbackReads = waitingReads = waitingWrites = 0;
    return restored;
  });
  return recovery;
}

function disconnected(error: unknown) {
  const code = (error as { code?: string }).code;
  return lost || code?.startsWith('08') || ['57P01', '57P02', '57P03', 'ECONNRESET', 'EPIPE'].includes(code ?? '');
}

async function afterLoss(command: string, text: string, values: unknown[], elected: boolean) {
  const restoring = recover(elected);
  if (standby && command === 'probe') return;
  const budgetMs = 1000;
  const writer = standby ? Promise.race([restoring, wait(budgetMs, false, { ref: false })]) : restoring;
  if (standby && command === 'read') {
    const result = await Promise.race([standby.read(text, values, Date.now() + budgetMs), writer.then(() => undefined)]);
    if (result && !unavailable) {
      fallbackReads++;
      return result;
    }
    waitingReads++;
  }
  if (command === 'query') waitingWrites++;
  if (!await writer) {
    if (!standby) throw new Error('Connection lost');
    throw Object.assign(new Error('Connection lost'), { code: 'UNAVAILABLE' });
  }
  return client.query(text, values);
}

port.on('message', async ({ command, text, values, reconnect, elected, transaction }) => {
  try {
    let result;
    if (command === 'open') {
      await client.connect();
      if (process.env.UNFOLD_POSTGRES_STANDBY) {
        await confirmReplica();
        standby = new StandbyReads(process.env.UNFOLD_POSTGRES_STANDBY, settings);
        void standby.warm();
      }
    } else if (command === 'close') {
      standby?.close();
      standby = undefined;
      await client.end();
    } else if (unavailable) throw new Error('Connection lost');
    else if (lost || reconnecting) {
      if (!reconnect) throw new Error('Connection lost');
      result = await afterLoss(command, text, values, elected);
    } else {
      try { result = await client.query(text, values); }
      catch (error) {
        if (!reconnect || command === 'query' || !disconnected(error)) throw error;
        result = await afterLoss(command, text, values, elected);
      }
    }
    const last = Array.isArray(result) ? result.at(-1) : result;
    if (text === 'COMMIT' && last?.command === 'ROLLBACK') throw Object.assign(new Error('Connection lost'), { code: 'TRANSACTION_ABORTED' });
    const replicated = command === 'probe' && last?.rows[0]?.ok === 1 && standby?.ready && Date.now() - lastLoss >= 60000;
    port.postMessage({ replicated, rows: last?.rows ?? [], changes: last?.rowCount ?? 0, recovering: command === 'probe' && !result, electionAfter });
  } catch (error) {
    const { code, position } = error as { code?: string; position?: string };
    if (disconnected(error) || !code) lost = true;
    const discarded = lost && transaction && !unavailable;
    const fatal = unavailable || (lost && !reconnect && !discarded);
    const interruptedBegin = reconnect && text === 'BEGIN' && !fatal && (lost || code === 'UNAVAILABLE');
    port.postMessage({ error: interruptedBegin ? 'TRANSACTION_LOST' : code ?? 'connection', position, discarded, lost: fatal });
  } finally {
    Atomics.store(signal, 0, 1);
    Atomics.notify(signal, 0);
  }
});
