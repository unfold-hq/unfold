import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assembleCard } from '../src/cards/assemble.ts';
import { parseWorkItemFacts } from '../src/cards/facts.ts';
import { micros } from '../src/cards/go.ts';
import { resolveCardRules, type CardRuleSettings } from '../src/cards/settings.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { deliveryFacts } from './facts-support.ts';

type Json = Record<string, any>;

const now = micros('2026-10-10T12:00:00Z');
const assemble = (facts: Json, settings: CardRuleSettings = {}) => assembleCard(parseWorkItemFacts(facts), resolveCardRules(settings), now);
const pull = (extra: Json): Json => ({ ...deliveryFacts().pullRequests[0], ...extra });
const run = (extra: Json): Json => ({ id: '1', shiftId: '7', role: 'builder', round: 1, writes: true, state: 'finished', startedAt: '2026-10-10T10:00:00Z', finishedAt: '2026-10-10T10:10:00Z', outcome: 'done', links: [], authorizedUsd: 1, usage: { costUsd: 0.5, inputTokens: 100, outputTokens: 10 }, ...extra });
const deploy = (environment: string, firstDeployedAt: string, url: string | null = null) => ({ environment, firstDeployedAt, sha: 'abc', deployedAt: firstDeployedAt, url, source: null });

test('a Work Item with nothing but a merge counts as released at that merge', () => {
  const card = assemble(deliveryFacts());
  assert.deepEqual([card.workItemId, card.team, card.state, card.demo], ['181', 'silver', 'merged', false]);
  assert.deepEqual(card.release, { at: '2026-09-20T12:27:48Z', source: 'merge', environment: 'production' });
  assert.deepEqual(card.steward, { name: 'stewart', source: 'merged_by' });
  assert.deepEqual(card.totals, { costStatus: 'not_reported', usageComplete: true, authorizedUsd: 0, runs: 0, failedRuns: 0, rounds: 0, shifts: 0 }, 'cost and tokens nobody reported are absent, never zero');
  assert.deepEqual([card.roles, card.deployments, card.live], [[], [], null]);
});

test('a release is the first deploy to the release environment, and a repository that deploys waits for it', () => {
  const deployEnvironments = [{ forge: 'forgejo', owner: 'Acme', repo: 'ploeg', environment: 'production', firstDeployedAt: '2026-01-01T00:00:00Z' }];
  assert.equal(assemble(deliveryFacts({ deployEnvironments })).release, null, 'merged, but not in production yet');
  const deployed = deliveryFacts({ deployEnvironments, pullRequests: [pull({ deployments: [deploy('production', '2026-09-21T08:00:00Z', 'https://ci.example/run/9?token=abc'), deploy('test', '2026-09-20T13:00:00Z', 'https://user:pass@ci.example/run/8')] })] });
  const card = assemble(deployed);
  assert.deepEqual(card.release, { at: '2026-09-21T08:00:00Z', source: 'deploy', environment: 'production' });
  assert.deepEqual(card.deployments.map(entry => [entry.environment, entry.url]), [['test', ''], ['production', 'https://ci.example/run/9']], 'oldest first, and a link never carries a key');
  assert.deepEqual(assemble(deployed, { repositories: { 'acme/ploeg': { releaseEnvironment: 'test' } } }).release, { at: '2026-09-20T13:00:00Z', source: 'deploy', environment: 'test' });
});

test('the state follows the pull requests, and a withdrawn Work Item stays withdrawn', () => {
  const states = (pullRequests: Json[], workItem: Json = {}) => { const facts = deliveryFacts({ pullRequests }); return assemble({ ...facts, workItem: { ...facts.workItem, ...workItem } }).state; };
  assert.equal(states([]), 'drafting');
  assert.equal(states([pull({}), pull({ id: '97', number: 11, state: 'open', mergedAt: null })]), 'in_review');
  assert.equal(states([pull({}), pull({ id: '97', number: 11, state: 'closed', mergedAt: null })]), 'closed');
  assert.equal(states([pull({}), pull({ id: '97', number: 11, state: 'closed', mergedAt: null })], { state: 'done' }), 'merged');
  assert.equal(states([pull({})], { state: 'withdrawn' }), 'withdrawn');
});

