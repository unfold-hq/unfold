import './trackers-support.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { detailMarkup } from '../public/screens/work/detail.js';
import { agentPicker } from '../public/core/agent-picker.js';
import { runningRunsOf } from '../public/core/collisions.js';
import { linkedWorkMarkup } from '../public/core/linked-handoff.js';
import { ownComputerMarkup } from '../public/core/own-computer.js';
import { listReason, waitsForClaudeCode } from '../public/core/reasons.js';
import { startSteps } from '../public/core/start-steps.js';
import { chosenWorkers, startBody } from '../public/core/start-work.js';
import { takeControlOffer } from '../public/core/take-over.js';

const words = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const wait = { reason: 'start_from_claude_code', harness: 'own-computer', message: 'op does the builder step on their own computer.', actsFor: 'op', handedBy: null, runId: '9001', role: 'builder', round: 1, writes: true };
const work = { branch: 'agent/vik-109', ref: 'main', branchExists: false, prompt: 'Fix the <rounding>.' };
const run = { id: '9001', role: 'builder', round: 1, state: 'running', writes: true, harness: 'own-computer', startedAt: '2026-12-30T08:00:00Z' };

function waiting(fields = {}) {
  const detail = { ...structuredClone(ploegDemo.details['109']), demo: false, fetchedAt: '2026-12-30T08:00:00Z' };
  Object.assign(detail.item, { state: 'needs_human', waitingForClient: { ...wait, ...fields } });
  return detail;
}
function taken(by = 'op') {
  const detail = waiting();
  Object.assign(detail.item, { state: 'leased', waitingForClient: null });
  detail.runs = [{ ...detail.runs[0], ...run, outcome: null, finishedAt: null }];
  detail.events = [{ id: '1', at: '2026-12-30T08:00:00Z', actor: 'operator:unfold:x', action: 'run.claimed', workItemId: '109', team: 'delivery', detail: { role: 'builder', round: 1, harness: 'own-computer', actsFor: by } }];
  return detail;
}
const op = { userId: 'op', userRole: 'operator' };

test('the page gives the person their step, then the branch and the task, and hands it in', () => {
  const offered = ownComputerMarkup(waiting(), op);
  assert.match(offered, /data-action="work-own-take"[\s\S]*data-action="work-own-give"[\s\S]*\/unfold:work 109/);
  assert.doesNotMatch(offered, /work-own-hand-in/);
  const mine = ownComputerMarkup(taken(), { ...op, own: { task: { run, work } } });
  assert.match(mine, /agent\/vik-109[\s\S]*Start it from main\.[\s\S]*Fix the &lt;rounding&gt;\./);
  assert.match(mine, /data-action="work-own-hand-in"[^>]*data-run="9001"/);
  assert.match(ownComputerMarkup(taken(), op), /Show the task/, 'after a reload the task is one click away');
  assert.match(ownComputerMarkup(taken(), { ...op, own: { error: 'The branch holds no new commit.' } }), /role="alert">The branch holds no new commit\./);
  assert.equal(ownComputerMarkup({ item: { id: '1', state: 'leased' }, runs: [{ ...run, harness: 'acp' }] }, op), '');
});

test('others read who has the step and get no button for it', () => {
  for (const viewer of [{ userId: 'sam', userRole: 'operator' }, { userId: 'op', userRole: 'viewer' }]) {
    assert.doesNotMatch(ownComputerMarkup(waiting(), viewer), /data-action/);
    assert.doesNotMatch(ownComputerMarkup(taken('op'), viewer), /data-action/);
  }
  assert.match(words(ownComputerMarkup(taken('op'), { userId: 'sam', userRole: 'operator' })), /op has the builder step/);
  assert.match(ownComputerMarkup(waiting({ actsFor: null, message: 'Nobody knows whose this is.' }), op), /work-own-give/, 'a step without a known person can go to the agent');
});

