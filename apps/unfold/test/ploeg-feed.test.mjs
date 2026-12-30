import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eventDays, eventKind, eventStory, mergeFeed, newerEvents } from '../public/core/ploeg-feed.js';
import { auditActor } from '../public/core/states.js';
import { event } from './feeds-support.mjs';

const space = '\u00a0';
const ids = feed => feed.events.map(entry => entry.id);
const auditActions = ['work_item.queued', 'work_item.refreshed', 'work_item.task_closed', 'work_item.proposed', 'work_item.approved', 'work_item.rejected', 'work_item.withdrawn', 'work_item.needs_human', 'work_item.awaiting_review', 'work_item.done', 'work_item.stale', 'created_work_item.accepted', 'created_work_item.rejected', 'follow_up.created', 'follow_up.skipped', 'review.changes_requested', 'round.opened', 'round.reopened', 'run.claimed', 'run.started_on_own_computer', 'run.moved_to_cluster', 'run.expired', 'shift.closed', 'lease.acquired', 'lease.expired', 'infra_cap', 'checkpoint.written', 'outcome.pr_opened', 'outcome.pr_updated', 'outcome.no_change_needed', 'outcome.follow_up_created', 'outcome.issue_updated', 'outcome.stuck', 'outcome.failed', 'operator.admitted', 'operator.admission_expired', 'delivery.candidate_admitted', 'delivery.verification_recorded', 'delivery.approved', 'delivery.publication_reserved', 'delivery.publication_published', 'delivery.publication_unknown', 'llm.reserved', 'llm.minting', 'llm.issued', 'llm.observed', 'llm.blocked', 'llm.unissued_blocked', 'llm.unknown', 'llm.reconciled'];

test('every audit action Ploeg writes for a Work Item has its own human label, tone and filter group', () => {
  for (const action of auditActions) {
    const kind = eventKind(action);
    assert.doesNotMatch(kind.label, /_|:/, `${action} reads as "${kind.label}"`);
    assert.notEqual(kind.group, 'other', `${action} has no filter group`);
    assert.ok(kind.glyph && kind.tone, action);
  }
  assert.deepEqual(eventKind('work_item.needs_human'), { group: 'work', label: 'Needs you', tone: 'attention', glyph: 'alert' });
  assert.deepEqual(eventKind('work_item.awaiting_review'), { group: 'work', label: 'Ready for your review', tone: 'review', glyph: 'pull-request' });
  assert.deepEqual(eventKind('work_item.done'), { group: 'work', label: 'Done', tone: 'success', glyph: 'check-circle' });
  assert.deepEqual(eventKind('work_item.stale'), { group: 'work', label: 'Stopped retrying', tone: 'severe', glyph: 'clock' });
  assert.equal(eventKind('infra_cap').label, 'Infrastructure kept failing; Ploeg stopped');
  assert.equal(eventKind('outcome.failed').tone, 'danger');
  assert.equal(eventKind('llm.reconciled').group, 'spend');
  assert.equal(eventKind('delivery.publication_confirmed').label, 'Publication confirmed');
  assert.deepEqual(eventKind('worker.request_rejected'), { group: 'other', label: 'Worker: request rejected', tone: 'neutral', glyph: 'circle' });
});

