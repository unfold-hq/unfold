import { once } from 'node:events';
import { createConnection, createServer, type Socket } from 'node:net';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { loadConfig } from '../src/config.ts';
import { localLoginEnabled } from '../src/auth.ts';
import { createApplication, serve } from '../src/main.ts';
import { OnlineCopy, sealedSource } from '../src/storage/online-copy.ts';

async function migrate(path: string, resume?: string) {
  const config = loadConfig();
  const control = parentPort!;
  const app = await createApplication(config, resume ? { resume } : async (store, target) => {
    const copy = new OnlineCopy(path, store, target);
    try {
      for (;;) {
        copy.sync();
        const reply = once(control, 'message');
        control.postMessage('drain');
        if ((await reply)[0] === 'refresh') {
          copy.sync();
          if (localLoginEnabled(config) && !store.getUserByName(config.auth.bootstrapName)) throw new Error('Missing local administrator');
          const decision = once(control, 'message');
          control.postMessage('prepared');
          if ((await decision)[0] === 'seal' && copy.seal()) break;
        }
        control.postMessage('retry');
        await wait(100);
      }
    } finally { copy.close(); }
  });
  const ready = once(app.server, 'listening');
  await serve({ ...config, host: '127.0.0.1', port: 0 }, app);
  await ready;
  const address = app.server.address();
  if (!address || typeof address === 'string') throw new Error('Missing local address');
  control.postMessage(address.port);
  control.once('message', async () => { await app.close(); process.exit(0); });
}

function bridge() {
  const [file, origin] = process.argv.slice(2);
  if (!file || !origin || process.argv.length !== 4 || process.env.UNFOLD_STORAGE !== 'postgres' || process.env.UNFOLD_POSTGRES_BOOTSTRAP) throw new Error('Supply the SQLite file and a dedicated legacy HTTP origin for migration to PostgreSQL');
  const upstream = new URL(origin);
  if (upstream.protocol !== 'http:' || upstream.origin !== origin) throw new Error('Supply only a legacy HTTP origin');
  const path = resolve(file);
  const config = loadConfig();
  const resume = sealedSource(path);
  const queued = new Set<Socket>();
  const connections = new Set<Socket>();
  let draining = Boolean(resume);
  let worker: Worker | undefined;
  let destination = { host: upstream.hostname, port: Number(upstream.port || '80') };
  let activated = false;
  let closing = false;
  let deadline: NodeJS.Timeout | undefined;

  function forward(socket: Socket) {
    if (socket.destroyed) return;
    const peer = createConnection(destination);
    connections.add(peer);
    peer.on('error', () => socket.destroy());
    peer.on('close', () => { connections.delete(peer); socket.destroy(); });
    socket.on('close', () => peer.destroy());
    socket.pipe(peer).pipe(socket);
  }
  function release() {
    clearTimeout(deadline);
    draining = false;
    for (const socket of queued) forward(socket);
    queued.clear();
  }
  const proxy = createServer({ pauseOnConnect: true }, socket => {
    socket.on('error', () => socket.destroy());
    if (!draining) return forward(socket);
    if (queued.size >= 1024) return socket.destroy();
    queued.add(socket);
    socket.once('close', () => queued.delete(socket));
  });

  function begin() {
    if (worker || closing) return;
    worker = new Worker(new URL(import.meta.url), { workerData: { path, resume } });
    worker.on('message', message => {
      if (message === 'drain') {
        draining = true;
        deadline = setTimeout(release, 500);
        const current = worker;
        const refresh = () => {
          if (worker === current && !closing) current!.postMessage(draining && !connections.size ? 'refresh' : 'retry');
        };
        if (connections.size) setTimeout(refresh, 60);
        else refresh();
      } else if (message === 'prepared') {
        clearTimeout(deadline);
        worker!.postMessage(draining && !connections.size && !closing ? 'seal' : 'retry');
      } else if (message === 'retry') release();
      else if (Number.isInteger(message)) {
        destination = { host: '127.0.0.1', port: message };
        activated = true;
        release();
        console.log('migration.postgres_active');
      }
    });
    worker.on('error', () => console.error('migration.worker_failed'));
    worker.on('exit', () => {
      worker = undefined;
      if (closing) return;
      if (activated || sealedSource(path)) process.exit(1);
      release();
      console.error('migration.sqlite_active');
    });
  }
  process.on('SIGUSR2', begin);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
    closing = true;
    proxy.close(() => {
      if (activated) worker?.postMessage('close');
      else if (worker) void worker.terminate();
    });
  });
  proxy.listen(config.port, config.host, () => {
    const address = proxy.address();
    if (address && typeof address === 'object') console.log('migration.listening ' + address.port);
    if (resume) begin();
    else console.log('migration.sqlite_active');
  });
}

if (isMainThread) bridge();
else await migrate(workerData.path, workerData.resume);
