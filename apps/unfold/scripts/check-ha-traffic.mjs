import { setTimeout as wait } from 'node:timers/promises';

const [origin, duration = '90', timeout = '1500', mode = 'active'] = process.argv.slice(2);
if (!origin || !process.env.UNFOLD_TEST_PASSWORD || !process.env.UNFOLD_TEST_USER) throw new Error('Supply the isolated origin and set UNFOLD_TEST_USER and UNFOLD_TEST_PASSWORD');
if (new URL(origin).origin !== origin || !/^https?:/.test(origin)) throw new Error('Supply only a test origin');
if (![duration, timeout].every(value => Number.isSafeInteger(Number(value)) && Number(value) > 0)) throw new Error('Supply positive seconds and timeout milliseconds');
if (!['active', 'revoked', 'create-projects'].includes(mode)) throw new Error('Choose active, revoked or create-projects');
if (mode === 'create-projects' && process.env.UNFOLD_TEST_DISPOSABLE !== '1') throw new Error('Project creation requires a disposable installation');
const login = await fetch(origin + '/api/login', {
  method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
  headers: { 'content-type': 'application/json', 'x-unfold-request': '1' },
  body: JSON.stringify({ name: process.env.UNFOLD_TEST_USER, password: process.env.UNFOLD_TEST_PASSWORD })
});
const cookie = login.headers.get('set-cookie')?.split(';')[0];
if (login.status !== 200 || !cookie) throw new Error('Test sign-in failed');
await login.body?.cancel();

if (mode === 'revoked') {
  const logout = await fetch(origin + '/api/logout', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { cookie, 'content-type': 'application/json', 'x-unfold-request': '1' }, body: '{}'
  });
  if (!logout.ok) throw new Error('Test sign-out failed');
  await logout.body?.cancel();
}
console.log(JSON.stringify({ event: 'traffic.ready', mode }));
const writing = mode === 'create-projects';
const expected = writing ? 201 : mode === 'revoked' ? 401 : 200;
const prefix = 'test-' + crypto.randomUUID() + '-';
const created = new Map();
let sequence = 0;
let over1500ms = 0;
const start = performance.now();
const statuses = new Map();
const pending = new Set();
let slowestMs = 0;
let failed = 0;
async function sample() {
  const began = performance.now();
  let status;
  try {
    const name = prefix + sequence++;
    const response = await fetch(origin + '/api/client-projects', {
      method: writing ? 'POST' : 'GET',
      body: writing ? JSON.stringify({ name }) : undefined,
      headers: { cookie, 'x-unfold-request': '1', 'content-type': 'application/json', connection: 'close' },
      signal: AbortSignal.timeout(Number(timeout)), redirect: 'error'
    });
    const body = await response.json();
    if (writing && response.status === expected) {
      if (!body.project?.id) throw new Error('Missing project identifier');
      created.set(name, body.project.id);
    }
    status = response.status;
  } catch (error) { status = error.cause?.code || error.name; }
  if (status !== expected) failed++;
  statuses.set(status, (statuses.get(status) ?? 0) + 1);
  if (performance.now() - began > 1500) over1500ms++;
  slowestMs = Math.max(slowestMs, Math.ceil(performance.now() - began));
}
while (performance.now() - start < Number(duration) * 1000) {
  const result = sample();
  pending.add(result);
  result.finally(() => pending.delete(result));
  if (writing || pending.size >= 100) await Promise.race(pending);
  await wait(writing ? 300 : 100);
}
await Promise.all(pending);
if (writing) {
  try {
    const response = await fetch(origin + '/api/client-projects', {
      headers: { cookie, 'x-unfold-request': '1' }, signal: AbortSignal.timeout(Number(timeout)), redirect: 'error'
    });
    const returned = (await response.json()).tenants.flatMap(t => t.projects).filter(p => p.name.startsWith(prefix));
    const remaining = new Map(created);
    for (const { id, name } of returned) {
      if (!remaining.has(name) || remaining.get(name) !== id) failed++;
      remaining.delete(name);
    }
    failed += remaining.size;
    console.log(JSON.stringify({ created: created.size, readBack: returned.length, missing: remaining.size }));
  } catch (error) {
    failed++;
    console.log(JSON.stringify({ created: created.size, readBackError: error.cause?.code || error.name }));
  }
}
console.log(JSON.stringify({ statuses: Object.fromEntries(statuses), slowestMs, over1500ms, failed }));
if (failed) process.exitCode = 1;
