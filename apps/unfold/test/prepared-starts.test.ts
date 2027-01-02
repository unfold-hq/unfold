import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { actionContext } from '../src/action-records.ts';
import { NtfyChannel, type Transport } from '../src/notify/channels.ts';
import { Notifications } from '../src/notify/service.ts';
import { notificationSettings } from '../src/notify/settings.ts';
import { NotifyStore } from '../src/notify/store.ts';
import { PreparedStartDesk, PreparedStarts, preparedForMs, preparedLimit, preparedStartRoute } from '../src/prepared-starts.ts';
import type { StartOptions } from '../src/start-work.ts';
import { Store } from '../src/store.ts';
import type { TaskError } from '../src/task-providers/shared.ts';
import type { User } from '../src/types.ts';

const robin: User = { id: 'robin', name: 'Robin', role: 'operator' };
const kim: User = { id: 'kim', name: 'Kim', role: 'operator' };
const checkout = 'cp-00000000000a';
const words = { team: 'delivery', target: 'order-service', title: 'Round half up', brief: 'Make totals round half up.', project: checkout, agent: 'claude-code' };
const options: StartOptions = {
  demo: false, message: '',
  teams: [{ id: 'delivery', roles: ['implementer'], agents: { own: ['OpenHands'], choices: [{ key: 'claude-code', name: 'Claude Code', keeps: [] }, { key: 'acp/opencode', name: 'OpenCode', keeps: [] }], most: 2 } }],
  targets: [{ key: 'order-service', repository: 'example/order-service', baseBranch: 'main' }, { key: 'shop', repository: 'example/shop', baseBranch: 'main' }],
  projects: [{ id: checkout, name: 'Checkout', gives: '', team: 'delivery', agent: '', versions: [], targets: ['order-service'], budgetUsd: 3, files: [], revision: 'r1', standing: {}, trying: {} }],
  agents: [], standing: {}, trying: {},
};
const code = (expected: string) => (error: unknown) => { assert.equal((error as TaskError).code, expected, String(error)); return true; };
const minute = 60_000;

function desk(db: import('../src/storage/database.ts').Database = new DatabaseSync(':memory:'), clock = { now: Date.parse('2026-12-25T10:00:00Z') }) {
  const starts = new PreparedStarts(db, () => clock.now);
  const service = new PreparedStartDesk({ starts, options: async () => options, clock: () => clock.now });
  const prepare = (fields: object = {}, user = robin) => actionContext.run({ via: 'mcp:claude-code 2.1.296', confirmation: null, scope: 'mcp' }, () => service.prepare(user, { ...words, ...fields }));
  return { starts, service, prepare, clock };
}

test('a start waits for its own person only, with everything they need to judge it', async () => {
  const { service, prepare } = desk();
  const { id, ...start } = await prepare();
  assert.match(id, /^ps-[0-9a-f]{12}$/);
  assert.deepEqual(start, { title: words.title, brief: words.brief, project: { id: checkout, name: 'Checkout' }, target: 'order-service', repository: 'example/order-service', team: 'delivery', agent: { key: 'claude-code', name: 'Claude Code' }, channel: 'mcp:claude-code 2.1.296', preparedAt: '2026-12-25T10:00:00.000Z', workItemId: '' });
  assert.deepEqual(service.waiting(robin).map(entry => entry.id), [id]);
  assert.deepEqual(service.waiting(kim), []);
  assert.throws(() => service.one(kim, id), code('prepared_start_not_found'));
  assert.throws(() => service.putAway(kim, id), code('prepared_start_not_found'));
  assert.deepEqual(service.putAway(robin, id), []);
});

test('a start several agents build waits with all of them, and is another start than one agent builds', async () => {
  const { prepare } = desk();
  const { id } = await prepare();
  const several = await prepare({ versions: ['acp/opencode', 'claude-code'] });
  assert.deepEqual([several.agent, several.versions], [{ key: 'claude-code', name: 'Claude Code' }, [{ key: 'acp/opencode', name: 'OpenCode' }]]);
  assert.notEqual(several.id, id);
  await assert.rejects(prepare({ versions: ['acp/goose'] }), code('unknown_agent'));
  await assert.rejects(prepare({ versions: 'claude-code' }), code('start_input'));
  await assert.rejects(prepare({ agent: '', versions: ['acp/opencode', 'claude-code'] }), code('too_many_versions'));
});

test('asking again with the same words is the same start, and once started it answers with its Work Item for the rest of the day', async () => {
  const { service, prepare, starts, clock } = desk();
  const first = await prepare();
  clock.now += minute;
  assert.deepEqual(await prepare(), first);
  assert.notEqual((await prepare({ agent: '' })).id, first.id, 'another agent is another start');
  starts.started(robin.id, first.id, '109');
  assert.equal((await prepare()).workItemId, '109');
  assert.equal(service.one(robin, first.id).workItemId, '109', 'its link still leads somewhere');
  assert.deepEqual(service.waiting(robin).map(entry => entry.agent), [null]);
  clock.now += 86_400_000;
  assert.deepEqual([(await prepare()).workItemId, service.waiting(robin).length], ['', 2], 'the next day it is new work');
});

