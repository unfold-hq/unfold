import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { application, login, request } from './api-support.ts';
import { AuditTrail } from '../src/audit/service.ts';
import { AccountAdministration } from '../src/identity/administration.ts';
import { identityAccounts } from '../src/identity/accounts.ts';
import { Store } from '../src/store.ts';

const veraPassword = 'a-long-password-for-vera';

async function installation(t: test.TestContext) {
  const server = await application('live');
  t.after(() => server.close());
  const command = (script: string, args: string[] = [], env: Record<string, string> = {}) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [`scripts/${script}`, ...args], { encoding: 'utf8', input: '', env: { PATH: process.env.PATH, NODE_NO_WARNINGS: '1', UNFOLD_DATA_DIR: server.config.dataDir, ...env } });
    return { status, stdout: stdout.trim(), stderr: stderr.trim() };
  };
  assert.equal(command('user-add.ts', [], { UNFOLD_USER_NAME: 'vera', UNFOLD_USER_ROLE: 'operator', UNFOLD_USER_PASSWORD: veraPassword }).status, 0);
  const signIn = (password = veraPassword) => request(server.url, '/api/login', { method: 'POST', body: { name: 'vera', password } });
  const mayUse = async (cookie: string) => (await request(server.url, '/api/bootstrap', { cookie })).status;
  return { server, signIn, mayUse, access: (...args: string[]) => command('user-access.ts', args) };
}

test('an account turned off next to a running server loses its session at the next request and cannot sign in until it is on again', async t => {
  const { server, access, signIn, mayUse } = await installation(t);
  const { cookie } = await login(server.url, 'vera', veraPassword);
  assert.equal(await mayUse(cookie), 200);
  assert.deepEqual(access('off', 'vera'), { status: 0, stdout: 'vera is off. Every sign-in of this account has ended.', stderr: '' });
  assert.equal(await mayUse(cookie), 401);
  const refused = await signIn();
  assert.deepEqual([refused.status, refused.body.error.code, refused.response.headers.get('set-cookie')], [403, 'account_disabled', null]);
  assert.equal((await signIn('not-the-password')).status, 401, 'a wrong password does not learn that the account is off');
  assert.match(access('list').stdout, /^admin {2}admin {2}password {2}on\nvera {2}operator {2}password {2}off since \S+ \(administrator\)$/);
  assert.equal(access('on', 'vera').status, 0);
  assert.equal((await signIn()).status, 200);
  assert.equal(await mayUse(cookie), 401, 'the ended session stays ended');
});

test('a new password ends the sign-ins made with the old one', async t => {
  const { server, access, signIn, mayUse } = await installation(t);
  const { cookie } = await login(server.url, 'vera', veraPassword);
  const { stdout } = access('password', 'vera');
  const password = /^New password for vera \(shown once\): (\S{24})$/.exec(stdout)?.[1];
  assert(password, stdout);
  assert.equal(await mayUse(cookie), 401);
  assert.equal((await signIn()).status, 401);
  assert.equal((await signIn(password)).status, 200);
});

test('a new role holds from the next request, and an installation keeps one administrator', async t => {
  const { server, access } = await installation(t);
  const { cookie } = await login(server.url, 'vera', veraPassword);
  for (const change of [['off', 'admin'], ['role', 'admin', 'viewer']]) {
    const { status, stderr } = access(...change);
    assert.deepEqual([status, stderr], [1, 'admin is the only administrator. Add another administrator first with user:add.']);
  }
  assert.equal(access('role', 'vera', 'admin').stdout, 'vera is now admin.');
  assert.equal((await request(server.url, '/api/bootstrap', { cookie })).body.user.role, 'admin');
  assert.equal(access('off', 'admin').status, 0);
  assert.equal(access('off', 'vera').status, 1, 'an administrator whose account is off does not count');
});

test('a command that names nobody or does not exist says what to do', async t => {
  const { access } = await installation(t);
  assert.equal(access('off', 'nobody').stderr, 'No account is named nobody. List them with user:list.');
  assert.equal(access('on', 'vera').stderr, 'vera is already on.');
  for (const args of [[], ['off'], ['role', 'vera', 'owner'], ['remove', 'vera']]) assert.match(access(...args).stderr, /^Usage: /, args.join(' '));
});

test('the identity provider and an administrator turn accounts on only when they turned them off themselves', t => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const trail = new AuditTrail({ store });
  const administration = new AccountAdministration(store, { trail });
  const accounts = identityAccounts(store.db);
  store.addUser({ id: 'ada', name: 'Ada Example', role: 'admin', passwordHash: 'scrypt$00$00' });
  store.addUser({ id: 'sso', name: 'Sam Example', role: 'operator', passwordHash: '' });
  assert.throws(() => administration.setRole('Sam Example', 'viewer'), /its role comes from the identity provider/);
  assert.throws(() => administration.resetPassword('Sam Example'), /it has no password/);
  administration.turnOff('Sam Example');
  accounts.disable('sso', 'scim', 'SCIM set active to false');
  assert.equal(accounts.enable('sso', 'scim'), false);
  assert.equal(accounts.disabled('sso')?.by, 'administrator');
  administration.turnOn('Sam Example');
  accounts.disable('sso', 'scim', 'SCIM set active to false');
  assert.throws(() => administration.turnOn('Sam Example'), /only the identity provider can turn the account on again/);
  const activities = trail.chain.page('default', { limit: 20 }).map(record => record.event.activity_name);
  assert.deepEqual(activities.filter(name => name === 'Disable' || name === 'Enable'), ['Disable', 'Enable']);
});
