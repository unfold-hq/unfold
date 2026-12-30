import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stepWidths, workSteps } from '../public/core/work-steps.js';
import { doingMarkup, stepsMarkup, totalTime } from '../public/core/work-steps-view.js';

const zero = Date.parse('2026-12-24T21:00:00Z');
const at = seconds => new Date(zero + seconds * 1000).toISOString();
const run = (id, role, from, to, extra = {}) => ({ id: String(id), shiftId: '1', role, round: id, writes: role !== 'reviewer', state: to === null ? 'running' : 'finished', startedAt: from === null ? null : at(from), finishedAt: to === null ? null : at(to), outcome: to === null ? null : role === 'builder' ? 'pr_opened' : 'no_change_needed', verdict: '', failureReason: null, costStatus: 'unknown', usage: null, ...extra });
const shift = (extra = {}) => ({ id: '1', openedAt: at(0), closedAt: null, round: 1, ...extra });
const detail = (state, runs, { shifts = [shift()], events = [{ action: 'work_item.queued', at: at(0) }], updatedAt = at(0) } = {}) => ({ item: { id: '7', state, createdAt: at(-60), updatedAt }, shifts, runs, events, checkpoints: [] });
const brief = ({ steps }) => steps.map(step => `${step.label}:${step.status}${step.seconds === null ? '' : `:${step.seconds}`}`);
const now = seconds => zero + seconds * 1000;

test('a finished attempt shows the wait, every agent with its own time, your review and the merge ahead', () => {
  const work = workSteps(detail('awaiting_review', [run(3, 'reviewer', 55, 72, { verdict: 'approve' }), run(2, 'builder', 18, 54), run(1, 'tests', 1, 17)], { shifts: [shift({ closedAt: at(72) })], events: [{ action: 'work_item.queued', at: at(0) }, { action: 'work_item.awaiting_review', at: at(72) }] }), null, now(192));
  assert.deepEqual(brief(work), ['Waiting:done:1', 'Tests:done:16', 'Builder:done:36', 'Reviewer:done:17', 'Your review:current:120', 'Merged:ahead']);
  assert.equal(work.steps[3].note, 'Agent approved');
  assert.equal(work.agents.seconds, 72, 'the total ends at the last agent, not at the person');
  assert.deepEqual(stepWidths(work.steps), [1, 5, 12, 6, 1, 1], 'widths follow the agents; the time a person takes counts for nothing');
});

test('while an agent works its step runs on and the total with it', () => {
  const work = workSteps(detail('leased', [run(1, 'tests', 1, 17), run(2, 'builder', 18, null)]), null, now(30));
  assert.deepEqual(brief(work), ['Waiting:done:1', 'Tests:done:16', 'Builder:current:12', 'Your review:ahead', 'Merged:ahead']);
  assert.equal(work.agents.endedAt, null);
  assert.equal(work.agents.seconds, 30);
  const html = stepsMarkup(work, now(30));
  assert.match(html, /aria-current="step"><button type="button" class="step-box-body" id="work-step-2" data-action="work-run" data-id="2"/);
  assert.match(html, new RegExp(`data-elapsed-since="${now(18)}"[^>]*>12 s<`));
  assert.match(totalTime(work, now(30)), new RegExp(`data-elapsed-since="${zero}"[^>]*>30 s<`));
  assert.doesNotMatch(html, /style=/);
});

test('work that waits says for what, before the first agent and between two', () => {
  assert.deepEqual(brief(workSteps(detail('queued', [], { shifts: [] }), null, now(12))), ['Waiting:current:12', 'Agents:ahead', 'Your review:ahead', 'Merged:ahead']);
  const between = workSteps(detail('leased', [run(1, 'tests', 1, 17)]), null, now(20));
  assert.deepEqual(brief(between).slice(1, 3), ['Tests:done:16', 'Waiting:current:3']);
  assert.equal(between.steps[2].note, 'For the next agent');
  const picked = workSteps(detail('leased', [run(1, 'tests', 1, 17), run(2, 'builder', null, null, { state: 'pending' })]), null, now(20));
  assert.deepEqual(brief(picked).slice(1, 3), ['Tests:done:16', 'Builder:current:3']);
  assert.equal(picked.steps[2].note, 'Waiting for a worker');
  const yours = detail('needs_human', [run(1, 'tests', 1, 17), run(2, 'builder', null, null, { state: 'pending' })]);
  yours.item.waitingForClient = { harness: 'openhands', runsOn: 'own-computer', actsFor: 'op', runId: '2' };
  assert.equal(workSteps(yours, null, now(20)).steps[2].note, 'Waits for a computer');
});

