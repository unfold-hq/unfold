import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import type { User } from '../src/types.ts';
import { FirstTask, pullRequestOpenedAt, type HandOverList } from '../src/first-task.ts';
import { PloegClient, PloegError, type PloegCheckpoint, type PloegDetail, type PloegItem, type PloegRefusal } from '../src/ploeg.ts';
import { configuration } from './api-support.ts';

const admin: User = { id: 'admin-1', name: 'Ada Admin', role: 'admin' };
const startedAt = '2026-11-18T10:00:00.000Z';
const after = (minutes: number) => new Date(Date.parse(startedAt) + minutes * 60_000).toISOString();
const sprint: HandOverList = { list: 'Sprint 12', tracker: 'ClickUp', member: 'unfold', team: 'delivery', repository: 'acme/shop', active: true };

type Task = { id: string; state?: PloegItem['state']; opened?: number };
const itemOf = ({ id, state = 'queued', opened }: Task) => ({ id, state, ...(opened === undefined ? {} : { pullRequest: { url: `https://github.com/acme/shop/pull/${id}` } }) }) as PloegItem;
const checkpoint = (minutes: number, prUrl: string) => ({ prUrl, createdAt: after(minutes) }) as PloegCheckpoint;

function stage(options: { tasks?: Task[] | null; refusals?: Partial<PloegRefusal>[]; lists?: HandOverList[]; started?: boolean; firstTaskItem?: string; hidden?: string[] } = {}) {
  const recorded: unknown[][] = [];
  const asked: { since: string | undefined; details: string[] } = { since: undefined, details: [] };
  const tasks = options.tasks === undefined ? [] : options.tasks;
  const firstTask = new FirstTask({
    ploeg: {
      trackerTasks: async (_user, since) => { asked.since = since; if (!tasks) throw new PloegError(503, 'ploeg_unavailable', 'no'); return tasks.map(itemOf); },
      refusals: async () => (options.refusals ?? []) as PloegRefusal[],
      detail: async (_user, id) => {
        asked.details.push(id);
        const task = tasks?.find(entry => entry.id === id);
        if (!task || options.hidden?.includes(id)) throw new PloegError(404, 'ploeg_not_found', 'no');
        return { item: itemOf(task), checkpoints: task.opened === undefined ? [] : [checkpoint(task.opened + 5, `https://github.com/acme/shop/pull/${id}`), checkpoint(task.opened, `https://github.com/acme/shop/pull/${id}`), checkpoint(0, '')] } as unknown as PloegDetail;
      },
    },
    onboarding: { clocks: () => ({ ...(options.started === false ? {} : { startedAt }), ...(options.firstTaskItem ? { firstTaskItem: options.firstTaskItem } : {}) }), pullRequestOpened: (_user, kind, opened) => { recorded.push([kind, opened]); } },
    lists: () => options.lists ?? [],
  });
  return { recorded, asked, lines: (manage = true) => firstTask.lines(admin, { manage, fresh: true }) };
}

test('before a task arrives, the line names each active List, the member to assign and what Ploeg does with it', async () => {
  const { task, pullRequest } = await stage({ lists: [sprint, { ...sprint, list: 'Bugs', repository: 'acme/docs' }, { ...sprint, list: 'Later', active: false }] }).lines();
  assert.equal(task.text, 'In ClickUp, assign a small task in Sprint 12 or Bugs to unfold. Team delivery then works on it in acme/shop or the repository of its List, within its spend cap, and opens a pull request.');
  assert.deepEqual([task.status, task.action, pullRequest.status], ['pending', { label: 'Check again', kind: 'refresh' }, 'pending']);
});

test('a task Ploeg refused since onboarding started is shown with Ploeg’s reason, an older one is not', async () => {
  const refusal = { title: 'Fix the footer', code: 'label_not_allowed' as const, reason: 'repo/api is not allowed here', refusedAt: after(3) };
  const { task } = await stage({ lists: [sprint], refusals: [refusal, { ...refusal, title: 'Older', refusedAt: after(1) }] }).lines();
  assert.deepEqual([task.status, task.reason, task.text], ['problem', 'label_not_allowed', 'Ploeg refused “Fix the footer”: repo/api is not allowed here']);
  assert.equal((await stage({ lists: [sprint], refusals: [{ ...refusal, refusedAt: after(-60) }] }).lines()).task.status, 'pending');
});

test('the task pull request that opened first stops the clock, whichever task came first', async () => {
  const run = stage({ tasks: [{ id: '50' }, { id: '51', state: 'awaiting_review', opened: 14 }, { id: '52', state: 'done', opened: 9 }] });
  const { task, pullRequest } = await run.lines();
  assert.deepEqual(run.recorded, [['task', { at: after(9), workItemId: '52' }]]);
  assert.deepEqual([task.action?.href, pullRequest.action?.href], ['#work/52', 'https://github.com/acme/shop/pull/52']);
});

test('someone who does not manage the Tenant sees the pull request and stops no clock', async () => {
  const run = stage({ tasks: [{ id: '51', opened: 14 }] });
  assert.equal((await run.lines(false)).pullRequest.status, 'ok');
  assert.deepEqual(run.recorded, []);
});