test('an event tells what happened from its own fields: the Role and Round, Ploeg’s reason, the amount and the failures', () => {
  assert.deepEqual(eventStory(event(1, 'run.claimed', 'delivery', { detail: { role: 'implementer', round: 2, writes: true, authorizedUsd: 1.5 } })), { group: 'runs', label: 'Implementer started Round 2 as writer', tone: 'live', glyph: 'play', detail: `Up to US$${space}1,50 authorized` });
  assert.equal(eventStory(event(1, 'run.claimed', 'delivery', { detail: { role: 'reviewer', round: 1, writes: false } })).label, 'Reviewer started Round 1 as reader');
  assert.equal(eventStory(event(1, 'round.reopened', 'delivery', { detail: { round: 3 } })).label, 'Round 3 retried after a failed writer');
  assert.equal(eventStory(event(1, 'run.started_on_own_computer', 'delivery', { detail: { role: 'builder', round: 1, actsFor: 'maya' } })).label, 'Builder goes to the computer of maya');
  assert.equal(eventStory(event(1, 'run.moved_to_cluster', 'delivery', { detail: { role: 'builder', round: 1 } })).label, 'Builder runs on the cluster instead of a person’s own computer');
  assert.deepEqual([eventStory(event(1, 'round.opened', 'delivery', { detail: { round: 2 } })).label, eventStory(event(1, 'round.opened', 'delivery', { detail: { round: 2 } })).glyph], ['Round 2 started', 'play'], 'the same words and glyph as the Work Item page');
  const closed = reason => eventStory(event(1, 'shift.closed', 'delivery', { detail: { reason } }));
  assert.equal(closed('plan_exhausted').detail, 'Every planned Round ran');
  assert.deepEqual([closed('review_approved').detail, closed('review_approved').tone], ['An agent reviewer approved', 'success']);
  assert.equal(closed('budget exhausted: pool 0.04, spent 0.00, reserved 0.00').detail, `The US$${space}0,04 budget ran out`);
  assert.equal(closed('run stuck: builder round 2').detail, 'The builder got stuck in Round 2');
  assert.deepEqual([closed('writing_run_killed_repeatedly').detail, closed('writing_run_killed_repeatedly').tone], ['The cluster kept stopping the writer', 'severe']);
  assert.equal(closed('withdrawn_unassigned').detail, 'The task was unassigned from the Team');
  assert.equal(eventStory(event(1, 'work_item.withdrawn', 'delivery', { detail: { reason: 'withdrawn_closed' } })).detail, 'The task was closed in the tracker.');
  assert.equal(eventStory(event(1, 'work_item.task_closed')).label, 'The tracker task was closed');
  assert.equal(eventStory(event(1, 'work_item.needs_human', 'delivery', { detail: { reason: 'the budget could not fund the next round; a person is asked to take over' } })).detail, 'The budget could not fund the next round; a person is asked to take over');
  assert.equal(eventStory(event(1, 'checkpoint.written', 'delivery', { detail: { phase: 'branch_created' } })).label, 'Created the branch');
  assert.equal(eventStory(event(1, 'checkpoint.written', 'delivery', { detail: { phase: 'review' } })).label, 'Reviewed the change');
  assert.equal(eventStory(event(1, 'checkpoint.written', 'delivery', { detail: { phase: 'smoke_tested' } })).label, 'Checkpoint: smoke tested');
  assert.equal(eventStory(event(1, 'outcome.no_change_needed', 'delivery')).label, 'Reported no change needed');
  assert.deepEqual([eventStory(event(1, 'lease.expired', 'delivery', { detail: { infraFailures: 2 } })).label, eventStory(event(1, 'lease.expired', 'delivery', { detail: { infraFailures: 2 } })).detail], ['Worker stopped responding · Ploeg retries', '2 infrastructure failures so far']);
  assert.equal(eventStory(event(1, 'infra_cap', 'delivery', { detail: { infraFailures: 10 } })).detail, '10 infrastructure failures so far');
  assert.equal(eventStory(event(1, 'llm.reserved', 'delivery', { detail: { authorizedUsd: 1.5 } })).detail, `Up to US$${space}1,50 authorized`);
});

test('actors read as agents, Ploeg, a tracker or a person, in the same words on every page', () => {
  const user = { id: 'u-1', name: 'Ryan' };
  assert.deepEqual(auditActor('team:delivery', { userId: user.id }), { name: 'Agent · delivery', kind: 'agent', glyph: 'bot', title: 'An agent of the delivery Team', team: 'delivery' });
  assert.equal(auditActor('webhook:demo').name, 'Demo tracker');
  assert.equal(auditActor('operator:unfold:u-1', { userId: user.id }).name, 'You');
  assert.equal(auditActor('operator:unfold:u-1', { userId: user.id, personName: 'Ryan' }).name, 'You');
  assert.deepEqual(auditActor('operator:unfold:u-2', { userId: user.id, personName: 'Sam' }), { name: 'Sam', kind: 'person', glyph: 'user', title: 'Sam, through unfold', team: '' });
  assert.equal(auditActor('operator:unfold:u-2', { userId: user.id }).name, 'An operator');
});