test('a new attempt starts its own row, without the Runs of the closed one', () => {
  const again = detail('queued', [run(1, 'tests', 1, 17)], { shifts: [shift({ closedAt: at(17) })], events: [{ action: 'work_item.queued', at: at(100) }, { action: 'work_item.queued', at: at(0) }] });
  assert.deepEqual(brief(workSteps(again, null, now(105))).slice(0, 2), ['Waiting:current:5', 'Agents:ahead']);
});

test('work that was sent back waits from that moment, not from the first time it was queued', () => {
  const events = [{ action: 'work_item.queued', at: at(0) }, { action: 'work_item.awaiting_review', at: at(60) }, { action: 'work_item.requeued', at: at(600) }];
  const sentBack = { shifts: [shift({ closedAt: at(60) })], events };
  assert.deepEqual(brief(workSteps(detail('queued', [run(1, 'builder', 5, 60)], sentBack), null, now(610))).slice(0, 1), ['Waiting:current:10']);
  const again = { shifts: [shift({ id: '2', openedAt: at(600) }), shift({ closedAt: at(60) })], events };
  assert.deepEqual(brief(workSteps(detail('leased', [run(2, 'builder', 604, null, { shiftId: '2' }), run(1, 'builder', 5, 60)], again), null, now(610))).slice(0, 2), ['Waiting:done:4', 'Builder:current:6']);
});

test('tries of one job are one step, and a shadow reviewer or a Run that never started is none', () => {
  const work = workSteps(detail('leased', [run(1, 'builder', 1, 4, { round: 1, outcome: null, failureReason: 'lease_expired' }), run(2, 'builder', 8, 40, { round: 1 }), run(3, 'reviewer', 41, 50, { round: 2, shadow: true }), run(4, 'reviewer', null, 41, { round: 2 })]), null, now(60));
  const builder = work.steps.find(step => step.label === 'Builder');
  assert.equal(builder.tries, 2);
  assert.equal(builder.seconds, 39);
  assert.equal(builder.runId, '2', 'the step opens the newest try');
  assert(!work.steps.some(step => step.label === 'Reviewer'));
  assert.match(stepsMarkup(work, now(60)), /2 tries/);
});

test('a step that another agent took over is a step of each of them, and only the last one waits for a person', () => {
  const stuck = extra => ({ round: 1, outcome: 'stuck', ...extra });
  const row = runs => workSteps(detail('leased', runs), null, now(60)).steps.filter(step => step.kind === 'agent').map(step => [step.label, step.status, step.note, step.tries]);
  assert.deepEqual(row([run(1, 'builder', 1, 10, stuck()), run(2, 'builder', 11, 40, { round: 1 })]), [['Builder', 'attention', 'Handed over', 1], ['Builder', 'done', '', 1]]);
  assert.deepEqual(row([run(1, 'builder', 1, 10, stuck()), run(2, 'builder', 11, 40, stuck())]).map(([, , note]) => note), ['Handed over', 'Stuck']);
  assert.deepEqual(row([run(1, 'builder', 1, 10, stuck()), run(2, 'builder', 11, 40, { round: 2 })])[0][2], 'Stuck', 'a later Round is no hand-over');
});

test('a failed agent, a reviewer that asks for changes and work that stopped each say so', () => {
  const work = workSteps(detail('needs_human', [run(1, 'builder', 1, 10), run(2, 'reviewer', 11, 20, { verdict: 'request_changes' }), run(3, 'builder', 21, 30, { outcome: null, failureReason: 'lease_expired' })], { shifts: [shift({ closedAt: at(30) })] }), null, now(90));
  assert.deepEqual(work.steps.map(step => step.status), ['done', 'done', 'attention', 'failed', 'stopped', 'ahead', 'ahead']);
  assert.equal(work.steps[4].label, 'Needs you');
  assert.equal(work.steps[4].seconds, 60);
  assert(work.steps[3].note, 'the failed step names its cause');
});