test('work that needs a person, ended or still runs says so on the pull request line', async () => {
  const read = async (tasks: Task[]) => { const { pullRequest } = await stage({ tasks }).lines(); return [pullRequest.status, pullRequest.reason, pullRequest.action?.href]; };
  assert.deepEqual(await read([{ id: '50', state: 'needs_human' }]), ['problem', 'needs_human', '#work/50']);
  assert.deepEqual(await read([{ id: '50', state: 'needs_human' }, { id: '51', state: 'leased' }]), ['pending', undefined, '#work/51']);
  assert.deepEqual(await read([{ id: '50', state: 'withdrawn' }]), ['pending', undefined, '#work/50']);
});

test('once recorded, the stages read that one Work Item, and hide it from someone who may not see its Team', async () => {
  const run = stage({ tasks: [{ id: '51', opened: 14 }, { id: '60', opened: 20 }], firstTaskItem: '51' });
  assert.equal((await run.lines()).pullRequest.action?.href, 'https://github.com/acme/shop/pull/51');
  assert.deepEqual([run.asked.details, run.recorded], [['51'], []]);
  const { task, pullRequest } = await stage({ tasks: [{ id: '51', opened: 14 }], firstTaskItem: '51', hidden: ['51'] }).lines();
  assert.deepEqual([task.status, pullRequest.status], ['ok', 'ok']);
  assert(!JSON.stringify([task, pullRequest]).includes('51'));
});

test('an installation that never started onboarding shows its tasks and reads no refusals or times', async () => {
  const run = stage({ tasks: [{ id: '51', opened: 14 }], started: false });
  assert.equal((await run.lines()).pullRequest.status, 'ok');
  assert.deepEqual([run.asked.since, run.asked.details], [undefined, []]);
  assert.equal((await stage({ started: false, refusals: [{ refusedAt: after(1), code: 'label_missing' }] }).lines()).task.status, 'pending');
});

test('when Ploeg’s Work Items cannot be read, neither stage claims anything', async () => {
  const { task, pullRequest } = await stage({ tasks: null }).lines();
  assert.deepEqual([task.status, pullRequest.status], ['unknown', 'unknown']);
});

test('a pull request without a checkpoint has no opening time', () => {
  assert.equal(pullRequestOpenedAt({ checkpoints: [checkpoint(1, '')] }), undefined);
});

async function workItems(t: TestContext, held: { id: number; provider: string; createdAt: string }[]) {
  const reads: string[] = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://ploeg.invalid');
    const send = (body: object) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ schemaVersion: '1.0', ...body }));
    if (url.pathname.endsWith('/teams')) return send({ teams: [{ id: 'delivery', paused: false, queueDepth: 0, roles: [], assignees: [], pinnedScopes: [] }] });
    reads.push(url.search);
    const limit = 2;
    const before = Number(url.searchParams.get('before') ?? Number.POSITIVE_INFINITY);
    const newest = held.filter(entry => entry.id < before).sort((a, b) => b.id - a.id);
    const shown = newest.slice(0, limit);
    return send({ items: shown.map(entry => ({ id: String(entry.id), provider: entry.provider, externalId: `x-${entry.id}`, revision: '', team: 'delivery', state: 'queued', kind: 'change', title: 'Task', description: '', url: '', priority: 0, attempts: 0, infraFailures: 0, nextEligibleAt: null, createdAt: entry.createdAt, updatedAt: entry.createdAt, target: null, latestShift: null, lease: null, pullRequest: null })), nextCursor: newest.length > limit ? String(shown.at(-1)!.id) : null });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const env = `UNFOLD_FIRST_TASK_${randomBytes(6).toString('hex').toUpperCase()}`;
  process.env[env] = randomBytes(24).toString('hex');
  t.after(() => { server.close(); server.closeAllConnections(); delete process.env[env]; });
  const address = server.address();
  assert(address && typeof address !== 'string');
  return { reads, ploeg: new PloegClient({ ...configuration('/nonexistent', 'live'), ploeg: { url: `http://127.0.0.1:${address.port}`, tokenEnv: env } }) };
}

test('tracker tasks since onboarding started are read oldest first, without Ploeg’s own or admitted work, and no further back', async t => {
  const { ploeg, reads } = await workItems(t, [
    { id: 1, provider: 'clickup', createdAt: after(-90) }, { id: 2, provider: 'clickup', createdAt: after(-60) }, { id: 3, provider: 'clickup', createdAt: after(-30) },
    { id: 4, provider: 'clickup', createdAt: after(1) }, { id: 5, provider: 'manual', createdAt: after(2) }, { id: 6, provider: 'ploeg', createdAt: after(3) }, { id: 7, provider: 'clickup', createdAt: after(4) },
  ]);
  assert.deepEqual((await ploeg.trackerTasks(admin, startedAt)).map(entry => entry.id), ['4', '7']);
  assert.equal(reads.length, 3, 'the page that reaches work from before onboarding is the last one read');
  assert.deepEqual((await ploeg.trackerTasks(admin, undefined)).map(entry => entry.id), ['7'], 'without a start it reads only the newest page');
});