test('a start the person could not make is not kept, and what waited a week is gone', async () => {
  const { service, prepare, clock } = desk();
  await assert.rejects(prepare({}, { ...robin, role: 'viewer' }), code('forbidden'));
  await assert.rejects(prepare({ brief: ' ' }), code('start_input'));
  await assert.rejects(prepare({ target: 'elsewhere' }), code('unknown_target'));
  await assert.rejects(prepare({ target: 'shop' }), code('project_not_found'));
  await assert.rejects(prepare({ agent: 'codex' }), code('unknown_agent'));
  assert.deepEqual(service.waiting(robin), []);
  const { id } = await prepare();
  clock.now += preparedForMs + 1;
  assert.throws(() => service.one(robin, id), code('prepared_start_not_found'));
});

test('a client that keeps asking leaves the newest starts, and other people keep theirs', async () => {
  const { service, prepare, clock } = desk();
  await prepare({}, kim);
  for (let index = 0; index <= preparedLimit; index++) { clock.now += minute; await prepare({ title: `Start ${index}` }); }
  const titles = service.waiting(robin).map(entry => entry.title);
  assert.deepEqual([titles.length, titles[0], titles.at(-1)], [preparedLimit, `Start ${preparedLimit}`, 'Start 1']);
  assert.equal(service.waiting(kim).length, 1);
});

test('the routes read, prepare and put away, and say which method starts the work', async () => {
  const { service } = desk();
  const call = (method: string, path: string, body: object = {}) => preparedStartRoute(service, { method, path, user: robin, body: async () => body as Record<string, unknown> });
  const made = await call('POST', '/api/prepared-starts', words) as { status: number; body: { start: { id: string } } };
  assert.equal(made.status, 201);
  assert.equal(((await call('GET', `/api/prepared-starts/${made.body.start.id}`))!.body as typeof made.body).start.id, made.body.start.id);
  await assert.rejects(call('POST', `/api/prepared-starts/${made.body.start.id}`), /POST \/api\/ploeg\/work-items/);
  assert.deepEqual(await call('DELETE', `/api/prepared-starts/${made.body.start.id}`), { status: 200, body: { starts: [] } });
  assert.equal(await call('GET', '/api/prepared-starts/other'), undefined);
});

async function phone(choice: object = {}) {
  const store = new Store(':memory:');
  for (const user of [robin, kim]) store.addUser({ ...user, passwordHash: 'unused' });
  const clock = { now: Date.parse('2026-12-25T10:00:00Z') };
  const { starts, prepare } = desk(store.db, clock);
  const sent: { title: string; message: string; click: string }[] = [];
  const transport: Transport = async (_url, _headers, body) => { sent.push(JSON.parse(body.toString())); return { status: 200 }; };
  const settings = notificationSettings({ ntfy: { server: 'https://ntfy.example.org/' } });
  const notify = new Notifications(store, { settings, baseUrl: 'https://unfold.example.org', clock: () => clock.now, canRead: () => false, preparedStarts: starts, channels: [new NtfyChannel(new NotifyStore(store), settings.ntfy, transport, {})] });
  for (const user of [robin, kim]) await notify.route(user, 'PUT', '/api/me/notifications', async () => ({ channels: ['ntfy'], triggers: [], quietHours: null, ...(user === robin ? choice : {}) }));
  const after = async (ms: number) => { clock.now += ms; sent.length = 0; await notify.tick(); return sent.map(({ title, message, click }) => ({ title, message, click })); };
  return { starts, prepare, after, stop: () => { notify.stop(); store.close(); } };
}

test('a start nobody answered for ten minutes reaches the phone of its person once', async t => {
  const { prepare, after, starts, stop } = await phone();
  t.after(stop);
  const { id } = await prepare();
  assert.deepEqual(await after(9 * minute), [], 'whoever talks to the client has its link already');
  assert.deepEqual(await after(minute), [{ title: 'Claude Code wants to start work', message: 'Round half up · Checkout\nNothing runs until you press Start work.', click: `https://unfold.example.org/#start/${id}` }]);
  assert.deepEqual(await after(minute), []);
  const second = await prepare({ title: 'Round half down' });
  starts.started(robin.id, second.id, '110');
  assert.deepEqual(await after(11 * minute), [], 'a started one asks for nothing');
});

test('a person who turned off notices about work they handed off hears nothing of a prepared start', async t => {
  const { prepare, after, stop } = await phone({ handedOff: false });
  t.after(stop);
  await prepare();
  assert.deepEqual(await after(11 * minute), []);
});