test('an agent that asked a person says so in its step', () => {
  const steps = workSteps(detail('needs_human', [run(1, 'builder', 5, 60, { outcome: 'no_change_needed', askedPerson: true })], { shifts: [shift({ closedAt: at(60) })] }), null, now(90)).steps;
  const asking = steps.find(step => step.kind === 'agent');
  assert.deepEqual([asking.status, asking.note], ['attention', 'Asked a question']);
});

test('a reader that left neither findings nor a verdict gets no tick', () => {
  const step = extra => workSteps(detail('awaiting_review', [run(1, 'reviewer', 5, 60, extra)], { shifts: [shift({ closedAt: at(60) })] }), null, now(90)).steps.find(entry => entry.kind === 'agent');
  assert.deepEqual([step({ findings: '' }).status, step({ findings: '' }).note], ['attention', 'No report']);
  assert.equal(step({ findings: 'No test covers this.' }).status, 'done');
  assert.equal(step({ findings: '', verdict: 'approve' }).status, 'done');
});

test('a wait names another task or the budget when that is what it is for', () => {
  const waits = extra => { const queued = detail('queued', [], { shifts: [] }); return workSteps({ ...queued, item: { ...queued.item, ...extra } }, null, now(5)).steps[0].note; };
  assert.equal(waits({}), 'For a worker');
  assert.equal(waits({ waitingFor: [{ externalId: 'a', title: 'First', workItemId: null }] }), 'For another task');
});

test('a long pause is a step of its own, and a long attempt folds its oldest steps into one', () => {
  const paused = workSteps(detail('leased', [run(1, 'builder', 1, 10), run(2, 'reviewer', 3610, null)]), null, now(3620));
  assert.deepEqual(brief(paused).slice(1, 4), ['Builder:done:9', 'Waiting:done:3600', 'Reviewer:current:10']);
  const many = workSteps(detail('leased', Array.from({ length: 9 }, (_, index) => run(index + 1, index % 2 ? 'reviewer' : 'builder', index * 10 + 1, index * 10 + 10))), null, now(95));
  assert.deepEqual(brief(many).slice(0, 2), ['5 earlier agents:done:50', 'Reviewer:done:9']);
  assert.equal(many.steps.filter(step => step.kind === 'agent').length, 4);
  assert.equal(many.steps.length, 8);
});

test('merged work ends on the merge with where it is live, and work without a change ends on Done', () => {
  const card = { plays: [{ state: 'merged', mergedAt: at(400) }], release: { environment: 'production', source: 'deploy' } };
  const events = [{ action: 'work_item.queued', at: at(0) }, { action: 'work_item.awaiting_review', at: at(100) }];
  const merged = workSteps(detail('done', [run(1, 'builder', 1, 100)], { shifts: [shift({ closedAt: at(100) })], events }), card, now(900));
  assert.deepEqual(brief(merged), ['Waiting:done:1', 'Builder:done:99', 'Your review:done:300', 'Merged:done']);
  assert.equal(merged.steps.at(-1).note, 'Live in production');
  const undeployed = workSteps(detail('done', [run(1, 'builder', 1, 100)], { shifts: [shift({ closedAt: at(100) })], events }), { ...card, release: { environment: 'production', source: 'merge' } }, now(900));
  assert.equal(undeployed.steps.at(-1).note, '', 'a merge says nothing about production while no pipeline reports deploys');
  const nothing = workSteps(detail('done', [run(1, 'builder', 1, 100)], { shifts: [shift({ closedAt: at(100) })] }), null, now(900));
  assert.deepEqual(brief(nothing), ['Waiting:done:1', 'Builder:done:99', 'Done:done']);
  assert.equal(nothing.steps.at(-1).note, 'No change to deliver');
});