test('Runs add up per Role, and one Run without a cost makes the total incomplete', () => {
  const card = assemble(deliveryFacts({ runs: [run({}), run({ id: '2', role: 'reviewer', writes: false, usage: null }), run({ id: '3', round: 2, outcome: 'failed' }), run({ id: '4', startedAt: null, finishedAt: null, state: 'pending', usage: null })] }));
  assert.deepEqual(card.roles, [{ role: 'builder', writes: true, runs: 2, costUsd: 1, inputTokens: 200, outputTokens: 20 }, { role: 'reviewer', writes: false, runs: 1 }]);
  assert.deepEqual(card.totals, { costStatus: 'observed', usageComplete: false, authorizedUsd: 3, runs: 3, failedRuns: 1, rounds: 2, shifts: 0, costUsd: 1, inputTokens: 200, outputTokens: 20, runSeconds: 1800 });
});

test('a running Run shows what it used so far, and no cost while the gateway did not say', () => {
  const running = run({ id: '2', state: 'running', startedAt: '2026-10-10T11:58:00Z', finishedAt: null, outcome: null, usage: null });
  const reading = { runId: '2', observedAt: '2026-10-10T11:59:00Z', costUsd: 0.25, inputTokens: 40, outputTokens: 4 };
  assert.deepEqual(assemble(deliveryFacts({ runs: [run({}), running], liveUsage: [reading] })).live, { runningRuns: 1, observedAt: '2026-10-10T11:59:00Z', usageComplete: true, runSeconds: 720, costUsd: 0.75, inputTokens: 140, outputTokens: 14 });
  assert.deepEqual(assemble(deliveryFacts({ runs: [run({}), running] })).live, { runningRuns: 1, observedAt: '2026-10-10T12:00:00Z', usageComplete: false, runSeconds: 720 });
});

test('the first answer counts from the moment a pull request was ready, and only from a person who did not write it', () => {
  const answered = (extra: Json) => assemble(deliveryFacts({ botLogins: ['ci-bot'], pullRequests: [pull({
    openedAt: '2026-09-20T08:00:00Z', author: 'iris', activityCapturedAt: '2026-09-20T13:00:00Z',
    events: [
      { kind: 'ready', actor: 'iris', at: '2026-09-20T08:30:00Z', state: null, headSha: null }, { kind: 'comment', actor: 'ci-bot', at: '2026-09-20T08:40:00Z', state: null, headSha: null },
      { kind: 'comment', actor: 'Iris', at: '2026-09-20T08:50:00Z', state: null, headSha: null }, { kind: 'review', actor: 'sam', at: '2026-09-20T09:30:00Z', state: 'approved', headSha: null },
    ], ...extra,
  })] })).plays[0]!.timeline;
  assert.deepEqual(answered({}), { readyAt: '2026-09-20T08:30:00Z', firstFeedbackAt: '2026-09-20T09:30:00Z', toFirstFeedbackSeconds: 3600, openToMergeSeconds: 16068 });
  assert.deepEqual(answered({ events: [] }), { readyAt: '2026-09-20T08:00:00Z', firstFeedbackAt: null, toFirstFeedbackSeconds: null, openToMergeSeconds: 16068 });
  assert.equal(answered({ events: [], draft: true })?.readyAt, null, 'a draft is not ready');
  assert.equal(answered({ openedAt: null, events: [], activityCapturedAt: null }), null, 'Ploeg knows nothing of this conversation');
});

test('a key in a title or a link never reaches the answer, and a bot is no steward', () => {
  const key = `sk-${'a'.repeat(24)}`;
  const facts = deliveryFacts({ pullRequests: [pull({ mergedBy: 'ploeg-bot', url: 'javascript:alert(1)' })], botLogins: ['ploeg-bot'] });
  const card = assemble({ ...facts, workItem: { ...facts.workItem, title: `Rotate ${key}` } });
  assert.deepEqual([card.title, card.plays[0]!.url, card.steward], ['Rotate [redacted]', '', null]);
});

test('the times of a Work Item are left out when a configuration turns them off', () => {
  assert.ok(assemble(deliveryFacts()).flow);
  assert.equal('flow' in assemble(deliveryFacts(), { flow: false }), false);
});

test('every demo Work Item gets its facts through the same code, says it is a demo and invents no spend', () => {
  const cards = Object.entries(ploegDemo.cards);
  assert.equal(cards.length, 24);
  for (const [id, card] of cards) {
    assert.deepEqual([card.workItemId, card.demo, card.totals.costUsd, card.totals.costStatus], [id, true, undefined, 'not_reported'], id);
    assert.equal(ploegDemo.details[id]!.item.title, card.title, id);
  }
});
