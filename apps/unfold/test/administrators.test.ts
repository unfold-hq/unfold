import test from 'node:test';
import assert from 'node:assert/strict';
import { application, login, request } from './api-support.ts';
import { hashPassword } from '../src/auth.ts';
import { administratorsToAsk } from '../src/identity/administrators.ts';
import { identityAccounts } from '../src/identity/accounts.ts';
import { Store } from '../src/store.ts';
import type { User, UserRole } from '../src/types.ts';

const samPassword = 'a-long-password-for-sam';

function workbench(t: test.TestContext) {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const add = (name: string, role: UserRole, signedInUntil?: string) => {
    store.addUser({ id: name, name, role, passwordHash: '' });
    if (signedInUntil) store.createLogin(`sign-in of ${name}`, name, signedInUntil);
  };
  const ask = (role: UserRole = 'operator', manages = (person: User) => person.role === 'admin') => administratorsToAsk({ id: 'reader', name: 'reader', role }, store, manages);
  return { store, add, ask };
}

test('somebody who may not connect accounts gets the administrators who signed in last, first', t => {
  const { add, ask } = workbench(t);
  add('Ada', 'admin');
  add('Ben', 'admin', '2999-01-01T08:00:00.000Z');
  add('Cleo', 'admin', '2999-01-01T09:00:00.000Z');
  add('Dirk', 'admin');
  add('Eva', 'operator', '2999-01-01T10:00:00.000Z');
  assert.deepEqual(ask(), ['Cleo', 'Ben', 'Ada']);
});

test('an account that is turned off or named after its job is nobody to ask', t => {
  const { store, add, ask } = workbench(t);
  add('Ada', 'admin');
  add('Ben', 'admin');
  add('Admin', 'admin');
  identityAccounts(store.db).disable('Ada', 'administrator', 'Left');
  assert.deepEqual(ask(), ['Ben']);
});

test('a viewer and an administrator get no names', t => {
  const { add, ask } = workbench(t);
  add('Ada', 'admin');
  assert.deepEqual(ask('viewer'), []);
  assert.deepEqual(ask('admin'), []);
});

test('who administers is judged by the memberships an account holds, and by its role when it holds none', t => {
  const { store, add, ask } = workbench(t);
  const tenantAdmin = (person: User) => (person.memberships ?? []).some(held => held.kind === 'tenant' && held.tenant === 'default' && held.role === 'admin');
  add('Ada', 'admin');
  add('Ben', 'admin');
  store.setMemberships('Ben', [{ kind: 'tenant', tenant: 'elsewhere', role: 'admin' }]);
  assert.deepEqual(ask('operator', tenantAdmin), ['Ada']);
});

test('the browser learns whom to ask when it starts, and an administrator learns nobody', async t => {
  const server = await application('live');
  t.after(() => server.close());
  const { store } = server.app;
  store.addUser({ id: 'ada', name: 'Ada', role: 'admin', passwordHash: '' });
  store.addUser({ id: 'sam', name: 'sam', role: 'operator', passwordHash: hashPassword(samPassword) });
  const told = async (signedIn: { cookie: string }) => (await request(server.url, '/api/bootstrap', signedIn)).body.administrators;
  assert.deepEqual(await told(await login(server.url, 'sam', samPassword)), ['Ada']);
  assert.deepEqual(await told(await login(server.url)), []);
});