test('loading older events appends without duplicates and keeps newest first', () => {
  const first = mergeFeed(null, { events: [event(30), event(29), event(28)], nextCursor: '28' }, 'newer');
  assert.deepEqual(ids(first), ['30', '29', '28']);
  const older = mergeFeed(first, { events: [event(28), event(27), event(26)], nextCursor: null }, 'older');
  assert.deepEqual(ids(older), ['30', '29', '28', '27', '26']);
  assert.equal(older.nextCursor, null);
});

test('a refresh folds in new events without duplicating the ones already shown, and keeps the older-page cursor', () => {
  const feed = { events: [event(30), event(29), event(28)], nextCursor: '28' };
  const refreshed = mergeFeed(feed, { events: [event(32), event(31), event(30), event(29)], nextCursor: '29' }, 'newer');
  assert.deepEqual(ids(refreshed), ['32', '31', '30', '29', '28']);
  assert.equal(refreshed.added, 2);
  assert.equal(refreshed.nextCursor, '28');
  const again = mergeFeed(refreshed, { events: [event(32), event(31), event(30)], nextCursor: '30' }, 'newer');
  assert.deepEqual(ids(again), ids(refreshed));
  assert.equal(again.added, 0);
});

test('a refresh that cannot reach the shown events replaces the feed instead of leaving a silent gap', () => {
  const feed = { events: [event(10), event(9)], nextCursor: '9' };
  const jumped = mergeFeed(feed, { events: [event(80), event(79)], nextCursor: '79' }, 'newer');
  assert.equal(jumped.reset, true);
  assert.deepEqual(ids(jumped), ['80', '79']);
  assert.equal(jumped.nextCursor, '79');
  const complete = mergeFeed(feed, { events: [event(11)], nextCursor: null }, 'newer');
  assert.deepEqual(ids(complete), ['11', '10', '9']);
});

test('a live check counts the events newer than the list without changing it, and flags a gap it cannot bridge', () => {
  const feed = { events: [event(30), event(29)], nextCursor: '29' };
  assert.deepEqual(newerEvents(feed, { events: [event(32), event(31), event(30)], nextCursor: '30' }).events.map(entry => entry.id), ['32', '31']);
  assert.equal(newerEvents(feed, { events: [event(32), event(31), event(30)], nextCursor: '30' }).gap, false);
  assert.equal(newerEvents(feed, { events: [event(90), event(89)], nextCursor: '89' }).gap, true);
  assert.deepEqual(newerEvents(feed, { events: [event(30)], nextCursor: null }).events, []);
  assert.deepEqual(ids(feed), ['30', '29']);
});

test('ids compare as big integers, not strings', () => {
  const merged = mergeFeed({ events: [event('9007199254740993')], nextCursor: null }, { events: [event('10000000000000000'), event('9007199254740993')], nextCursor: null }, 'newer');
  assert.deepEqual(ids(merged), ['10000000000000000', '9007199254740993']);
});

test('events group by local day and keep their order', () => {
  const late = new Date(2026, 8, 10, 23, 30).toISOString();
  const early = new Date(2026, 8, 10, 0, 5).toISOString();
  const before = new Date(2026, 8, 9, 22, 0).toISOString();
  const days = eventDays([event(3, 'run.claimed', 'delivery', { at: late }), event(2, 'run.claimed', 'delivery', { at: early }), event(1, 'run.claimed', 'delivery', { at: before })], new Date(2026, 8, 10, 23, 59).getTime());
  assert.deepEqual(days.map(day => [day.label, day.events.map(entry => entry.id)]), [['Today', ['3', '2']], ['Yesterday', ['1']]]);
});
