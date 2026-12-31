import assert from 'node:assert/strict';
import { test } from 'node:test';
import { followDelay, followTarget, handoffTrack, offersNotify, passesFilter, standingFromStatus, standingWords, taskStandings, trackKey, trackSentence } from '../public/core/handoff.js';
import { earlierWork, withAgents } from '../public/screens/tasks/with-agents.js';
import { elements, words } from './markup-support.mjs';

const teams = [{ id: 'bronze', assignee: 'bronze', queueDepth: 3, paused: null, roles: ['builder', 'reviewer'] }];
const status = (overrides = {}) => ({ available: true, demo: false, handoff: { allowed: true }, teams, assignedTeams: [], workItems: [], fetchedAt: '2026-10-11T12:00:00Z', ...overrides });
const item = (state, extra = {}) => ({ id: '186', team: 'bronze', state, attempts: 1, updatedAt: '2026-10-11T11:59:00Z', ...extra });
const steps = track => track.steps.map(step => `${step.label}:${step.state}`);

test('a task nobody handed over has no track, so the card offers the hand-off instead', () => {
  assert.equal(handoffTrack(status()), null);
  assert.equal(handoffTrack({ ...status(), available: false }), null);
  assert.equal(followTarget(status()), null);
  assert.equal(followDelay(status()), null);
});

test('right after the hand-off the track says the baton is passed and Ploeg is picking it up', () => {
  const track = handoffTrack(status({ assignedTeams: ['bronze'] }));
  assert.deepEqual(steps(track), ['Handed over:done', 'Queued:current', 'Running:ahead', 'Ready for review:ahead']);
  assert.equal(track.steps[0].detail, 'To bronze');
  assert.equal(track.steps[1].detail, 'Waiting for Ploeg to pick up the assignment');
  assert.equal(followTarget(status({ assignedTeams: ['bronze'] })), null, 'nothing to follow before Ploeg lists a Work Item');
  assert.equal(followDelay(status({ assignedTeams: ['bronze'] })), 3000, 'reads quickly while the hand-off is moving');
});

test('a queued task says which worker it waits for and how long the queue is, and links to its Work Item', () => {
  const queued = status({ assignedTeams: ['bronze'], workItems: [item('queued')] });
  const track = handoffTrack(queued);
  assert.equal(track.steps[1].detail, 'Waiting for a bronze worker · 3 in the queue');
  assert.deepEqual(followTarget(queued), { href: '#work/186', label: 'Follow Work Item #186', external: false, icon: 'arrow' });
  const alone = status({ teams: [{ ...teams[0], queueDepth: 1 }], assignedTeams: ['bronze'], workItems: [item('queued')] });
  assert.equal(handoffTrack(alone).steps[1].detail, 'Waiting for a bronze worker');
});

test('running work moves the mark to Running and slows the reads down', () => {
  const running = status({ assignedTeams: ['bronze'], workItems: [item('leased')] });
  const track = handoffTrack(running);
  assert.deepEqual(steps(track), ['Handed over:done', 'Queued:done', 'Running:current', 'Ready for review:ahead']);
  assert.equal(track.tone, 'live');
  assert.equal(followDelay(running), 15000);
});

test('the last step names what the work waits for, and following stops once it waits on you', () => {
  const review = status({ workItems: [item('awaiting_review', { prUrl: 'https://forge.test/pulls/9' })] });
  assert.deepEqual(steps(handoffTrack(review)), ['Handed over:done', 'Queued:done', 'Running:done', 'Ready for review:current']);
  assert.equal(handoffTrack(review).tone, 'review');
  assert.equal(followDelay(review), null);
  const stopped = status({ workItems: [item('needs_human')] });
  assert.equal(handoffTrack(stopped).steps[3].label, 'Needs you');
  assert.equal(handoffTrack(stopped).tone, 'attention');
  assert.equal(followTarget(stopped).label, 'Decide on Work Item #186');
  const done = status({ workItems: [item('done')] });
  assert.deepEqual(steps(handoffTrack(done)), ['Handed over:done', 'Queued:done', 'Running:done', 'Done:done']);
  assert.equal(followTarget(done).label, 'Open Work Item #186');
});

