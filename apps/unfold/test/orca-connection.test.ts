import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Connection, serverAddress, serverOfClaudeCode, vaultOf } from '../extensions/orca/src/connection.ts';
import { application, request } from './api-support.ts';
import { signInForEditor, workbench } from './oidc-support.ts';
import { fakeOrca, memoryVault } from './orca-support.ts';
import { deadlineAfter } from './timeframes.ts';

const day = 86_400_000;

function connection(vault = memoryVault(), wait: (ms: number) => Promise<void> = () => delay(5)) {
  return { vault, connection: new Connection({ vault, changed() {}, host: 'ada-laptop', wait }) };
}

async function settled(current: Connection, phase: string) {
  const deadline = deadlineAfter(10_000);
  while (current.view.phase !== phase) {
    if (Date.now() > deadline) assert.fail(`still ${JSON.stringify(current.view)}`);
    await delay(5);
  }
  return current.view as Record<string, any>;
}

async function folder(t: test.TestContext): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), 'unfold-orca-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

test('an address is https, or plain http to this computer, and never carries a password', () => {
  assert.equal(serverAddress(' unfold.example.com/ '), 'https://unfold.example.com');
  assert.equal(serverAddress('https://unfold.example.com/#work/12'), 'https://unfold.example.com');
  assert.equal(serverAddress('http://localhost:4080'), 'http://localhost:4080');
  for (const [address, said] of [['', /Enter the address/], ['http://unfold.example.com', /Use an https address/], ['file:///etc/passwd', /Use an https address/], ['https://ada:secret@unfold.example.com', /Leave the name and password out/]] as const) assert.throws(() => serverAddress(address), said, address);
});

test('the address of a person\'s Claude Code is offered, so they do not look it up', async t => {
  const home = await folder(t);
  await mkdir(join(home, '.claude'));
  await writeFile(join(home, '.claude', 'settings.json'), JSON.stringify({ env: { UNFOLD_URL: 'https://unfold.example.com/' } }));
  assert.equal(await serverOfClaudeCode({ HOME: home }), 'https://unfold.example.com');
  assert.equal(await serverOfClaudeCode({ HOME: home, UNFOLD_URL: 'https://other.example.com' }), 'https://other.example.com');
  assert.equal(await serverOfClaudeCode({ HOME: join(home, 'nobody') }), '');
});

test('single sign-on: the person approves "Orca on ada-laptop", and signing out ends that credential at Unfold too', async t => {
  const { server, idp } = await workbench(t);
  const { connection: current, vault } = connection(memoryVault(), () => delay(1050));
  await current.connect(server.url);
  const waiting = await settled(current, 'approving');
  assert.match(waiting.userCode, /^[A-Z]{4}-[A-Z]{4}$/);
  const browser = await signInForEditor(waiting.url, idp);
  const code = new URL(waiting.url).searchParams.get('editor')!;
  assert.equal((await request(server.url, `/api/editor-requests/${code}`, { cookie: browser.cookie })).body.label, 'Orca on ada-laptop');
  assert.equal(current.view.phase, 'approving', 'signing in alone hands out nothing');
  assert.equal((await request(server.url, `/api/editor-requests/${code}/approve`, { method: 'POST', cookie: browser.cookie })).status, 200);
  assert.equal((await settled(current, 'ready')).demo, false);
  const { token } = JSON.parse(vault.value!);
  const again = connection(memoryVault(vault.value));
  await again.connection.restore('');
  assert.equal(again.connection.view.phase, 'ready', 'a restart of Orca keeps the sign-in');
  assert.equal((await again.connection.unfold!.get('/api/bootstrap')).user.name, (current.view as Record<string, any>).user);
  await current.signOut();
  assert.equal(vault.value, null);
  assert.equal((await request(server.url, '/api/bootstrap', { headers: { authorization: `Bearer ${token}` } })).status, 401);
});

test('a sign-in the person stops, or nobody approves, hands out nothing', async t => {
  const { server } = await workbench(t);
  const stopped = connection();
  await stopped.connection.connect(server.url);
  await settled(stopped.connection, 'approving');
  stopped.connection.cancel();
  await delay(30);
  assert.deepEqual([stopped.connection.view.phase, stopped.vault.value], ['signed-out', null]);
  const left = connection(memoryVault(), () => Promise.resolve());
  await left.connection.connect(server.url);
  assert.match((await settled(left.connection, 'signed-out')).error, /^Nobody approved the sign-in in time/);
});

test('without single sign-on the person signs in with their password, which is never kept', async t => {
  const server = await application('live');
  t.after(() => server.close());
  const { connection: current, vault } = connection();
  await current.connect(server.url);
  assert.equal(current.view.phase, 'password');
  await current.signInWithPassword('admin', 'wrong');
  assert.equal(current.view.phase, 'password');
  assert.ok((current.view as Record<string, any>).error);
  await current.signInWithPassword('admin', 'test-admin-password-314159');
  assert.deepEqual(current.view, { phase: 'ready', server: server.url, user: 'admin', demo: false });
  assert.ok(!vault.value!.includes('test-admin-password'));
  assert.equal((await current.unfold!.get('/api/bootstrap')).user.name, 'admin');
});

test('an address that is not Unfold says so and keeps what the person typed', async () => {
  const { connection: current, vault } = connection();
  await current.connect('http://127.0.0.1:9');
  assert.deepEqual([current.view.phase, current.view.server, vault.value], ['signed-out', 'http://127.0.0.1:9', null]);
  assert.match((current.view as Record<string, any>).error, /unreachable/);
});

test('a credential is renewed once a week and kept, until its family ends', async () => {
  const now = Date.parse('2026-12-30T08:00:00Z');
  const issued = (daysLeft: number, familyDays = 90) => ({ server: 'https://unfold.example.com', user: 'ada', demo: false, token: 'vle_old', expiresAt: new Date(now + daysLeft * day).toISOString(), familyExpiresAt: new Date(now + familyDays * day).toISOString() });
  const asked: string[] = [];
  const fetcher: typeof fetch = async input => { asked.push(new URL(String(input)).pathname); return new Response(JSON.stringify({ token: 'vle_new', expiresAt: new Date(now + 30 * day).toISOString() }), { headers: { 'content-type': 'application/json' } }); };
  const renewed = async (credential: object) => {
    const vault = memoryVault(JSON.stringify(credential));
    const current = new Connection({ vault, changed() {}, fetch: fetcher });
    await current.restore('');
    await current.renew(now);
    return JSON.parse(vault.value!).token;
  };
  assert.equal(await renewed(issued(29)), 'vle_old');
  assert.equal(await renewed(issued(22)), 'vle_new');
  assert.equal(await renewed(issued(10, 10)), 'vle_old', 'the family cannot be extended');
  assert.deepEqual(asked, ['/api/auth/editor/rotate']);
});

test('the credential goes in Orca\'s key store, or in a file only the person can read where there is none', async t => {
  const file = join(await folder(t), 'unfold', 'orca.json');
  const orca = fakeOrca();
  await (await vaultOf(orca.host, file)).write('one');
  assert.deepEqual([[...orca.secrets.values()], await stat(file).catch(() => null)], [['one'], null]);
  const bare = fakeOrca({ protection: 'unavailable' });
  const vault = await vaultOf(bare.host, file);
  assert.equal(await vault.read(), null);
  await vault.write('two');
  assert.equal(await vault.read(), 'two');
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.equal(bare.secrets.size, 0);
  await vault.forget();
  assert.equal(await vault.read(), null);
});
