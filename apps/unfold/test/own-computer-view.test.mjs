import './trackers-support.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { detailMarkup } from '../public/screens/work/detail.js';
import { ownComputerLine, ownComputerStanding } from '../public/screens/work/person.js';
import { runningRunsOf } from '../public/core/collisions.js';
import { claudeCodePart } from '../public/screens/work/claude-code.js';
import { runsOnComputerOf } from '../public/core/own-computer-rules.js';
import { listReason, waitsForClaudeCode } from '../public/core/reasons.js';
import { chosenWorkers, startBody } from '../public/core/start-work.js';
import { startWorkMarkup } from '../public/screens/start-work/sheet.js';
import { takeControlOffer } from '../public/core/take-over.js';

const words = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const wait = { reason: 'start_from_claude_code', harness: 'openhands', runsOn: 'own-computer', message: 'The builder step runs on the computer of op.', actsFor: 'op', handedBy: null, runId: '9001', role: 'builder', round: 1, writes: true };
const run = { id: '9001', role: 'builder', round: 1, state: 'running', writes: true, harness: 'openhands', startedAt: '2026-12-30T08:00:00Z' };
const entry = (id, minute, action, detail) => ({ id, at: `2026-12-30T08:0${minute}:00Z`, actor: 'operator:unfold:x', action, workItemId: '109', team: 'delivery', detail });
const startedBy = by => entry('1', 0, 'run.started_on_own_computer', { run: '9001', role: 'builder', round: 1, actsFor: by });
const movedAway = entry('2', 1, 'run.moved_to_cluster', { run: '9001', role: 'builder', round: 1 });

function waiting(fields = {}) {
  const detail = { ...structuredClone(ploegDemo.details['109']), demo: false, fetchedAt: '2026-12-30T08:00:00Z' };
  Object.assign(detail.item, { state: 'needs_human', waitingForClient: { ...wait, ...fields } });
  return detail;
}
function working(events = [startedBy('op')]) {
  const detail = waiting();
  Object.assign(detail.item, { state: 'leased', waitingForClient: null });
  detail.runs = [{ ...detail.runs[0], ...run, outcome: null, finishedAt: null }];
  detail.events = events;
  return detail;
}
const op = { userId: 'op', userRole: 'operator' };
const said = (detail, viewer) => Object.values(ownComputerStanding(detail, viewer) ?? {}).join(' ');