test('withdrawn and stopped-retrying work leaves the track to the situation callout', () => {
  assert.equal(handoffTrack(status({ workItems: [item('withdrawn')] })), null);
  assert.equal(handoffTrack(status({ assignedTeams: ['bronze'], workItems: [item('stale')] })), null);
  const again = handoffTrack(status({ assignedTeams: ['bronze'], workItems: [item('withdrawn', { closeReason: 'withdrawn_unassigned' })] }));
  assert.equal(again.steps[1].state, 'current', 'a task assigned again after it was unassigned is tracked anew');
});

test('work cancelled on a task that is still assigned is not waiting for a pick-up, until this browser hands it over again', () => {
  const cancelled = { assignedTeams: ['bronze'], workItems: [item('withdrawn', { closeReason: 'withdrawn_by_operator' })] };
  assert.equal(handoffTrack(status(cancelled)), null);
  assert.equal(standingFromStatus(status(cancelled)), null, 'the task list does not show it as handed over');
  assert.equal(followDelay(status(cancelled)), null, 'nothing to follow');
  const beforeItsFirstRun = { assignedTeams: ['bronze'], workItems: [item('withdrawn')] };
  assert.equal(handoffTrack(status(beforeItsFirstRun)), null, 'cancelled in the queue, so no attempt records a reason');
  const handedAgain = status({ ...cancelled, justHanded: true });
  assert.equal(handoffTrack(handedAgain).steps[1].detail, 'Waiting for Ploeg to pick up the assignment');
  assert.deepEqual(standingFromStatus(handedAgain), { id: '', state: 'handed', team: 'bronze' });
});

test('the track key changes only when the work moves on', () => {
  const listing = handoffTrack(status({ assignedTeams: ['bronze'] }));
  const queued = handoffTrack(status({ assignedTeams: ['bronze'], workItems: [item('queued')] }));
  const again = handoffTrack(status({ assignedTeams: ['bronze'], workItems: [item('queued', { updatedAt: '2026-10-11T12:01:00Z' })] }));
  assert.notEqual(trackKey(listing), trackKey(queued), 'Ploeg listing the Work Item is a moment worth showing');
  assert.equal(trackKey(queued), trackKey(again), 'a repeated read is not');
  assert.equal(trackKey(null), '');
});

const task = { id: '1', status: 'open', provider: 'vikunja', title: 'Plan the route' };
const page = (reported, view = {}) => withAgents({ task, status: reported, loading: false, error: null, busy: '', team: '', role: 'operator', offersNotify: false, asking: false, singleKeys: false, ...view });

test('the steps are an ordered list a screen reader can follow, with the mark on the current step', () => {
  const html = page(status({ workItems: [item('leased')] }));
  const [steps] = elements(html, 'ol');
  assert.match(steps, /aria-label="Where this task is with the agents"/);
  assert.equal(steps.match(/aria-current="step"/g).length, 1);
  assert.match(elements(steps, 'li').find(step => step.includes('aria-current')), /Running/);
  assert.match(words(steps), /Handed over .*Queued .*Running .*Ready for review/);
  assert.deepEqual(elements(page(status()), 'ol'), [], 'a task nobody handed over has no steps');
});

