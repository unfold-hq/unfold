import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { monitor } from './storage/traffic.ts';
import { onLeadership } from './storage/database.ts';
import { Postgres } from './storage/postgres.ts';
import { Store, adoptRenamedDatabase, storeKeysFromEnvironment } from './store.ts';
import { copyBeforeUpgrade, restoreAtStart } from './backup/restore.ts';
import { AgentStore } from './agent-store.ts';
import { LineStore } from './agent-lines.ts';
import { PlacementStore } from './agent-placements.ts';
import { seedDemoAgents } from './demo-agents.ts';
import { seedDemoProject } from './demo-project.ts';
import { seedDemoRefinement } from './demo-refinement.ts';
import { RefinementStore } from './refinement/store.ts';
import { AgentHost } from './ahp/host.ts';
import { Links } from './links.ts';
import { Oidc } from './oidc.ts';
import { localLoginEnabled } from './auth.ts';
import { applicationVersion, buildServer } from './http.ts';
import { Ploegs } from './ploegs.ts';
import { loadConfig } from './config.ts';
import { knownSecrets } from './redaction.ts';
import { TrackerConnections } from './tracker-connections.ts';
import { ErrorReporter } from './error-reports.ts';
import type { AppConfig } from './types.ts';

type ImportSource = string | { resume: string } | ((store: Store, target: Postgres) => Promise<void>);

export async function createApplication(config: AppConfig, importFile?: ImportSource) {
  if (!['sqlite', 'postgres'].includes(process.env.UNFOLD_STORAGE ?? 'sqlite')) throw new Error('Unknown UNFOLD_STORAGE');
  const databasePath = join(config.dataDir, 'unfold.sqlite');
  const keys = storeKeysFromEnvironment();
  const postgres = process.env.UNFOLD_STORAGE === 'postgres';
  if (postgres && !keys.key) throw new Error('PostgreSQL requires UNFOLD_STORE_KEY');
  if (importFile && !postgres) throw new Error('Import requires a PostgreSQL target');
  if (postgres && process.env.UNFOLD_DESKTOP_CHAT_DB) throw new Error('Desktop chat storage requires a separate shared ledger before enabling HA');
  if (postgres && keys.previousKey) throw new Error('Finish key rotation before enabling HA');
  if (postgres && (!process.env.PGHOST || !process.env.PGDATABASE)) throw new Error('Set PGHOST and PGDATABASE for PostgreSQL');
  if (postgres && !process.env.PGHOST?.startsWith('/') && !process.env.PGSSLROOTCERT) throw new Error('Set PGSSLROOTCERT for network connections');
  if (postgres && !importFile && process.env.UNFOLD_POSTGRES_BOOTSTRAP === 'empty' && existsSync(databasePath)) throw new Error('Refusing to bypass SQLite data');
  const database = postgres ? new Postgres(Boolean(importFile) && typeof importFile !== 'object', typeof importFile === 'object' ? importFile.resume : undefined) : undefined;
  try { return await openApplication(config, databasePath, keys, database, importFile); }
  catch (error) { database?.close(); throw error; }
}

async function openApplication(config: AppConfig, databasePath: string, keys: ReturnType<typeof storeKeysFromEnvironment>, database?: Postgres, importFile?: ImportSource) {
  const postgres = Boolean(database);
  const adopted = postgres ? undefined : adoptRenamedDatabase(databasePath);
  if (adopted) console.error(JSON.stringify({ level: 'info', event: 'store.renamed', message: `Moved the database from ${adopted} to ${databasePath}.` }));
  const store = new Store(postgres ? ':memory:' : databasePath, { ...keys, database });
  const connections = new TrackerConnections(store, config, { enforced: config.tenancy?.enforce === true });
  connections.sync();
  if (config.mode === 'demo') {
    const at = new Date().toISOString();
    seedDemoProject(connections.projects, at);
    seedDemoRefinement(new RefinementStore(store.db), at);
    seedDemoAgents(new AgentStore(store.db), new PlacementStore(store.db), new LineStore(store.db), at);
  }
  const errors = new ErrorReporter(config.errorReports, knownSecrets(config));
  const links = new Links(store, config);
  const ploegs = new Ploegs(config, store, applicationVersion);
  const agentHost = new AgentHost(config, store, ploegs);
  const { server, backups, tripwire, courseAlerts, corrections, coordinator, closeStreams, resumeRefinements, stopInsight, reports } = buildServer(config, store, agentHost, links, new Oidc(config), errors, ploegs, connections);
  if (typeof importFile === 'string' && database) {
    const { importSnapshot } = await import('./storage/import-snapshot.ts');
    importSnapshot(importFile, store, database);
  } else {
    if (typeof importFile === 'function' && database) await importFile(store, database);
    if (typeof importFile === 'object' && database) {
      database.beginImport();
      database.finishImport(importFile.resume);
    }
    database?.initialized(() => {
      console.error(JSON.stringify({ level: 'error', event: 'postgres.session_lost' }));
      process.exit(1);
    });
  }
  server.on('upgrade', (req, socket, head) => { if (!agentHost.handleUpgrade(req, socket, head)) socket.destroy(); });
  let closing: Promise<void> | undefined;
  let retirement: NodeJS.Timeout | undefined;
  if (!postgres && config.mode === 'live') {
    const journal = store.db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='unfold_handoff'");
    retirement = setInterval(() => {
      try {
        if (!journal.get() || !store.db.prepare('SELECT 1 FROM unfold_handoff WHERE fenced=1').get()) return;
      } catch { return; }
      console.error(JSON.stringify({ event: 'migration.sqlite_retired' }));
      void close().catch(error => errors.capture(error, { level: 'error', tags: { feature: 'migration' } }));
    }, 1000).unref();
  }
  function close() { return closing ??= shutdown(); }
  async function shutdown() {
    clearInterval(retirement);
    agentHost.close();
    closeStreams();
    const notices = stopInsight();
    ploegs.stop();
    await backups.stop();
    if (server.listening) await new Promise<void>((done) => {
      const sweep = setInterval(() => server.closeIdleConnections(), 50);
      server.close(() => { clearInterval(sweep); done(); });
      server.closeIdleConnections();
    });
    await notices;
    store.close();
    await errors.flush();
  }
  return { server, store, connections, agentHost, backups, reports, errors, tripwire, courseAlerts, corrections, coordinator, ploegs, resumeRefinements, close };
}

