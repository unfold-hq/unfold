import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activityMarkup, fitSection, approveDialogMarkup, deliveriesCsvLink, deliveriesMarkup, focusCostLink, costFileNote, insightsWindow, canDecide, courseAlertsSection, duration, eventDays, eventKind, eventStory, freshRuns, mergeFeed, mergeRuns, newerEvents, overviewMarkup, problemMarkup, proposalCreator, proposedMarkup, groupSpend, rejectDialogMarkup, relativeTime, runFilter, runSpend, runsMarkup, sinceRuns, sortRuns, usdNl, workGroups } from '../public/ploeg-activity.js';
import { modelName, tokens } from '../public/core/format.js';
import { liveRefresh, track } from '../public/views/ploeg-common.js';
import { auditActor } from '../public/core/states.js';
import { state } from '../public/core/state.js';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { summaryTotals } from '../src/ploeg.ts';

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
const helpers = { escape, icon: name => `<i data-icon="${name}"></i>`, money: value => `$${value}`, safeUrl: value => value, ago: () => 'now' };
const now = Date.parse('2026-09-10T09:00:00Z');
const space = ' ';
const event = (id, action = 'run.claimed', team = 'delivery', extra = {}) => ({ id: String(id), at: '2026-09-10T08:00:00Z', actor: 'ploegd:shift-engine', action, workItemId: '105', team, detail: {}, workItemTitle: 'Round half-cent totals', ...extra });
const ids = feed => feed.events.map(entry => entry.id);
const summary = (window = '24h', demo = false) => { const { generatedAt, teams } = ploegDemo.summary(window, ploegDemo.items); return { demo, window, generatedAt, teams, totals: summaryTotals(teams), fetchedAt: generatedAt }; };
const run = extra => ({ id: '61', workItemId: '205', workItemTitle: 'Show the delivery window', externalRef: 'VIK-642', team: 'delivery', role: 'implementer', round: 1, writes: true, state: 'finished', outcome: 'pr_opened', verdict: '', failureReason: '', startedAt: '2026-09-10T08:00:00Z', finishedAt: '2026-09-10T08:20:00Z', durationSeconds: 1200, authorizedUsd: 1.5, settledUsd: 0.88, observedUsd: null, reservedModels: [], usage: { inputTokens: 12345, outputTokens: 678, models: ['claude-sonnet', 'claude-haiku'] }, ...extra });
const auditActions = ['work_item.queued', 'work_item.refreshed', 'work_item.task_closed', 'work_item.proposed', 'work_item.approved', 'work_item.rejected', 'work_item.withdrawn', 'work_item.needs_human', 'work_item.awaiting_review', 'work_item.done', 'work_item.stale', 'created_work_item.accepted', 'created_work_item.rejected', 'follow_up.created', 'follow_up.skipped', 'review.changes_requested', 'round.opened', 'round.reopened', 'run.claimed', 'run.handed_in', 'run.handed_back', 'run.expired', 'shift.closed', 'lease.acquired', 'lease.expired', 'infra_cap', 'checkpoint.written', 'outcome.pr_opened', 'outcome.pr_updated', 'outcome.no_change_needed', 'outcome.follow_up_created', 'outcome.issue_updated', 'outcome.stuck', 'outcome.failed', 'operator.admitted', 'operator.admission_expired', 'delivery.candidate_admitted', 'delivery.verification_recorded', 'delivery.approved', 'delivery.publication_reserved', 'delivery.publication_published', 'delivery.publication_unknown', 'llm.reserved', 'llm.minting', 'llm.issued', 'llm.observed', 'llm.blocked', 'llm.unissued_blocked', 'llm.unknown', 'llm.reconciled'];

test('the earlier formatter names keep working: money is nl-NL and unknown is never zero, Now’s times and durations are unchanged', () => {
  assert.equal(usdNl(0.98), `US$${space}0,98`);
  assert.equal(usdNl(1234.5), `US$${space}1.234,50`);
  assert.equal(usdNl(0.005), `<${space}US$${space}0,01`);
  assert.equal(usdNl(null), 'Not reported');
  assert.equal(relativeTime('2026-09-10T08:59:30Z', now), 'Just now');
  assert.equal(relativeTime('2026-09-10T08:46:00Z', now), '14 min ago');
  assert.equal(relativeTime('2026-09-08T09:00:00Z', now), '2 d ago');
  assert.equal(relativeTime(null, now), 'Never');
  assert.equal(duration(45), '45 s');
  assert.equal(duration(3900), '1 h 5 min');
  assert.equal(duration(null), '');
});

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
  assert.equal(eventStory(event(1, 'run.claimed', 'delivery', { detail: { role: 'builder', round: 1, writes: true, harness: 'own-computer', actsFor: 'maya' } })).label, 'Builder started Round 1 on a person’s own computer');
  const handedIn = pullRequest => eventStory(event(1, 'run.handed_in', 'delivery', { detail: { outcome: 'pr_opened', pullRequest } }));
  assert.deepEqual([handedIn('https://forge.example/team/app/pulls/12').label, handedIn('https://forge.example/team/app/pulls/12').detail, handedIn('').detail], ['Handed in from a person’s own computer', 'Pull request #12', '']);
  assert.equal(eventStory(event(1, 'run.handed_back', 'delivery', { detail: { toAgent: true } })).label, 'Given to the agent instead of a person’s own computer');
  assert.equal(eventStory(event(1, 'run.handed_back', 'delivery', { detail: { toAgent: false } })).label, 'Given back, so it waits for the person again');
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
  assert.match(activityMarkup({ events: [event(2, 'work_item.requeued', 'delivery', { actor: 'operator:unfold:u-2', actorName: 'Sam' })], nextCursor: null, team: '', kind: '' }, ['delivery'], helpers, now, user), /title="Sam, through unfold"><i data-icon="user"><\/i>Sam<\/span>/);
  const html = activityMarkup({ events: [event(1, 'run.claimed', 'delivery', { actor: 'team:delivery', detail: { role: 'implementer', round: 1, writes: true } })], nextCursor: null, team: '', kind: '' }, ['delivery'], helpers, now, user);
  assert.match(html, /data-kind="agent" title="An agent of the delivery Team"><i data-icon="bot"><\/i>Agent · delivery<\/span><\/p>/, 'an agent names its Team once, without a second Team label');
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

