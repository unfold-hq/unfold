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
  const session = new pg.Client({ ...settings, connectionTimeoutMillis: replacement ? 1500 : settings.connectionTimeoutMillis });
  const disconnected = () => { if (client === session) lost = true; };
  session.on('error', disconnected);
  session.on('end', disconnected);
  return session;
}

let lost = false;
let client = connectable();

async function restoreSession(elected: boolean) {
  const deadline = Date.now() + 8500;
  while (Date.now() < deadline) {
    await client.end().catch(() => undefined);
    client = connectable(true);
    lost = false;
    try {
      await client.connect();
      const check = await client.query("SELECT 1 FROM pg_namespace WHERE nspname='unfold' AND obj_description(oid,'pg_namespace')='unfold-v1' AND NOT pg_is_in_recovery()");
      if (check.rowCount !== 1) throw new Error();
      if (elected && !(await client.query('SELECT pg_try_advisory_lock(840107, 2) AS elected')).rows[0].elected) break;
      return;
    } catch { await wait(120); }
  }
  lost = true;
  throw new Error('Connection lost');
}

function disconnected(error: unknown) {
  const code = (error as { code?: string }).code;
  return lost || code?.startsWith('08') || ['57P01', '57P02', '57P03', 'ECONNRESET', 'EPIPE'].includes(code ?? '');
}

port.on('message', async ({ command, text, values, reconnect, elected }) => {
  let restored = false;
  try {
    const statement = command === 'query' || command === 'read';
    if (lost && statement && reconnect) {
      restored = true;
      await restoreSession(elected);
    }
    if (lost && command !== 'close') throw new Error('Connection lost');
    if (command === 'open') await client.connect();
    if (command === 'close') await client.end();
    const result = !statement ? undefined : await client.query(text, values).catch(async (error: unknown) => {
      if (!reconnect || restored || command !== 'read' || !disconnected(error)) throw error;
      restored = true;
      await restoreSession(elected);
      return client.query(text, values);
    });
    const last = Array.isArray(result) ? result.at(-1) : result;
    port.postMessage({ rows: last?.rows ?? [], changes: last?.rowCount ?? 0 });
  } catch (error) {
    const { code, position } = error as { code?: string; position?: string };
    if (disconnected(error)) lost = true;
    port.postMessage({ error: code ?? 'connection', position, lost: !code || lost && (!reconnect || restored) });
  } finally {
    Atomics.store(signal, 0, 1);
    Atomics.notify(signal, 0);
  }
});
