import './trackers-support.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { ActionKind, StartInput } from '../extensions/orca/src/contract.ts';
import { application } from './api-support.ts';
import { fakeOrca, forgeAndClone, git, plugin } from './orca-support.ts';
import { ownPullRequest, ploegWithOwnWork } from './own-work-support.ts';
import { credential } from './ploeg-actions-support.ts';

type Json = Record<string, any>;
const id = '109', own = 'own/reject-negative-quantities', here = 'example/order-service';
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const filled: StartInput = { project: '', repository: '', team: '', agent: '', title: 'Round half cents', brief: '', here: false, mine: true, target: 'order-service', read: false };

/** Asks Unfold for what Ploeg says now, not for the answer of a moment ago. */
const unkept: typeof fetch = (input, init) => {
  const url = new URL(String(input));
  if ((init?.method ?? 'GET') === 'GET' && url.pathname.startsWith('/api/ploeg/')) url.searchParams.set('refresh', '1');
  return fetch(url, init);
};

/** Unfold with a Ploeg that keeps own work, in front of a real clone and real worktrees. */
async function ownWork(t: test.TestContext, { fetch: reading = unkept, ...options }: { older?: boolean; fetch?: typeof fetch } = {}) {
  const code = await forgeAndClone(t), ploeg = await ploegWithOwnWork(t, options);
  const server = await application('live', config => { config.ploeg = ploeg.config; });
  t.after(() => server.close());
  const me = server.app.store.getUserByName('admin')!.id;
  const vault = { value: JSON.stringify({ server: server.url, user: 'admin', demo: false, token: credential(server, me) }) as string | null, async read() { return this.value; }, async write(next: string) { this.value = next; }, async forget() { this.value = null; } };
  for (const detail of Object.values(ploeg.details)) Object.assign(detail.item, { target: { forge: 'github.com', owner: 'example', repo: 'order-service', baseBranch: 'main' } });
  const started = await plugin(t, code.orca, { vault, run: code.run, fetch: reading });
  const say = async (kind: ActionKind, text = '') => {
    const { token, message } = await started.ask('preview', { id, kind, text, questionId: '' });
    return { message, ...await started.ask('confirm', { token }) };
  };
  const group = async (key: string) => (await started.ask('refresh')).board!.groups.find(entry => entry.key === key);
  return { ...code, ...started, ploeg, me, say, group, kinds: async () => (await started.ask('work', { id })).actions.map(action => action.kind) };
}

test('a person takes on work agents stopped on, and its branch opens with Unfold following it', async t => {
  const { ask, ploeg, me, made, tree, orca, group, kinds } = await ownWork(t);
  assert.deepEqual(await kinds(), ['retry', 'do-myself', 'stop']);
  const { token, message, confirm } = await ask('preview', { id, kind: 'do-myself', text: '', questionId: '' });
  assert.match(message, /^Do Work Item 109 "Reject negative quantities in the cart API" yourself\? .*Nothing is spent\. The branch opens here in a worktree of its own\.$/);
  assert.deepEqual([confirm, ploeg.calls.length, made.length], ['I’ll do it', 0, 0]);
  assert.deepEqual(await ask('confirm', { token }), { said: `Work Item 109 is yours. Opened ${own} in its own worktree.`, id });
  assert.deepEqual(ploeg.calls.map(({ path, actor, body }) => [path, actor, body.workItemId]), [['own-work', me, id]]);
  assert.match(String(ploeg.calls[0]!.confirmation), new RegExp(`${sha(message)}$`), 'Ploeg records the text the person saw');
  assert.deepEqual([git(tree, 'branch', '--show-current'), made[0]!.slice(6, 10)], [own, ['--branch', own, '--base-branch', 'origin/main']]);

  const shown = await ask('work', { id });
  assert.deepEqual([shown.state, shown.sentence, shown.next, shown.branch], ['You’re on it', 'You do this yourself. No agent works on it.', 'Push the branch and open a pull request.', own]);
  assert.deepEqual([shown.ownWork, shown.question, shown.workspace.state], [{ mine: true, stage: 'working' }, null, 'open']);
  assert.deepEqual((await group('own'))!.rows.map(({ id: row, chip }) => [row, chip]), [[id, 'You’re on it']]);
  orca.events.get('workspace.changed')!({ context: { workspaceId: 'identity:7', branch: own } });
  assert.equal((await ask('state')).board!.here!.id, id);

  const agent = await ask('agent-preview', { id });
  assert.match(agent.firstMessage, new RegExp(`do it on ${own}, push that branch and open a pull request against main\\. Unfold finds it by its branch\\.$`));
});

test('the board shows what the person just did, also when an older read of Unfold comes in late', async t => {
  let arrive = () => {};
  const late = new Promise<void>(resolve => { arrive = resolve; });
  let reads = 0;
  const slowFirstRead: typeof fetch = async (input, init) => {
    const first = String(input).includes('/api/ploeg/now') && reads++ === 0;
    const answer = await unkept(input, init);
    if (first) await late;
    return answer;
  };
  const { say, group } = await ownWork(t, { fetch: slowFirstRead });
  await say('do-myself');
  const own = group('own');
  arrive();
  assert.deepEqual((await own)?.rows.map(row => row.id), [id]);
});

