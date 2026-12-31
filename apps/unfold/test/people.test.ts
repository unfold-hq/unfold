import test from 'node:test';
import assert from 'node:assert/strict';
import { application, login, request } from './api-support.ts';
import { AuditTrail } from '../src/audit/service.ts';
import { hashPassword } from '../src/auth.ts';
import { identityAccounts } from '../src/identity/accounts.ts';
import { AccountAdministration } from '../src/identity/administration.ts';
import { People, type PeopleOptions } from '../src/identity/people.ts';
import { Store } from '../src/store.ts';
import type { Membership } from '../src/tenancy.ts';
import type { User } from '../src/types.ts';

const veraPassword = 'a-long-password-for-vera';

async function workbench(t: test.TestContext) {
  const server = await application('live');
  t.after(() => server.close());
  const { store } = server.app;
  store.addUser({ id: 'vera', name: 'vera', role: 'operator', passwordHash: hashPassword(veraPassword) });
  const { cookie } = await login(server.url);
  const access = (id: string, body: unknown, as = cookie) => request(server.url, `/api/admin/people/${id}/access`, { method: 'PUT', cookie: as, body });
  const listed = async () => (await request(server.url, '/api/admin/people', { cookie })).body;
  const named = async (name: string) => (await listed()).people.find((person: { name: string }) => person.name === name);
  return { server, store, cookie, access, listed, named };
}

test('an administrator sees who is signed in, turns somebody off, and that ends the sign-in at once', async t => {
  const { server, store, access, listed, named } = await workbench(t);
  const vera = await login(server.url, 'vera', veraPassword);
  const before = await listed();
  assert.deepEqual([before.leaving, before.sessionHours, before.people.map((person: any) => [person.name, person.role, person.you])], ['here', server.config.auth.sessionHours, [['admin', 'admin', true], ['vera', 'operator', false]]]);
  const signedIn = (await named('vera')).signedIn;
  assert.deepEqual([signedIn.browsers, signedIn.editors, Date.parse(signedIn.until) > Date.now()], [1, 0, true]);

  const off = await access('vera', { on: false });
  assert.equal(off.status, 200);
  assert.deepEqual([off.body.person.off.by, off.body.person.signedIn.browsers], ['administrator', 0]);
  assert.equal((await request(server.url, '/api/bootstrap', { cookie: vera.cookie })).status, 401);
  assert.equal((await request(server.url, '/api/login', { method: 'POST', body: { name: 'vera', password: veraPassword } })).status, 403);

  assert.equal((await access('vera', { on: true })).body.person.off, null);
  assert.equal((await request(server.url, '/api/login', { method: 'POST', body: { name: 'vera', password: veraPassword } })).status, 200);
  const records = new AuditTrail({ store }).chain.page('default', { limit: 50 }).map(record => record.event as any).filter(event => ['Disable', 'Enable'].includes(event.activity_name));
  assert.deepEqual(records.map(event => [event.activity_name, event.user.name, event.actor.user.name]).sort(), [['Disable', 'vera', 'admin'], ['Enable', 'vera', 'admin']], 'the audit trail names both people, once per change');
});

test('only an administrator in a browser manages people, and not their own account', async t => {
  const { server, store, access } = await workbench(t);
  const vera = await login(server.url, 'vera', veraPassword);
  assert.equal((await request(server.url, '/api/admin/people', { cookie: vera.cookie })).status, 403);
  assert.equal((await access('vera', { on: false }, vera.cookie)).status, 403);
  const own = store.getUserByName('admin')!.id;
  for (const [id, body, status, code] of [[own, { on: false }, 409, 'own_account'], ['nobody', { on: false }, 404, 'person_not_found'], ['vera', { on: true }, 409, 'already_on'], ['vera', { on: 'no' }, 400, 'person_access'], ['vera', { on: false, reason: 'left' }, 400, 'person_access']] as const) {
    const answer = await access(id, body);
    assert.deepEqual([answer.status, answer.body.error.code], [status, code]);
  }
  identityAccounts(store.db).disable('vera', 'scim', 'SCIM set active to false');
  const refused = await access('vera', { on: true });
  assert.deepEqual([refused.status, refused.body.error.code, refused.body.error.message], [409, 'provider_decides', 'The identity provider turned vera off. Turn the person on there, and the account here follows.']);
});

function people(t: test.TestContext, options: Partial<PeopleOptions> = {}) {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const add = (id: string, role: User['role'], memberships: Membership[] = []): User => {
    store.addUser({ id, name: id, role, passwordHash: '' });
    store.setMemberships(id, memberships);
    return { id, name: id, role, memberships };
  };
  const service = new People({ store, accounts: identityAccounts(store.db), administration: new AccountAdministration(store), enforced: false, singleSignOn: true, sessionHours: 12, providerReports: async () => false, noticesTo: async () => [], alerted: async () => undefined, unlink: async () => {}, secrets: [], auditDays: 400, ...options });
  return { service, add };
}
const tenant = (name: string, role: 'viewer' | 'developer' | 'admin'): Membership => ({ kind: 'tenant', tenant: name, role });

test('while Tenant checks are enforced, an administrator manages only people whose every Tenant they administer', async t => {
  const { service, add } = people(t, { enforced: true });
  const ada = add('ada', 'admin', [tenant('acme', 'admin'), tenant('globex', 'viewer')]);
  add('ann', 'operator', [tenant('acme', 'developer')]);
  add('bob', 'operator', [tenant('acme', 'developer'), tenant('globex', 'developer')]);
  add('gus', 'operator', [tenant('globex', 'developer')]);
  add('nobody', 'viewer');
  assert.deepEqual((await service.overview(ada)).people.map(person => person.name), ['ada', 'ann']);
  for (const id of ['bob', 'gus', 'nobody']) await assert.rejects(service.setAccess(ada, id, false), { status: 404, code: 'person_not_found' });
  assert.equal((await service.setAccess(ada, 'ann', false)).off?.by, 'administrator');
});

test('the page says whether the identity provider reports people who leave', async t => {
  const byHand = people(t);
  assert.equal((await byHand.service.overview(byHand.add('ada', 'admin'))).leaving, 'by_hand');
  const told = people(t, { providerReports: async () => true, alerted: async () => 2 });
  const view = await told.service.overview(told.add('ada', 'admin'));
  assert.deepEqual([view.leaving, view.alerted], ['provider', 2]);
});
