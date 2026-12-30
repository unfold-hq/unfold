import './trackers-support.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { application } from './api-support.ts';
import { forgeAndClone, git, plugin } from './orca-support.ts';

type Json = Record<string, any>;
type Sent = { step: string; body: Json; confirmation: string | null };
const me = 'demo-operator', id = '109', own = 'agent/vik-109-quantities';
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const answered = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
const refusal = (code: string, message: string) => answered(409, { error: { code, message } });
const work = { repository: { forge: 'github.com', owner: 'example', repo: 'order-service' }, ref: 'main', branch: own, baseBranch: 'main', branchExists: false, title: 'Reject negative quantities', reference: 'VIK-109', prompt: 'Refuse a quantity below 1.\n\nPush the branch.', heldUntil: '2027-01-06T10:00:00Z' };
const run = { id: '9001', role: 'implementer', round: 1, state: 'running', writes: true, harness: 'own-computer', startedAt: '2026-12-30T08:00:00Z', finishedAt: null, outcome: null };
const taking = (actsFor: string) => ({ id: '1', at: '2026-12-30T08:00:00Z', actor: 'operator:unfold:x', action: 'run.claimed', workItemId: id, team: 'delivery', detail: { role: 'implementer', round: 1, harness: 'own-computer', actsFor } });

/** Unfold with a Work Item whose implementer step is `actsFor`'s own, in front of a real clone and real worktrees. */
async function ownStep(t: test.TestContext, { actsFor = me as string | null } = {}) {
  const code = await forgeAndClone(t), server = await application('demo');
  t.after(() => server.close());
  const detail = { ...structuredClone(ploegDemo.details[id]), demo: false } as Json, sent: Sent[] = [], refusals: Record<string, Response> = {};
  const waits = () => { Object.assign(detail.item, { state: 'needs_human', target: { ...detail.item.target, owner: 'example', repo: 'order-service', baseBranch: 'main' }, latestShift: null, pullRequest: null, waitingForClient: { reason: 'start_from_claude_code', harness: 'own-computer', message: '', actsFor, handedBy: null, runId: run.id, role: run.role, round: 1, writes: true } }); Object.assign(detail, { runs: [], shifts: [], events: [] }); };
  const taken = (by = me) => { Object.assign(detail.item, { state: 'leased', waitingForClient: null, latestShift: { branch: own } }); Object.assign(detail, { runs: [run], events: [taking(by)] }); };
  const steps: Record<string, () => Response> = {
    take: () => { const alreadyTaken = detail.item.state === 'leased'; taken(); return answered(200, { run: { ...run, workItemId: id }, alreadyTaken, work }); },
    'hand-in': () => { Object.assign(detail.item, { state: 'active' }); detail.runs = []; return answered(200, { runId: run.id, outcome: 'pr_opened', summary: null, stuckReason: null, pullRequest: 'https://github.com/example/order-service/pull/12' }); },
    'give-back': () => { Object.assign(detail.item, { state: 'queued', waitingForClient: null }); detail.runs = []; return answered(200, { runId: run.id, toAgent: true }); },
  };
  waits();
  const fetcher: typeof fetch = async (input, init) => {
    const asked = /^\/api\/ploeg\/work-items\/109(?:\/([a-z-]+))?$/.exec(new URL(String(input)).pathname), step = asked?.[1];
    if (!asked) return fetch(input, init);
    if (!step) return answered(200, detail);
    sent.push({ step, body: JSON.parse(String(init?.body)), confirmation: new Headers(init?.headers).get('x-unfold-confirmation') });
    return refusals[step]?.clone() ?? steps[step]!();
  };
  const started = await plugin(t, code.orca, { fetch: fetcher, run: code.run });
  await started.ask('connect', { server: server.url });
  const reportFile = () => resolve(code.tree, git(code.tree, 'rev-parse', '--git-path', 'ploeg-outcome.json'));
  const agentWorks = async ({ push = true } = {}) => {
    git(code.tree, 'commit', '-q', '--allow-empty', '-m', 'fix: refuse negative quantities');
    if (push) git(code.tree, 'push', '-q', '-u', 'origin', own);
    await writeFile(reportFile(), '{"outcome":"completed"}');
  };
  return { ...code, ...started, sent: (step: string) => sent.filter(entry => entry.step === step), refusals, waits, taken, agentWorks, reportFile, notices: () => code.orca.called('notifications.show') };
}