test('the page tells the person how to start the step on their computer, and keeps the cluster one click away', () => {
  const offered = said(waiting(), op);
  assert.match(words(offered), /The builder step runs on your computer\. Press “Run it here” in the Unfold panel of Orca, or type this.* \/unfold:work 109/);
  assert.match(offered, /data-action="work-own-to-cluster"[^>]*data-id="109"/);
  assert.match(words(offered), /reaches what it reaches on the cluster, and nothing of yours/);
  assert.match(said(waiting(), { ...op, own: { busy: true } }), /work-own-to-cluster"[^>]*disabled/);
  assert.match(said(waiting(), { ...op, own: { error: 'Ploeg <said> no.' } }), /role="alert">Ploeg &lt;said&gt; no\./);
  assert.equal(ownComputerStanding({ item: { id: '1', state: 'leased' }, runs: [run] }, op), null, 'a Run on the cluster has none of this');
});

test('others read whose computer it waits for and get no button, unless nobody knows whose it is', () => {
  for (const viewer of [{ userId: 'sam', userRole: 'operator' }, { userId: 'op', userRole: 'viewer' }]) {
    assert.match(words(said(waiting(), viewer)), /The builder step runs on the computer of op\./);
    assert.doesNotMatch(said(waiting(), viewer), /data-action/);
  }
  const unknown = waiting({ actsFor: null, message: 'Ploeg does not know whose this is.' });
  assert.match(said(unknown, op), /work-own-to-cluster/);
  assert.doesNotMatch(said(unknown, { userId: 'op', userRole: 'viewer' }), /data-action/);
});

test('while the agent works, the page says on whose computer, from what Ploeg wrote down last', () => {
  assert.match(words(ownComputerLine(working(), 'op')), /The agent works on your computer, in closed containers\. Keep it awake and online\./);
  assert.match(words(ownComputerLine(working(), 'sam')), /The agent works on the computer of op, in closed containers\./);
  assert.equal(runsOnComputerOf(working([movedAway, startedBy('op')])), '', 'given to the cluster afterwards');
  assert.equal(runsOnComputerOf(working([entry('1', 0, 'run.started_on_own_computer', { run: '8000', actsFor: 'op' })])), '', 'an earlier Run says nothing about this one');
  const over = working();
  over.runs[0].state = 'finished';
  assert.equal(runsOnComputerOf(over), '');
});

test('the page of the Work Item puts the turn first and hides what is for a step from Claude Code', () => {
  const model = { ...op, now: Date.parse('2026-12-30T08:05:00Z'), canCancel: true, canAddContext: true, canWrite: true, listHref: '#work', claudeRoutines: null };
  const before = detailMarkup(waiting(), model);
  assert.match(before, /work-own-to-cluster/);
  assert.match(before, /\/unfold:work 109/);
  assert.doesNotMatch(before, /\/unfold:start|Continue in my Claude Code/);
  assert.match(words(detailMarkup(working(), model)), /The agent works on your computer, in closed containers/);
});

test('a Run on a person’s computer is a Run of Ploeg: it counts for collisions and can be taken over', () => {
  const { item } = waiting();
  assert.equal(listReason(item).code, 'run_on_own_computer');
  assert.equal(waitsForClaudeCode(item), false);
  assert.equal(claudeCodePart(waiting(), op).includes('unfold:start'), false);
  const onCluster = working([]), onComputer = working();
  assert.deepEqual(runningRunsOf(onComputer), runningRunsOf(onCluster));
  assert.equal(runningRunsOf(onComputer).length, 1);
  assert.deepEqual(takeControlOffer(onComputer, { id: 'op', role: 'operator' }), takeControlOffer(onCluster, { id: 'op', role: 'operator' }));
});

const step = (role, writes, ownComputer) => ({ role, name: role, team: 'delivery', round: 1, maxBudgetUsd: 3, writes, harness: 'openhands', model: 'glm-5.3-flash', harnesses: [{ key: 'openhands', name: 'OpenHands', ...(ownComputer ? { ownComputer: true } : {}) }, { key: 'claude-code', name: 'Claude Code' }], models: ['glm-5.3-flash'], skills: [], tools: null });
const team = { id: 'delivery', roles: ['builder', 'reviewer'], steps: [step('builder', true, true), step('reviewer', false, true)], agents: { own: ['OpenHands'], choices: [{ key: 'claude-code', name: 'Claude Code', keeps: [] }], most: 2 } };
const options = (offered = team) => ({ demo: false, message: '', teams: [offered], targets: [{ key: 'order-service', repository: 'example/order-service', baseBranch: 'main' }], projects: [], agents: [{ id: 'fast', name: 'Fast builder', harness: 'claude-code', model: 'glm-5.3-flash', version: 1, targets: ['order-service'], skills: [], tools: null, maxBudgetUsd: 2, maxMinutes: 60 }], standing: {}, trying: {} });
const draft = { brief: 'Fix the rounding.', title: 'Fix', titled: true, project: null, team: 'delivery', target: 'order-service', agents: null, steps: {}, runsOn: 'own-computer', files: [], request: null, started: null, prepared: null };
const where = { team: 'delivery', target: 'order-service' };
const chosen = (fields = {}, offered = team) => chosenWorkers(options(offered), { ...draft, ...fields }, where, null);

test('the person’s own computer is offered for the one step that changes code, and only with a harness that may run there', () => {
  assert.deepEqual([chosen().computerStep?.role, chosen().runsOn], ['builder', 'own-computer']);
  assert.equal(chosen({ runsOn: '' }).runsOn, '', 'the cluster unless the person chose otherwise');
  assert.equal(chosen({ agents: ['claude-code'] }).runsOn, '', 'this harness does not run there');
  assert.equal(chosen({ steps: { builder: 'fast' } }).runsOn, '', 'nor the agent somebody put on the step');
  assert.equal(chosen({ agents: ['', 'claude-code'] }).runsOn, '', 'one computer builds one version');
  assert.equal(chosen({}, { ...team, steps: [step('builder', true, false), step('reviewer', false, true)] }).computerStep, null, 'a step that only reads is never the one');
});

test('the start says where the step runs, and only when the person ticked it', () => {
  const { builders, steps, overrules, runsOn } = chosen();
  assert.equal(startBody(draft, where, null, builders, steps, overrules, runsOn).runsOn, 'own-computer');
  assert.equal('runsOn' in startBody(draft, where, null, builders, steps, overrules, ''), false);
  const form = startWorkMarkup({ options: options(), draft, userId: 'op' });
  assert.match(form, /id="start-work-computer"[^>]* checked/);
  assert.match(words(form), /Run builder on my own computer .*It can do nothing there that it cannot do on the cluster/);
});