test('work that was merged and taken out again ends on Reverted, not on where it was live', () => {
  const card = { plays: [{ state: 'merged', mergedAt: at(400) }], release: { environment: 'production', source: 'deploy' } };
  const events = [{ id: '1', action: 'work_item.queued', at: at(0) }, { id: '2', action: 'work_item.awaiting_review', at: at(100) }, { id: '3', action: 'work_item.done', at: at(400) }, { id: '4', action: 'pull_request.reverted', at: at(700) }];
  const work = workSteps(detail('done', [run(1, 'builder', 1, 100)], { shifts: [shift({ closedAt: at(100) })], events }), card, now(900));
  assert.deepEqual(brief(work), ['Waiting:done:1', 'Builder:done:99', 'Your review:done:300', 'Merged:done', 'Reverted:done']);
  assert.doesNotMatch(stepsMarkup(work, now(900)), /Live in/);
});

test('proposed work waits for a person, and missing times never become a zero', () => {
  assert.deepEqual(brief(workSteps(detail('proposed', [], { shifts: [] }), null, now(0))), ['Your approval:current:60', 'Agents:ahead', 'Your review:ahead', 'Merged:ahead']);
  const bare = workSteps({ item: { id: '7', state: 'withdrawn' }, shifts: [], runs: [], events: [] }, null, now(0));
  assert.deepEqual(brief(bare), ['Withdrawn:stopped']);
  assert.equal(totalTime(bare, now(0)), '');
  assert.doesNotMatch(stepsMarkup(bare, now(0)), /0 s|NaN|undefined/);
});

test('start times name the day once, and the seconds only while the attempt is short', () => {
  const times = (work, moment) => [...stepsMarkup(work, moment).matchAll(/class="step-box-at num"[^>]*>([^<]*)</g)].map(match => match[1]);
  const yesterday = detail('awaiting_review', [run(1, 'builder', 1, 100), run(2, 'reviewer', 101, 200)], { shifts: [shift({ closedAt: at(200) })] });
  const [first, ...rest] = times(workSteps(yesterday, null, now(90000)), now(90000));
  assert.match(first, /^\d\d-\d\d-\d{4} \d\d:\d\d$/);
  for (const time of rest) assert.match(time, /^\d\d:\d\d:\d\d$/);
  const long = detail('leased', [run(1, 'builder', 1, 4000), run(2, 'reviewer', 4001, null)]);
  for (const time of times(workSteps(long, null, now(4005)), now(4005))) assert.match(time, /^\d\d:\d\d$/);
});

test('a step shorter than a second reads as such', () => {
  const quick = workSteps(detail('leased', [run(1, 'tests', 0.3, 0.8), run(2, 'builder', 1, null)]), null, now(5));
  assert.match(stepsMarkup(quick, now(5)), /&lt; 1 s/);
});

test('a working agent shows its step, its last output and how long it has been silent', () => {
  const builder = run(2, 'builder', 10, null);
  const health = (doing, error = null) => new Map([['2', { data: { doing }, error }]]);
  const doing = { step: { number: 2, of: 4, text: 'Write <the> function' }, output: { at: at(20), what: 'npm test' } };
  const text = markup => markup.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const line = doingMarkup([run(1, 'tests', 0, 9), builder], health(doing), now(32));
  assert.equal(text(line), '2 of 4: Write &lt;the&gt; function npm test 12 s since its last output');
  assert.match(line, /data-elapsed-since=/);
  assert.equal(doingMarkup([builder], health(doing, { message: 'gone' }), now(32)), '', 'no clock runs on while Unfold cannot read');
  assert.equal(text(doingMarkup([builder], health({ ...doing, output: { at: at(20), what: 'Starting' } }), now(32))), '2 of 4: Write &lt;the&gt; function 12 s since its last output', 'an agent with a plan started already');
  assert.equal(doingMarkup([builder], health({ step: null, output: null }), now(32)), '');
  assert.equal(doingMarkup([builder], null, now(32)), '');
  assert.match(text(doingMarkup([builder, run(3, 'reviewer', 10, null)], health(doing), now(32))), /^Builder 2 of 4/, 'with several at work, each line names its agent');
});