test('a step of the person starts their agent in a workspace, and is handed in when the agent is done', async t => {
  const { ask, sent, made, tree, forge, agentWorks, reportFile, notices } = await ownStep(t);
  const before = await ask('work', { id });
  assert.deepEqual(before.ownStep, { state: 'waiting', mine: true, sentence: 'You chose to do the implementer step yourself, with your own agent and subscription.' });
  assert.deepEqual([before.state, before.actions.map(({ kind }) => kind), before.workspace.state], ['Your turn', ['give-to-agent', 'stop'], 'can-open']);

  const { token, message, firstMessage, confirm } = await ask('take', { id });
  assert.match(message, /^Start claude on agent\/vik-109-quantities, on this computer and your own account.* this step is handed in for you/);
  assert.match(firstMessage, /^Refuse a quantity below 1\.\n\nPush the branch\.\n\n## Hand it in\n\nThis is Work Item 109 in Unfold: http/);
  assert.deepEqual([confirm, made.length, sent('take').length], ['Start claude', 0, 1], 'no agent starts before the person read its task');
  assert.equal((await ask('confirm', { token })).said, `Opened ${own} and started claude.`);
  assert.deepEqual([made[0]!.slice(6, 10), made[0]!.at(-1)], [['--branch', own, '--base-branch', 'origin/main'], firstMessage]);

  await ask('refresh');
  assert.equal(sent('hand-in').length, 0, 'the agent is still at work');
  await agentWorks();
  await ask('refresh');
  assert.deepEqual(sent('hand-in').map(({ body, confirmation }) => [body, confirmation!.split(':')[1]]), [[{ runId: '9001', report: '{"outcome":"completed"}' }, sha(`${message}\n\n${firstMessage}`)]]);
  assert.equal(git(forge, 'rev-parse', own), git(tree, 'rev-parse', 'HEAD'));
  assert.deepEqual(notices().at(-1), { title: 'Reject negative quantities in the cart API', body: 'Handed in Work Item 109. Its pull request: https://github.com/example/order-service/pull/12' });
  assert.equal(existsSync(reportFile()), false);
  await ask('refresh');
  assert.equal(sent('hand-in').length, 1);
});

test('a step that comes back after a review goes on in the same workspace, without the report of the round before', async t => {
  const { ask, sent, orca, made, waits, agentWorks, reportFile } = await ownStep(t);
  await ask('confirm', { token: (await ask('take', { id })).token });
  await agentWorks();
  await ask('refresh');
  waits();
  await writeFile(reportFile(), '{"outcome":"left behind"}');
  const { token, firstMessage } = await ask('take', { id });
  assert.equal((await ask('confirm', { token })).said, `Started claude on ${own}.`);
  assert.equal(made.length, 1);
  assert.deepEqual(orca.called('agent.launch'), [{ workspaceId: 'identity:7', agent: 'claude', prompt: firstMessage }]);
  await ask('refresh');
  assert.equal(sent('hand-in').length, 1, 'the report of the round before is not handed in again');
  await agentWorks();
  await ask('refresh');
  assert.equal(sent('hand-in').length, 2);
});

test('commits that are only on this computer are named instead of left out', async t => {
  const { ask, sent, tree, agentWorks, notices } = await ownStep(t);
  await ask('confirm', { token: (await ask('take', { id })).token });
  await agentWorks();
  git(tree, 'commit', '-q', '--allow-empty', '-m', 'fix: one more');
  await ask('refresh');
  await ask('refresh');
  const unpushed = `The newest commits of ${own} are only on this computer. Push them, then hand it in.`;
  assert.deepEqual(notices().filter(({ body }) => body === unpushed).map(({ title }) => title), ['Not handed in: Reject negative quantities in the cart API'], 'said once');
  await assert.rejects(ask('preview', { id, kind: 'hand-in', text: '', questionId: '' }), new RegExp(unpushed));
  assert.equal(sent('hand-in').length, 0);
  git(tree, 'push', '-q', 'origin', own);
  await ask('refresh');
  assert.equal(sent('hand-in').length, 1);
});

test('a person who does the step without an agent opens its workspace and hands it in themselves', async t => {
  const { ask, sent, made, orca, tree } = await ownStep(t);
  await ask('take', { id });
  const page = await ask('work', { id });
  assert.deepEqual([page.state, page.actions.map(({ kind }) => kind)], ['With you', ['hand-in', 'give-to-agent', 'stop']]);
  assert.match(page.sentence, /When the branch is pushed, hand it in/);
  assert.equal((await ask('open-workspace', { id })).said, `Opened ${own} in its own worktree.`);
  assert.deepEqual(made[0]!.slice(6, 10), ['--branch', own, '--base-branch', 'origin/main']);
  assert.equal((await ask('open-workspace', { id })).said, `Showing ${own}.`);
  assert.equal(made.length, 1);
  assert.deepEqual(orca.called('agent.launch'), []);
  git(tree, 'push', '-q', '-u', 'origin', own);
  await ask('refresh');
  assert.equal(sent('hand-in').length, 0, 'nothing is handed in without a yes');
  const { token, message } = await ask('preview', { id, kind: 'hand-in', text: '', questionId: '' });
  assert.match(message, /^Hand in the implementer step of .*There is no report from your agent/);
  assert.match((await ask('confirm', { token })).said, /^Handed in Work Item 109\. Its pull request: /);
  assert.deepEqual(sent('hand-in').map(({ body }) => body), [{ runId: '9001' }]);
});

test('a step given to the agent is not handed in any more', async t => {
  const { ask, sent, agentWorks } = await ownStep(t);
  await ask('confirm', { token: (await ask('take', { id })).token });
  const { token, message } = await ask('preview', { id, kind: 'give-to-agent', text: '', questionId: '' });
  assert.match(message, /^Give the implementer step of .* to the agent of Team delivery\?/);
  assert.equal((await ask('confirm', { token })).said, 'The agent does this step of Work Item 109 now.');
  assert.deepEqual(sent('give-back').map(({ body }) => body), [{ runId: '9001', toAgent: true }]);
  await agentWorks();
  await ask('refresh');
  assert.equal(sent('hand-in').length, 0);
});

test('a step whose time ran out is let go, and any other refusal is told once and tried again', async t => {
  const { ask, sent, refusals, agentWorks, notices } = await ownStep(t);
  await ask('confirm', { token: (await ask('take', { id })).token });
  await ask('refresh');
  await agentWorks();
  refusals['hand-in'] = refusal('forge_unavailable', 'Ploeg could not open the pull request.');
  await ask('refresh');
  await ask('refresh');
  assert.equal(notices().filter(({ body }) => body === 'Ploeg could not open the pull request.').length, 1);
  assert.equal(sent('hand-in').length, 2);
  refusals['hand-in'] = refusal('not_taken', 'This step is not with you now.');
  await ask('refresh');
  await ask('refresh');
  assert.equal(sent('hand-in').length, 3);
});

test('nothing is taken for a repository Orca does not have, and nobody takes the step of another person', async t => {
  const { ask, sent, orca, taken } = await ownStep(t);
  orca.projects.length = 0;
  await assert.rejects(ask('take', { id }), /Add example\/order-service to Orca as a project to open this work here\. Nothing was taken\./);
  assert.equal(sent('take').length, 0);
  taken('sam');
  const { ownStep: step, actions } = await ask('work', { id });
  assert.deepEqual([step, actions.map(({ kind }) => kind)], [{ state: 'taken', mine: false, sentence: 'sam has the implementer step. It goes on when they hand it in.' }, ['stop']]);
});

test('a step of nobody Ploeg knows can still go to the agent', async t => {
  const { ask } = await ownStep(t, { actsFor: null });
  const { ownStep: step, actions } = await ask('work', { id });
  assert.deepEqual([step!.mine, actions.map(({ kind }) => kind)], [false, ['give-to-agent', 'stop']]);
});
