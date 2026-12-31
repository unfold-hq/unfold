import test from 'node:test';
import assert from 'node:assert/strict';
import { handOverGuide, HeldTasks } from '../src/held-tasks.ts';
import type { PloegScopeItems, PloegTrackerItem } from '../src/ploeg-connection-api.ts';
import { PloegError, PloegOperatorRefusal } from '../src/ploeg.ts';
import { TenantScope } from '../src/tenant-scope.ts';
import { testHeldSource } from '../src/task-setup.ts';
import { getTask, listTasks, publicTaskSource, sourceLinkProvider, TaskError, type HeldConnection, type HeldSource } from '../src/tasks.ts';
import type { User } from '../src/types.ts';

const reader: User = { id: 'dev-1', name: 'Dev', role: 'operator' };
const source = (binding?: HeldConnection['binding']): HeldSource => ({ id: 'sprint', name: 'Sprint 12', provider: 'clickup', baseUrl: 'https://api.clickup.com/api/v2', project: '777', repositoryId: 'shop', executionOwner: 'ploeg', connection: 'tc-1', held: { connection: 'clickup-unfold', member: 'unfold', ...(binding ? { binding } : {}) } });
const active = source({ team: 'delivery', state: 'active' });
const row = (id: string, title = `Task ${id}`) => ({ id, url: `https://app.clickup.com/t/${id}`, updatedAt: '2026-12-01T09:00:00Z', untrusted: { title, status: 'to do' } });
const item = (extra: Partial<PloegTrackerItem> = {}): PloegTrackerItem => ({ id: '86c0a1', url: 'https://app.clickup.com/t/86c0a1', scope: '777', closed: false, createdAt: null, updatedAt: null, untrusted: { title: 'Fix the footer', description: 'It links to the old page.', labels: ['ready', ' '] }, ...extra });

/** Ploeg's Scope and item reads over fixed pages, with every read noted. */
function reads(pages: PloegScopeItems[], one: () => PloegTrackerItem = item) {
  const asked: string[] = [];
  const tasks = new HeldTasks({
    items: async (_user, connection, scope, after) => { asked.push(`${connection}/${scope}${after ? `?${after}` : ''}`); return after ? pages[Number(after) - 1] : pages[0]; },
    item: async (_user, connection, id) => { asked.push(`${connection}#${id}`); return one(); },
  });
  return { tasks, asked };
}
const refusing = (error: Error) => new HeldTasks({ items: async () => { throw error; }, item: async () => { throw error; } });

test('a List Ploeg reads lists its open tasks by title, one page at a time', async () => {
  const { tasks, asked } = reads([{ items: [row('a1'), row('a2', ' ')], nextCursor: '2' }, { items: [row('b1')], nextCursor: null }]);
  const first = await tasks.list(reader, active, 1);
  assert.equal(first.nextPage, 2);
  assert.deepEqual(first.tasks.map(task => [task.id, task.title, task.status, task.titleOnly, task.repositoryId, task.url]), [['a1', 'Task a1', 'open', true, 'shop', 'https://app.clickup.com/t/a1'], ['a2', 'Task a2', 'open', true, 'shop', 'https://app.clickup.com/t/a2']]);
  assert.deepEqual(asked.splice(0), ['clickup-unfold/777']);
  const second = await tasks.list(reader, active, 2);
  assert.deepEqual([second.tasks.map(task => task.id), second.nextPage], [['b1'], undefined]);
  assert.deepEqual(asked, ['clickup-unfold/777', 'clickup-unfold/777?2'], 'Ploeg names a page only in the answer before it');
  assert.deepEqual(await tasks.list(reader, active, 3), { tasks: [] }, 'a page past the last is empty');
  await assert.rejects(tasks.list(reader, active, 21), (error: TaskError) => error.status === 400 && error.code === 'task_page_invalid');
});

test('one task comes with its brief and labels, and keeps the key of its list row', async () => {
  const { tasks } = reads([{ items: [row('86c0a1')], nextCursor: null }]);
  const read = await tasks.task(reader, active, '86c0a1');
  assert.deepEqual([read.description, read.labels, read.titleOnly, read.status], ['It links to the old page.', [{ name: 'ready' }], undefined, 'open']);
  assert.equal(read.key, (await tasks.list(reader, active, 1)).tasks[0].key);
  assert.equal((await reads([], () => item({ closed: true })).tasks.task(reader, active, '86c0a1')).status, 'closed');
  assert.equal((await reads([], () => item({ url: 'javascript:alert(1)' })).tasks.task(reader, active, '86c0a1')).url, 'https://app.clickup.com/t/86c0a1', 'only a web address is kept');
});

test('a task in another List of the same connection is absent, so one List never opens another', async () => {
  const { tasks } = reads([], () => item({ scope: '999' }));
  await assert.rejects(tasks.task(reader, active, '86c0a1'), (error: TaskError) => error.status === 404 && error.code === 'task_not_found');
  assert.equal(await tasks.scope(reader, active, '86c0a1'), '999');
  assert.equal(await refusing(new PloegOperatorRefusal(404, 'not_found', 'gone', {})).scope(reader, active, '86c0a1'), undefined);
});

