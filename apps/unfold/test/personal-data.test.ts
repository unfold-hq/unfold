import test from 'node:test';
import assert from 'node:assert/strict';
import { application, login, request } from './api-support.ts';
import { hashPassword } from '../src/auth.ts';
import { identityAccounts } from '../src/identity/accounts.ts';
import { theirOwn } from '../src/identity/personal-data.ts';
import { databaseTables } from '../src/tenant-export.ts';

const password = 'a-long-password-for-olaf';
const olaf = { id: 'oidc-olaf0000000000000000000000000001', name: 'olaf@example.org' };
const keptWithoutTheName = ['account_states', 'action_records', 'asks', 'linked_sessions', 'report_notes', 'reports', 'run_corrections', 'sessions', 'user_memberships'];

async function installation(t: test.TestContext) {
  const server = await application('live');
  t.after(() => server.close());
  const { store } = server.app;
  store.addUser({ ...olaf, role: 'admin', passwordHash: hashPassword(password) });
  const admin = (await login(server.url)).cookie;
  const own = (await login(server.url, olaf.name, password)).cookie;
  const call = (method: string, path: string, body?: unknown, cookie = admin) => request(server.url, path, { method, cookie, ...(body === undefined ? {} : { body }) });
  const project = await call('POST', '/api/client-projects', { name: 'Webshop' }, own);
  assert.equal(project.status, 201, project.text);
  const at = new Date().toISOString();
  store.db.prepare('INSERT INTO chats(id,owner_id,updated_at,body) VALUES(?,?,?,?)').run('c1', olaf.id, at, '{"title":"How do I start?"}');
  store.db.prepare('INSERT INTO chat_turns(chat_id,turn_id,seq,body) VALUES(?,?,?,?)').run('c1', 't1', 1, '{"text":"How do I start?"}');
  store.db.prepare('INSERT INTO reports(id,user_id,status,title,body,created_at) VALUES(?,?,?,?,?,?)').run('r1', 'admin', 'open', 'Slow', 'It is slow', at);
  store.db.prepare('INSERT INTO report_notes(report_id,user_id,author,text,at) VALUES(?,?,?,?,?)').run('r1', olaf.id, olaf.name, 'I will look, says olaf@example.org', at);
  store.setSecret(`link:gitlab:${olaf.id}`, { method: 'token', login: 'olaf' });
  store.setSecret('link:gitlab:somebody-else', { method: 'token', login: 'vera' });
  store.recordAction({ at, userId: 'admin', userName: 'admin', role: 'admin', channel: 'browser', action: 'POST /api/reports', method: 'POST', target: null, inputs: { assignee: olaf.name, note: `ask ${olaf.name}` }, confirmation: null, status: 200, outcome: 'done' });
  const data = `/api/admin/people/${olaf.id}/data`;
  return { server, store, call, own, data, projectId: project.body.project?.id ?? project.body.id };
}

function placesNaming(db: import('node:sqlite').DatabaseSync, needle: string): string[] {
  return databaseTables(db).filter(table => !table.startsWith('sqlite_')).flatMap(table => (db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[])
    .filter(({ name }) => Number((db.prepare(`SELECT COUNT(*) AS n FROM "${table}" WHERE instr(CAST("${name}" AS TEXT), ?) > 0`).get(needle) as { n: number }).n) > 0).map(({ name }) => `${table}.${name}`));
}

test('a person who asks gets a copy of everything that names them, without secrets', async t => {
  const { call, data, store } = await installation(t);
  const answer = await call('GET', data);
  assert.equal(answer.status, 200, answer.text);
  const copy = JSON.parse(answer.text);
  assert.deepEqual([copy.format, copy.person.id, copy.person.name, 'passwordHash' in copy.person], ['unfold-personal-data', olaf.id, olaf.name, false]);
  assert.equal(copy.kept['client-projects'].rows[0].body.name, 'Webshop');
  assert.equal(copy.kept.chats.rows.length, 1);
  assert.equal(copy.kept['chat-turns'].rows[0].body.text, 'How do I start?');
  assert.equal(copy.kept['report-notes'].rows[0].author, olaf.name, 'a note on the report of somebody else counts too');
  assert.ok(copy.kept['action-records'].rows.some((row: any) => row.userId === olaf.id));
  assert.ok(copy.kept['audit-records'].rows.length > 0);
  assert.ok(Object.values(copy.kept).every((entry: any) => entry.description && entry.rows.length));
  assert.doesNotMatch(answer.text, /passwordHash|scrypt/);
  const [record] = store.actionRecords({ limit: 1 });
  assert.deepEqual([record.action, record.target], ['GET /api/admin/people/:id/data', { kind: 'person', id: olaf.id }]);
});

test('removing a person who left leaves their name in the audit trail and in typed text only', async t => {
  const { call, own, data, store, projectId } = await installation(t);
  assert.equal((await call('DELETE', data)).body.error.code, 'person_still_on');
  assert.equal((await call('GET', data, undefined, own)).status, 200, 'an administrator reads their own copy as well');
  assert.equal((await call('PUT', `/api/admin/people/${olaf.id}/access`, { on: false })).status, 200);

  const provider = identityAccounts(store.db).saveUser({ tenant: null, userId: olaf.id, userName: olaf.name, externalId: null, displayName: null, emails: [olaf.name], active: true, scimRole: null } as any);
  assert.equal((await call('DELETE', data)).body.error.code, 'provider_lists_person');
  identityAccounts(store.db).saveUser({ ...provider, active: false });

  const removed = await call('DELETE', data);
  assert.equal(removed.status, 200, removed.text);
  const { person, deleted, renamed, auditUntil } = removed.body;
  assert.match(person.name, /^Removed person [0-9a-f]{6}$/);
  assert.deepEqual([person.removed, person.off.by, deleted > 0, renamed > 0], [true, 'administrator', true, true]);
  assert.ok(Date.parse(auditUntil) > Date.now() + 399 * 86_400_000);

  assert.deepEqual(placesNaming(store.db, olaf.name).sort(), ['action_records.inputs', 'audit_records.event', 'report_notes.text']);
  assert.equal((await call('GET', `/api/client-projects/${projectId}`)).body.createdBy ?? (await call('GET', `/api/client-projects/${projectId}`)).body.project?.createdBy, person.name);
  const inputs = store.actionRecords({ limit: 100 }).find(record => record.action === 'POST /api/reports')!.inputs;
  assert.deepEqual(inputs, { assignee: person.name, note: `ask ${olaf.name}` });
  assert.equal(store.getSecret(`link:gitlab:${olaf.id}`), undefined);
  assert.ok(store.getSecret('link:gitlab:somebody-else'));
  assert.equal((await call('GET', '/api/admin/audit/verify')).body.ok, true);
  assert.equal((await call('POST', '/api/login', { name: person.name, password })).status, 401, 'the old password does not open the renamed account');
  assert.equal((await call('GET', '/api/admin/people')).body.people.find((entry: any) => entry.id === olaf.id).name, person.name);
});

test('every table with a person in it is either deleted with them or keeps their work without the name', async t => {
  const { store } = await installation(t);
  const own = new Set(theirOwn.map(([table]) => table));
  const holds = databaseTables(store.db).filter(table => (store.db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[]).some(({ name }) => ['user_id', 'owner_id', 'asker_id'].includes(name)));
  assert.deepEqual(holds.filter(table => !own.has(table)).sort(), keptWithoutTheName, 'decide for each new table whether removing a person deletes its rows (theirOwn in src/identity/personal-data.ts) or keeps them');
});