test('both pages of the Work Item put the turn first and hide what is for other Runs', () => {
  for (const flags of [{}, { 'work.clear-page': true }]) {
    const model = { ...op, flags, now: Date.parse('2026-12-30T08:05:00Z'), canCancel: true, canAddContext: true, canWrite: true, listHref: '#work', claudeRoutines: null };
    const before = detailMarkup(waiting(), model);
    assert.match(before, /Your turn, on your own computer/);
    assert.match(before, /work-own-take/);
    assert.doesNotMatch(before, /\/unfold:start|Continue in my Claude Code/);
    const during = detailMarkup(taken(), model);
    assert.match(during, /work-own-hand-in/);
    assert.doesNotMatch(during, /data-action="work-take-control"|data-action="work-correct-open"/, 'Ploeg can stop nothing on a person’s computer');
  }
});

test('the reason, the collision warning and the Claude Code card know it is no Run of Ploeg’s own', () => {
  const { item } = waiting();
  assert.equal(listReason(item).code, 'do_on_own_computer');
  assert.equal(waitsForClaudeCode(item), false);
  assert.equal(linkedWorkMarkup(waiting(), op).includes('unfold:start'), false);
  assert.deepEqual(runningRunsOf(taken()), []);
  assert.equal(takeControlOffer(taken(), { id: 'op', role: 'operator' }), null);
});

const step = (role, writes) => ({ role, name: role, team: 'delivery', round: 1, maxBudgetUsd: 3, writes, harness: 'openhands', model: 'glm-5.3-flash', harnesses: [{ key: 'openhands', name: 'OpenHands' }, ...writes ? [{ key: 'own-computer', name: 'Own computer' }] : []], models: ['glm-5.3-flash'], skills: [], tools: null });
const own = { key: 'own-computer', name: 'Own computer', keeps: [] };
const team = { id: 'delivery', roles: ['builder', 'reviewer'], steps: [step('builder', true), step('reviewer', false)], agents: { own: ['OpenCode'], choices: [own], most: 1 } };

test('where the agent is chosen, a person can choose themselves', () => {
  const picker = agentPicker({ id: 'agent', agents: team.agents, chosen: ['own-computer'], hint: '' });
  assert.match(picker, /<option value="own-computer" selected>You, on your own computer<\/option>/);
  assert.match(picker, /you do it with your own agent and subscription/);
  const several = agentPicker({ id: 'agent', agents: { ...team.agents, most: 3 }, chosen: ['', 'own-computer'], hint: '' });
  assert.match(several, /One version waits for you/);
});

test('only a step that changes code can be the person’s, and choosing it leaves the saved agent of that step out', () => {
  const agents = [{ id: 'house', name: 'House builder', harness: 'openhands', model: 'glm-5.3-flash', version: 1, targets: [''], skills: [], tools: null, maxBudgetUsd: 2, maxMinutes: 60 }];
  const rows = startSteps({ team, agents, chosen: [], target: '', builders: ['own-computer'], offersOwn: true });
  assert.equal((rows.match(/value="own-computer"/g) ?? []).length, 1);
  assert.match(rows, /<option value="own-computer" selected>/);
  assert.match(rows, /Default: OpenHands/, 'the Team’s own agent stays one choice away');
  assert.doesNotMatch(startSteps({ team, agents, chosen: [], target: '', builders: [''] }), /own-computer/, 'a Team without it offers nothing');
  const options = { teams: [team], agents, standing: { delivery: [{ role: 'builder', agent: 'house' }] } }, where = { team: 'delivery', target: '' };
  const chosen = chosenWorkers(options, { agents: ['own-computer'], steps: { builder: 'house' } }, where, null);
  assert.deepEqual([chosen.builders, chosen.steps], [['own-computer'], []]);
  assert.equal(startBody({ title: 'Fix', brief: '' }, where, null, chosen.builders, chosen.steps, chosen.overrules).agent, 'own-computer');
});