test('a refusal says what to change', async () => {
  const listing = (error: Error) => refusing(error).list(reader, active, 1);
  await assert.rejects(listing(new PloegOperatorRefusal(404, 'not_found', 'The tracker has no such Scope.', {})), { code: 'task_not_found', message: 'Ploeg cannot open Sprint 12. In ClickUp, share it with “unfold”, then try again.' });
  await assert.rejects(listing(new PloegOperatorRefusal(502, 'tracker_unavailable', 'x', {})), { code: 'tracker_unavailable', message: 'Ploeg could not read ClickUp just now. Try again in a minute.' });
  await assert.rejects(listing(new PloegOperatorRefusal(403, 'permission_required', 'Reading tracker Scopes and items needs readTrackers.', {})), { code: 'permission_required', message: /readTrackers/ });
});

test('the hand-over guide names the member only when assigning starts something', () => {
  assert.deepEqual(handOverGuide(active), { ready: true, text: 'In ClickUp, assign this task to “unfold”. Ploeg then starts it for Team delivery, within the Team’s spend cap, and opens a pull request for your review.' });
  assert.match(handOverGuide(source({ team: 'delivery', state: 'awaiting_webhook' })).text, /hears nothing from Sprint 12 yet/);
  assert.match(handOverGuide(source({ team: 'delivery', state: 'shadowed' })).text, /configuration routes Sprint 12/);
  for (const held of [source(), source({ team: 'delivery', state: 'removed' })]) assert.deepEqual([handOverGuide(held).ready, /is not bound to a Team/.test(handOverGuide(held).text)], [false, true]);
});

test('Test connection reads through Ploeg and says what a hand-over needs', async () => {
  const { tasks } = reads([{ items: [row('a1')], nextCursor: '2' }]);
  const checked = await testHeldSource(active, () => tasks.list(reader, active, 1));
  assert.deepEqual([checked.ok, checked.account, checked.checks.map(check => [check.id, check.status])], [true, 'unfold', [['tasks', 'ok'], ['handoff', 'ok']]]);
  assert.deepEqual([checked.preview.tasks.map(task => [task.id, task.titleOnly]), checked.preview.more], [[['a1', true]], true]);
  assert.match(checked.checks[1].text, /assign a task to “unfold”/);
  const waiting = source({ team: 'delivery', state: 'awaiting_webhook' });
  assert.equal((await testHeldSource(waiting, async () => ({ tasks: [] }))).checks.every(check => check.status === 'warning'), true);
  const refused = await testHeldSource(active, () => refusing(new PloegError(503, 'ploeg_unavailable', 'Ploeg could not be reached.')).list(reader, active, 1));
  assert.deepEqual([refused.ok, refused.checks], [false, [{ id: 'tasks', status: 'problem', title: 'Open tasks', text: 'Ploeg could not be reached.', code: 'ploeg_unavailable' }]]);
});

test('Unfold never calls the tracker of a connection Ploeg holds, and asks nobody to link an account for it', async t => {
  const calls = t.mock.method(globalThis, 'fetch', async () => new Response('{}'));
  await assert.rejects(listTasks(active), { status: 409, code: 'source_read_by_ploeg' });
  await assert.rejects(getTask(active, '86c0a1'), { status: 409, code: 'source_read_by_ploeg' });
  assert.equal(calls.mock.callCount(), 0);
  assert.equal(sourceLinkProvider(active), undefined);
  const shown = publicTaskSource(active, { url: 'https://ploeg.example', tokenEnv: 'PLOEG_TOKEN' });
  assert.deepEqual([shown.handoff, shown.held], [false, { member: 'unfold', binding: { team: 'delivery', state: 'active' } }], 'Ploeg’s connection id stays on the server');
});

test('only an administrator reaches a List Ploeg holds, because it reads with the organisation’s account', () => {
  const configured = { ...active, id: 'configured', held: undefined };
  const open = new TenantScope({ repositories: [], taskSources: [configured, active] });
  const person = (role: User['role'], memberships?: User['memberships']): User => ({ id: role, name: role, role, ...(memberships ? { memberships } : {}) });
  const seen = (scope: TenantScope, user: User) => [scope.sources(user).map(entry => entry.id), scope.administratorSources(user)];
  assert.deepEqual(seen(open, person('admin')), [['configured', 'sprint'], 0]);
  assert.deepEqual(seen(open, person('operator')), [['configured'], 1]);
  assert.equal(open.source(person('viewer'), 'sprint'), undefined);
  const enforced = new TenantScope({ repositories: [], taskSources: [configured, active], tenancy: { enforce: true } });
  const member = (tenant: string, role: 'admin' | 'developer') => [{ kind: 'tenant' as const, tenant, role }];
  assert.deepEqual(seen(enforced, person('admin', member('default', 'admin'))), [['configured', 'sprint'], 0]);
  assert.deepEqual(seen(enforced, person('admin', member('default', 'developer'))), [['configured'], 1], 'an administrator who is no Admin of the Tenant reads nothing of its organisation account');
  assert.deepEqual(seen(enforced, person('operator', member('elsewhere', 'admin'))), [[], 0], 'another Tenant’s List is not even counted');
});