export const shutdownDeadlineMs = 10_000;

/** Runs `close` and settles at whichever comes first: `close` finishing, or `deadlineMs` passing. */
export async function closeWithin(close: () => Promise<void>, deadlineMs: number): Promise<'closed' | 'deadline'> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<'deadline'>(done => { timer = setTimeout(() => done('deadline'), deadlineMs); });
  try { return await Promise.race([close().then(() => 'closed' as const), deadline]); }
  finally { clearTimeout(timer); }
}

async function stopProcess(close: () => Promise<void>) {
  const deadlineMs = process.env.UNFOLD_STORAGE === 'postgres' ? 60_000 : shutdownDeadlineMs;
  const outcome = await closeWithin(close, deadlineMs).catch((error: unknown) => {
    console.error(JSON.stringify({ level: 'error', event: 'server.shutdown_failed', message: String((error as Error)?.message ?? error).slice(0, 300) }));
    return 'failed' as const;
  });
  if (outcome === 'deadline') console.error(JSON.stringify({ level: 'warn', event: 'server.shutdown_deadline', deadlineMs: shutdownDeadlineMs, message: `Shutdown did not finish within ${deadlineMs / 1000} seconds; exiting.` }));
  process.exit(outcome === 'closed' ? 0 : 1);
}

/** Copies the database aside before a new version opens it, then puts back a lost one or the backup the settings name. */
async function prepareDatabase(config: AppConfig) {
  const { key, previousKey } = storeKeysFromEnvironment();
  await copyBeforeUpgrade(config, applicationVersion);
  await restoreAtStart(config, [key, previousKey].filter(known => known !== undefined));
}

async function main() {
  const config = loadConfig();
  if (process.env.UNFOLD_STORAGE !== 'postgres') await prepareDatabase(config);
  const app = await createApplication(config);
  await serve(config, app);
}

export async function serve(config: AppConfig, app: Awaited<ReturnType<typeof createApplication>>) {
  if (config.mode === 'live' && localLoginEnabled(config) && !app.store.getUserByName(config.auth.bootstrapName)) {
    await app.close();
    throw new Error('Set UNFOLD_ADMIN_PASSWORD to a password of at least 12 characters for the first launch, or create an account with npm run user:add.');
  }
  app.ploegs.start();
  onLeadership(app.store.db, () => {
    if (!app.store.db.onLeadership) app.backups.start();
    app.tripwire.start();
    app.courseAlerts.start();
    app.corrections.start();
    app.coordinator.start();
    app.resumeRefinements();
  });
  if (app.store.db.onLeadership && process.env.UNFOLD_METRICS === 'true') monitor(app.server, () => app.store.db.replicationReady?.() ?? false);
  app.server.listen(config.port, config.host, () => {
    const address = app.server.address();
    const port = typeof address === 'object' && address ? address.port : config.port;
    console.log(JSON.stringify({ level: 'info', event: 'server.ready', mode: config.mode, bootMs: Math.round(performance.now()), url: config.baseUrl || `http://${config.host}:${port}`, message: config.mode === 'demo' ? 'Local demonstration. No model calls.' : 'Authenticated remote agent workbench.' }));
  });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void stopProcess(app.close); });
  process.on('unhandledRejection', reason => app.errors.capture(reason, { level: 'error', tags: { feature: 'process', source: 'unhandledRejection' } }));
  process.on('uncaughtException', error => {
    console.error(JSON.stringify({ level: 'error', event: 'process.crashed', message: String(error?.message ?? error).slice(0, 300) }));
    app.errors.capture(error, { level: 'fatal', tags: { feature: 'process', source: 'uncaughtException' } });
    void app.errors.flush().finally(() => process.exit(1));
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch(error => { console.error(JSON.stringify({ level: 'error', event: 'startup.failed', message: error.message })); process.exitCode = 1; });
}
