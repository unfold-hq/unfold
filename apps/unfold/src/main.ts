import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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
import { PloegClient } from './ploeg.ts';
import { PloegCompatibilityMonitor } from './ploeg-compatibility.ts';
import { loadConfig, requirePloeg } from './config.ts';
import { knownSecrets } from './redaction.ts';
import { TrackerConnections } from './tracker-connections.ts';
import { ErrorReporter } from './error-reports.ts';
import type { AppConfig } from './types.ts';

export async function createApplication(config: AppConfig) {
  const databasePath = join(config.dataDir, 'unfold.sqlite');
  const adopted = adoptRenamedDatabase(databasePath);
  if (adopted) console.error(JSON.stringify({ level: 'info', event: 'store.renamed', message: `Moved the database from ${adopted} to ${databasePath}.` }));
  const store = new Store(databasePath, storeKeysFromEnvironment());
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
  const versionProbe = new PloegClient(config);
  const ploegCompatibility = config.ploeg && !versionProbe.isDemo ? new PloegCompatibilityMonitor(() => versionProbe.served(), applicationVersion) : undefined;
  const agentHost = new AgentHost(config, store, ploegCompatibility);
  const { server, backups, tripwire, courseAlerts, corrections, coordinator, closeStreams, resumeRefinements, stopInsight, reports } = buildServer(config, store, agentHost, links, new Oidc(config), errors, ploegCompatibility, connections);
  server.on('upgrade', (req, socket, head) => { if (!agentHost.handleUpgrade(req, socket, head)) socket.destroy(); });
  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    agentHost.close();
    closeStreams();
    stopInsight();
    ploegCompatibility?.stop();
    await backups.stop();
    if (server.listening) await new Promise<void>((done) => {
      const sweep = setInterval(() => server.closeIdleConnections(), 50);
      server.close(() => { clearInterval(sweep); done(); });
      server.closeIdleConnections();
    });
    store.close();
    await errors.flush();
  }
  return { server, store, connections, agentHost, backups, reports, errors, tripwire, courseAlerts, corrections, coordinator, ploegCompatibility, resumeRefinements, close };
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
  const outcome = await closeWithin(close, shutdownDeadlineMs).catch((error: unknown) => {
    console.error(JSON.stringify({ level: 'error', event: 'server.shutdown_failed', message: String((error as Error)?.message ?? error).slice(0, 300) }));
    return 'failed' as const;
  });
  if (outcome === 'deadline') console.error(JSON.stringify({ level: 'warn', event: 'server.shutdown_deadline', deadlineMs: shutdownDeadlineMs, message: `Shutdown did not finish within ${shutdownDeadlineMs / 1000} seconds; exiting.` }));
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
  requirePloeg(config);
  await prepareDatabase(config);
  const app = await createApplication(config);
  if (config.mode === 'live' && localLoginEnabled(config) && !app.store.getUserByName(config.auth.bootstrapName)) {
    await app.close();
    throw new Error('Set UNFOLD_ADMIN_PASSWORD to a password of at least 12 characters for the first launch, or create an account with npm run user:add.');
  }
  app.backups.start();
  app.tripwire.start();
  app.courseAlerts.start();
  app.corrections.start();
  app.coordinator.start();
  app.ploegCompatibility?.start();
  app.resumeRefinements();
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