test('the page offers what a person can do now: hand it over, follow it, take it back or review it', () => {
  assert.match(page(status()), /data-form="task-handoff"[\s\S]*Hand to bronze[\s\S]*I’ll do this myself/);
  const queued = page(status({ assignedTeams: ['bronze'], workItems: [item('queued')] }));
  assert.match(queued, /href="#work\/186"[\s\S]*Follow Work Item #186[\s\S]*data-action="task-take-back" data-team="bronze"/);
  assert.doesNotMatch(queued, /data-form="task-handoff"/);
  assert.match(page(status({ workItems: [item('awaiting_review', { prUrl: 'https://forge.test/pulls/9' })] })), /class="button primary" href="https:\/\/forge\.test\/pulls\/9"[^>]*id="task-review-pr"|id="task-review-pr"/);
  const viewer = page(status({ handoff: { allowed: false, reason: 'Viewers cannot hand tasks to Ploeg.' } }), { role: 'viewer' });
  assert.match(words(viewer), /Not with Ploeg yet Viewers cannot hand tasks to Ploeg\./);
  assert.doesNotMatch(viewer, /<button/);
});

test('a failed change says so beside where the task stands, and a failed read offers to try again', () => {
  const refused = page(status(), { error: { code: 'task_changed', message: 'The task <b>changed</b>.' } });
  assert.match(refused, /role="alert"[\s\S]*Ploeg did not take that change[\s\S]*The task &lt;b&gt;changed/);
  assert.match(page(null, { error: { message: 'Down' } }), /Could not read where this task stands[\s\S]*task-ploeg-refresh/);
  assert.equal(page(null), '');
});

test('earlier Work Items of the task stand folded below, without the one that says where it stands', () => {
  const history = status({ workItems: [item('done', { id: '7', spentUsd: 1, budgetUsd: 2 }), item('queued', { id: '9' })] });
  const html = earlierWork(history);
  assert.match(html, /<details/);
  assert.match(html, /href="#work\/7"/);
  assert.doesNotMatch(html, /#work\/9/);
  assert.equal(earlierWork(status({ workItems: [item('queued')] })), '');
});

test('the spoken update names the task, the step and what happens next', () => {
  const track = handoffTrack(status({ assignedTeams: ['bronze'], workItems: [item('queued')] }));
  assert.equal(trackSentence({ title: 'Plan the TS 7 route' }, track), '“Plan the TS 7 route”: Queued. Waiting for a bronze worker · 3 in the queue.');
  assert.equal(trackSentence({ title: 'Done one' }, handoffTrack(status({ workItems: [item('done')] }))), '“Done one” is done.');
});

test('each tracker task gets its standing from Now, waiting work first and proposals left out', () => {
  const data = {
    waiting: [{ id: '5', provider: 'vikunja', externalId: '1092', state: 'awaiting_review', team: 'bronze' }, { id: '6', provider: 'vikunja', externalId: '700', state: 'proposed', team: 'bronze' }],
    active: [{ id: '4', provider: 'vikunja', externalId: '1092', state: 'leased', team: 'bronze' }, { id: '7', provider: 'vikunja', externalId: '843', state: 'queued', team: 'silver' }, { id: '8', provider: 'ploeg', externalId: '', state: 'queued', team: 'unfold' }],
    errors: {},
  };
  const standings = taskStandings(data);
  assert.deepEqual([...standings.keys()], ['vikunja:1092', 'vikunja:843']);
  assert.deepEqual(standings.get('vikunja:1092'), { id: '5', state: 'awaiting_review', team: 'bronze' });
  assert.equal(taskStandings({ ...data, errors: { active: 'boom' } }).has('vikunja:843'), false, 'a failed group adds nothing');
  assert.equal(taskStandings(null).size, 0);
});

test('a task’s own status is the freshest standing, including the moment before Ploeg lists it', () => {
  assert.deepEqual(standingFromStatus(status({ assignedTeams: ['bronze'] })), { id: '', state: 'handed', team: 'bronze' });
  assert.deepEqual(standingFromStatus(status({ workItems: [item('queued')] })), { id: '186', state: 'queued', team: 'bronze' });
  assert.equal(standingFromStatus(status({ workItems: [item('done')] })), null);
  assert.equal(standingFromStatus(status()), null);
  assert.deepEqual(standingWords({ state: 'handed', team: 'bronze' }), { words: 'Handed over', team: 'bronze', icon: 'arrow' });
  assert.deepEqual([standingWords({ state: 'leased', team: 'bronze' }).words, standingWords({ state: 'leased', team: 'bronze' }).live], ['Running', true]);
  assert.equal(standingWords(null), null);
});

test('the list filters split tasks into not started and with Ploeg', () => {
  assert.equal(passesFilter('all', null), true);
  assert.equal(passesFilter('idle', null), true);
  assert.equal(passesFilter('idle', { state: 'queued' }), false);
  assert.equal(passesFilter('ploeg', { state: 'queued' }), true);
  assert.equal(passesFilter('ploeg', null), false);
});

test('the notify offer appears only while the work moves, notifications could be turned on, and you did not decline', () => {
  const queued = status({ assignedTeams: ['bronze'], workItems: [item('queued')] });
  assert.equal(offersNotify(queued, 'off', false), true);
  assert.equal(offersNotify(queued, 'on', false), false, 'already on');
  assert.equal(offersNotify(queued, 'denied', false), false, 'the browser blocks it; Preferences explains how to allow it');
  assert.equal(offersNotify(queued, 'unsupported', false), false);
  assert.equal(offersNotify(queued, 'off', true), false, 'Not now is respected');
  assert.equal(offersNotify(status({ workItems: [item('awaiting_review')] }), 'off', false), false, 'nothing left to wait for');
  assert.equal(offersNotify(status(), 'off', false), false, 'not handed over');
});