test('the activity feed groups by day, labels and links every event, humanises actors and escapes Ploeg text', () => {
  const hostile = { ...event(40, 'work_item.proposed', 'delivery', { actor: 'team:delivery' }), workItemTitle: '<img src=x onerror=alert(1)>' };
  const view = { events: [hostile, event(39, 'llm.reconciled', 'delivery', { actor: 'ploegd:reconciliation' }), { ...event(38, 'work_item.approved', 'delivery', { actor: 'operator:unfold:u-1', detail: { reason: 'Worth it <b>now</b>' } }), workItemTitle: '' }], nextCursor: '38', team: '', kind: '', loading: false, demo: false };
  const html = activityMarkup(view, ['delivery'], helpers, now, { id: 'u-1', name: 'Ryan' });
  assert.doesNotMatch(html, /<img|<b>/);
  assert.match(html, /<a class="activity-event-item" href="#work\/105">&#60;img/);
  assert.match(html, /Work Item 105/);
  assert.match(html, /<h2 class="activity-day-title" id="activity-day-2026-09-10">Today<\/h2><span class="meta">3 events<\/span>/);
  assert.match(html, /<span class="timeline-title">Proposed by an agent<\/span>/);
  assert.match(html, /<span class="timeline-title">Approved<\/span>/);
  assert.match(html, /Worth it &#60;b&#62;now&#60;\/b&#62;/);
  assert.match(html, /data-kind="person"[^>]*><i data-icon="user"><\/i>You<\/span>/, 'the signed-in operator reads as You, as on the Work Item page');
  assert.match(html, /data-kind="agent"[^>]*>[^<]*<i data-icon="bot"><\/i>Agent · delivery/);
  assert.match(html, /<time class="num" datetime="2026-09-10T08:00:00.000Z" title="[^"]+">\d\d:00<\/time>/);
  assert.match(html, /data-action="ploeg-feed-older"/);
  assert.match(html, /<span class="activity-event-team" title="delivery">delivery<\/span>/);
  assert.equal(html.match(/data-event-id=/g).length, 3);
  const spend = activityMarkup({ ...view, kind: 'spend' }, ['delivery'], helpers, now);
  assert.match(spend, /Spend settled/);
  assert.doesNotMatch(spend, /Proposed by an agent/);
  assert.match(spend, /3 events loaded, 1 of this kind/);
});

test('new events from a live check wait behind an "N new" button and never move the list', () => {
  const view = { events: [event(30), event(29)], nextCursor: '29', team: '', kind: '', loading: false, demo: false };
  const latest = { events: [event(33), event(32), event(31, 'llm.reconciled'), event(30)], nextCursor: '30' };
  const html = activityMarkup({ ...view, latest }, [], helpers, now);
  assert.match(html, /data-action="activity-show-new"[^>]*><i data-icon="chevron-up"><\/i><span class="button-label">3 new events<\/span>/);
  assert.deepEqual([...html.matchAll(/data-event-id="(\d+)"/g)].map(match => match[1]), ['30', '29']);
  assert.match(activityMarkup({ ...view, kind: 'spend', latest }, [], helpers, now), /1 new event</);
  assert.match(activityMarkup({ ...view, latest: { events: [event(90), event(89)], nextCursor: '89' } }, [], helpers, now), /2\+ new events/);
  assert.doesNotMatch(activityMarkup({ ...view, latest: { events: [event(30)], nextCursor: null } }, [], helpers, now), /activity-show-new/);
});

test('an empty feed, a kind with no loaded events and a loading feed each say what is going on', () => {
  assert.match(activityMarkup({ events: [], nextCursor: null, team: '', kind: '' }, [], helpers, now), /No activity yet/);
  const filtered = activityMarkup({ events: [event(1)], nextCursor: '1', team: 'delivery', kind: 'spend' }, ['delivery'], helpers, now);
  assert.match(filtered, /No spend events loaded/);
  assert.match(filtered, /href="#activity\?team=delivery"/);
  const loading = activityMarkup({ events: null, team: '', kind: '' }, [], helpers, now);
  assert.match(loading, /aria-busy="true"[\s\S]*Loading…/);
  assert.match(loading, /<header class="activity-day-header"><span class="skeleton activity-skeleton-day"><\/span><\/header>/);
  assert.equal(loading.match(/class="timeline-item activity-event"/g).length, 8);
});

test('Insights shows tiles and per-Team tables for the window and for right now, never a chart', () => {
  const data = summary('30d');
  const html = overviewMarkup({ window: '30d', data, loading: false, error: null }, helpers, now);
  for (const label of ['Runs finished', 'Failed', 'Stuck', 'Settled spend', 'Ready for review', 'Needs you', 'Running', 'Queued', 'Proposed']) assert.match(html, new RegExp(`<span class="stat-label"><i data-icon="[a-z-]+"></i>${label}</span>`), label);
  assert.equal((html.match(/<span class="stat-go" aria-hidden="true"><i data-icon="chevron"><\/i><\/span>/g) || []).length, 9, 'linked tiles show where they go, drawn through helpers.icon');
  for (const href of ['#runs?state=finished"', '#runs?state=finished&amp;outcome=failed"', '#work?lane=awaiting_review"', '#work?lane=needs_human"', '#work?lane=leased"', '#work?lane=queued"', '#proposed"']) assert(html.includes(`href="${href}`), href);
  assert.match(html, /<strong class="stat-value">33<\/strong><span class="stat-detail">Failed and stuck Runs included/);
  assert.match(html, /48% of finished Runs/);
  assert.match(html, /<th scope="row">delivery<\/th>/);
  assert.match(html, /<th scope="row">research<\/th>/);
  assert.match(html, /<th scope="col" class="num">Stopped retrying<\/th>/);
  assert.match(html, /<p class="section-description">Last 30 days · 2 Teams<\/p>/);
  assert.match(html, /<p class="meta insights-footnote">Settled spend is what Ploeg settled with the model gateway\. A running Run holds a reservation until it settles\. Cost per merged Work Item adds the settled spend of every Shift of each Work Item whose pull request merged in the window, failed Runs included, and divides it by those Work Items once there are 20\. Spend that has not settled is left out and listed apart\.<\/p>/);
  assert.doesNotMatch(html, /role="region"|tabindex="0"/);
  assert.match(html, /<dt>Held<\/dt>/);
  assert.doesNotMatch(html, /<dt>Held now<\/dt>/);
  assert.match(html, /data-action="ploeg-window" data-id="30d" aria-pressed="true">30 days<\/button>/);
  assert.match(html, /US\$\s0,00 held by running Runs/);
  assert.match(html, /class="insights-teams"/);
  assert.doesNotMatch(html, /<svg|<canvas|polyline/);
  const demo = overviewMarkup({ window: '24h', data: { ...summary('24h'), demo: true }, loading: false, error: null }, helpers, now);
  assert.match(demo, /Illustrative records · no model calls, no spend/);
  assert.match(demo, /Settled spend<\/span><strong class="stat-value is-text">No model calls<\/strong><span class="stat-detail">Demo<\/span>/);
  assert.doesNotMatch(demo, /US\$\s0,00<\/strong>|insights-footnote/);
  assert.match(demo, /<td class="num"><span class="subtle">No model calls<\/span><\/td>/);
  assert.doesNotMatch(demo, /<svg|<canvas|polyline/);
  const unknown = overviewMarkup({ window: '24h', data: { ...summary('24h'), totals: { ...summary('24h').totals, spend: { settledUsd: null, reservedUsd: null } } }, loading: false, error: null }, helpers, now);
  assert.match(unknown, /<strong class="stat-value is-text">Not reported<\/strong><span class="stat-detail">Holds not reported<\/span>/);
  const loading = overviewMarkup({ window: '7d', data: null, loading: true, error: null }, helpers, now);
  assert.doesNotMatch(loading, /<svg|<canvas|polyline/);
  assert.match(loading, /Outcomes[\s\S]*Runs and spend[\s\S]*Last 7 days[\s\S]*Work Items/);
  assert.equal(loading.match(/insights-tile-skeleton/g).length, 12);
  const noTeams = overviewMarkup({ window: '7d', data: { ...summary('7d'), teams: [], totals: summaryTotals([]) }, loading: false, error: null }, helpers, now);
  assert.match(noTeams, /No Teams are visible to your account/);
  assert.doesNotMatch(noTeams, /class="stat"|Teams your account|insights-window/);
});

test('Insights says how often pull requests got in each other’s way, once Ploeg counts it', () => {
  const none = { tried: 0, fits: 0, fitsAfterTurn: 0, conflicts: 0, conflictsAfterTurn: 0, conflictedInReview: 0 };
  assert.equal(fitSection(undefined, '7 days', helpers), '', 'an older Ploeg does not count it');
  assert.equal(fitSection(none, '7 days', helpers), '');
  const values = fits => [...fitSection({ ...none, ...fits }, '7 days', helpers).matchAll(/<\/i>([^<]+)<\/span>[\s\S]*?<strong class="stat-value"[^>]*>([^<]+)<\/strong><span class="stat-detail">([^<]+)</g)].map(([, label, value, detail]) => [label, value, detail]);
  assert.deepEqual(values({ tried: 12, fits: 3, fitsAfterTurn: 2, conflicts: 1, conflictsAfterTurn: 1, conflictedInReview: 1 }), [
    ['Shared a file', '7', 'Of 12 times an agent delivered'], ['Solved by the agent', '2', 'Of 3 times it was asked to'],
    ['Go in one by one', '2', 'The review says which one goes first'], ['Conflicted in review', '1', 'Something else went in first'],
  ]);
  assert.deepEqual(values({ conflictedInReview: 4 }).map(([label, value]) => [label, value]), [['Conflicted in review', '4']], 'a Team that tries nothing still sees what it costs');
  const data = { ...summary('7d'), totals: { ...summary('7d').totals, fits: { ...none, tried: 1, fits: 1 } } };
  assert.match(overviewMarkup({ window: '7d', data, loading: false, error: null }, helpers, now), /id="insights-fits-title">Work in the same files</);
});

test('Insights leads with the merge rate, then cost per merged Work Item and the clean-merge rate for the window', () => {
  assert.equal(insightsWindow, '7d', 'Insights opens on 7 days, where a quiet day still shows what landed');
  assert.equal(state.ploegSummary.window, insightsWindow, 'a first visit starts on the default window');
  const tileOf = (html, label) => html.match(new RegExp(`<(?:a|div) class="stat"[^>]*><span class="stat-label"><i data-icon="[a-z-]+"></i>${label}</span>[\\s\\S]*?</(?:a|div)>`))?.[0] || '';
  const economics = (extra = {}) => ({ demo: false, window: '7d', since: '2026-09-03T09:00:00.000Z', until: '2026-09-10T09:00:00.000Z', merged: 24, settledUsd: 30, costPerMergedUsd: 1.25, sampleTooSmall: false, minimumSample: 20, unsettled: { runs: 0, usd: 0 }, unknown: { runs: 0 }, openSpend: [], openSpendTruncated: false, cleanMerge: { clean: 15, merged: 24, closed: 1, rate: 0.6 }, teams: [{ team: 'bronze', merged: 24, settledUsd: 30, costPerMergedUsd: 1.25, unsettledRuns: 0, unknownRuns: 0, cleanMerge: { clean: 15, merged: 24, closed: 1, rate: 0.6 } }], scanned: 30, truncated: false, runsTruncated: 0, ...extra });
  const live = (teams, view = {}) => overviewMarkup({ window: '7d', data: { ...summary('7d'), teams, totals: summaryTotals(teams) }, loading: false, error: null, ...view }, helpers, now);
  const team = (name, done, withdrawn) => ({ ...summary('7d').teams[0], team: name, workItems: { ...summary('7d').teams[0].workItems, done, withdrawn } });
  const teams = [team('bronze', 18, 23), team('silver', 0, 0)];
  const html = live(teams, { economics: economics() });
  assert.match(html, /<h2 class="section-title" id="insights-short-title">In short<\/h2>[\s\S]*data-action="ploeg-window"[\s\S]*<h2 class="section-title" id="insights-outcomes-title">Outcomes<\/h2>[\s\S]*<h2 class="section-title" id="insights-runs-title">/, 'a few sentences lead and carry the window switch, and the outcomes follow');
  assert.match(html, /Merge rate<\/span>[\s\S]*Cost per merged Work Item<\/span>[\s\S]*Clean-merge rate<\/span>/, 'the clean-merge rate sits beside the cost');
  assert.match(tileOf(html, 'Merge rate'), /^<a class="stat" href="#work\?lane=closed">[\s\S]*<strong class="stat-value">96%<\/strong><span class="stat-detail">24 of 25 pull requests merged<\/span>/, 'the 23 tickets that were withdrawn before an agent made anything do not count');
  assert.match(tileOf(html, 'Cost per merged Work Item'), /<strong class="stat-value">US\$\s1,25<\/strong><span class="stat-detail">24 merged · US\$\s30,00 settled<\/span>/);
  assert.match(tileOf(html, 'Clean-merge rate'), /<strong class="stat-value">60%<\/strong><span class="stat-detail">15 clean of 25 merged or closed<\/span>/);
  assert.match(html, /<th scope="col" class="num">Merge rate<\/th>/);
  assert.match(html, /<th scope="col" class="num">Cost per merged<\/th>/);
  assert.match(html, /<th scope="row">bronze<\/th>(?:<td[^>]*>[^]*?<\/td>){5}<td class="num">96%<\/td><td class="num">US\$\s1,25<\/td>/, 'bronze’s Run row carries its cost per merged Work Item');
  assert.match(html, /<th scope="row">silver<\/th>(?:<td[^>]*>[^]*?<\/td>){5}<td class="num"><span class="subtle">—<\/span><\/td>/, 'a Team with nothing merged shows a dash, never US$ 0,00');
  assert.match(html, /<dt>Merge rate<\/dt><dd>96%<\/dd>/, 'phone cards carry the merge rate');
  assert.match(html, /<dt>Cost per merged<\/dt><dd>US\$\s1,25<\/dd>/);
  assert.doesNotMatch(html, /insights-open-spend/, 'nothing is listed apart when every Run settled');

  const small = live(teams, { economics: economics({ merged: 3, settledUsd: 3.1, costPerMergedUsd: null, sampleTooSmall: true, unsettled: { runs: 1, usd: 0.2 }, unknown: { runs: 1 }, openSpend: [{ workItemId: '7', team: 'bronze', runId: '70', status: 'unsettled', usd: 0.2 }, { workItemId: '8', team: 'bronze', runId: '80', status: 'unknown', usd: null }], cleanMerge: { clean: 2, merged: 3, closed: 0, rate: 2 / 3 }, teams: [{ team: 'bronze', merged: 3, settledUsd: 3.1, costPerMergedUsd: null, unsettledRuns: 1, unknownRuns: 1, cleanMerge: { clean: 2, merged: 3, closed: 0, rate: 2 / 3 } }], truncated: true, scanned: 500 }) });
  assert.match(tileOf(small, 'Cost per merged Work Item'), /<strong class="stat-value is-text">3 merged<\/strong><span class="stat-detail">Sample too small: needs 20 · US\$\s3,10 settled · 2 Runs not settled, not added · newest 500 Work Items only<\/span>/);
  assert.doesNotMatch(tileOf(small, 'Cost per merged Work Item'), /US\$\s1,0/, 'no figure is divided out of a small sample');
  assert.match(tileOf(small, 'Clean-merge rate'), /<span class="stat-detail">2 clean of 3 merged or closed · sample too small<\/span>/);
  assert.match(small, /<td class="num"><span class="subtle" title="Sample too small: needs 20">3 merged<\/span><\/td>/);
  assert.match(small, /<details class="meta insights-open-spend"><summary>2 Runs of merged Work Items left out of the cost<\/summary><ul><li><a href="#work\/7">Work Item 7<\/a> · Run 70 · not settled · US\$\s0,20 so far<\/li><li><a href="#work\/8">Work Item 8<\/a> · Run 80 · cost not reported<\/li><\/ul><\/details>/);

  const none = live([team('silver', 0, 0)], { economics: economics({ merged: 0, settledUsd: 0, costPerMergedUsd: null, sampleTooSmall: true, cleanMerge: { clean: 0, merged: 0, closed: 0, rate: null }, teams: [] }) });
  assert.match(tileOf(none, 'Merge rate'), /<strong class="stat-value" data-quiet>—<\/strong><span class="stat-detail">No pull request merged or closed in the last 7 days<\/span>/);
  assert.match(tileOf(none, 'Cost per merged Work Item'), /<strong class="stat-value" data-quiet>—<\/strong><span class="stat-detail">No Work Item merged in the last 7 days<\/span>/);
  assert.match(tileOf(none, 'Clean-merge rate'), /<strong class="stat-value" data-quiet>—<\/strong><span class="stat-detail">No pull request merged or closed in the last 7 days<\/span>/);
  assert.match(tileOf(live(teams), 'Cost per merged Work Item'), /data-quiet>—<\/strong><span class="stat-detail">Loading…<\/span>/);
  assert.match(tileOf(live(teams, { economicsError: { code: 'ploeg_unsupported', message: '' } }), 'Cost per merged Work Item'), /<span class="stat-detail">Not reported by this Ploeg<\/span>/);
  assert.match(tileOf(live(teams, { economicsError: { code: 'ploeg_unavailable', message: '' } }), 'Clean-merge rate'), /<span class="stat-detail">Could not be loaded<\/span>/);
  assert.match(tileOf(live(teams), 'Merge rate'), /data-quiet>—<\/strong><span class="stat-detail">Loading…<\/span>/);

  const demo = overviewMarkup({ window: '7d', data: summary('7d', true), loading: false, error: null, economics: { demo: true, window: '7d' } }, helpers, now);
  assert.match(tileOf(demo, 'Cost per merged Work Item'), /<strong class="stat-value is-text">No model calls<\/strong><span class="stat-detail">Demo<\/span>/);
  assert.match(tileOf(demo, 'Clean-merge rate'), /<strong class="stat-value" data-quiet>—<\/strong><span class="stat-detail">Demo · nothing merged<\/span>/);
  assert.match(tileOf(demo, 'Merge rate'), /<strong class="stat-value">95%<\/strong><span class="stat-detail">21 of 22 pull requests merged<\/span>/);
  assert.doesNotMatch(demo, /US\$|insights-open-spend|Sample too small/, 'the demo invents no spend and no sample');
});

test('the demo summary counts window-bound Runs and keeps spend at zero', () => {
  assert.deepEqual(summary('24h').totals.runs, { pending: 1, running: 1, finished: 24, failed: 13, stuck: 1 });
  assert.deepEqual(summary('7d').totals.runs, { pending: 1, running: 1, finished: 33, failed: 16, stuck: 2 });
  assert.deepEqual(summary('30d').totals.runs, { pending: 1, running: 1, finished: 33, failed: 16, stuck: 2 });
  assert.deepEqual(summary('30d').totals.spend, { settledUsd: 0, reservedUsd: 0 });
  assert.equal(summary('24h').totals.workItems.proposed, 2);
});

test('a setup gap reads as guidance, not an error wall; a real failure offers Try again', () => {
  const unsupported = { code: 'ploeg_unsupported', message: 'This Ploeg version does not provide activity data yet.' };
  for (const html of [overviewMarkup({ window: '24h', data: null, error: unsupported }, helpers, now), activityMarkup({ events: null, error: unsupported, team: '', kind: '' }, [], helpers, now), runsMarkup({ runs: null, error: unsupported, filter: {} }, [], helpers, now)]) {
    assert.match(html, /This Ploeg version has no activity data yet/);
    assert.match(html, /href="#work"/);
    assert.doesNotMatch(html, /role="alert"|data-action="ploeg-reload"/);
  }
  assert.match(problemMarkup({ code: 'ploeg_unconfigured', message: '' }, 'Runs', helpers), /Ploeg is not connected[\s\S]*href="#settings\/environment"/);
  assert.match(problemMarkup({ code: 'ploeg_scope', message: '' }, 'Runs', helpers), /Your account has no Ploeg Teams/);
  const other = overviewMarkup({ window: '24h', data: null, error: { code: 'ploeg_unavailable', message: 'Ploeg could not be reached <now>.' } }, helpers, now);
  assert.match(other, /role="alert"[\s\S]*Could not load Insights[\s\S]*Ploeg could not be reached &#60;now&#62;\.[\s\S]*data-action="ploeg-reload"/);
  const loadedAt = Date.parse('2026-09-10T08:48:00Z');
  const stale = runsMarkup({ runs: [run()], error: { code: 'ploeg_unavailable', message: 'Timed out.' }, loadedAt, filter: {}, demo: false }, [], helpers, now);
  assert.match(stale, /<div class="callout feeds-stale" data-tone="attention" role="status">[\s\S]*<p class="callout-title">Could not refresh\. Showing data from <time class="num" datetime="2026-09-10T08:48:00\.000Z" title="[^"]+">\d\d:48<\/time>\.<\/p>[\s\S]*Timed out\.[\s\S]*data-action="ploeg-reload"/);
  assert.doesNotMatch(stale, /data-tone="danger" role="alert"/);
  assert.match(stale, /data-run-id="61"/);
  assert.match(activityMarkup({ events: [event(1)], error: { message: 'Timed out.' }, team: '', kind: '' }, [], helpers, now), /Could not refresh\. Showing the last data Unfold read\./);
});

test('a Run’s spend is settled, observed or authorized, and never an invented zero', () => {
  assert.equal(runSpend(run({ settledUsd: 0.4567 }), false), `US$${space}0,46`);
  assert.equal(runSpend(run({ settledUsd: null, observedUsd: 0.42, state: 'running' }), false), `US$${space}0,42 observed`);
  assert.equal(runSpend(run({ settledUsd: null, state: 'running', authorizedUsd: 1.5 }), false), `Up to US$${space}1,50 authorized`);
  assert.equal(runSpend(run({ settledUsd: null, state: 'pending', authorizedUsd: null }), false), 'Not reported yet');
  assert.equal(runSpend(run({ settledUsd: null }), false), 'Not reported');
  assert.equal(runSpend(run(), true), 'No model calls');
});

test('Runs list running work first, then pending, then finished, newest first within each, and live pages merge in place', () => {
  const runs = [run({ id: '5' }), run({ id: '9', state: 'pending' }), run({ id: '3', state: 'running' }), run({ id: '7' }), run({ id: '4', state: 'running' })];
  assert.deepEqual(sortRuns(runs).map(entry => entry.id), ['4', '3', '9', '7', '5']);
  const merged = mergeRuns([run({ id: '3', state: 'running' }), run({ id: '2' })], [run({ id: '4', state: 'running' }), run({ id: '3', state: 'finished' })]);
  assert.deepEqual(merged.map(entry => [entry.id, entry.state]), [['3', 'finished'], ['2', 'finished'], ['4', 'running']]);
});

test('a fresh first page replaces the Runs in its range, so a Run that left a filter disappears and older pages stay', () => {
  const running = { runs: [run({ id: '71', state: 'running' }), run({ id: '70', state: 'running' })], nextBefore: null };
  assert.deepEqual(freshRuns(running, { runs: [run({ id: '71', state: 'running' })], nextBefore: null }), { runs: [run({ id: '71', state: 'running' })], nextBefore: null });
  assert.deepEqual(freshRuns(running, { runs: [], nextBefore: null }).runs, []);
  const paged = { runs: [run({ id: '60', state: 'running' }), run({ id: '59' }), run({ id: '58' }), run({ id: '40' }), run({ id: '39' })], nextBefore: '39' };
  const fresh = freshRuns(paged, { runs: [run({ id: '61' }), run({ id: '60' }), run({ id: '58' })], nextBefore: '58' });
  assert.deepEqual(fresh.runs.map(entry => [entry.id, entry.state]), [['61', 'finished'], ['60', 'finished'], ['58', 'finished'], ['40', 'finished'], ['39', 'finished']]);
  assert.equal(fresh.nextBefore, '39');
  assert.deepEqual(freshRuns({ runs: [run({ id: '5' })], nextBefore: null }, { runs: [run({ id: '9' }), run({ id: '8' })], nextBefore: '8' }), { runs: [run({ id: '9' }), run({ id: '8' })], nextBefore: '8' }, 'A page that does not reach the Runs on screen replaces them instead of hiding the Runs between');
  assert.deepEqual(freshRuns({ runs: [run({ id: '8' }), run({ id: '5' })], nextBefore: null }, { runs: [run({ id: '9' }), run({ id: '8' })], nextBefore: '8' }).runs.map(entry => entry.id), ['9', '8', '5']);
  assert.deepEqual(freshRuns(null, { runs: [run()], nextBefore: '61' }), { runs: [run()], nextBefore: '61' });
});

test('a Run row shows state and outcome, verdict, failure, Work Item, Role, timing, a spend meter and the model, in the table and the phone cards', () => {
  const runs = [run({ id: '64', state: 'running', outcome: '', settledUsd: null, observedUsd: 0.42, durationSeconds: null, startedAt: '2026-09-10T08:54:00Z', usage: null, reservedModels: ['claude-opus'] }), run({ id: '63', role: 'reviewer', writes: false, outcome: 'no_change_needed', verdict: 'request_changes' }), run({ id: '62', outcome: 'failed', failureReason: 'lease_lost', settledUsd: null, usage: null }), run()];
  const html = runsMarkup({ runs, nextBefore: '25', filter: {}, demo: false }, ['delivery'], helpers, now);
  assert.match(html, /<tbody><tr class="runs-group"><th scope="rowgroup" colspan="5">Running and waiting <span class="count">1<\/span><\/th><\/tr><tr data-run-id="64"[\s\S]*?<\/tbody><tbody><tr class="runs-group"><th scope="rowgroup" colspan="5">Finished <span class="count">3<\/span>/);
  assert.doesNotMatch(runsMarkup({ runs: [run()], filter: {}, demo: false }, [], helpers, now), /runs-group/);
  assert.deepEqual([...html.matchAll(/<tr data-run-id="(\d+)"/g)].map(match => match[1]), ['64', '63', '62', '61']);
  assert.deepEqual([...html.matchAll(/<li class="runs-card" data-run-id="(\d+)"/g)].map(match => match[1]), ['64', '63', '62', '61']);
  assert.match(html, /<span class="live-dot" aria-hidden="true"><\/span>Running/);
  assert.match(html, /<thead><tr><th scope="col">Status<\/th><th scope="col">Work Item<\/th><th scope="col">Started<\/th><th scope="col">Spend<\/th><th scope="col">Model<\/th><\/tr><\/thead>/);
  assert.match(html, /<td class="runs-started"><span class="num">Running for <time class="num" datetime="PT6M" data-elapsed-since="\d+" title="Started [^"]+">6 min 00 s<\/time><\/span><\/td>/);
  assert.doesNotMatch(html, /6 min ago/);
  assert.match(html, /Observed, not settled/);
  assert.match(html, /aria-valuetext="US\$\s0,42 observed so far of US\$\s1,50 authorized"/);
  assert.doesNotMatch(html.match(/<tr data-run-id="64"[\s\S]*?<\/tr>/)[0], /settled of/);
  assert.doesNotMatch(html, /class="meter-end"/);
  assert.match(html, /<span class="runs-badge"><span class="badge" data-tone="attention" title="Agent review: changes requested\. Agent review is evidence, not a human review\."><svg[^]*?<\/svg>Agent asked for changes<\/span><\/span><\/td>/, 'a reviewer that changed nothing leads with its short verdict, the full one in its title, and no "No change needed"');
  assert.doesNotMatch(html.match(/<tr data-run-id="63"[\s\S]*?<\/tr>/)[0], /No change needed/);
  assert.match(html, /The worker stopped responding/);
  assert.match(html, /<span class="runs-next">Not the agent’s fault\. It retries automatically\.<\/span><\/th><\/tr>/, 'the infrastructure step sits on its Work Item group');
  assert.doesNotMatch(html.match(/<tr data-run-id="62"[\s\S]*?<\/tr>/)[0], /runs-next/, 'the failed row keeps its short label only');
  assert.doesNotMatch(html, /title="[^"]*retries automatically/);
  assert.match(html, /Opened a pull request/);
  assert.match(html, /<span class="num" title="12\.345 tokens in · 678 tokens out">12,3 k in · 678 out<\/span>/);
  assert.match(html, /<span class="runs-models"><span class="runs-model-name" title="claude-sonnet">claude-sonnet<\/span><span class="runs-model-name" title="claude-haiku">claude-haiku<\/span><\/span>/);
  assert.match(html, /<p class="meta runs-card-line"><span class="runs-model-name" title="claude-sonnet">claude-sonnet<\/span>, <span class="runs-model-name" title="claude-haiku">claude-haiku<\/span> · <span class="num" title="[^"]+">12,3 k in · 678 out<\/span><\/p>/);
  assert.match(html, /Took 20 min/);
  assert.match(html, /href="#work\/205"/);
  assert.match(html, /<span class="meta dots"><span>Implementer<\/span><span>Round 1<\/span><span>writer<\/span><\/span><span class="meta dots"><span>VIK-642<\/span><span>delivery<\/span><span>Run 64<\/span><\/span>/, 'meta separators belong to the item before them, so no wrapped line starts with a dot');
  assert.match(html, /<span class="meta dots runs-card-line"><span>VIK-642<\/span><span>delivery<\/span><span>Implementer<\/span><span>Round 1<\/span><span>writer<\/span><\/span>/);
  const edges = runsMarkup({ runs: [run({ id: '70', state: 'pending', startedAt: null, settledUsd: null, authorizedUsd: null, usage: null }), run({ id: '69', settledUsd: 1.92, authorizedUsd: 1.5 }), run({ id: '68', startedAt: null, settledUsd: null, authorizedUsd: 0, usage: null, outcome: '' })], filter: {}, demo: false }, [], helpers, now);
  assert.match(edges, /<td class="runs-started"><span class="subtle">Waiting for a worker<\/span><\/td><td class="runs-spend"><span class="subtle">Not authorized yet<\/span><\/td>/);
  assert.match(edges, /data-level="over"[\s\S]*?<span class="meter-end">US\$\s0,42 over<\/span>/, 'the meter itself names the overspend');
  assert.doesNotMatch(edges, /runs-spend-note" data-tone="danger"/, 'the overspend is not repeated under the meter');
  assert.match(edges, /data-level="over"[^>]*aria-valuetext="US\$\s1,92 settled of US\$\s1,50 authorized, US\$\s0,42 over budget"/);
  assert.match(edges, /<div class="meter sm" data-unknown><div class="meter-label"><span class="meter-text"><span class="meter-value">Not reported<\/span><\/span><\/div>/);
  assert.match(html, /data-unknown[^>]*><div class="meter-label"><span class="meter-text"><span class="meter-value">Not reported/);
  assert.match(html, /data-action="ploeg-runs-older"/);
  assert.match(html, /4 Runs loaded/);
  const demo = runsMarkup({ runs: ploegDemo.runs, nextBefore: null, filter: {}, demo: true }, ['delivery'], helpers, now);
  assert.doesNotMatch(demo, /US\$\s0,00/, 'the demo never writes spend it did not have');
  assert.deepEqual([...demo.matchAll(/<th scope="col">([^<]+)<\/th>/g)].map(match => match[1]), ['Status', 'Work Item', 'Started'], 'the demo drops the Spend and Model columns its one note explains');
  assert.doesNotMatch(demo, /class="runs-spend"|class="runs-model"|>None<|>No model calls<|runs-card-line">Demo|runs-card-spend/);
  assert.match(demo, /The worker stopped responding/);
  assert.match(demo, /Cancelled before it started/, 'a Run cancelled while pending says so');
  assert.match(demo, /Role unknown \(no attempt recorded\)|\(no attempt recorded\)/);
  assert.match(demo, /Illustrative records · no model calls, no spend/);
});

test('an outcome filter only applies to finished Runs, and an empty filtered list offers to clear the filters', () => {
  assert.deepEqual(runFilter({ state: 'running', outcome: 'failed' }), { team: '', state: 'running', outcome: '' });
  assert.deepEqual(runFilter({ state: 'finished', outcome: 'failed' }), { team: '', state: 'finished', outcome: 'failed' });
  assert.deepEqual(runFilter({ outcome: 'stuck' }), { team: '', state: '', outcome: 'stuck' });
  const html = runsMarkup({ runs: [], filter: { state: 'pending' } }, [], helpers, now);
  assert.match(html, /<select id="ploeg-runs-outcome" disabled aria-describedby="ploeg-runs-outcome-hint">/);
  assert.match(html, /<span class="field-hint feeds-hint" id="ploeg-runs-outcome-hint">Only finished Runs have an outcome\.<\/span>/);
  assert.doesNotMatch(runsMarkup({ runs: [], filter: { state: 'finished' } }, [], helpers, now), /ploeg-runs-outcome-hint|<select id="ploeg-runs-outcome" disabled/);
  assert.match(html, /No Runs match these filters[\s\S]*href="#runs"/);
  assert.match(runsMarkup({ runs: [], filter: {} }, [], helpers, now), /No Runs yet/);
});

test('only operators and administrators see Approve and Reject; viewers never do', () => {
  const items = ploegDemo.items.filter(item => item.state === 'proposed').map(item => ({ ...item, sourceTitle: ploegDemo.items.find(entry => entry.id === item.sourceWorkItemId).title }));
  const view = { items, loading: false, busy: false, demo: false, truncated: false };
  assert.equal(canDecide({ role: 'viewer' }), false);
  assert.equal(canDecide(undefined), false);
  for (const role of ['admin', 'operator']) {
    const html = proposedMarkup(view, { role }, helpers, now);
    assert.equal(html.match(/data-action="ploeg-approve"/g).length, 2);
    assert.equal(html.match(/data-action="ploeg-reject"/g).length, 2);
  }
  const viewer = proposedMarkup(view, { role: 'viewer' }, helpers, now);
  assert.doesNotMatch(viewer, /data-action="ploeg-(approve|reject)"/);
  assert.equal(viewer.match(/An operator or administrator approves or rejects it/g).length, 1);
  assert.doesNotMatch(proposedMarkup(view, { role: 'operator' }, helpers, now), /An operator or administrator approves/);
  assert.match(viewer, /<p class="proposals-count">2 proposals<\/p>/);
  assert.doesNotMatch(viewer, /in the order Ploeg lists them|If you approve|proposal-decision/);
  assert.match(viewer, /Discovered work/);
  assert.match(viewer, /Clarification/);
  assert.match(viewer, /data-tone="success">[^<]*<svg[^]*?Ready</);
  assert.match(viewer, /Needs refinement/);
  assert.match(viewer, /Found while working on<\/dt><dd><a href="#work\/105">Round half-cent totals consistently<\/a>/);
  assert.match(viewer, /An agent in Run 53/);
  assert.match(viewer, /<footer class="proposal-footer"><p class="proposal-stake"><i data-icon="coins"><\/i><span>Spends from the delivery Team’s budget<\/span><\/p><\/footer>/);
  assert.equal(viewer.match(/Ploeg does not report Team budgets to Unfold yet, so no amounts are shown\./g).length, 1);
  assert.match(viewer, /example\/order-service/);
  assert.match(viewer, /Not routed/);
  const unknown = proposedMarkup({ ...view, items: [{ ...items[0], sourceWorkItemId: undefined, createdKind: undefined, ready: undefined, sourceTitle: '', externalId: 'VIK-9' }] }, { role: 'operator' }, helpers, now);
  assert.match(unknown, /Source Work Item not reported/);
  assert.match(unknown, /Kind not reported/);
  assert.doesNotMatch(unknown, /Readiness not reported/);
  assert.match(unknown, /An agent of the delivery Team/);
  assert.equal(proposalCreator({ externalId: 'run-46-1', team: 'research' }), 'An agent in Run 46');
});

test('a proposal’s brief is rendered Markdown with its text escaped, and a long brief folds after its first paragraph', () => {
  const entry = { ...ploegDemo.items.find(item => item.state === 'proposed'), descriptionMarkdown: 'Cover **negative** totals in `order_total_test` <script>alert(1)</script>' };
  const html = proposedMarkup({ items: [entry], demo: false }, { role: 'admin' }, helpers, now);
  assert.match(html, /<strong>negative<\/strong>/);
  assert.match(html, /<code>order_total_test<\/code>/);
  assert.doesNotMatch(html, /<script>/);
  const long = proposedMarkup({ items: [{ ...entry, descriptionMarkdown: `${'First paragraph. '.repeat(20)}\n\n${'Second paragraph. '.repeat(20)}` }], demo: false }, { role: 'admin' }, helpers, now);
  assert.match(long, /<details class="disclosure plain">[\s\S]*Read the full brief[\s\S]*Second paragraph/);
  assert.match(proposedMarkup({ items: [], demo: false }, { role: 'admin' }, helpers, now), /No proposed work waits for you/);
});

test('the approve confirmation names the money at stake and the reject form says what really happens, live and in the demo', () => {
  const entry = { id: '107', team: 'research', title: 'Clarify <markets>', target: null, provider: 'ploeg', ready: false };
  const approve = approveDialogMarkup(entry, false, helpers);
  assert.match(approve, /<form method="dialog"/);
  assert.match(approve, /Approve this proposal\?/);
  assert.match(approve, /Clarify &#60;markets&#62;/);
  assert.match(approve, /Money at stake<\/dt><dd>Its Runs spend from the research Team’s budget\. Ploeg does not report that budget to Unfold yet, so Unfold cannot show the amount\./);
  assert.match(approve, /Not routed<\/span><\/span><span class="meta proposal-routing">No routing rule matched a repository/);
  assert.match(approve, /Needs refinement/);
  assert.match(approve, /value="cancel" autofocus>Keep it proposed<\/button><button type="submit" class="button primary" value="confirm">/);
  assert.doesNotMatch(approve, /Demo:/);
  assert.match(approveDialogMarkup(entry, true, helpers), /Demo: approving changes only this demo’s sample data\. Nothing is dispatched and nothing is spent\./);
  const reject = rejectDialogMarkup(entry, false, helpers);
  assert.match(reject, /<form data-form="ploeg-reject" data-id="107"/);
  assert.match(reject, /Ploeg marks it Done without running it and keeps your reason in its history\./);
  assert.doesNotMatch(reject, /withdraw/i);
  assert.match(reject, /<label class="field-label" for="proposal-reject-reason">Reason<\/label><textarea id="proposal-reject-reason" name="reason"[^>]* required/);
  assert.match(reject, /class="button danger">Reject<\/button>/);
  assert.match(reject, /required autofocus aria-describedby="proposal-reject-hint"><\/textarea>/);
  assert.match(reject, /data-action="ploeg-dialog-close">Keep it proposed<\/button>/);
  assert.match(rejectDialogMarkup(entry, true, helpers), /In this demo the proposal is withdrawn from the sample data\. Nothing is dispatched\./);
});

test('a live refresh reports an update only for data read without error while its page is on screen', async () => {
  const view = { error: null };
  const polls = [];
  Object.assign(state, { bootstrap: { user: { role: 'operator' } }, view: 'runs' });
  const refresh = liveRefresh('runs', async () => { polls.push('poll'); }, () => view.error);
  await refresh();
  assert.deepEqual(polls, ['poll']);
  view.error = { message: 'Ploeg did not answer.' };
  await assert.rejects(refresh(), /Ploeg did not answer/);
  view.error = null;
  let finish;
  const load = track('runs', new Promise(done => { finish = done; }));
  const waiting = refresh();
  view.error = { message: 'Timed out.' };
  finish();
  await load;
  await assert.rejects(waiting, /Timed out/);
  assert.deepEqual(polls, ['poll', 'poll'], 'A refresh during a load a person started waits for that load instead of polling');
  view.error = null;
  state.view = 'activity';
  assert.equal(await refresh(), false, 'leaving the page reads nothing without counting as a failure');
  Object.assign(state, { bootstrap: null, view: 'now' });
});

test('Insights shows how many Runs hold budget Ploeg cannot release, or why it cannot say', () => {
  const tileOf = html => html.match(/<div class="stat"[^>]*><span class="stat-label"><i data-icon="[a-z-]+"><\/i>Cannot release<\/span>[\s\S]*?<\/div>/)?.[0] || '';
  const read = (extra, demo = false) => tileOf(overviewMarkup({ window: '7d', data: { ...summary('7d', demo), ...extra }, loading: false, error: null }, helpers, now));
  const accounts = [{ runId: '41', workItemId: '101', team: 'delivery', accountState: 'unknown', heldUsd: 1.5, since: '2026-09-10T06:00:00Z' }, { runId: '43', workItemId: '105', team: 'delivery', accountState: 'issued', heldUsd: 3, since: '2026-09-10T07:00:00Z' }];
  const held = read({ unsettled: { count: 2, heldUsd: 4.5, accounts }, unsettledError: null });
  assert.match(held, /data-tone="danger"/);
  assert.match(held, /<strong class="stat-value">2<\/strong><span class="stat-detail">US\$\s4,50 held by finished Runs<\/span>/);
  const none = read({ unsettled: { count: 0, heldUsd: 0, accounts: [] }, unsettledError: null });
  assert.match(none, /<strong class="stat-value">0<\/strong><span class="stat-detail">No budget is stuck<\/span>/);
  assert.doesNotMatch(none, /data-tone="danger"/);
  assert.match(read({ unsettled: null, unsettledError: { code: 'ploeg_unavailable', message: 'no' } }), /<strong class="stat-value" data-quiet>—<\/strong><span class="stat-detail">Could not be loaded<\/span>/);
  assert.match(read({ unsettled: null, unsettledError: { code: 'ploeg_unsupported', message: 'no' } }), /<span class="stat-detail">Not reported by this Ploeg<\/span>/);
  assert.match(read({ unsettled: { count: 0, heldUsd: 0, accounts: [] }, unsettledError: null }, true), /<strong class="stat-value">0<\/strong><span class="stat-detail">Demo · no model calls<\/span>/);
});

test('a Runs filter with since lists only the Runs that finished after it and says how to see the rest', () => {
  assert.deepEqual(runFilter({ since: '2026-09-10T08:10:00Z', state: 'running' }), { team: '', state: 'finished', outcome: '', since: '2026-09-10T08:10:00.000Z' }, 'since implies finished Runs');
  assert.deepEqual(runFilter({ since: 'yesterday' }), { team: '', state: '', outcome: '' }, 'an invalid since is dropped');
  const runs = [run({ id: '63', finishedAt: '2026-09-10T08:40:00Z' }), run({ id: '62', finishedAt: '2026-09-10T08:05:00Z' }), run({ id: '64', state: 'running', finishedAt: null })];
  assert.deepEqual(sinceRuns(runs, '2026-09-10T08:10:00.000Z').map(entry => entry.id), ['63']);
  assert.equal(sinceRuns(runs, '').length, 3);
  const filter = runFilter({ since: '2026-09-10T08:10:00Z' });
  const html = runsMarkup({ runs, nextBefore: '62', filter, demo: false }, [], helpers, now);
  assert.deepEqual([...html.matchAll(/<tr data-run-id="(\d+)"/g)].map(match => match[1]), ['63']);
  assert.match(html, /<p class="runs-since"><span>Finished Runs since \d\d:\d\d<\/span><a class="button secondary sm" href="#runs\?state=finished">/);
  assert.match(html, /1 Run of 3 loaded/);
  const none = runsMarkup({ runs: [runs[1]], nextBefore: '62', filter, demo: false }, [], helpers, now);
  assert.match(none, /No Run finished since \d\d:\d\d/);
  assert.match(none, /id="ploeg-runs-older"/, 'an empty since window can still look further back');
});

test('an Insights tile caption never contradicts its number: Runs on stopped work and a window with nothing finished', () => {
  const data = summary('24h');
  const totals = { ...data.totals, runs: { ...data.totals.runs, finished: 0, failed: 0, stuck: 0, running: 1, pending: 0 }, workItems: { ...data.totals.workItems, leased: 0 } };
  const html = overviewMarkup({ window: '24h', data: { ...data, totals }, loading: false, error: null }, helpers, now);
  assert.match(html, /Running<\/span><strong class="stat-value">0<\/strong><span class="stat-detail">1 Run still marked running on stopped work<\/span>/);
  assert.match(html, /Failed<\/span><strong class="stat-value">0<\/strong><span class="stat-detail">No Run finished in the last 24 hours<\/span>/);
  const moving = overviewMarkup({ window: '24h', data: { ...data, totals: { ...totals, workItems: { ...totals.workItems, leased: 1 } } }, loading: false, error: null }, helpers, now);
  assert.match(moving, /Running<\/span><strong class="stat-value">1<\/strong><span class="stat-detail">1 Run working<\/span>/);
});

test('a running Run whose Work Item Ploeg stopped says it is left over and holds budget', () => {
  const runs = [run({ id: '395', workItemId: '245', state: 'running', outcome: '', settledUsd: null, observedUsd: 0.01, durationSeconds: null, finishedAt: null, usage: null }), run({ id: '396', workItemId: '300', state: 'running', outcome: '', settledUsd: null, observedUsd: 0.2, durationSeconds: null, finishedAt: null, usage: null })];
  const html = runsMarkup({ runs, filter: {}, demo: false, stopped: new Set(['245']) }, [], helpers, now);
  const row = id => html.match(new RegExp(`<tr data-run-id="${id}"[\\s\\S]*?</tr>`))[0];
  assert.match(row('395'), /<span class="runs-note" data-tone="severe">Its Work Item stopped<\/span><span class="runs-next">Ploeg did not close this Run when it stopped the Work Item, so it holds budget without working\. Open the Work Item: run it again or cancel it\.<\/span>/);
  assert.doesNotMatch(row('396'), /Its Work Item stopped/);
  assert.match(html, /<li class="runs-card" data-run-id="395"[\s\S]*?Its Work Item stopped/, 'the phone card says it too');
  assert.doesNotMatch(runsMarkup({ runs, filter: {}, demo: false }, [], helpers, now), /Its Work Item stopped/, 'without the stopped Work Items nothing is called left over');
});

test('a model name drops its gateway path and provider prefix, so one model reads one way', () => {
  for (const [full, short] of [['fireworks_ai/accounts/fireworks/models/glm-5p3-flash', 'glm-5p3-flash'], ['fireworks-glm-5p3-flash', 'glm-5p3-flash'], ['anthropic/claude-haiku-5-5', 'claude-haiku-5-5'], ['claude-haiku-5-5', 'claude-haiku-5-5'], ['fireworks-deepseek-v4p1-flash', 'deepseek-v4p1-flash'], ['fireworks_ai/accounts/fireworks/models/deepseek-v4p1-flash', 'deepseek-v4p1-flash'], ['openai/gpt-5.5-mini', 'gpt-5.5-mini'], ['litellm/qwen3-coder', 'qwen3-coder'], ['gemini-3-pro', 'gemini-3-pro'], ['', '']]) assert.equal(modelName(full), short, full);
  const html = runsMarkup({ runs: [run({ usage: { inputTokens: 1, outputTokens: 1, models: ['fireworks_ai/accounts/fireworks/models/glm-5p3-flash', 'fireworks-glm-5p3-flash', 'anthropic/claude-haiku-5-5'] } })], filter: {}, demo: false }, [], helpers, now);
  assert.match(html, /<span class="runs-models"><span class="runs-model-name" title="fireworks_ai\/accounts\/fireworks\/models\/glm-5p3-flash, fireworks-glm-5p3-flash">glm-5p3-flash<\/span><span class="runs-model-name" title="anthropic\/claude-haiku-5-5">Claude Haiku 5\.5<\/span><\/span>/, 'two spellings of one model show once, every full name in the title');
});

test('a Run says its agent, its harness and its machine on lines of their own, and a person’s own Claude Code goes by that name', () => {
  const row = extra => runsMarkup({ runs: [run(extra)], filter: {}, demo: false }, [], helpers, now);
  assert.match(row({ harness: 'claude-environment', configuredModel: 'local' }), /runs-model-name">Claude<\/span><\/span><span class="meta">Claude Code<\/span><span class="meta">Anthropic<\/span>/);
  assert.match(row({ harness: 'acp', harnessProfile: 'opencode', harnessVersion: '1.19.6' }), /<span class="meta">OpenCode 1\.19\.6<\/span>/);
  assert.match(row({ harness: 'acp', harnessProfile: 'opencode', agent: { id: 'ag-000000000001', version: 3, name: 'House <b>builder' } }), /<span class="meta">House &#60;b&#62;builder<\/span><span class="meta">OpenCode<\/span>/);
});

test('token counts read short with a decimal comma and the exact count in the title', () => {
  assert.equal(tokens(9057387), '9,06 M');
  assert.equal(tokens(184700), '184,7 k');
  assert.equal(tokens(999), '999');
  assert.equal(tokens(999960), '1,00 M');
  assert.equal(tokens(308945, 'M'), '0,31 M');
  assert.equal(tokens(null), '—');
  const html = runsMarkup({ runs: [run({ usage: { inputTokens: 9057387, outputTokens: 308945, models: [] } }), run({ id: '60', usage: { inputTokens: 184700, outputTokens: null, models: [] } })], filter: {}, demo: false }, [], helpers, now);
  assert.match(html, /<span class="num" title="9\.057\.387 tokens in · 308\.945 tokens out">9,06 M in · 0,31 M out<\/span>/);
  assert.match(html, /<span class="num" title="184\.700 tokens in">184,7 k in<\/span>/, 'a side Ploeg did not report is left out, not shown as zero');
});

test('finished Runs group by Work Item, newest group first, with its title, Team, Runs, rounds, spend and latest outcome', () => {
  const runs = [
    run({ id: '70', workItemId: '300', workItemTitle: 'Fix the login', externalRef: 'VIK-9', round: 2, settledUsd: 0.5 }),
    run({ id: '69', workItemId: '205', round: 3, outcome: 'failed', failureReason: 'agent_error', settledUsd: 0.25 }),
    run({ id: '68', workItemId: '300', workItemTitle: 'Fix the login', externalRef: 'VIK-9', round: 1, settledUsd: null, observedUsd: 0.1 }),
    run({ id: '67', workItemId: '205', round: 1, settledUsd: 1 }),
    run({ id: '71', workItemId: '205', state: 'running', outcome: '', settledUsd: null, observedUsd: 0.2, durationSeconds: null, finishedAt: null }),
  ];
  assert.deepEqual(workGroups(sortRuns(runs).filter(entry => entry.state === 'finished')).map(group => [group.id, group.runs.map(entry => entry.id)]), [['300', ['70', '68']], ['205', ['69', '67']]]);
  const html = runsMarkup({ runs, filter: {}, demo: false }, [], helpers, now);
  assert.deepEqual([...html.matchAll(/<tbody data-work-item-id="(\d+)">/g)].map(match => match[1]), ['300', '205'], 'groups follow their newest Run');
  assert.deepEqual([...html.matchAll(/<tr data-run-id="(\d+)"/g)].map(match => match[1]), ['71', '70', '68', '69', '67'], 'the running Run stays first, ungrouped');
  const group = html.match(/<tbody data-work-item-id="300">[\s\S]*?<\/tbody>/)[0];
  assert.match(group, /<tr class="runs-work"><th scope="rowgroup" colspan="5"><span class="runs-work-line"><a class="runs-title" href="#work\/300">Fix the login<\/a><span class="runs-work-latest"><span class="meta">Latest<\/span><span class="badge" data-tone="success">[\s\S]*?Opened a pull request<\/span><\/span><\/span><span class="meta dots"><span>VIK-9<\/span><span>delivery<\/span><span>2 Runs<\/span><span>Rounds 1–2<\/span><span>US\$\s0,50 settled \+ US\$\s0,10 observed, not settled<\/span><\/span><\/th><\/tr>/);
  assert.doesNotMatch(group.match(/<tr data-run-id="70"[\s\S]*?<\/tr>/)[0], /runs-title/, 'a grouped row does not repeat its Work Item title');
  assert.match(html.match(/<tbody data-work-item-id="205">[\s\S]*?<\/tbody>/)[0], /<span>2 Runs<\/span><span>Rounds 1–3<\/span><span>US\$\s1,25 settled<\/span>/, 'the running Run is not counted in its finished group');
  assert.match(html.match(/<tbody data-work-item-id="205">[\s\S]*?<\/tbody>/)[0], /<span class="runs-next">Read the log tail in the Run’s stuck reason\.<\/span>/, 'a step that differs per Run stays on its row');
  assert.match(html, /<li class="runs-cards-work" data-work-item-id="300"><a class="runs-card-title" href="#work\/300">Fix the login<\/a><span class="meta dots runs-card-line"><span>VIK-9<\/span>/, 'phone cards group the same way');
  assert.deepEqual([...html.matchAll(/<li class="runs-card" data-run-id="(\d+)"/g)].map(match => match[1]), ['71', '70', '68', '69', '67']);
  assert.match(html, /5 Runs loaded/);
  assert.equal(groupSpend([run({ settledUsd: null, observedUsd: null })]), 'Spend not reported');
  assert.equal(groupSpend([run({ settledUsd: 0.4 }), run({ settledUsd: null, observedUsd: null })]), `US$${space}0,40 settled, 1 Run not reported`);
  const demo = runsMarkup({ runs: ploegDemo.runs, nextBefore: null, filter: {}, demo: true }, ['delivery'], helpers, now);
  assert.doesNotMatch(demo, /settled|observed|Spend not reported/, 'the demo group header writes no spend');
});

test('a group pages in across loaded pages and folds its older Runs behind a button until unfolded', () => {
  const first = Array.from({ length: 4 }, (_, index) => run({ id: String(90 - index), workItemId: '400', round: 4 - index }));
  const older = Array.from({ length: 3 }, (_, index) => run({ id: String(86 - index), workItemId: '400', round: 1 }));
  const merged = mergeRuns(first, older);
  const html = runsMarkup({ runs: merged, nextBefore: '84', filter: {}, demo: false }, [], helpers, now);
  assert.equal([...html.matchAll(/<tbody data-work-item-id="400">/g)].length, 1, 'Runs from two pages share one group');
  assert.match(html, /<span>7 Runs<\/span><span>Rounds 1–4<\/span>/);
  assert.deepEqual([...html.matchAll(/<tr data-run-id="(\d+)" data-state="finished">/g)].map(match => match[1]), ['90', '89', '88'], 'the newest three show');
  assert.deepEqual([...html.matchAll(/<tr data-run-id="(\d+)" data-state="finished" hidden>/g)].map(match => match[1]), ['87', '86', '85', '84'], 'the older ones stay in the page, hidden, so a refresh never changes how many rows there are');
  assert.deepEqual([...html.matchAll(/<li class="runs-card" data-run-id="(\d+)" data-state="finished" data-grouped hidden>/g)].map(match => match[1]), ['87', '86', '85', '84']);
  assert.match(html, /<tr class="runs-fold-row"><td colspan="5"><button type="button" class="button ghost sm runs-fold" id="runs-fold-400" data-action="runs-fold" data-work-item="400" aria-expanded="false"><i data-icon="chevron-down"><\/i><span class="button-label">Show 4 earlier Runs<\/span><\/button><\/td><\/tr>/);
  assert.match(html, /<li class="runs-cards-fold"><button [^>]*id="runs-card-fold-400"[^>]*aria-expanded="false">[\s\S]*?Show 4 earlier Runs/);
  assert.match(html, /7 Runs loaded/);
  const open = runsMarkup({ runs: merged, nextBefore: '84', filter: {}, demo: false, unfolded: new Set(['400']) }, [], helpers, now);
  assert.deepEqual([...open.matchAll(/<tr data-run-id="(\d+)" data-state="finished">/g)].map(match => match[1]), ['90', '89', '88', '87', '86', '85', '84']);
  assert.doesNotMatch(open, / hidden>/);
  assert.match(open, /aria-expanded="true"><i data-icon="chevron-up"><\/i><span class="button-label">Hide 4 earlier Runs/);
  assert.doesNotMatch(runsMarkup({ runs: first, filter: {}, demo: false }, [], helpers, now), /runs-fold/, 'four Runs never fold');
});

test('the infrastructure step is said once per Work Item, naming each failure when there are several', () => {
  const runs = [run({ id: '40', outcome: 'failed', failureReason: 'lease_lost' }), run({ id: '39', outcome: 'failed', failureReason: 'infra_node' }), run({ id: '38', outcome: 'failed', failureReason: 'lease_lost' })];
  const html = runsMarkup({ runs, filter: {}, demo: false }, [], helpers, now);
  assert.equal([...html.matchAll(/Not the agent’s fault/g)].length, 2, 'once in the table and once in the cards');
  assert.match(html, /<span class="runs-next">Not the agent’s fault: the worker stopped responding \(2 Runs\), infrastructure stopped the Run \(1 Run\)\. It retries automatically\. If it keeps happening, read what the Run reported: it names the machine, the image or the forge\.<\/span>/);
  assert.equal([...html.matchAll(/<span class="runs-note" data-tone="severe">Infrastructure stopped the Run<\/span>/g)].length, 2, 'each failed row and card keeps its short label');
});

test('a Role that ran again after an infrastructure failure asks nothing of the reader any more', () => {
  const failed = run({ id: '38', outcome: 'failed', failureReason: 'lease_lost' });
  const note = runs => runsMarkup({ runs, filter: {}, demo: false }, [], helpers, now).match(/<span class="runs-next">([^<]*)<\/span><\/th>/)?.[1];
  assert.equal(note([run({ id: '39', outcome: 'pr_opened' }), failed]), 'Not the agent’s fault: the worker stopped responding (1 Run). Ploeg ran it again.');
  assert.equal(note([run({ id: '39', role: 'reviewer', outcome: 'pr_opened' }), failed]), 'Not the agent’s fault. It retries automatically.', 'another Role that worked does not replace it');
  assert.equal(note([run({ id: '40', outcome: 'failed', failureReason: 'infra_node' }), run({ id: '39', outcome: 'pr_opened' }), failed]), 'Not the agent’s fault. It retries automatically. If it keeps happening, read what the Run reported: it names the machine, the image or the forge.', 'only the failure that is still open is explained');
});

test('Insights lists Deliveries with Acceptance, model cost and what is not settled yet, and the demo shows no amounts', () => {
  const deliveries = {
    demo: false, window: '30d', scanned: 3, truncated: false,
    calendar: { workingDays: 'monday-friday', nonWorkingDates: ['2026-12-25'], silentAfterWorkingDays: 10, timeZone: 'UTC' },
    totals: { kinds: { merged: 1, approved: 0, silent: 1, closed_without_acceptance: 0, open: 1 }, tokenChargeBaseUsd: 3.5, unsettledUsd: 0.2, unsettledRuns: 1, unknownRuns: 1 },
    rows: [
      { workItemId: '41', externalRef: 'VIK-41', title: 'Round <totals>', team: 'delivery', state: 'done', acceptance: { kind: 'merged', at: '2026-10-05T09:00:00Z', pullRequestUrl: null }, readyForReviewAt: null, silentDueAt: null, tokenChargeBaseUsd: 1.25, unsettled: { runs: 0, usd: 0 }, unknownRuns: 0, runsTruncated: false },
      { workItemId: '42', externalRef: 'VIK-42', title: 'Quiet one', team: 'delivery', state: 'awaiting_review', acceptance: { kind: 'silent', at: '2026-10-17T00:00:00Z', pullRequestUrl: null }, readyForReviewAt: null, silentDueAt: null, tokenChargeBaseUsd: 2.25, unsettled: { runs: 0, usd: 0 }, unknownRuns: 1, runsTruncated: false },
      { workItemId: '43', externalRef: 'VIK-43', title: 'Waiting', team: 'delivery', state: 'awaiting_review', acceptance: { kind: 'open', at: null, pullRequestUrl: null }, readyForReviewAt: null, silentDueAt: '2026-11-10T00:00:00Z', tokenChargeBaseUsd: 0, unsettled: { runs: 1, usd: 0.2 }, unknownRuns: 0, runsTruncated: false },
    ],
  };
  const html = deliveriesMarkup({ deliveries }, '30 days', false, helpers);
  assert.match(html, /<th scope="row"><a href="#work\/41">Round &#60;totals&#62;<\/a>/);
  assert.match(html, /<td>Merged<\/td><td>05-10-2026<\/td><td class="num">US\$\s1,25<\/td><td class="num"><span class="subtle">—<\/span><\/td>/);
  assert.match(html, /<td>Accepted by silence<\/td><td>17-10-2026<\/td><td class="num">US\$\s2,25<\/td><td class="num">1 Run not reported<\/td>/);
  assert.match(html, /<td>Open<\/td><td>10-11-2026 if nobody decides<\/td><td class="num">US\$\s0,00<\/td><td class="num">US\$\s0,20 · 1 Run<\/td>/);
  assert.match(html, /1 merged · 1 accepted by silence · 1 open · US\$\s3,50 in model use · US\$\s0,20 not settled yet/);
  assert.match(html, /Monday to Friday, less 1 configured date\./);
  assert.doesNotMatch(html, /Token Charge/, 'the billing word stays in the glossary and the CSV');
  assert.match(html, /covers every attempt, failed ones included, before any Markup\. These are figures only: Unfold charges nothing for them\./);
  assert.doesNotMatch(html, /<svg|<canvas|role="region"/);
  assert.match(deliveriesCsvLink({ deliveries }, '30d', false, helpers), /href="\/api\/ploeg\/deliveries\?window=30d&amp;format=csv" download>Download CSV</);
  const demo = deliveriesMarkup({ deliveries: { demo: true, window: '30d' } }, '30 days', true, helpers);
  assert.match(demo, /Demo · no model calls/);
  assert.doesNotMatch(demo, /US\$/);
  assert.equal(deliveriesCsvLink({ deliveries: { demo: true } }, '30d', true, helpers), '');
  const january = Date.parse('2027-01-04T09:00:00Z');
  const focus = focusCostLink({ deliveries }, false, { ...helpers, costExport: true }, january);
  assert.match(focus, /role="group" aria-labelledby="insights-focus-label"><label class="meta" id="insights-focus-label" for="insights-focus-month">Cost per month \(FOCUS\)</);
  assert.match(focus, /<select id="insights-focus-month"><option value="2027-01" selected>January 2027, so far<\/option><option value="2026-12">December 2026<\/option>/);
  assert.match(focus, /<option value="2026-01">January 2026<\/option><\/select>/, 'the same month a year ago is the last one offered');
  assert.match(focus, /href="\/api\/ploeg\/cost-export\?month=2027-01&amp;format=csv" download aria-label="Download the FOCUS cost of January 2027, so far as CSV" title="[^"]*FinOps FOCUS 1\.4[^"]*">CSV</);
  const december = focusCostLink({ deliveries, costMonth: '2026-12' }, false, { ...helpers, costExport: true }, january);
  assert.match(december, /<option value="2026-12" selected>December 2026</);
  assert.match(december, /id="insights-focus-parquet" data-action="cost-file" data-label="December 2026" href="\/api\/ploeg\/cost-export\?month=2026-12&amp;format=parquet" download aria-label="Download the FOCUS cost of December 2026 as Parquet" title="[^"]*data tool[^"]*">Parquet</, 'the month that just ended is the one an invoice needs');
  assert.equal(focusCostLink({ deliveries }, false, { ...helpers, costExport: false }), '', 'a viewer gets no cost export');
  assert.match(focusCostLink({ deliveries, costFile: { label: 'January 2027, so far', loading: true } }, false, { ...helpers, costExport: true }, january), /data-action="cost-file" data-label="January 2027, so far" aria-disabled="true" href=/, 'one file at a time');
  assert.match(focusCostLink({ deliveries: { demo: true } }, true, { ...helpers, costExport: true }), /Demo · no cost to export/);
  assert.match(deliveriesMarkup({ deliveries: null, deliveriesError: { code: 'ploeg_unsupported' } }, '30 days', false, helpers), /Not reported by this Ploeg/);
  const none = { ...deliveries, rows: [], totals: { ...deliveries.totals, kinds: { merged: 0, approved: 0, silent: 0, closed_without_acceptance: 0, open: 0 } } };
  assert.match(deliveriesMarkup({ deliveries: none }, '7 days', false, helpers), /No Work Item was attempted in the last 7 days\./);
});

test('Insights says where agents went wrong and what makes it happen less, and nothing while nobody was called', () => {
  const now = Date.parse('2026-12-25T12:00:00Z');
  const latest = { workItemId: '7', title: 'Show <VAT>', at: '2026-12-25T10:00:00Z' };
  const summary = {
    alerts: 3, runs: 2, right: 1, fine: 0, unanswered: 2, unnoticed: 1, untold: 0, untoldSince: '2026-12-18T12:00:00Z', since: '2026-12-18T12:00:00Z', truncated: false,
    problems: [
      { problem: 'repeat', title: 'Runs the same command again and again', prevent: 'Try the command.', alerts: 2, right: 1, fine: 0, latest },
      { problem: 'off_brief', title: 'Works on something the task does not ask for', prevent: 'Say what does not belong.', alerts: 1, right: 0, fine: 0, latest },
    ],
  };
  const html = courseAlertsSection(summary, '7 days', helpers, now);
  assert.match(html, /Where agents went wrong/);
  assert.match(html, /<a href="#work\/7">Show &#60;VAT&#62;<\/a>/);
  assert.match(html, /<strong>2 times<\/strong><span class="meta">1 right<\/span>/);
  assert.match(html, /<strong>1 time<\/strong><span class="meta">Nobody answered<\/span>/);
  assert.match(html, /3 alerts on 2 Runs: 1 right, 2 not answered\. People corrected 1 agent without an alert\./);
  assert.match(courseAlertsSection({ ...summary, alerts: 0, problems: [] }, '7 days', helpers, now), />No alerts\. People corrected 1 agent without an alert\.</);
  assert.doesNotMatch(html, /Nobody was told/);
  assert.match(courseAlertsSection({ ...summary, untold: 1 }, '7 days', helpers, now), /Nobody was told about 1 agent in the last 7 days[^]*It went off course[^]*href="#settings\/notifications"/);
  assert.match(courseAlertsSection({ ...summary, untold: 2, since: '2026-11-25T12:00:00Z', untoldSince: '2026-12-11T12:00:00Z' }, '30 days', helpers, now), /Nobody was told about 2 agents in the last 14 days[^]*They went off course/);
  assert.match(courseAlertsSection({ ...summary, truncated: true }, '7 days', helpers, now), /there may be more/);
  for (const nothing of [null, undefined, { demo: true, window: '7d' }, { ...summary, alerts: 0, unnoticed: 0, problems: [] }]) assert.equal(courseAlertsSection(nothing, '7 days', helpers, now), '');
});

test('a downloaded cost file says what it adds up to and which Runs it leaves out, for comparing it with an invoice', () => {
  const whole = { label: 'December 2026', usd: 125.26, settledRuns: 449, freeRuns: 0, unsettledRuns: 0, unreportedRuns: 0, unownedWorkItems: 0, truncated: false };
  assert.equal(costFileNote(undefined, helpers), '');
  assert.match(costFileNote({ label: 'December 2026', loading: true }, helpers), /role="status">Adding up December 2026\./);
  const complete = costFileNote(whole, helpers);
  assert.match(complete, /data-tone="neutral"[\s\S]*December 2026: US\$\s125,26 for 449 Runs[\s\S]*Every Run of this period is in it\.[\s\S]*Sessions and questions to Ask are on the invoice of your model provider, but not in this file\./);
  const short = costFileNote({ ...whole, freeRuns: 6, unsettledRuns: 1, unreportedRuns: 1122, truncated: true }, helpers);
  assert.match(short, /data-tone="attention"/);
  assert.match(short, /<li>The file is incomplete:[^<]*the oldest is missing\.<\/li><li>6 Runs used a model and count as US\$\s0,00: the model is free, or the model gateway has no price for it\.[^<]*<\/li><li>1\.122 Runs are not in it, because the model gateway booked no cost for them\. Usually they stopped before the model answered\.<\/li><li>1 Run is not settled yet\. Download the file again later to include it\.<\/li><\/ul>/);
  assert.doesNotMatch(short, /Every Run of this period/);
  assert.match(costFileNote({ ...whole, unownedWorkItems: 2 }, helpers), /2 Work Items are not in it, because the repository belongs to more than one owner\./);
});
