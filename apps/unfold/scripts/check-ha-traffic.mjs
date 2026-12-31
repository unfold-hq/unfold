import { setTimeout as wait } from 'node:timers/promises';

const [origin, duration = '90', timeout = '1500'] = process.argv.slice(2);
if (!origin || !process.env.UNFOLD_TEST_PASSWORD || !process.env.UNFOLD_TEST_USER) throw new Error('Supply the isolated origin and set UNFOLD_TEST_USER and UNFOLD_TEST_PASSWORD');
if (new URL(origin).origin !== origin || !/^https?:/.test(origin)) throw new Error('Supply only a test origin');
if (![duration, timeout].every(value => Number.isSafeInteger(Number(value)) && Number(value) > 0)) throw new Error('Supply positive seconds and timeout milliseconds');
const login = await fetch(origin + '/api/login', {
  method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
  headers: { 'content-type': 'application/json', 'x-unfold-request': '1' },
  body: JSON.stringify({ name: process.env.UNFOLD_TEST_USER, password: process.env.UNFOLD_TEST_PASSWORD })
});
const cookie = login.headers.get('set-cookie')?.split(';')[0];
if (login.status !== 200 || !cookie) throw new Error('Test sign-in failed');
await login.body?.cancel();

const start = performance.now();
const statuses = new Map();
const pending = new Set();
let slowestMs = 0;
let failed = 0;
async function sample() {
  const began = performance.now();
  let status;
  try {
    const response = await fetch(origin + '/api/client-projects', {
      headers: { cookie, 'x-unfold-request': '1', connection: 'close' },
      signal: AbortSignal.timeout(Number(timeout)), redirect: 'error'
    });
    await response.json();
    status = response.status;
  } catch (error) { status = error.cause?.code || error.name; }
  if (status !== 200) failed++;
  statuses.set(status, (statuses.get(status) ?? 0) + 1);
  slowestMs = Math.max(slowestMs, Math.ceil(performance.now() - began));
}
while (performance.now() - start < Number(duration) * 1000) {
  const result = sample();
  pending.add(result);
  result.finally(() => pending.delete(result));
  if (pending.size >= 100) await Promise.race(pending);
  await wait(100);
}
await Promise.all(pending);
console.log(JSON.stringify({ statuses: Object.fromEntries(statuses), slowestMs, failed }));
if (failed) process.exitCode = 1;