test('the person names their pull request, has it read, and hands it over or ends it', async t => {
  const { ask, ploeg, me, say, group, kinds } = await ownWork(t);
  ploeg.keep(id, me);
  assert.deepEqual(await kinds(), ['own-pull-request', 'own-hand-over', 'own-finish', 'stop']);
  await assert.rejects(say('own-review'), /no open pull request/);
  await assert.rejects(say('own-pull-request', 'the last one'), /Give the number/);
  assert.equal((await say('own-pull-request', '#57')).said, 'Unfold follows pull request #57 for Work Item 109 now.');
  const opened = await ask('work', { id });
  assert.deepEqual([opened.state, opened.sentence, opened.pullRequest, opened.reviewable], ['Your pull request is open', 'Merging your pull request finishes this work.', { url: ownPullRequest.url, label: 'Pull request #57' }, false]);
  assert.deepEqual(opened.actions.map(({ kind }) => kind), ['own-review', 'own-pull-request', 'own-hand-over', 'stop']);

  assert.match((await say('own-review')).message, /spends from the Team's budget/);
  assert.deepEqual([(await ask('work', { id })).state, await kinds()], ['Ploeg reads your pull request', ['stop']]);
  ploeg.details[id]!.item.state = 'needs_human';
  assert.deepEqual((await group('needs'))!.rows.filter(row => row.id === id).map(({ chip }) => chip), ['Your turn']);
  const [again] = (await ask('work', { id })).actions;
  assert.deepEqual([again!.kind, again!.label, again!.primary], ['own-review', 'Have it read again', true]);

  assert.equal((await say('own-hand-over')).said, 'Handed Work Item 109 to the agents of Team delivery.');
  assert.equal((await ask('work', { id })).ownWork, null);
  ploeg.details[id]!.item.state = 'needs_human';
  ploeg.keep(id, me);
  await say('own-finish');
  assert.deepEqual(ploeg.calls.map(({ path }) => path.split('/').at(-1)), ['pull-request', 'review', 'hand-over', 'finish']);
});

test('work somebody else does asks nothing, until their pull request is open', async t => {
  const { ask, ploeg, group, kinds } = await ownWork(t);
  ploeg.keep(id, 'ada');
  assert.deepEqual(await kinds(), ['stop']);
  const theirs = await ask('work', { id });
  assert.deepEqual([theirs.state, theirs.next, theirs.ownWork], ['ada is on it', 'Nothing is needed from you.', { mine: false, stage: 'working' }]);
  assert.equal(await group('own'), undefined);
  ploeg.keep(id, 'ada', { pullRequest: ownPullRequest });
  ploeg.details[id]!.item.state = 'awaiting_review';
  assert.deepEqual((await group('review'))!.rows.filter(row => row.id === id).map(({ chip }) => chip), ['Pull request by ada']);
  const opened = await ask('work', { id });
  assert.deepEqual([opened.reviewable, opened.sentence], [true, 'ada made this change; no agent did.']);
});

test('a person starts work of their own, in a repository agents need not be ready for', async t => {
  const { ask, ploeg, orca } = await ownWork(t);
  const { own: offered } = await ask('start-form');
  assert.deepEqual([offered!.teams, offered!.team, offered!.targets.find(({ key }) => key === 'order-service')], [['delivery', 'research'], 'delivery', { key: 'order-service', repository: here, label: `${here} at main` }]);
  await assert.rejects(ask('start-preview', { ...filled, title: ' ' }), /Give the work a title/);
  await assert.rejects(ask('start-preview', { ...filled, target: 'elsewhere' }), /Choose the repository/);
  await assert.rejects(ask('start-preview', { ...filled, team: 'elsewhere' }), /Choose one of your Teams/);
  const { token, message } = await ask('start-preview', { ...filled, read: true });
  assert.match(message, /^Do "Round half cents" in example\/order-service at main yourself\?.*an agent reads it, which spends from the Team's budget/);
  assert.equal(ploeg.calls.length, 0);
  assert.equal((await ask('confirm', { token })).id, '900');
  const { asked } = await ask('state');
  assert.deepEqual([asked!.view, asked!.id, asked!.started], ['work', '900', true]);
  const { requestId, ...body } = ploeg.calls[0]!.body as Json;
  assert.deepEqual(body, { title: 'Round half cents', team: 'delivery', target: 'order-service', reviewWhenOpened: true });
  assert.match(requestId, /round-half-cents/);
  assert.equal(orca.workspaces.at(-1)!.branch, `refs/heads/${own}`);
});

test('work stays the person\'s when Orca cannot open its branch', async t => {
  const { say, orca, ploeg } = await ownWork(t);
  orca.projects.length = 0;
  assert.equal((await say('do-myself')).said, `Work Item 109 is yours. It is not open here yet. Add ${here} to this app as a project to open this work here.`);
  assert.equal(ploeg.calls.length, 1);
});

test('a refusal of Ploeg is said in plain words and changes nothing', async t => {
  const { say, ploeg, made } = await ownWork(t);
  ploeg.refusals.start = { status: 409, code: 'agents_work_on_it' };
  await assert.rejects(say('do-myself'), /Agents work on this Work Item or are about to/);
  assert.equal(made.length, 0);
});

test('a demo and a Ploeg that cannot keep own work offer none', async t => {
  const { kinds, ploeg } = await ownWork(t);
  delete ploeg.details[id]!.item.ownWork;
  assert.deepEqual(await kinds(), ['retry', 'stop']);
  const server = await application('demo');
  t.after(() => server.close());
  const { ask } = await plugin(t, fakeOrca());
  await ask('connect', { server: server.url });
  assert.ok(!(await ask('work', { id })).actions.some(({ kind }) => kind === 'do-myself'));
  assert.equal((await ask('start-form')).own, null);
  await assert.rejects(ask('start-preview', filled), /own|yourself/);
});
