import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { parseArgs } from 'node:util';

const PORT = 9399;
const START_LIMIT_MS = 120_000;
const ONLY_WINDOWS = process.platform === 'win32';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { app: { type: 'string' }, picture: { type: 'string' }, seconds: { type: 'string', default: '30' } },
});
if (!values.app || !values.picture) {
  console.error('usage: try-desktop-app.mjs --app <program> --picture <png> [--seconds <n>] [-- <flag>…]');
  process.exit(2);
}

async function firstWindow() {
  const answer = await fetch(`http://127.0.0.1:${PORT}/json/list`).catch(() => null);
  const targets = answer?.ok ? await answer.json() : [];
  return targets.find((target) => target.type === 'page');
}

async function connect(address) {
  const socket = new WebSocket(address);
  await new Promise((done, fail) => {
    socket.addEventListener('open', done, { once: true });
    socket.addEventListener('error', fail, { once: true });
  });
  const waiting = new Map();
  socket.addEventListener('message', ({ data }) => {
    const { id, result } = JSON.parse(data);
    waiting.get(id)?.(result);
    waiting.delete(id);
  });
  let last = 0;
  return (method, params = {}) =>
    new Promise((done) => {
      waiting.set(++last, done);
      socket.send(JSON.stringify({ id: last, method, params }));
    });
}

async function waitFor(what, read) {
  const end = Date.now() + START_LIMIT_MS;
  while (Date.now() < end) {
    const value = await read();
    if (value) return value;
    await pause(1000);
  }
  throw new Error(`No ${what} after ${START_LIMIT_MS / 1000} seconds`);
}

function stop(child) {
  if (ONLY_WINDOWS) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F']);
  else process.kill(-child.pid, 'SIGTERM');
}

const profile = mkdtempSync(join(tmpdir(), 'try-desktop-app-'));
const child = spawn(values.app, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, ...positionals], {
  detached: !ONLY_WINDOWS,
  stdio: 'ignore',
});
let ended = null;
child.once('exit', (code, signal) => (ended = signal ?? `code ${code}`));
child.once('error', (error) => (ended = error.message));

try {
  const window = await waitFor('window', firstWindow);
  const send = await connect(window.webSocketDebuggerUrl);
  const shownText = async () => {
    const { result } = await send('Runtime.evaluate', { expression: 'document.body.innerText', returnByValue: true });
    return result.value ?? '';
  };
  await waitFor('text on the screen', async () => (await shownText()).length > 80);
  await pause(Number(values.seconds) * 1000);
  const text = await shownText();
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(values.picture, Buffer.from(data, 'base64'));
  if (ended !== null) throw new Error(`The app ended by itself: ${ended}`);
  if (!text.includes('Unfold')) throw new Error(`The first screen does not say Unfold:\n${text.slice(0, 800)}`);
  console.log(`The app started, stayed up for ${values.seconds} seconds and says Unfold. Its first screen:\n${text.slice(0, 800)}`);
} finally {
  if (ended === null) stop(child);
}
process.exit();
