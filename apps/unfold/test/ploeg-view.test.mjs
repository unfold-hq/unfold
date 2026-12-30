import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activePloegLane, appendPage, laneBackLabel, mergeOverviews, ploegLanes, refreshOverview, teamOverview } from '../public/screens/work/lanes.js';
import { cancelDialogMarkup, contextDialogMarkup, contextReach } from '../public/screens/work/dialogs.js';
import { cancelSummary } from '../public/screens/work/cancelled.js';
import { canStop, linkLabel, runAttempts, runResult, workItemRef } from '../public/screens/work/records.js';
import { decisionPlan } from '../public/screens/work/decision.js';
import { detailMarkup, workMarkup } from '../public/screens/work/detail.js';
import { workRefreshButton } from '../public/screens/work/list.js';
import { ploegReview, reviewFacts } from '../public/screens/work/review.js';
import { runLogsMarkup } from '../public/screens/work/run.js';
import { statusFacts } from '../public/screens/work/figures.js';
import { accountParts, changeLines, writerAccount } from '../public/core/writer-account.js';
import { detailReason } from '../public/core/reasons.js';
import { grafanaTeam, runExplorer } from '../public/core/observability.js';
import { noCourse } from '../public/core/run-course.js';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { contextErrors, contextSize } from '../public/core/context-files.js';
import { byId, elements, words } from './markup-support.mjs';

const space = '\u00a0';
const at = '2026-09-20T10:00:00Z';
const later = '2026-09-20T10:14:00Z';
const demoDetail = id => ({ ...structuredClone(ploegDemo.details[id]), demo: true, fetchedAt: at });
const model = (extra = {}) => ({ lane: 'needs_human', team: '', loading: false, refreshing: false, loadingMore: false, detailId: null, detail: null, detailError: null, listHref: '#work', canCancel: true, cancelBusy: false, cancelResult: null, briefOpen: false, sessions: [], userId: 'u1', now: Date.parse('2026-09-20T12:00:00Z'), ...extra });

function detail() {
  const shift = { id: '7', workItemId: '50', team: 'delivery', branch: 'agent/vik-50', round: 2, budgetUsd: 2.5, spentUsd: 1.23456, reservedUsd: 0.005, openedAt: at, closedAt: later, closeReason: 'review_approved' };
  const older = { ...shift, id: '6', branch: 'agent/vik-50', closeReason: 'fix_round_cap_reached' };
  const run = { workItemId: '50', team: 'delivery', state: 'finished', startedAt: at, finishedAt: later, expiresAt: null, summary: '', stuckReason: '', links: [], findings: '', verdict: '', failureReason: null, authorizedUsd: 1, usage: null, costStatus: 'unknown', keyAlias: null };
  return {
    item: { id: '50', provider: 'vikunja', externalId: '50', revision: 'r1', team: 'delivery', state: 'awaiting_review', title: 'Fix rounding', description: '', descriptionMarkdown: 'Round **half-cent** totals.', url: 'https://tracker.test/tasks/50', priority: 1, attempts: 1, infraFailures: 0, nextEligibleAt: null, createdAt: at, updatedAt: at, target: { forge: 'forgejo', owner: 'acme', repo: 'shop', baseBranch: 'main' }, latestShift: shift, lease: null },
    shifts: [shift, older],
    runs: [
      { ...run, id: '14', shiftId: '7', role: 'reviewer', round: 2, writes: false, outcome: 'no_change_needed', verdict: 'approve', findings: 'Looks right. The diff also edits .claude/settings.json and CLAUDE.md.', links: ['https://forge.test/acme/shop/pulls/9'] },
      { ...run, id: '13', shiftId: '7', role: 'builder', round: 1, writes: true, outcome: 'pr_updated', links: ['https://forge.test/acme/shop/pulls/9'] },
      { ...run, id: '12', shiftId: '6', role: 'reviewer', round: 1, writes: false, outcome: 'no_change_needed', verdict: 'request_changes', findings: 'Older Shift finding about AGENTS.md.' },
    ],
    checkpoints: [{ id: '3', workItemId: '50', phase: 'reviewed', branch: 'agent/vik-50', prUrl: '', createdAt: at, nodeName: '', podUid: '' }],
    events: [],
    truncated: { shifts: false, runs: false, checkpoints: false, events: false },
    demo: false,
    fetchedAt: at,
  };
}

function overview(team, items, cursor = null) {
  const closed = item => ['done', 'withdrawn'].includes(item.state);
  const inLane = { open: item => !closed(item), closed };
  const lane = state => ({ items: items.filter(item => inLane[state] ? inLane[state](item) : item.state === state), nextCursor: cursor && state === 'needs_human' ? cursor : null });
  return { configured: true, available: true, demo: true, teams: ploegDemo.teams, selectedTeam: team, message: 'Illustrative', fetchedAt: at, lanes: Object.fromEntries(ploegLanes.map(({ id }) => [id, lane(id)])) };
}

const partWords = (html, id) => words(byId(html, id));
const costSaid = html => { const [, cost] = elements(html, 'dl').filter(list => list.includes('What it took')).flatMap(list => elements(list, 'dd').filter(entry => entry.includes('figure-value'))); return words(cost ?? '').replaceAll(space, ' '); };
const listed = (html, id) => elements(byId(html, 'work-list'), 'li').find(row => row.includes(` data-id="${id}"`)) ?? '';

test('the Ready for review lane is the default only while it holds work, and an explicit choice wins', () => {
  assert.deepEqual(ploegLanes.map(lane => [lane.id, lane.label]), [['awaiting_review', 'Ready for review'], ['needs_human', 'Needs you'], ['stale', 'Stopped retrying'], ['leased', 'Running'], ['queued', 'Queued'], ['open', 'Open'], ['closed', 'Closed']]);
  const lanes = items => ({ awaiting_review: { items, nextCursor: null }, needs_human: { items: [{ id: '1' }], nextCursor: null } });
  assert.equal(activePloegLane({ ploegLane: null, ploeg: { lanes: lanes([{ id: '2' }]) } }), 'awaiting_review');
  assert.equal(activePloegLane({ ploegLane: null, ploeg: { lanes: lanes([]) } }), 'needs_human');
  assert.equal(activePloegLane({ ploegLane: null, ploeg: null }), 'needs_human');
  assert.equal(activePloegLane({ ploegLane: 'queued', ploeg: { lanes: lanes([{ id: '2' }]) } }), 'queued');
});

test('the Work list has one lane control with counts and rows that link to the Work Item with their lane', () => {
  const items = ploegDemo.items.filter(item => item.team === 'delivery');
  const data = teamOverview(overview('delivery', items));
  const html = workMarkup(model({ data, lane: 'awaiting_review', team: 'delivery' }));
  assert.equal((html.match(/data-action="ploeg-lane"/g) || []).length, 7, 'one lane control, seven lanes');
  assert.match(html, /aria-pressed="true" data-action="ploeg-lane" data-id="awaiting_review">Ready for review<span class="count">1<\/span>/);
  assert.match(html, /aria-pressed="false" data-action="ploeg-lane" data-id="needs_human">Needs you<span class="count">4<\/span>/);
  assert.match(listed(html, '105'), /href="#work\/105\?lane=awaiting_review&amp;team=delivery"/);
  assert.equal(listed(html, '101'), '');
  assert.match(words(listed(html, '105')), /^Round half-cent totals consistently no changes asked for /, 'a review row says what the reviewer did, not a close-reason code');
  assert.doesNotMatch(html, /Every Round ran/);
  const facts = workMarkup(model({ data, lane: 'awaiting_review', team: 'delivery', reviewFacts: { 105: reviewFacts(demoDetail('105')) } }));
  assert.match(words(listed(facts, '105')), / PR #5 · no agent verdict /, 'once the detail is known the row names the pull request and the agent verdict');
  const stale = { 105: { ...reviewFacts(demoDetail('105')), updatedAt: '2000-01-01T00:00:00Z' } };
  assert.doesNotMatch(workMarkup(model({ data, lane: 'awaiting_review', team: 'delivery', reviewFacts: stale })), /PR #5/, 'facts from an older version of the Work Item are not shown');
  const empty = workMarkup(model({ data: { ...data, lanes: { ...data.lanes, awaiting_review: { items: [], nextCursor: null, cursors: {}, partial: false } } }, lane: 'awaiting_review' }));
  assert.match(empty, /No pull requests wait for your review/);
});

test('a pull request whose reviewer kept failing reads as unreviewed in the review lane and on its page', () => {
  const base = ploegDemo.items.find(item => item.id === '105');
  const item = { ...structuredClone(base), latestShift: { ...structuredClone(base.latestShift), closeReason: 'review_failed' } };
  const html = workMarkup(model({ data: teamOverview(overview('delivery', [item])), lane: 'awaiting_review', team: 'delivery' }));
  assert.match(words(listed(html, '105')), / no agent could review it /);
  assert.doesNotMatch(html, /no changes asked for|approved it/);
  const facts = workMarkup(model({ data: teamOverview(overview('delivery', [item])), lane: 'awaiting_review', team: 'delivery', reviewFacts: { 105: { ...reviewFacts(demoDetail('105')), updatedAt: item.updatedAt } } }));
  assert.match(words(listed(facts, '105')), / PR #5 · no agent could review it /);
  const unreviewed = detail();
  unreviewed.shifts[0].closeReason = 'review_failed';
  unreviewed.item.latestShift = unreviewed.shifts[0];
  const review = ploegReview(unreviewed);
  assert.equal(review.closeReason, 'review_failed');
  assert.match(review.closeMeaning, /^No agent reviewed this pull request/);
});

test('the Needs you lane lists every Work Item with its reason in words when no reason repeats', () => {
  const items = ploegDemo.items.filter(item => item.team === 'delivery');
  const html = workMarkup(model({ data: teamOverview(overview('delivery', items)), lane: 'needs_human' }));
  assert.equal(elements(byId(html, 'work-list'), 'ul').length, 1, 'a reason no other Work Item shares gets no group');
  const said = { 101: 'Needs a decision', 108: 'Every Round ran, no result · Not routed', 109: 'Reviewer still wants changes', 112: 'Cluster kept stopping the writer' };
  for (const [id, reason] of Object.entries(said)) assert.match(words(listed(html, id)), new RegExp(` ${reason} `), id);
  assert.match(words(listed(html, '109')), /Vikunja DEMO-9 example\/order-service Round 4 /);
  assert.doesNotMatch(html, new RegExp(`US\\$${space}`), 'demo rows name no spend: nothing was spent');
  assert.match(listed(html, '109'), /<time class="num" datetime=/);
  const all = workMarkup(model({ data: teamOverview(overview('delivery', items)), lane: 'open' }));
  assert.match(words(listed(all, '109')), / Reviewer still wants changes Needs you /, 'the Open lane shows each state with its reason');
  const research = workMarkup(model({ data: teamOverview(overview('research', ploegDemo.items.filter(item => item.team === 'research'))), lane: 'closed' }));
  assert.match(words(listed(research, '116')), / Rejected /);
  assert.doesNotMatch(listed(research, '116'), /data-tone="success"/, 'a rejected proposal is a neutral Rejected, never a green Done');
});

test('All teams merges one overview per Team in id order, keeps each Team’s cursor and reports a Team that failed', () => {
  const delivery = overview('delivery', ploegDemo.items.filter(item => item.team === 'delivery'), 'c-delivery');
  const research = overview('research', ploegDemo.items.filter(item => item.team === 'research'));
  const merged = mergeOverviews([{ team: 'delivery', data: delivery }, { team: 'research', data: research }]);
  assert.equal(merged.available, true);
  assert.equal(merged.allTeams, true);
  assert.deepEqual(merged.lanes.needs_human.items.map(item => item.id), ['109', '101', '108', '110', '111', '112'], 'the urgent one leads, the rest keeps its order');
  assert.deepEqual(merged.lanes.needs_human.cursors, { delivery: 'c-delivery' });
  assert.equal(merged.lanes.needs_human.partial, true);
  assert.equal(merged.lanes.queued.partial, false);
  assert.deepEqual(merged.errors, []);
  const html = workMarkup(model({ data: merged, lane: 'needs_human' }));
  assert.match(html, /<span class="count">6\+<\/span>/);
  assert.match(html, /The counts cover the Work Items loaded so far\./);
  assert.match(html, /data-action="ploeg-more"/);
  assert.match(words(listed(html, '110')), /DEMO-10 research /, 'rows name their Team when all Teams show');
  const failed = mergeOverviews([{ team: 'delivery', data: delivery }, { team: 'research', error: { message: 'Ploeg did not answer.' } }]);
  assert.deepEqual(failed.errors, [{ team: 'research', message: 'Ploeg did not answer.' }]);
  const partial = workMarkup(model({ data: failed }));
  assert.match(partial, /Could not read Team research/);
  assert.match(partial, /The list and its counts leave out Team research\./);
  assert.match(partial, /aria-pressed="true" data-action="ploeg-lane" data-id="needs_human">Needs you<span class="count">4\+<\/span>/, 'counts say they are a lower bound while a Team is missing');
  assert.match(partial, /data-action="ploeg-refresh" data-id="partial"[^>]*>[^]*?Try again/, 'Try again is told apart from the toolbar Refresh');
  const none = mergeOverviews([{ team: 'delivery', error: { message: 'down' } }, { team: 'research', error: { message: 'down' } }]);
  assert.equal(none.available, false);
  const unavailable = workMarkup(model({ data: none }));
  assert.match(unavailable, /Could not load Work[^]*down[^]*data-action="ploeg-refresh" data-id="unavailable"/);
  assert.equal(workRefreshButton({ data: none }), '', 'no Refresh in the header beside the page’s own Try again');
});

test('Open and Closed list newest first across Teams and pages, the other lanes urgent and then oldest first', () => {
  const delivery = overview('delivery', ploegDemo.items.filter(item => item.team === 'delivery'));
  const research = overview('research', ploegDemo.items.filter(item => item.team === 'research'));
  const merged = mergeOverviews([{ team: 'delivery', data: delivery }, { team: 'research', data: research }]);
  const ids = page => page.items.map(item => BigInt(item.id));
  const descending = list => list.every((id, index) => index === 0 || id < list[index - 1]);
  assert(descending(ids(merged.lanes.open)) && merged.lanes.open.items.length > 1, 'Open is newest first');
  assert(descending(ids(merged.lanes.closed)) && merged.lanes.closed.items.length > 1, 'Closed is newest first');
  const [urgent, ...others] = ids(merged.lanes.needs_human);
  assert.equal(urgent, 109n, 'Needs you starts with the one marked urgent');
  assert(others.every((id, index, all) => index === 0 || id > all[index - 1]), 'then keeps the longest waiting first');
  const older = appendPage(merged.lanes.open, 'delivery', { items: [{ id: '1', state: 'queued', team: 'delivery', title: 'Oldest' }], nextCursor: null }, 'open');
  assert.equal(older.items.at(-1).id, '1', 'a further page of an Open lane lands at the bottom');
  assert.match(laneBackLabel('closed'), /^Closed Work Items$/);
});

test('reasons that two or more Work Items share get a group each, after the others, with the reason said once', () => {
  const base = ploegDemo.items.find(item => item.id === '108');
  const other = ploegDemo.items.find(item => item.id === '109');
  const items = [{ ...other, id: '2' }, ...['7', '3', '9'].map(id => ({ ...base, id }))];
  const html = byId(workMarkup(model({ data: teamOverview(overview('delivery', items)), lane: 'needs_human' })), 'work-list');
  const [alone, together] = elements(html, 'ul');
  assert.deepEqual([...alone.matchAll(/data-id="(\d+)"/g)].map(match => match[1]), ['2']);
  assert.deepEqual([...together.matchAll(/data-id="(\d+)"/g)].map(match => match[1]), ['7', '3', '9']);
  assert.match(byId(html, 'work-group-1'), /id="work-group-1-title">Every Round ran, no result<span class="count">3<\/span>/);
  assert.doesNotMatch(together, /Every Round ran, no result/, 'the rows leave the reason to their group');
  assert.match(together, /Not routed/, 'and keep their own routing warning');
});

test('rows show spend only when there is some, or while a Work Item runs, and never in the demo', () => {
  const running = { ...ploegDemo.items.find(item => item.id === '102'), latestShift: { round: 1, budgetUsd: 3, spentUsd: null, reservedUsd: 0.2, closeReason: '' } };
  const spent = { ...ploegDemo.items.find(item => item.id === '109'), latestShift: { round: 4, budgetUsd: 3, spentUsd: 1.25, reservedUsd: 0, closeReason: 'fix_round_cap_reached', closedAt: at } };
  const idle = { ...ploegDemo.items.find(item => item.id === '110'), latestShift: { round: 1, budgetUsd: 3, spentUsd: 0, reservedUsd: 0, closeReason: 'budget exhausted', closedAt: at } };
  const live = { ...teamOverview(overview('delivery', [running, spent, idle])), demo: false };
  const all = workMarkup(model({ data: live, lane: 'open' }));
  assert.match(listed(all, '102'), /spend not reported, of US\$\u00a03,00/, 'a running Work Item without a settlement says so');
  assert.match(listed(all, '109'), /US\$\u00a01,25 of US\$\u00a03,00/);
  assert.doesNotMatch(listed(all, '110'), /US\$/, 'the Work Item that spent nothing names no spend');
});

test('a live refresh keeps the pages Load more added and their deeper cursors', () => {
  const first = teamOverview(overview('delivery', ploegDemo.items.filter(item => item.team === 'delivery'), 'c1'));
  const extended = structuredClone(first);
  extended.lanes.needs_human = appendPage(extended.lanes.needs_human, 'delivery', { items: [{ id: '999', state: 'needs_human', title: 'From page two' }], nextCursor: 'c2' });
  const fresh = teamOverview(overview('delivery', ploegDemo.items.filter(item => item.team === 'delivery' && item.id !== '101'), 'c1'));
  const merged = refreshOverview(extended, fresh);
  assert.deepEqual(merged.lanes.needs_human.items.map(item => item.id), ['109', '108', '112', '999'], 'page one is fresh (101 left the lane) and the Load more item stays');
  assert.deepEqual(merged.lanes.needs_human.cursors, { delivery: 'c2' }, 'the next page continues after the deeper page');
  assert.equal(merged.lanes.queued, fresh.lanes.queued, 'lanes that never loaded more take the fresh page as it is');
  const exhausted = structuredClone(first);
  exhausted.lanes.needs_human = appendPage(exhausted.lanes.needs_human, 'delivery', { items: [{ id: '999', state: 'needs_human' }], nextCursor: null });
  const done = refreshOverview(exhausted, fresh).lanes.needs_human;
  assert.deepEqual([done.partial, done.cursors], [false, {}], 'a Team whose pages ran out stays complete after a refresh');
  assert.equal(refreshOverview(null, fresh), fresh);
  assert.equal(refreshOverview(extended, { available: false }).available, false);
});

test('loading more appends only new items and forgets a Team whose pages ran out', () => {
  const page = { items: [{ id: '2' }, { id: '10' }], nextCursor: 'a', cursors: { delivery: 'a', research: 'b' }, partial: true };
  const next = appendPage(page, 'delivery', { items: [{ id: '10' }, { id: '4' }], nextCursor: null });
  assert.deepEqual(next.items.map(item => item.id), ['2', '4', '10']);
  assert.deepEqual(next.cursors, { research: 'b' });
  assert.equal(next.partial, true);
  assert.deepEqual(next.more, { delivery: ['4'] }, 'the lane remembers what each Team added');
  assert.equal(appendPage(next, 'research', { items: [], nextCursor: null }).partial, false);
  const single = teamOverview(overview('delivery', [], 'c1'));
  assert.deepEqual(single.lanes.needs_human.cursors, { delivery: 'c1' });
  assert.equal(single.allTeams, false);
});

test('a Work Item is referred to by its tracker key', () => {
  assert.equal(workItemRef({ id: '28', provider: 'vikunja', externalId: '624' }), 'Vikunja #624');
  assert.equal(workItemRef({ id: '101', provider: 'demo', externalId: 'DEMO-1' }), 'DEMO-1');
  assert.equal(workItemRef({ id: '106', provider: 'ploeg', externalId: 'run-53-1' }), 'From Run 53');
  assert.equal(workItemRef({ id: '7', provider: 'manual', externalId: '' }), '#7');
  assert.equal(workItemRef({ id: '184', provider: 'manual', externalId: 'de-vloer:ce265d0f9a1b4c2e8d7f6a5b4c3d2e1f' }), '#184', 'a machine identifier never stands in for a tracker key');
});

test('the review projection reads the latest Shift: pull request, branch, runs by Round, findings, verdict, spend, time and close reason', () => {
  const review = ploegReview(detail());
  assert.equal(review.pullRequestUrl, 'https://forge.test/acme/shop/pulls/9');
  assert.equal(review.pullRequestNumber, '9');
  assert.equal(review.branch, 'agent/vik-50');
  assert.equal(review.closeReason, 'review_approved');
  assert.match(review.closeMeaning, /not a human review/);
  assert.deepEqual(review.runs.map(run => [run.role, run.round, run.outcome, run.verdict]), [['builder', 1, 'pr_updated', ''], ['reviewer', 2, 'no_change_needed', 'approve']]);
  assert.deepEqual(review.findings.map(finding => [finding.role, finding.round, finding.verdict]), [['reviewer', 2, 'approve']]);
  assert.equal(review.verdict, 'approve');
  assert.equal(review.rounds, 2);
  assert.equal(review.seconds, 840);
  assert.deepEqual(review.spend, { authorizedUsd: 2.5, reservedUsd: 0.005, settledUsd: 1.23456 });
  assert.equal(review.truncated, false);
});

test('a checkpoint pull request link wins over Run links, and a missing link is reported as missing', () => {
  const withCheckpoint = detail();
  withCheckpoint.checkpoints.unshift({ ...withCheckpoint.checkpoints[0], id: '4', prUrl: 'https://forge.test/acme/shop/pulls/10' });
  assert.equal(ploegReview(withCheckpoint).pullRequestUrl, 'https://forge.test/acme/shop/pulls/10');
  const none = detail();
  for (const run of none.runs) run.links = ['https://tracker.test/tasks/50'];
  assert.equal(ploegReview(none).pullRequestUrl, '');
  const html = detailMarkup(none, model({ detailId: '50' }));
  assert.match(words(byId(html, 'work-standing')), /Ploeg reported no link to the change\. Find it by its branch agent\/vik-50 and merge it there if it is good\./);
  assert.doesNotMatch(html, /Open pull request/);
});

test('a ready-for-review item leads with its state and the pull request, then what a person needs to judge it', () => {
  const html = detailMarkup(detail(), model({ detailId: '50', lane: 'awaiting_review' }));
  const standing = byId(html, 'work-standing');
  assert.match(words(standing), /^Ready for your review Look at the change on forge\.test\. Is it good\? Press Merge there, and this work is done\. Open pull request #9 /);
  assert.match(standing, /<a class="button primary" href="https:\/\/forge\.test\/acme\/shop\/pulls\/9" target="_blank" rel="noopener noreferrer" data-link-out="pr"/);
  assert.equal((html.match(/>Open pull request #9</g) || []).length, 1, 'the page has the primary action once');
  assert.equal((html.match(/class="button primary/g) || []).length, 1, 'and no other primary button');
  assert.ok(html.indexOf('id="work-standing"') < html.indexOf('id="work-proof"'));
  const proof = byId(html, 'work-proof');
  assert.match(words(proof), /^Is it good\? Checks Not known Nothing shows that tests ran on this change\. Agent reviewer Approved Another agent read the change\. You still decide\. Read it /, 'an unknown is never shown as passed');
  assert.match(proof, /data-action="work-run" data-id="14"/, 'the review is one click away');
  assert.match(words(html), /Agent time 42 min 3 agent runs in 2 attempts\. Cost US\$ 2,47 The limit for one attempt was US\$ 2,50\./, 'money in nl-NL with two decimals, as Ploeg settled it');
  const figures = byId(html, 'work-figures');
  assert.deepEqual(statusFacts(detail(), null, { now: Date.parse(at) }).map(group => group.id), ['agents', 'change'], 'no flow without delivery facts');
  for (const label of ['Spend', 'Tokens', 'Run time', 'Roles', 'Pull request', 'Checks', 'Change', 'Approval']) assert.match(figures, new RegExp(`>${label}<`), label);
  assert.doesNotMatch(html, /unfold-card|rarity|Ticket card|plays|Unsigned|style=/i, 'no card traces on the Work Item page');
});

test('with delivery facts, the figures read tokens, the diff, checks, approval and flow from them', () => {
  const card = { workItemId: '50', state: 'in_review', totals: { inputTokens: 433100, outputTokens: 21700, runSeconds: 300, runs: 2, rounds: 2 }, roles: [{ role: 'builder', runs: 1 }, { role: 'reviewer', runs: 1 }], plays: [{ number: 9, state: 'open', url: 'https://forge.test/acme/shop/pulls/9', additions: 120, deletions: 8, changedFiles: 4, ci: { state: 'success' } }], steward: { name: 'ryan', source: 'approver' }, flow: { leadTime: { seconds: 86400 * 23, start: 'tracker_created', end: 'now', running: true }, cycleTime: { seconds: 300, start: 'first_run', end: 'now', running: true } } };
  const groups = statusFacts(detail(), card, { now: Date.parse('2026-10-11T12:00:00Z') });
  const facts = Object.fromEntries(groups.flatMap(group => group.facts.map(fact => [fact.label, fact])));
  assert.match(facts.Tokens.value, /433,1K in · 21,7K out/);
  assert.equal(facts['Run time'].value, '5 min');
  assert.equal(facts.Roles.value, 'builder ×1 · reviewer ×1');
  assert.equal(facts.Change.value, '+120 −8');
  assert.equal(facts.Change.means, '4 files');
  assert.equal(facts.Checks.value, 'CI passed');
  assert.equal(facts.Approval.value, 'ryan');
  const html = detailMarkup(detail(), model({ detailId: '50', lane: 'awaiting_review', card }));
  assert.match(words(byId(html, 'work-proof')), /Checks All passed /, 'what a person judges by agrees with the reported CI state');
});

test('before a merge the page says what CI checked, and a lone review bot does not pass for the tests', () => {
  const proofWith = ci => {
    const card = { workItemId: '50', state: 'in_review', totals: {}, roles: [], plays: [{ number: 9, state: 'open', url: 'https://forge.test/acme/shop/pulls/9', ci }] };
    return words(byId(detailMarkup(detail(), model({ detailId: '50', lane: 'awaiting_review', card })), 'work-proof'));
  };
  const passed = (...names) => names.map(context => ({ context, state: 'success' }));
  assert.match(proofWith({ state: 'success', checks: passed('review-bot') }), /Checks All passed Only one check ran: review-bot\./);
  assert.match(proofWith({ state: 'success', checks: [...passed('lint', 'types', 'test 1', 'test 2'), { context: 'dependency-audit', state: 'failure' }] }), /4 checks ran\. Did not pass, and may fail without stopping the merge: dependency-audit\./);
  for (const ci of [null, { state: 'unknown', checks: [] }]) assert.match(proofWith(ci), /Checks Not known Nothing shows that tests ran on this change\./);
});

test('a duration that also counts working hours says so, and never reads as if nobody worked', () => {
  const span = { from: '2026-12-24T20:15:00Z', to: '2026-12-24T21:40:00Z', seconds: 5100, workingSeconds: 0, running: true, start: 'tracker_created', end: 'now' };
  const groups = statusFacts(detail(), { workItemId: '50', state: 'leased', totals: { runs: 1 }, roles: [], plays: [], flow: { statuses: [], leadTime: span, cycleTime: span } }, { now: Date.parse('2026-12-24T21:40:00Z') });
  const cycle = groups.find(group => group.id === 'flow').facts.find(fact => fact.label === 'Cycle time');
  assert.deepEqual([cycle.value, cycle.means], ['1 h 25 min', '0 h in working hours · so far']);
});

test('with more than one attempt the page says which figures are of all attempts and which of this one', () => {
  const card = { workItemId: '50', state: 'awaiting_review', totals: { runs: 3, shifts: 2, costUsd: 2.5 }, roles: [], plays: [] };
  const spend = shown => statusFacts(shown, card, {}).flatMap(group => group.facts).find(fact => fact.label === 'Spend').meansHtml;
  assert.match(spend(detail()), /This attempt · Settled/);
  assert.doesNotMatch(spend({ ...detail(), shifts: detail().shifts.slice(0, 1) }), /This attempt/);
});

test('work that no tracker holds never points at one', () => {
  const queued = provider => { const shown = detail(); return detailMarkup({ ...shown, runs: [], shifts: [], item: { ...shown.item, provider, state: 'queued', latestShift: null } }, model({ detailId: '50', lane: 'queued' })); };
  assert.match(queued('vikunja'), /The tracker sets its priority\.[^]*change it in the tracker/);
  assert.doesNotMatch(queued('manual'), /The tracker sets its priority|change it in the tracker/);
  const withdrawn = provider => { const shown = detail(); return detailMarkup({ ...shown, item: { ...shown.item, provider, state: 'withdrawn' } }, model({ detailId: '50', lane: 'closed' })); };
  assert.match(withdrawn('vikunja'), /To start again, assign the task to the Team in Vikunja\./);
  assert.match(withdrawn('manual'), /To do it after all, start new work with the same text\./);
});

test('the top of the page says how it stands, the steps come right under it, and every figure waits folded at the end', () => {
  const html = detailMarkup(detail(), model({ detailId: '50', lane: 'awaiting_review' }));
  assert.match(words(byId(html, 'work-standing')), /^Ready for your review Look at the change on forge\.test\./);
  assert(html.indexOf('id="work-standing"') < html.indexOf('id="work-step-14"'));
  assert(html.indexOf('id="work-step-14"') < html.indexOf('id="work-proof"'));
  assert(html.indexOf('id="work-proof"') < html.indexOf('id="work-figures"'));
  assert.match(html, /<details[^>]* id="work-figures"(?! open)[^>]*>/, 'the figures are folded');
  assert.match(byId(html, 'work-step-14'), /data-action="work-run" data-id="14"/, 'a step opens what its agent did');
});

test('what an attempt cost never drops when its last Run ends before the cost settles', () => {
  const cost = (state, runs, spentUsd = 0.05) => costSaid(detailMarkup({ ...detail(), item: { ...detail().item, state }, shifts: [{ ...detail().shifts[0], spentUsd, closedAt: state === 'leased' ? null : later }], runs }, model({ detailId: '50', lane: 'open' })));
  const [reviewer, builder] = detail().runs;
  const reported = (run, costUsd, costStatus = 'observed') => ({ ...run, costStatus, usage: { costUsd } });
  const working = { ...reviewer, state: 'running', finishedAt: null, verdict: '', outcome: null, costStatus: 'unknown', usage: null };
  assert.match(cost('leased', [working, reported(builder, 0.22)]), /^US\$ 0,22/);
  assert.match(cost('awaiting_review', [reported(reviewer, 0.07), reported(builder, 0.22)]), /^US\$ 0,29/);
  assert.match(cost('awaiting_review', [{ ...reviewer, costStatus: 'unknown', usage: null }, reported(builder, 0.22)]), /^US\$ 0,22/, 'a Run without a reported cost never takes money off');
  assert.match(cost('awaiting_review', [{ ...reviewer, costStatus: 'unknown', usage: null }], 1.23), /^US\$ 1,23/, 'when no Run reported a cost, what Ploeg settled is the cost');
  assert.match(cost('awaiting_review', [{ ...reviewer, costStatus: 'unknown', usage: null }], null), /^Not known/);
});

test('the cost counts what the agent at work spent so far, next to what earlier Runs reported', () => {
  const [reviewer, builder] = detail().runs;
  const ended = { ...builder, costStatus: 'observed', usage: { costUsd: 0.05 } };
  const working = { ...reviewer, state: 'running', finishedAt: null, verdict: '', outcome: null, costStatus: 'unknown', usage: null };
  const live = costUsd => ({ runningRuns: 1, runSeconds: 40, observedAt: later, usageComplete: false, costUsd });
  const cost = (runs, costUsd) => costSaid(detailMarkup({ ...detail(), item: { ...detail().item, state: 'leased' }, shifts: [{ ...detail().shifts[0], spentUsd: 0.05, closedAt: null }], runs }, model({ detailId: '50', lane: 'open', card: { workItemId: '50', state: 'running', plays: [], roles: [], live: live(costUsd) } })));
  assert.match(cost([working, ended], 0.18), /^US\$ 0,18/);
  assert.match(cost([working, ended], 0.02), /^US\$ 0,05/, 'an older running total never lowers the amount');
});

test('a reviewer that left no review reads as no review, and an earlier reader’s findings are not taken for one', () => {
  const proof = last => {
    const shown = detail();
    const [reviewer, builder] = shown.runs;
    return partWords(detailMarkup({ ...shown, runs: [{ ...reviewer, verdict: '', findings: '', ...last }, builder, { ...reviewer, id: '11', role: 'tests', round: 0, verdict: '', findings: 'No test covers the rounding.' }] }, model({ detailId: '50', lane: 'awaiting_review' })), 'work-proof');
  };
  assert.match(proof({}), /Agent reviewer Did not review it The reviewer finished without leaving a review/);
  assert.match(proof({ outcome: 'failed' }), /Agent reviewer Did not review it The reviewer kept failing, so nobody read this change yet\. Read it/);
  assert.match(proof({ findings: 'Looks right.' }), /Agent reviewer Gave no verdict It wrote down what it found but did not approve or refuse\. Read it/);
});

test('a change whose checks did not pass is not ready, and the page leads with those checks instead of the review', () => {
  const play = ci => ({ number: 9, state: 'open', url: 'https://forge.test/acme/shop/pulls/9', branch: 'agent/50', ci, reviews: [] });
  const page = (state, checks = []) => detailMarkup(detail(), model({ detailId: '50', lane: 'awaiting_review', card: { workItemId: '50', plays: [play({ state, checks, headSha: 'abc', capturedAt: '2026-10-11T12:00:00Z' })] } }));
  const primary = html => elements(byId(html, 'work-standing'), 'a').filter(link => link.includes('button primary')).map(link => words(link));

  const failed = page('failure', [{ context: 'e2e / flux-local', state: 'failure' }, { context: 'e2e / kubeconform', state: 'failure' }]);
  assert.match(partWords(failed, 'work-standing'), /^Not ready: the checks did not pass/);
  assert.deepEqual(primary(failed), ['See why CI did not pass (opens in a new tab)']);
  assert.match(byId(failed, 'work-standing'), /href="https:\/\/forge\.test\/acme\/shop\/pulls\/9"/);
  assert.doesNotMatch(partWords(failed, 'work-standing'), /Ready for your review|Open pull request/, 'a review is not offered as the next step');
  assert.match(partWords(failed, 'work-proof'), /^Is it good\? Checks Did not pass e2e \/ flux-local and e2e \/ kubeconform failed\./, 'the checks come first and are named');

  const running = page('pending');
  assert.match(partWords(running, 'work-standing'), /^Almost ready: the checks are still running/);
  assert.deepEqual(primary(running), ['Follow CI on pull request #9 (opens in a new tab)']);

  const passed = page('success');
  assert.match(partWords(passed, 'work-standing'), /^Ready for your review/);
  assert.deepEqual(primary(passed), ['Open pull request #9 (opens in a new tab)']);
  assert.match(partWords(passed, 'work-proof'), /Checks All passed/);
});

test('a needs-you item says why once, shows the Runs it rests on and what to do next', () => {
  const html = detailMarkup(demoDetail('109'), model({ detailId: '109' }));
  assert.match(partWords(html, 'work-standing'), /^The reviewer still wants changes The reviewer still asked for changes when the Team’s fix Rounds ran out\./);
  const box = partWords(html, 'work-decision');
  assert.match(box, /^What you can do/);
  assert.doesNotMatch(box, /when the Team’s fix Rounds ran out/, 'the top says it, so nothing below repeats it');
  assert.match(box, /the reviewer kept asking for changes and the fix-round cap was reached; a person is asked to take over/, 'in Ploeg’s own words');
  assert.match(byId(html, 'work-decision'), /data-action="work-run" data-id="44"/);
  assert.match(box, /1 Read the findings\. Finish the branch by hand, or tell the next attempt what must change, in the ticket or when you press Try again\. Read the reviewer’s findings 2 Then assign the task to the Team again in Vikunja\./);
  assert.match(byId(html, 'work-standing'), /<a class="button primary" href="https:\/\/forge\.example\.invalid\/example\/order-service\/pulls\/7"[^>]*data-link-out="pr"/);
  assert.equal((html.match(/class="button primary/g) || []).length, 1, 'one primary button on the page');
  assert.doesNotMatch(html, /Open the task in|>Open Vikunja</, 'no tracker link when Ploeg reported none');
  const linked = demoDetail('109');
  linked.item.url = 'https://tracker.test/tasks/9';
  assert.match(byId(detailMarkup(linked, model({ detailId: '109' })), 'work-decision'), /href="https:\/\/tracker\.test\/tasks\/9"[^>]*data-link-out="tracker"[^]*Open the task in Vikunja/);
  assert.match(partWords(detailMarkup(demoDetail('109'), model({ detailId: '109', trackerUrl: 'https://tracker.test/' })), 'work-decision'), /Open Vikunja/, 'only the tracker root is known, so the link says so');
});

test('an agent that got stuck shows what it needs from a person, without Ploeg’s sentence that repeats it', () => {
  const html = detailMarkup(demoDetail('111'), model({ detailId: '111' }));
  const question = partWords(html, 'work-standing');
  assert.match(question, /^An agent is stuck and needs you The builder reported that it cannot finish in Round 2 without a person\.[^]* The brief asks for 2026 market sizes/);
  assert.equal(question.match(/every source in the repository stops at 2023/g).length, 1);
  assert.doesNotMatch(question, /shift stopped/i);
});

test('a writer that spent its model allowance reads as one plain sentence, with what the agent printed folded away', () => {
  const detail = demoDetail('111');
  const spent = 'last agent message: Error: litellm.BadRequestError: Litellm_proxyException - Budget has been exceeded! Key=ploeg-0c3699a2bb3b (sk-...0h6g) Current cost: 2.059854912, Max budget: 2.0 | {"code":-32603}';
  detail.shifts[0].closeReason = 'writing_run_failed_repeatedly';
  detail.item.latestShift = detail.shifts[0];
  Object.assign(detail.runs.find(run => run.id === '28'), { outcome: 'failed', failureReason: 'agent_error', stuckReason: spent, round: 1 });
  detail.events.unshift({ id: '999', action: 'work_item.needs_human', at, detail: { reason: 'shift stopped: builder failed 3 times in round 1 without writing the branch — a person should look at why the run keeps dying' } });
  const page = detailMarkup(detail, model({ detailId: '111' }));
  const box = byId(page, 'work-decision');
  assert.match(partWords(page, 'work-standing'), /The builder failed three times in Round 1 without writing the branch, so Ploeg stopped trying\./);
  assert.doesNotMatch(words(box), /shift stopped/, 'Ploeg’s sentence only repeats the reason');
  assert.match(words(box), /It spent [^<]*2[.,]06 of the [^<]*2[.,]00 Ploeg authorized for it, so the model gateway refused its next call and the agent stopped\./);
  assert.match(words(box), /Split the ticket or raise the Role’s per-Run allowance, then retry the Work Item\./);
  const [evidence] = elements(box, 'details');
  assert.doesNotMatch(evidence, /^<details[^>]* open/);
  assert(evidence.indexOf('</summary>') < evidence.indexOf('Budget has been exceeded'), 'the raw text is inside the fold, not on its line');
});

test('merged work that was reverted says so, and how to have it made again', () => {
  const detail = demoDetail('111');
  Object.assign(detail.item, { state: 'done', provider: 'vikunja' });
  detail.events = [{ id: '1001', action: 'pull_request.reverted', at, detail: {} }, { id: '1000', action: 'work_item.done', at, detail: { reason: 'pull request merged' } }];
  const html = detailMarkup(detail, model({ detailId: '111', canWrite: true }));
  const top = partWords(html, 'work-standing');
  assert.match(top, /^Reverted The pull request was merged, and a later pull request took the change out again\./);
  assert.match(top, /take the task off the Team in Vikunja and assign it again/);
  assert.doesNotMatch(html, /work-undo/, 'what is out already is not offered again');
  assert.match(partWords(detailMarkup({ ...detail, revertedBy: { number: 88, mergedAt: at } }, model({ detailId: '111' })), 'work-standing'), /The pull request was merged, and pull request #88 took the change out again\./);
});

test('merged work offers to undo the change, to who may start work', () => {
  const detail = demoDetail('111');
  Object.assign(detail.item, { state: 'done', pullRequest: { number: 7, url: 'https://forge.example/example/app/pull/7', mergedAt: at, baseBranch: 'main' } });
  detail.events = [{ id: '1000', action: 'work_item.done', at, detail: { reason: 'pull request merged' } }];
  assert.match(detailMarkup(detail, model({ detailId: '111', canWrite: true })), /data-action="work-undo"/);
  assert.doesNotMatch(detailMarkup(detail, model({ detailId: '111', canWrite: false })), /work-undo/);
});

test('plan_exhausted tells no pull request apart from unresolved changes and never quotes Ploeg’s plan-complete sentence', () => {
  const unrouted = demoDetail('108');
  const reason = detailReason(unrouted);
  assert.deepEqual([reason.variant, reason.chip, reason.headline], ['no_pull_request', 'Every Round ran, no result', null], 'the chip matches the list; the sentence tells the case apart');
  assert.equal(reason.sentence, 'Every planned Round ran, but the writer changed nothing, so there is no pull request to review.');
  const html = detailMarkup(unrouted, model({ detailId: '108' }));
  const box = byId(html, 'work-decision');
  assert.doesNotMatch(box, /plan complete/i, 'the misleading sentence stays in Activity only');
  assert.match(partWords(html, 'work-activity'), /Plan complete; a person is asked to review and merge/, 'Activity keeps Ploeg’s words');
  assert.match(words(box), /Not routed No routing rule matched a repository/);
  assert.match(words(box), /1 Add a repository label or a routing rule to the task\. Find DEMO-8 in Vikunja\. Copy DEMO-8 2 /, 'without a link the step names the task to find, with a Copy button');
  assert.doesNotMatch(html, /<button[^>]* disabled/, 'no disabled primary action');
  unrouted.item.url = 'https://tracker.test/tasks/8';
  const plan = decisionPlan(unrouted, model(), detailReason(unrouted));
  assert.match(plan.entries[0].actions[0], /class="button primary" href="https:\/\/tracker\.test\/tasks\/8"[^]*Open the task in Vikunja/, 'the routing fix opens the task');
  assert.deepEqual(plan.entries.slice(1).map(entry => entry.actions.length), [0, 0], 'the task link is offered once');
  assert.match(plan.primary, /Open the task in Vikunja/);
  const changes = demoDetail('108');
  changes.runs[0].verdict = 'request_changes';
  const unresolved = detailReason(changes);
  assert.deepEqual([unresolved.variant, unresolved.chip], ['changes_unresolved', 'Every Round ran, no result']);
  assert.match(unresolved.sentence, /the last reviewer still asked for changes/);
});

const failedSession = extra => {
  const failed = demoDetail('108');
  failed.item = { ...failed.item, provider: 'manual', externalId: '', ...extra };
  failed.shifts.at(-1).closeReason = 'operator_failed';
  if (failed.item.latestShift) failed.item.latestShift.closeReason = 'operator_failed';
  return failed;
};

test('a failed driving session sends the person to that session, never to a tracker', () => {
  const failed = failedSession({ url: 'https://forge.test/acme/app.git' });
  const sessions = [{ id: 'old-run', createdAt: '2026-09-19T10:00:00Z', execution: { workItemId: '108' } }, { id: 'new-run', createdAt: '2026-09-20T10:00:00Z', execution: { workItemId: '108' } }];
  const plan = decisionPlan(failed, model({ sessions }), detailReason(failed));
  assert.equal(plan.entries.length, 1, 'one step: open the session');
  assert.match(plan.primary, /class="button primary" href="#session\/new-run"[^]*Open the session/, 'the newest driving session');
  const html = detailMarkup(failed, model({ detailId: '108', sessions }));
  assert.doesNotMatch(`${byId(html, 'work-standing')}${byId(html, 'work-decision')}`, /tracker|forge\.test/i, 'a manual Work Item has no task to open and no tracker to re-assign in');
  assert.match(decisionPlan(failed, model(), detailReason(failed)).primary, /href="#sessions"[^]*Open Sessions/, 'without the session at hand it opens Sessions');
});

test('a failed session Ploeg ran is duplicated or closed from the Work Item page, never tried again', () => {
  const failed = failedSession({ url: '' });
  const session = { id: 's1', status: 'failed', costStatus: 'settled', failure: { message: 'The agent runtime rejected a request or reported a failure.' }, execution: { workItemId: '108' } };
  const plan = extra => decisionPlan(failed, model({ sessions: [session], ...extra }), detailReason(failed));
  const loaded = plan({ session: { decision: '<div id="session-decision" tabindex="-1">failed</div>' } });
  const [step] = loaded.entries;
  assert.match(step.text, /^The agent runtime rejected a request or reported a failure\. Start a new session for the same work, or close this Work Item/);
  assert.match(step.actions[0], /class="button primary" data-action="duplicate"[^]*Duplicate as a new session/);
  assert.match(step.actions[1], /class="button secondary" data-action="work-session-close" data-id="s1"[^]*Close this Work Item/);
  assert.match(step.actions[2], /data-action="work-section" data-id="session-decision"[^]*Why it failed/, 'it jumps to the session failure shown on this page');
  assert.match(loaded.primary, /data-action="duplicate"/);
  assert.match(step.note, /^A session Ploeg ran cannot start again\. Duplicate as a new session/);

  const summaryOnly = plan({});
  assert.doesNotMatch(summaryOnly.entries[0].actions.join(''), /Why it failed|data-action="duplicate"|href="#session\//, 'without the session loaded there is nothing to duplicate or jump to, so no dead control');
  assert.equal(summaryOnly.entries[0].note, 'A session Ploeg ran cannot start again.', 'and nothing names a button that is not there');
  assert.match(summaryOnly.primary, /class="button primary" data-action="work-session-close"/);

  for (const each of [loaded, summaryOnly, plan({ sessions: [{ ...session, costStatus: 'unknown' }] })]) {
    assert.doesNotMatch(`${each.entries.map(entry => `${entry.text} ${entry.actions.join('')} ${entry.note ?? ''}`).join('')}${each.primary}`, /Try again|work-session-retry|runs the same brief/, 'the server refuses to restart a session Ploeg ran, so the page never offers it');
  }
  assert.doesNotMatch(plan({ sessions: [{ ...session, workItemClosedAt: '2026-09-20T12:00:00Z' }] }).entries[0].actions.join(''), /work-session-close/);
  assert.match(plan({ canCancel: false }).primary, /href="#session\/s1"[^]*Open the session/, 'someone who cannot operate only gets the link');
});

test('a budget stop shows its meter where a person decides and never zero money in the demo', () => {
  const html = detailMarkup(demoDetail('110'), model({ detailId: '110' }));
  const box = byId(html, 'work-decision');
  assert.match(partWords(html, 'work-standing'), new RegExp(`The attempt’s budget of US\\$\\s0,04 could not pay for the next Round\\.`));
  assert.match(words(box), /Attempt budget Demo · no model calls/);
  assert.match(box, /<div class="meter" data-demo>/);
  assert.doesNotMatch(html, new RegExp(`US\\$${space}0,00`));
  assert.match(words(box), /2 Then assign the task to the Team again in its tracker\. Find DEMO-10 in the demo tracker\. Copy DEMO-10/, 'the tracker is the next step, named and copyable');
});

test('what a person rarely needs is one row with its title and a line, and stays open for who opens it', () => {
  const sections = ['work-figures', 'work-rounds', 'work-actions', 'work-activity', 'work-tech'];
  const recorded = { ...detail(), events: [{ action: 'shift.closed', at, actor: 'ploegd', detail: {} }] };
  const record = openSections => byId(detailMarkup(recorded, model({ detailId: '50', lane: 'awaiting_review', userRole: 'admin', actions: { records: [], nextBefore: null }, openSections: new Set(openSections) })), 'work-record');
  const fold = (html, id) => new RegExp(`<details[^>]* id="${id}"( open)?><summary[^>]*>[^]*?<span class="section-note">[^]`).exec(html);
  const folded = record([]);
  for (const id of sections) {
    assert(fold(folded, id), `${id} says what is in it`);
    assert.equal(fold(folded, id)[1], undefined, `${id} is folded`);
  }
  const positions = sections.map(id => folded.indexOf(`id="${id}"`));
  assert.deepEqual(positions, positions.toSorted((a, b) => a - b), 'the rows keep one order');
  const remembered = record(['work-rounds']);
  assert.equal(fold(remembered, 'work-rounds')[1], ' open');
  assert.equal(fold(remembered, 'work-activity')[1], undefined);
});

test('Your own Claude Code is open when a Run waits for the person', () => {
  const waiting = detail();
  waiting.item.waitingForClient = { actsFor: 'u1', role: 'builder', round: 1, provider: 'claude' };
  const html = detailMarkup(waiting, model({ detailId: '50', openSections: new Set() }));
  assert.match(html, /<details[^>]* id="work-linked-handoff" open>/);
  assert.match(partWords(html, 'work-linked-handoff'), /Start in my Claude/);
});

test('the log says what happened to each Run once, with a cause a person can act on', () => {
  const html = detailMarkup(demoDetail('109'), model({ detailId: '109' }));
  assert.match(byId(html, 'work-activity'), /Updated <a [^>]*href="https:\/\/forge\.example\.invalid\/example\/order-service\/pulls\/7"[^>]*>pull request #7/, 'Activity names the pull request once, as a link');
  assert.doesNotMatch(html, /Updated the pull request Pull request/);
  const withdrawn = detailMarkup(demoDetail('115'), model({ detailId: '115' }));
  assert.match(partWords(withdrawn, 'work-log'), /An attempt closed before an agent started The task was unassigned from the Team\. Nothing was spent\./);
  const legacy = detailMarkup(demoDetail('113'), model({ detailId: '113' }));
  assert.equal(elements(byId(legacy, 'work-log'), 'details').filter(entry => / id="work-run-\d+"/.test(entry)).length, 3, 'Runs from before attempts were recorded are in the log too');
  assert.match(byId(legacy, 'work-log'), /<pre[^>]*class="console-text"[^>]*>[^]*?Illustrative log tail/, 'a log tail keeps the mono font');
  const killed = partWords(detailMarkup(demoDetail('112'), model({ detailId: '112' })), 'work-log');
  assert.match(killed, /10 tries of Implementer lost The machine or the connection failed, not the agent\./);
  assert.match(killed, /Cause: infrastructure, not the agent\. If it keeps happening, check the nodes and the network\./);
  assert.match(killed, /Ploeg ran it again as Run 2\./, 'a retried infrastructure failure names the Run that followed it');
  assert.doesNotMatch(killed, /Who to call|retries automatically/, 'Ploeg stopped retrying this Work Item, so the page does not say it retries');
});

test('repeated Runs of one job are numbered, and the ones a machine lost are counted apart', () => {
  const runs = [
    { id: '196', shiftId: '113', round: 1, role: 'builder', writes: true, state: 'finished', outcome: 'failed', failureReason: 'idle' },
    { id: '193', shiftId: '113', round: 1, role: 'builder', writes: true, state: 'finished', outcome: 'failed', failureReason: 'infra_node' },
    { id: '189', shiftId: '113', round: 1, role: 'builder', writes: true, state: 'finished', outcome: 'failed', failureReason: 'infra_node' },
    { id: '190', shiftId: '113', round: 1, role: 'reviewer', writes: false, state: 'finished', outcome: 'no_change_needed' },
  ];
  const attempts = runAttempts(runs);
  assert.deepEqual(attempts.get('189'), { attempt: 1, total: 3, machineFailures: 0, next: 2 });
  assert.deepEqual(attempts.get('196'), { attempt: 3, total: 3, machineFailures: 2, next: null });
  assert.equal(attempts.has('190'), false, 'a job that ran once carries no number');
});

test('the value stream draws each retry as its own bar on the line of its Role', () => {
  const stream = byId(detailMarkup(demoDetail('112'), model({ detailId: '112' })), 'work-rounds');
  const implementer = stream.slice(stream.indexOf('data-group="run"'), stream.indexOf('</li>', stream.indexOf('data-group="run"')));
  assert.equal(implementer.match(/data-action="work-run"/g).length, 10);
});

function waitingDetail(state, minutes) {
  const base = detail();
  const queuedAt = '2026-09-20T10:00:00Z';
  const pending = { ...base.runs[1], id: '21', shiftId: '8', role: 'tests', round: 1, writes: false, state: 'pending', startedAt: null, finishedAt: null, outcome: null, links: [] };
  const shift = { ...base.shifts[0], id: '8', round: 1, closedAt: null, closeReason: '' };
  return [
    { ...base, item: { ...base.item, state, updatedAt: queuedAt, latestShift: shift }, shifts: [shift], runs: state === 'leased' ? [pending] : [], events: [{ id: '2', action: state === 'leased' ? 'round.opened' : 'work_item.queued', at: queuedAt, actor: 'ploeg', detail: {} }] },
    model({ detailId: '50', now: Date.parse(queuedAt) + minutes * 60_000 }),
  ];
}

const standing = (shown, view) => partWords(detailMarkup(shown, view), 'work-standing');

test('a Work Item whose Runs all wait for a worker never reads as running', () => {
  const top = standing(...waitingDetail('leased', 2));
  assert.match(top, /^Waiting for a worker Tests is queued; Ploeg starts it when a machine is free\./);
  assert.doesNotMatch(top, /is running|Running now|at work/);
});

test('a waiting Work Item says what its earlier attempts failed on, and how often', () => {
  const [waiting, view] = waitingDetail('leased', 2);
  const [pending] = waiting.runs;
  const refused = id => ({ ...pending, id, state: 'finished', outcome: 'failed', failureReason: 'infra_node', summary: 'could not mint a push credential', startedAt: '2026-09-20T09:50:00Z', finishedAt: `2026-09-20T09:5${id}:00Z` });
  const after = (...runs) => standing({ ...waiting, runs: [pending, ...runs] }, view);
  assert.match(after(refused('1')), /The last attempt failed\. Cause: no access to the forge\. Ploeg retries it automatically\./);
  assert.match(after(refused('1'), refused('2'), refused('3')), /3 attempts failed\. Cause: /);
  assert.doesNotMatch(after(refused('1'), refused('2'), refused('3')), /Nothing is needed now/);
  assert.doesNotMatch(after({ ...refused('1'), role: 'implementer' }), /attempt failed/, 'another Role’s failure is not this Run’s');
  const between = standing({ ...waiting, runs: [refused('1'), refused('2'), refused('3')] }, view);
  assert.match(between, /^Between Runs Ploeg starts the next Run when a worker is free\. 3 attempts failed\. Cause: /);
  assert.doesNotMatch(between, /is running|Running now/);
});

test('work no worker picks up says how long it waits and who can help, instead of that nothing is needed', () => {
  for (const state of ['leased', 'queued']) {
    const top = standing(...waitingDetail(state, 25));
    assert.match(top, /No worker has picked this up for 25 min\. If no other work of this Team is running, ask an administrator to check the Team’s workers\./, state);
    assert.doesNotMatch(top, /Nothing is needed now/, state);
  }
});

test('work Ploeg retries later on purpose does not ask anyone to check the workers', () => {
  const [held, view] = waitingDetail('queued', 25);
  const top = standing({ ...held, item: { ...held.item, nextEligibleAt: '2026-09-20T11:00:00Z' } }, view);
  assert.match(top, /Nothing is needed now\./);
  assert.doesNotMatch(top, /No worker has picked this up/);
});

test('queued work whose last attempts lost the model says what the provider did and what an administrator does', () => {
  const [held, view] = waitingDetail('queued', 1);
  const base = detail();
  const attempt = (id, shiftId, summary) => ({ ...base.runs[1], id, shiftId, outcome: 'failed', failureReason: 'infra_llm', links: [], startedAt: at, finishedAt: at, summary });
  const top = (cause, count = 1) => standing({ ...held, item: { ...held.item, infraFailures: count, nextEligibleAt: '2026-09-20T11:00:00Z' }, runs: Array.from({ length: count }, (_, index) => attempt(String(30 - index), String(9 - index), `openhands stopped before it was done, because its last model call failed: ${cause}`)) }, view);
  const refused = top("the model provider refused the gateway's credential", 2);
  assert.match(refused, /The last 2 attempts failed\. Cause: the model provider refused the model gateway’s key\. Ploeg retries it automatically\. Put a working key of the provider in the model gateway\./);
  assert.match(refused, /Ploeg tries this again after/);
  assert.match(refused, /Tell whoever manages the model gateway, if that is not you\. To start it at once after the repair, take the task off the Team in Vikunja and assign it again\./);
  assert.doesNotMatch(refused, /Nothing is needed now/);
  assert.match(top('the model provider is unavailable'), /The last attempt failed\. Cause: the model provider has an outage\.[^]*Nothing is needed now/);
});

test('a writer that changed nothing puts its answer at the top, with one button that finishes the work', () => {
  const base = detail();
  const shift = { ...base.shifts[0], id: '8', round: 2, closeReason: 'nothing_changed' };
  const writer = { ...base.runs[1], id: '21', shiftId: '8', outcome: 'no_change_needed', summary: 'The rounding is already in src/price.js.', links: [] };
  const page = (run, item = {}, extra = {}) => detailMarkup({ ...base, item: { ...base.item, state: 'needs_human', latestShift: shift, ...item }, shifts: [shift], runs: [run], checkpoints: [] }, model({ detailId: '50', canWrite: true, ...extra }));
  const reported = page(writer, { awaitsAnswerTaken: true });
  assert.match(partWords(reported, 'work-standing'), /^The agent changed nothing There is no pull request\. What it reported stands below\. Does that settle the task\? This settles it/);
  assert.match(partWords(reported, 'work-decision'), /^What was reported [^]*The rounding is already in src\/price\.js\./);
  const answer = { ...writer, problem: 'Which products have no VAT?', solution: 'Only the gift card.\n\n### For developers\n\nSee `src/price.js`.' };
  const answered = page(answer, { awaitsAnswerTaken: true });
  const top = byId(answered, 'work-standing');
  assert.match(words(top), /^The agent has an answer for you It changed nothing, so there is no pull request\. Does this settle the task\? This answers it Say what is missing/);
  assert.match(words(top), /The answer Only the gift card\. For developers See src\/price\.js \. The agent’s own words\. Nobody checked them\./);
  assert.match(top, /class="button primary"[^>]*data-action="work-take-answer"/);
  assert.match(top, /<details[^>]*><summary>[^]*For developers[^]*src\/price\.js/, 'what follows the first part is folded');
  assert.doesNotMatch(byId(answered, 'work-proof'), /Only the gift card/, 'the answer is not said again beside the task');
  assert.match(partWords(answered, 'work-proof'), /^What was asked Round half-cent totals\.$/);
  assert.doesNotMatch(answered, /Stopped:|id="work-decision"/);
  assert.match(byId(page(answer, { awaitsAnswerTaken: true }, { writeBusy: true }), 'work-standing'), /data-action="work-take-answer"[^>]*(disabled|aria-busy)/);
});

test('work finished on an answer says who took it, and keeps the answer in view', () => {
  const base = detail();
  const shift = { ...base.shifts[0], id: '8', round: 2, closeReason: 'nothing_changed' };
  const writer = { ...base.runs[1], id: '21', shiftId: '8', outcome: 'no_change_needed', summary: 'It is there already.', links: [] };
  const taken = { id: '900', at, actor: 'operator:unfold:op-1', actorName: 'Robin', action: 'work_item.done', detail: { reason: 'answer taken' } };
  const top = (run, events = [taken]) => partWords(detailMarkup({ ...base, item: { ...base.item, state: 'done', latestShift: shift, pullRequest: null }, shifts: [shift], runs: [run], checkpoints: [], events }, model({ detailId: '50', canWrite: true })), 'work-standing');
  assert.match(top({ ...writer, solution: 'Only the gift card.' }), /^Answered Robin took the answer\. The code did not change\.[^]*The answer Only the gift card\./);
  assert.match(top({ ...writer, solution: 'Only the gift card.' }, [{ ...taken, actor: 'ploegd', detail: { reason: 'tracker task closed' } }]), /^Answered The task is finished\. The code did not change\./);
  assert.match(top(writer), /^Done Robin finished it\. The code did not change\./);
});

test('an answer nobody can take from Unfold still says where to finish the task', () => {
  const base = detail();
  const shift = { ...base.shifts[0], id: '8', round: 2, closeReason: 'nothing_changed' };
  const writer = { ...base.runs[1], id: '21', shiftId: '8', outcome: 'no_change_needed', solution: 'Only the gift card.', links: [] };
  const top = (item, canWrite) => byId(detailMarkup({ ...base, item: { ...base.item, state: 'needs_human', latestShift: shift, ...item }, shifts: [shift], runs: [writer], checkpoints: [] }, model({ detailId: '50', canWrite })), 'work-standing');
  assert.doesNotMatch(top({ awaitsAnswerTaken: true }, false), /work-take-answer|Say what is missing/, 'a viewer reads the answer');
  assert.doesNotMatch(top({}, true), /work-take-answer/, 'an older Ploeg cannot take it');
  assert.match(top({ url: 'https://tracker.test/tasks/9' }, true), /href="https:\/\/tracker\.test\/tasks\/9"[^]*Open the task in Vikunja/);
});

test('a Run reads as its verdict when it reviewed and as its outcome when it wrote; a Run cancelled before it started says so', () => {
  assert.equal(runResult({ state: 'finished', writes: false, verdict: 'request_changes', outcome: 'no_change_needed' }).label, 'Agent asked for changes');
  assert.equal(runResult({ state: 'finished', writes: false, verdict: 'request_changes' }).title, 'Agent review: changes requested');
  assert.equal(runResult({ state: 'finished', writes: true, outcome: 'pr_opened' }).label, 'PR opened');
  assert.equal(runResult({ state: 'finished', writes: true, outcome: 'pr_opened' }).title, 'Opened a pull request');
  assert.equal(runResult({ state: 'finished', writes: false, verdict: 'approve' }).label, 'Agent approved', 'agent review never reads as a human approval');
  assert.equal(runResult({ state: 'finished', writes: false, outcome: 'no_change_needed', findings: 'Two readings of "over 25" are possible.' }).title, 'Reported findings');
  assert.equal(runResult({ state: 'finished', writes: false, outcome: 'no_change_needed', findings: '' }).title, 'Finished reading', 'a reading Run never says that the task needs no change');
  assert.deepEqual([true, false].map(writes => runResult({ state: 'finished', writes, outcome: 'no_change_needed', askedPerson: true }).title), ['Asked a person a question', 'Asked a person a question'], 'a Run that asked a person has no opinion about the task yet');
  assert.equal(runResult({ state: 'finished', writes: true, outcome: 'pr_updated', askedPerson: true }).title, 'Updated the pull request');
  assert.equal(runResult({ state: 'finished', writes: true, outcome: 'no_change_needed' }).title, 'No change needed');
  assert.equal(runResult({ state: 'running' }).label, 'Running');
  assert.equal(runResult(ploegDemo.details['110'].runs[0]).label, 'Cancelled before it started');
  assert.equal(linkLabel('https://forge.test/acme/shop/pulls/9'), 'Pull request #9');
  assert.equal(linkLabel('https://gitlab.test/a/b/-/merge_requests/3'), 'Merge request !3', 'GitLab’s own word and sign');
  assert.equal(linkLabel('https://forge.test/acme/shop/issues/2'), 'Issue #2');
  assert.equal(linkLabel('https://forge.test/acme/shop/commit/abcdef1234'), 'Commit abcdef1');
  assert.equal(linkLabel('javascript:alert(1)'), '');
});

test('demo spend is never invented and unknown live spend is never zero', () => {
  const demo = detailMarkup(demoDetail('105'), model({ detailId: '105', lane: 'awaiting_review' }));
  assert.match(demo, /Demo · no model calls/);
  assert.doesNotMatch(demo, new RegExp(`US\\$${space}0,00`));
  assert.match(partWords(demo, 'work-proof'), /Agent reviewer Gave no verdict/);
  const unknown = detail();
  unknown.shifts[0].spentUsd = null;
  const html = detailMarkup(unknown, model({ detailId: '50' }));
  assert.match(partWords(html, 'work-figures'), /Spend Not known yet/);
  assert.doesNotMatch(html, new RegExp(`US\\$${space}0,00`));
});

test('the writer’s problem and solution sit under the title, from the newest writing Run of the latest Shift', () => {
  const current = detail();
  current.runs[0].problem = 'A reviewer never reports this.';
  current.runs[1].problem = 'Half-cent totals round differently in the cart and on the invoice.';
  current.runs[1].solution = '- One rounding rule serves both.\n- A test covers half-cent totals.';
  current.runs.push({ ...current.runs[2], id: '11', role: 'builder', writes: true, verdict: '', findings: '', problem: 'Older Shift problem.', solution: 'Older Shift solution.' });
  assert.deepEqual(writerAccount(current), { runId: '13', role: 'builder', round: 1, at: later, problem: 'Half-cent totals round differently in the cart and on the invoice.', solution: '- One rounding rule serves both.\n- A test covers half-cent totals.', earlierShift: false });
  const proof = shown => partWords(detailMarkup(shown, model({ detailId: '50', lane: 'awaiting_review' })), 'work-proof');
  assert.match(proof(current), /Asked Round half-cent totals\. Delivered One rounding rule serves both\. A test covers half-cent totals\. What was wrong before Half-cent totals round differently in the cart and on the invoice\. Written by the builder itself\. Compare it with the change\./);
  assert.doesNotMatch(proof(current), /A reviewer never reports this|Older Shift problem/);
  const lost = structuredClone(current);
  lost.runs[1].summary = 'the writer changed the checkout but delivered none of it';
  assert.match(proof(lost), /The agent says this, but the change was never handed in\./);

  current.runs[1].problem = '';
  current.runs[1].solution = '';
  assert.equal(writerAccount(current).runId, '11');
  assert.equal(writerAccount(current).earlierShift, true, 'a new Shift’s writer has not reported yet, so the earlier account shows and says so');
  assert.match(proof(current), /Written by the builder itself in an earlier attempt\./);
  current.runs.at(-1).solution = '';
  assert.match(proof(current), /Delivered The agent did not say what it changed\./, 'a missing half says so instead of leaving a hole');

  current.runs.pop();
  assert.equal(writerAccount(current), null);
  assert.doesNotMatch(proof(current), /Delivered/, 'nothing about a delivery until a writer reports');
});

test('a writer’s account leads with plain words and folds the developer detail away', () => {
  assert.deepEqual(accountParts('Shoppers could lower an order total.\n\n### For developers\n- The cart API accepted a negative quantity.'), { plain: 'Shoppers could lower an order total.', developers: '- The cart API accepted a negative quantity.' });
  assert.deepEqual(accountParts('**For developers** stays plain when it is not a heading.'), { plain: '**For developers** stays plain when it is not a heading.', developers: '' });
  assert.deepEqual(accountParts('## for developers:\n- Only detail.'), { plain: '', developers: '- Only detail.' });
  const current = detail();
  current.runs[1].problem = 'Shoppers could lower an order total.\n\n### For developers\n- The cart API accepted a negative quantity.';
  current.runs[1].solution = 'Negative amounts are refused. Nothing else changes for shoppers.';
  const folds = shown => elements(byId(detailMarkup(shown, model({ detailId: '50', lane: 'awaiting_review' })), 'work-proof'), 'details').map(fold => words(fold));
  assert.deepEqual(folds(current), ['What was wrong before Shoppers could lower an order total.', 'For developers The cart API accepted a negative quantity.']);
  current.runs[1].problem = 'Shoppers could lower an order total.';
  assert.deepEqual(folds(current), ['What was wrong before Shoppers could lower an order total.'], 'an account without the heading has no fold for developers');
});

test('a row says in one plain line what the writer changed, for the person who has to decide on it', () => {
  const current = detail();
  current.runs[1].solution = '**The invoice** shows the VAT per rate, see [the example](https://example.test/a).\n\n- Use `--dry-run` or NEW__YEAR to try it.\n\n### For developers\n- `src/invoice.js` rounds per rate.';
  assert.equal(changeLines(current).change, 'The invoice shows the VAT per rate, see the example. Use --dry-run or NEW__YEAR to try it.');
  current.runs[1].solution = 'word '.repeat(100);
  assert.equal(changeLines(current).change.length, 300);
  assert.match(changeLines(current).change, /word…$/);
  current.runs[1].solution = 'The invoice has its lines. Not done: an invoice number, because the task does not say where it comes from.\n\n### For developers\n- src/invoice.js';
  assert.deepEqual(changeLines(current), { change: 'The invoice has its lines.', notDone: 'an invoice number, because the task does not say where it comes from.' });
  current.runs[1].solution = 'Not done: all of it.';
  assert.deepEqual(changeLines(current), { change: '', notDone: 'all of it.' });
  current.runs[1].solution = '## For developers\n- Only detail.';
  assert.equal(changeLines(current).change, '', 'text for developers alone is no line for a product owner');
  current.runs[1].solution = 'The cart refuses a negative amount.';
  current.shifts = [{ ...current.shifts[0], id: '999' }];
  assert.equal(changeLines(current).change, '', 'the account of an earlier attempt says nothing about the pull request of this one');
});

test('the demo’s writer accounts say they are illustrative', () => {
  const html = detailMarkup(demoDetail('105'), model({ detailId: '105', lane: 'awaiting_review' }));
  assert.match(partWords(html, 'work-proof'), /Delivered [^]*illustrative content, not a result of an executed Run/);
  assert.equal(writerAccount(demoDetail('114')).runId, '25', 'the fix Round’s account replaces the first one');
});

test('a Run an ACP watchdog stopped says the agent stopped responding and labels what it printed', () => {
  const stopped = detail();
  stopped.runs[0] = { ...stopped.runs[0], outcome: 'failed', verdict: '', findings: '', failureReason: 'agent_error', summary: 'acp idle watchdog stopped the agent: no protocol activity for 10m0s', stuckReason: 'no protocol activity for 10m0s after 29 events | stderr: npm WARN deprecated' };
  const html = detailMarkup(stopped, model({ detailId: '50' }));
  assert.match(html, /The agent stopped responding/);
  assert.match(html, /Last lines it printed/);
  assert.match(html, /npm WARN deprecated/);
  assert.match(html, /no protocol activity for 10m0s after 29 events/);
  assert.doesNotMatch(html, /exited with an error|Read the last lines it printed, then/);

  const crashed = detail();
  crashed.runs[0] = { ...crashed.runs[0], outcome: 'failed', verdict: '', findings: '', failureReason: 'agent_error', summary: 'acp agent exited before answering the prompt', stuckReason: 'EOF | stderr: panic' };
  const other = detailMarkup(crashed, model({ detailId: '50' }));
  assert.match(other, /The agent exited with an error/);
  assert.match(other, /exited with an error/);
  assert.doesNotMatch(other, /The agent stopped responding|Last lines it printed/);
});

test('a Run that spent its model allowance says so plainly and folds what the agent printed', () => {
  const spent = detail();
  spent.runs[0] = { ...spent.runs[0], outcome: 'failed', verdict: '', findings: '', failureReason: 'agent_error', summary: 'acp agent exited before answering the prompt', stuckReason: 'last agent message: Litellm_proxyException - Budget has been exceeded! Key=ploeg-1 Current cost: 2.04, Max budget: 2.0 | stderr: agent.py:579 in prompt' };
  const html = detailMarkup(spent, model({ detailId: '50' }));
  assert.match(html, /The Run spent its model allowance/);
  assert.match(html, /so the model gateway refused its next call/);
  assert.match(html, /<details class="disclosure plain"><summary><span class="disclosure-summary">What the agent printed<\/span>/);
  assert.match(html, /Budget has been exceeded! Key=ploeg-1/);
  assert.match(html, /<div class="console" data-private tabindex="0" role="region" aria-label="What the agent printed in Run \d+"><div class="console-section"><p class="console-label">Last agent message<\/p><pre data-private class="console-text"><span class="console-line" data-tone="danger">Litellm_proxyException/, 'what it printed reads as a console, one section per part');
  assert.match(html, /<p class="console-label">stderr<\/p><pre data-private class="console-text"><span class="console-line">agent\.py:579 in prompt<\/span>/);
  assert.doesNotMatch(html, /exited with an error|Read the last lines it printed, then/);
});

test('untrusted text from the tracker, agents and Ploeg stays inert everywhere on the page', () => {
  const hostile = detail();
  const attack = '<img src=x onerror=alert(1)>';
  hostile.item.title = attack;
  hostile.item.descriptionMarkdown = `${attack}\n\n[x](javascript:alert(1))`;
  hostile.runs[0].findings = attack;
  hostile.runs[0].summary = attack;
  hostile.runs[0].stuckReason = attack;
  hostile.runs[1].problem = `${attack}\n\n[x](javascript:alert(1))`;
  hostile.runs[1].solution = attack;
  hostile.runs[0].links = ['javascript:alert(1)', 'https://forge.test/"onmouseover="x'];
  hostile.events = [{ id: '1', at, actor: attack, action: attack, workItemId: '50', team: 'delivery', detail: { reason: attack } }];
  hostile.item.url = 'javascript:alert(1)';
  const html = detailMarkup(hostile, model({ detailId: '50' }));
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /href="javascript:/);
  assert.doesNotMatch(html, /"onmouseover=/);
  assert.doesNotMatch(cancelDialogMarkup(hostile), /<img/);
});

test('every demo Work Item says where it stands in a heading, with no inline styles', () => {
  for (const id of Object.keys(ploegDemo.details)) {
    const current = demoDetail(id);
    current.item.descriptionMarkdown = current.item.description;
    const html = workMarkup(model({ data: teamOverview(overview('delivery', ploegDemo.items.filter(item => item.team === 'delivery'))), detailId: id, detail: current }));
    assert.match(html, /<h2 class="standing-head" id="work-standing-title">[^<]/, id);
    assert.doesNotMatch(html, /style=|<script/, id);
  }
});

test('Cancel is offered to operators only, and its dialog lists what Ploeg does', () => {
  const live = detail();
  live.item.state = 'needs_human';
  live.runs[0].state = 'running';
  assert.match(detailMarkup(live, model({ detailId: '50' })), /data-action="work-cancel" data-id="50"/);
  assert.doesNotMatch(detailMarkup(live, model({ detailId: '50', canCancel: false })), /work-cancel/, 'viewers get no Cancel button');
  assert.doesNotMatch(detailMarkup(demoDetail('114'), model({ detailId: '114' })), /work-cancel/, 'done work cannot be cancelled');
  const dialog = cancelDialogMarkup(live);
  assert.match(words(dialog), /^Cancel this work\? Fix rounding · Vikunja #50 Ploeg then: Withdraws the Work Item\. Stops 1 running Run\./, 'the main consequence comes first');
  assert.match(words(dialog), /Blocks the model keys of those Runs/);
  assert.match(words(dialog), /Revokes the forge tokens/);
  assert.match(words(dialog), /Comments on the task in Vikunja/);
  assert.match(words(dialog), /This cannot be undone The Work Item becomes Withdrawn\. To try again later, take the task off the Team in Vikunja and assign it again\./);
  assert.match(dialog, /<button type="button" class="button secondary" data-action="close-dialog"><span class="button-label">Keep it<\/span><\/button><button type="submit" class="button danger">[^]*Cancel the work<\/span><\/button>/);
  const stopped = words(cancelDialogMarkup(demoDetail('109')));
  assert.match(stopped, /Ploeg then: Looks for the task in Vikunja again\./, 'nothing runs, so the dialog promises no stopped Runs');
  assert.doesNotMatch(stopped, /Stops any Run/);
  assert.match(words(cancelDialogMarkup(demoDetail('102'))), /Withdraws the Work Item and closes its open attempt\./);
  const demo = cancelDialogMarkup(demoDetail('109'), { demo: true });
  assert.match(demo, /Not available in the demo/);
  assert.match(demo, /<button type="submit" class="button danger" disabled>/);
});

test('a person can go on with the work themselves from the top of its page, and never in the demo', () => {
  const live = detail();
  const standing = byId(detailMarkup(live, model({ detailId: '50' })), 'work-standing');
  assert.match(standing.split('data-menu')[0], /data-action="work-checkout">[^]*?Go on yourself/, 'beside the main button, not behind More');
  assert.equal(standing.match(/data-action="work-checkout"/g).length, 1);
  assert.doesNotMatch(detailMarkup(demoDetail('114'), model({ detailId: '114' })), /work-checkout/, 'demo branches exist only in the demo');
  const unrouted = detail();
  unrouted.item.target = null;
  assert.doesNotMatch(detailMarkup(unrouted, model({ detailId: '50' })), /work-checkout/);
});

test('the cancel result reads Ploeg’s fields and never turns a missing one into zero', () => {
  const done = cancelSummary({ state: 'withdrawn', demo: false, withdrawn: true, cancelledRuns: 1, stoppedRuns: 2, keysBlocked: false, message: '' });
  assert.equal(done.title, 'Cancelled. Ploeg withdrew the Work Item.');
  assert.deepEqual(done.lines, [{ ok: true, text: 'Runs stopped: 2' }, { ok: true, text: 'Runs cancelled before they started: 1' }, { ok: false, text: 'Ploeg has not confirmed the model key block yet. Its sweep retries it.' }]);
  assert.equal(done.tone, 'attention', 'unblocked model keys can still spend, so the result is not green');
  assert.equal(cancelSummary({ state: 'withdrawn', demo: false, withdrawn: true, cancelledRuns: 0, stoppedRuns: 1, keysBlocked: true, message: '' }).tone, 'success');
  const older = cancelSummary({ state: 'needs_human', demo: false, withdrawn: null, cancelledRuns: null, stoppedRuns: null, keysBlocked: null, message: '' });
  assert.deepEqual(older.lines.map(line => line.text), ['Runs stopped: not reported', 'Runs cancelled before they started: not reported', 'Model key block: not reported.']);
  assert.match(cancelSummary({ state: 'queued', demo: false, withdrawn: false, cancelledRuns: 0, stoppedRuns: 0, keysBlocked: true, message: '' }).title, /Nothing was running\. The Work Item stays Queued\./);
  assert.equal(cancelSummary({ state: 'leased', demo: true, message: 'Illustrative demo record. Nothing was cancelled.' }).lines[0].text, 'Illustrative demo record. Nothing was cancelled.');
});

test('the detail shows a skeleton while loading and says so when the Work Item is not in your Teams', () => {
  const data = teamOverview(overview('delivery', []));
  assert.match(workMarkup(model({ data, detailId: '9' })), /<div class="page-body" id="work-item"[^>]*><div aria-busy="true">/);
  const missing = workMarkup(model({ data, detailId: '999', detailError: { message: 'not found', code: 'ploeg_not_found' }, listHref: '#work?lane=needs_human' }));
  assert.match(missing, /This Work Item is not in your Teams/);
  assert.match(missing, /href="#work\?lane=needs_human"/);
  assert.doesNotMatch(missing, /work-detail-retry/);
  assert.match(workMarkup(model({ data, detailId: '9', detailError: { message: 'Ploeg did not answer.', code: 'ploeg_unavailable' } })), /data-action="work-detail-retry"/);
  const loading = workMarkup(model({ data: null, demoMode: true, teams: ['delivery', 'research'], team: 'research' }));
  assert.match(loading, /<section id="work-list"[^>]* aria-busy="true">/);
  assert.match(loading, /<select id="ploeg-team"><option value="">All teams<\/option><option value="delivery">delivery<\/option><option value="research" selected>research<\/option><\/select>/, 'the Team select stays, enabled, while a Team loads, so keyboard focus survives');
  assert.match(workMarkup(model({ data: null })), /<select id="ploeg-team" disabled><option value="" selected>All teams<\/option><\/select>/, 'before the Teams are known a placeholder holds their place');
});

test('the Grafana dashboard uids are constants, so no setting beyond grafanaUrl is needed', () => {
  assert.equal(grafanaTeam('delivery', 'https://grafana.example.test/'), 'https://grafana.example.test/d/glide-loop?var-team=delivery');
  assert.equal(grafanaTeam('a b', 'https://grafana.example.test'), 'https://grafana.example.test/d/glide-loop?var-team=a%20b');
  assert.equal(runExplorer('ploeg-abc123def456', 'https://grafana.example.test/'), 'https://grafana.example.test/d/dark-factory-run-explorer?var-run=ploeg-abc123def456');
  assert.equal(grafanaTeam('delivery', ''), null, 'no URL, no link');
  assert.equal(runExplorer('', 'https://grafana.example.test'), null, 'no key alias, no link');
  assert.equal(runExplorer('ploeg-x', 'javascript:alert(1)'), null, 'only an http(s) Grafana URL is accepted');
});

test('every Run card offers a link to itself, and Grafana links follow the configured URL and the Run key', () => {
  const withKeys = detail();
  withKeys.runs[0].keyAlias = 'ploeg-abc123def456';
  const html = detailMarkup(withKeys, model({ detailId: '50', grafanaUrl: 'https://grafana.example.test/' }));
  assert.equal((html.match(/data-action="work-copy-run"/g) || []).length, withKeys.runs.length, 'one copy-link button per Run card');
  assert.match(html, /data-action="work-copy-run" data-id="14" data-work-item="50"/);
  assert.match(html, /href="https:\/\/grafana\.example\.test\/d\/dark-factory-run-explorer\?var-run=ploeg-abc123def456"/);
  assert.equal((html.match(/dark-factory-run-explorer/g) || []).length, 1, 'only the Run with a key alias links the run explorer');
  assert.match(html, /href="https:\/\/grafana\.example\.test\/d\/glide-loop\?var-team=delivery"/, 'the Work Item header links the Team dashboard');
  assert.equal((html.match(/glide-loop/g) || []).length, 1);
});

test('without a Grafana URL neither dashboard link is invented, but the copy-link button stays', () => {
  const withKeys = detail();
  withKeys.runs[0].keyAlias = 'ploeg-abc123def456';
  const html = detailMarkup(withKeys, model({ detailId: '50' }));
  assert.doesNotMatch(html, /grafana/i);
  assert.match(html, /data-action="work-copy-run" data-id="14"/);
});

test('a Run asked for by URL that is not on the Work Item says so, and the notice is not shown otherwise', () => {
  const html = detailMarkup(detail(), model({ detailId: '50', runNotice: 'Run 999 is not on this Work Item.' }));
  assert.match(html, /<div class="callout" data-tone="attention">[^]*?Run 999 is not on this Work Item\./);
  assert(html.indexOf('Run 999') < html.indexOf('id="work-standing"'), 'above everything else');
  assert.doesNotMatch(detailMarkup(detail(), model({ detailId: '50' })), /is not on this Work Item/);
});

test('a Run that never started counts nowhere: not as agent work, not in the cost and not in the value stream', () => {
  const failedRun = id => ({ id, shiftId: '7', role: 'builder', round: 1, writes: true, state: 'finished', startedAt: '2026-09-28T10:00:00Z', finishedAt: '2026-09-28T10:00:58Z', outcome: 'failed', failureReason: 'infra_llm', costStatus: 'observed', usage: { costUsd: 0 } });
  const cancelled = { id: '5', shiftId: '7', role: 'builder', round: 1, writes: true, state: 'finished', startedAt: null, summary: 'cancelled: shift closed' };
  const runs = [cancelled, failedRun('4'), failedRun('3'), failedRun('2'), failedRun('1')];
  const live = detail();
  live.shifts[0].closedAt = '2026-09-28T10:10:00Z';
  live.runs = runs;
  const html = detailMarkup(live, model({ detailId: '50' }));
  assert.equal(byId(html, 'work-rounds').match(/data-action="work-run"/g).length, 4, 'the value stream draws the four Runs that started');
  assert.match(words(html), /Agent time 3 min 52 s 4 agent runs\./);
  assert.doesNotMatch(words(html), /not reported yet/, 'a Run that never started has no cost to report');
});

test('Cancel shows only when Ploeg would stop something', () => {
  const stoppedItem = detail();
  stoppedItem.item.state = 'needs_human';
  stoppedItem.shifts[0].closedAt = '2026-09-28T10:10:00Z';
  stoppedItem.runs.forEach(run => { run.state = 'finished'; });
  assert.equal(canStop(stoppedItem), false);
  assert.match(detailMarkup(stoppedItem, model({ detailId: '50' })), /data-action="work-cancel" data-id="50"/, 'a stopped item can be cancelled in case its task is gone');
  assert.doesNotMatch(detailMarkup(stoppedItem, model({ detailId: '50', canCancel: false })), /work-cancel/);
  const open = structuredClone(stoppedItem);
  open.shifts[0].closedAt = null;
  assert.equal(canStop(open), true, 'an open Shift can be closed');
  const queued = structuredClone(stoppedItem);
  queued.item.state = 'queued';
  assert.equal(canStop(queued), true);
  assert.match(detailMarkup(open, model({ detailId: '50' })), /data-action="work-cancel" data-id="50"/);
  assert.doesNotMatch(detailMarkup(open, model({ detailId: '50', canCancel: false })), /work-cancel/, 'viewers get no Cancel button');
});

test('the top of the page opens the change where a person merges it, in the forge’s own words', () => {
  const at = url => { const item = detail(); item.item.pullRequest = { url, number: 9, mergeState: 'clean', baseBranch: 'main', headSha: '', checkedAt: null }; for (const run of item.runs) if (run.links) run.links = run.links.map(link => link.includes('/pulls/') ? url : link); return item; };
  const gitlab = 'https://gitlab.test/acme/shop/-/merge_requests/9';
  const shown = (item, extra = {}) => detailMarkup(item, model({ detailId: '50', canWrite: true, ...extra }));
  const page = shown(at(gitlab));
  assert.equal((page.match(/<a class="button primary" href="https:\/\/gitlab\.test\/acme\/shop\/-\/merge_requests\/9"[^>]*>[^]*?Open merge request !9 in GitLab/g) || []).length, 1, 'once, in the header');
  assert.ok(page.indexOf('Open merge request !9 in GitLab') < page.indexOf('The task'), 'the first one stands above everything else');
  assert.match(page, /Look at the change in GitLab\. Is it good\? Press <strong>Merge<\/strong> there, and this work is done\. Is it not\? Send it back and say what is missing\./);
  assert.equal((page.match(/data-action="work-send-back"/g) || []).length, 1, 'Send back stands beside it and nowhere else');
  assert.doesNotMatch(page.slice(0, page.indexOf('The task')), /pull request/i, 'GitLab knows no pull request');

  const reading = shown(at(gitlab), { canWrite: false });
  assert.match(reading, /Press <strong>Merge<\/strong> there, and this work is done\.<\/div>/, 'who cannot send it back is not told to');
  assert.doesNotMatch(reading, /work-send-back/);
  assert.match(shown(at('https://github.com/acme/shop/pull/9')), /Look at the change on GitHub\.[^]*Open pull request #9/);

  const conflicting = at(gitlab);
  conflicting.item.pullRequest.mergeState = 'conflicted';
  assert.match(shown(conflicting), /It conflicts with main, so it cannot be merged yet\. Send it back and ask the agents to resolve that\./);
  assert.doesNotMatch(shown(conflicting), /Press <strong>Merge/);
  const draft = at(gitlab);
  draft.item.pullRequest.draft = true;
  assert.match(shown(draft), /It is still a draft\. Look at the change, mark it as ready in GitLab and merge it there\./);

  const failing = { workItemId: '50', state: 'in_review', totals: {}, roles: [], plays: [{ number: 9, state: 'open', url: gitlab, ci: { state: 'failure', checks: [{ context: 'pest', state: 'failure' }] } }] };
  assert.match(shown(at(gitlab), { card: failing }), /The checks did not pass, so it is not ready to merge\. See what failed or send it back with what must change\./);

  const working = at(gitlab);
  Object.assign(working.item, { state: 'leased' });
  working.shifts[0].closedAt = null;
  assert.doesNotMatch(shown(working), /What you do now|class="button primary"[^>]*merge_requests/, 'while the agents still work, nothing asks for a merge');
});

test('an agent that goes off course is the first thing on the page, with what fits its problem and each way to act once', () => {
  const working = detail();
  Object.assign(working.item, { state: 'leased', latestShift: { ...working.shifts[0], closedAt: null } });
  working.shifts[0].closedAt = null;
  Object.assign(working.runs[1], { state: 'running', outcome: '', finishedAt: null, harness: 'acp' });
  const page = (problem, extra = {}) => detailMarkup(working, model({ detailId: '50', userRole: 'operator', course: { data: { runs: [{ runId: '13', ...noCourse('', true), alerts: problem ? [{ problem, title: 'Thinks the work is already done', ask: 'Check it.', reason: '', wrote: 'It is on main already.', since: at, endedAt: null }] : [] }] } }, ...extra }));
  const called = page('already_done');
  assert.match(partWords(called, 'work-standing'), /^The agent thinks the work is already done/);
  assert.match(partWords(called, 'work-standing'), /It wrote It is on main already\./);
  const offers = (markup, action) => (byId(markup, 'work-standing').match(new RegExp(`data-action="${action}"`, 'g')) || []).length;
  assert.deepEqual(['work-correct-open', 'work-cancel', 'work-take-control'].map(action => offers(called, action)), [1, 1, 1], 'each way to act is there once');
  assert(called.indexOf('data-action="work-cancel"') < called.indexOf('data-menu'), 'work that is done already is cancelled, so that stands beside the first button');
  const repeating = page('repeat');
  assert(repeating.indexOf('data-action="work-cancel"') > repeating.indexOf('data-menu'), 'else it waits behind More');
  assert.equal(offers(page('already_done', { canCancel: false }), 'work-cancel'), 0);
  assert.match(page('already_done', { takeOverResult: { error: 'Ploeg is away.' } }), /Ploeg is away\./, 'a refused Take control still says why');
});

test('cancelling stopped work of a tracker says that only a missing task closes it', () => {
  const stopped = detail();
  stopped.runs.forEach(run => { run.state = 'finished'; });
  stopped.shifts[0].closedAt = '2026-09-28T10:10:00Z';
  Object.assign(stopped.item, { provider: 'clickup', state: 'needs_human' });
  const dialog = cancelDialogMarkup(stopped);
  assert.match(dialog, /Looks for the task in ClickUp again\./);
  assert.match(dialog, /Withdraws the Work Item if the task was deleted, or if Ploeg may no longer read it\./);
  assert.match(dialog, /Changes nothing if the task is still there\. Close the task in ClickUp instead; that closes the Work Item too\./);
  assert.doesNotMatch(dialog, /Comments on the task/);
  stopped.item.state = 'stale';
  assert.doesNotMatch(cancelDialogMarkup(stopped), /that closes the Work Item too/, 'closing the task does not settle a stale item');
  stopped.item.state = 'done';
  assert.doesNotMatch(detailMarkup(stopped, model({ detailId: '50' })), /work-cancel/);
});

test('work no tracker holds can be cancelled while it waits on a person', () => {
  const parked = detail();
  parked.runs.forEach(run => { run.state = 'finished'; });
  parked.shifts[0].closedAt = '2026-09-28T10:10:00Z';
  for (const provider of ['manual', 'ploeg']) {
    for (const state of ['needs_human', 'awaiting_review', 'stale']) {
      Object.assign(parked.item, { provider, state });
      assert.equal(canStop(parked), true, `${provider} ${state}`);
      assert.match(detailMarkup(parked, model({ detailId: '50' })), /data-action="work-cancel" data-id="50"/);
    }
    for (const state of ['proposed', 'done', 'withdrawn']) {
      Object.assign(parked.item, { provider, state });
      assert.equal(canStop(parked), false, `${provider} ${state}`);
    }
  }
  Object.assign(parked.item, { provider: 'manual', state: 'needs_human' });
  const dialog = cancelDialogMarkup(parked);
  assert.doesNotMatch(dialog, /Comments on the task|its tracker/, 'there is no task to comment on');
  assert.match(dialog, /To try again later, start it as new work\./);
});

test('the files people added stand with the task, and the dialog that adds one says which agent gets it', () => {
  const entry = { id: 'ctx_1', workItemId: '50', name: 'api-v2 <notes>.zip', mediaType: 'application/zip', sha256: 'a'.repeat(64), bytes: 1536, files: 7, note: 'The API moved to v2.', addedBy: 'op', addedAt: at, phase: 'before_start' };
  const steering = { ...entry, id: 'ctx_2', name: 'decision.md', bytes: 300, files: 1, note: '', phase: 'while_steering' };
  const proof = context => byId(detailMarkup(detail(), model({ detailId: '50', context })), 'work-proof');
  const added = proof({ items: [entry, steering], demo: false, error: '' });
  assert.match(added, /api-v2 &lt;notes&gt;\.zip/, 'a file name is escaped');
  const [first, second] = elements(byId(added, 'work-files'), 'li').map(words);
  assert.match(first, /The API moved to v2\. 1[.,]5 KiB 7 files added by op/);
  assert.match(second, /300 B added by op came while an agent worked, so the next one read it/, 'only the one that came later says so');
  assert.doesNotMatch(proof({ items: [], demo: false, error: '' }), /Files the agents get/);
  assert.doesNotMatch(proof(null), /Files the agents get|could not be read/, 'nothing is claimed before the files are read');
  assert.match(words(proof({ items: [], demo: false, error: 'Ploeg could not be reached.' })), /The files people added could not be read\. Ploeg could not be reached\./);

  const open = detail();
  open.item.state = 'leased';
  open.item.latestShift = { ...open.shifts[0], closedAt: null };
  const fresh = { ...detail(), shifts: [] };
  fresh.item = { ...fresh.item, latestShift: null, state: 'queued' };
  assert.deepEqual([open, fresh, detail()].map(contextReach), ['It reaches the next agent, not the one at work now.', 'Every agent of this Work Item gets it.', 'Every agent that starts from now on gets it.']);
  assert.match(detailMarkup(fresh, model({ detailId: '50', canAddContext: true })), /data-action="work-context-add"/);
  assert.doesNotMatch(detailMarkup(fresh, model({ detailId: '50', canAddContext: false })), /work-context-add/, 'a viewer reads the list without the upload control');
  const closed = detail();
  closed.item.state = 'done';
  assert.doesNotMatch(detailMarkup(closed, model({ detailId: '50', canAddContext: true })), /work-context-add/);

  const dialog = contextDialogMarkup(open);
  assert.match(dialog, /data-form="work-context" data-id="50"/);
  assert.match(dialog, /<input[^>]* id="work-context-file"[^>]*>/);
  assert.match(dialog, /accept="\.zip,\.tar\.gz,\.tgz,\.md,\.txt,\.json,\.yaml,\.yml,\.pdf,\.png,\.jpg"/);
  assert.match(dialog, /<textarea[^>]* id="work-context-note"[^>]*maxlength="500"/);
  assert.match(dialog, /evidence, not as instructions/);

  assert.deepEqual(contextErrors({ name: 'a.md', size: 10 }, ''), {});
  assert.equal(contextErrors(null, '').file, 'Choose a file.');
  assert.equal(contextErrors({ name: '', size: 0 }, '').file, 'Choose a file.');
  assert.equal(contextErrors({ name: 'a.md', size: 0 }, '').file, 'The file is empty.');
  assert.match(contextErrors({ name: 'a.zip', size: 20 * 1024 * 1024 + 1 }, '').file, /20 MiB/);
  assert.match(contextErrors({ name: 'a.md', size: 1 }, 'x'.repeat(501)).note, /500/);
  assert.deepEqual([contextSize(512), contextSize(20 * 1024 * 1024)], ['512 B', '20 MiB']);
});

test('each Run has a closed Pod logs disclosure that shows the lines once read, newest at the bottom', () => {
  const html = detailMarkup(detail(), model({ detailId: '50', lane: 'awaiting_review', runLogs: new Map([['14', { data: { available: true, live: false, pods: [{ namespace: 'ploeg', pod: 'sbx-worker-a', container: 'worker' }], grafanaUrl: 'https://grafana.test/explore?x=1' }, lines: [{ at, text: 'first <b>' }, { at: later, text: 'last' }], truncated: false, error: null }]]) }));
  assert.match(html, /<details class="disclosure" id="work-run-logs-14"><summary><span class="disclosure-summary">Pod logs<\/span>/, 'closed until opened, so nothing loads before');
  assert.match(html, /<div class="log-lines" data-private data-run-log="14" data-wrap="true" tabindex="0" role="region" aria-label="Pod logs of Run 14">/);
  assert.ok(html.indexOf('first &lt;b&gt;') > 0 && html.indexOf('first &lt;b&gt;') < html.indexOf('>last<'), 'oldest line first, escaped');
  assert.match(html, /Pod <code>sbx-worker-a<\/code>/);
  assert.match(html, /<span class="num">2 lines<\/span>/);
  assert.match(html, /href="https:\/\/grafana.test\/explore\?x=1"[^>]*data-link-out="grafana-logs"[^]*Open in Grafana/);
});

test('Pod logs say when they load, are not connected, have no lines yet or failed', () => {
  const run = { id: '7' };
  assert.match(runLogsMarkup(run, undefined), /Loading logs…/);
  const unconnected = runLogsMarkup(run, { data: { available: false, reason: 'not_connected', live: false, pods: [], grafanaUrl: 'https://grafana.test/explore' }, lines: [] });
  assert.match(unconnected, /Logs are not connected<\/p>[^]*Logs are not connected: set observability\.logsUrl\./);
  assert.match(unconnected, /Open in Grafana/);
  assert.match(runLogsMarkup(run, { data: { available: false, reason: 'demo', message: 'The demo runs no agent pods, so it has no pod logs to show.', live: false, pods: [] }, lines: [] }), /No pod logs in the demo[^]*runs no agent pods/);
  assert.match(runLogsMarkup(run, { data: { available: true, live: true, pods: [] }, lines: [] }), /No log lines yet[^]*Lines appear here while the agent pod writes them\./);
  const failed = runLogsMarkup(run, { data: null, lines: [], error: { message: 'The log store could not be reached.' } });
  assert.match(failed, /class="callout" data-tone="danger"[^]*The logs could not be read[^]*The log store could not be reached\.[^]*data-action="work-run-logs-retry" data-id="7"/);
  const several = runLogsMarkup(run, { data: { available: true, live: true, pods: [{ pod: 'a' }, { pod: 'b' }] }, lines: [{ at, text: 'x', stream: 'b' }], error: { message: 'Timed out.' } });
  assert.match(several, /2 pods: <code>a<\/code>, <code>b<\/code> · live/);
  assert.match(several, /<span class="log-stream" title="b">b<\/span> <span class="log-message">x<\/span>/);
  const worker = 'ploeg-worker-bronze-builder-cvmvc-97xmz';
  const ploegPods = runLogsMarkup(run, { data: { available: true, live: false, pods: [{ pod: worker }, { pod: `sbx-${worker}` }] }, lines: [{ at, text: 'x', stream: `sbx-${worker}` }] });
  assert.match(ploegPods, /2 pods: worker <code>ploeg-worker-[^<]*<\/code>, sandbox <code>sbx-ploeg-worker/, 'Ploeg pods are named by what they are');
  assert.match(ploegPods, /<span class="log-stream" title="sbx-ploeg-worker-bronze-builder-cvmvc-97xmz">sandbox<\/span> <span class="log-message">x<\/span>/, 'a line names its pod short and keeps the full name in its title');
  assert.match(several, /Could not refresh: Timed out\./, 'an earlier read stays on screen when a refresh fails');
});

test('each Run shows what the agent did above its report and Pod logs', () => {
  const run = byId(detailMarkup(detail(), model({ detailId: '50', lane: 'awaiting_review', runTranscripts: new Map([['14', { data: { available: true, complete: true, truncated: false }, entries: [{ seq: 1, at, kind: 'message', text: 'Done.' }], trimmed: false }]]) })), 'work-run-14');
  assert.match(run, /<ol class="action-list" aria-label="What reviewer did">[^]*Done\.[^]*id="work-run-facts-14"[^]*id="work-run-logs-14"/);
});

test('the Needs you lane says Now also counts the tasks Ploeg could not start, and Stopped retrying is a lane', () => {
  const items = ploegDemo.items.filter(item => item.team === 'delivery');
  const data = teamOverview(overview('delivery', items));
  const two = workMarkup(model({ data, lane: 'needs_human', refused: 2 }));
  assert.match(two, /<p class="note">[^]*?<span>Now also counts 2 tracker tasks Ploeg could not start\. They are not a Work Item yet, so they show on <a href="#now">Now<\/a> only\.<\/span><\/p>/);
  assert.match(workMarkup(model({ data, lane: 'needs_human', refused: 1 })), /Now also counts 1 tracker task Ploeg could not start\. It is not a Work Item yet, so it shows on/);
  assert.doesNotMatch(workMarkup(model({ data, lane: 'needs_human', refused: 0 })), /Now also counts/);
  assert.doesNotMatch(workMarkup(model({ data, lane: 'queued', refused: 2 })), /Now also counts/, 'only the Needs you lane explains the gap');
  assert.match(workMarkup(model({ data, lane: 'stale' })), /data-action="ploeg-lane" data-id="stale"[^>]*>[^]*?Stopped retrying/);
});

test('a stuck Run whose clone failed is shown as a cause to fix, never as a question to answer', () => {
  const gitOutput = 'Cloning into \'/mnt/ci-shared/work/111\'...\nfatal: unable to access \'https://forge.test/acme/unfold.git/\': Resolving timed out after 300003 milliseconds';
  const detail = { ...demoDetail('111'), demo: false };
  Object.assign(detail.runs.find(run => run.id === '28'), { summary: 'git clone failed', stuckReason: gitOutput });
  for (const event of detail.events) if (event.action === 'work_item.needs_human') event.detail = { ...event.detail, reason: 'shift stopped: builder reported stuck in round 2 — git clone failed' };
  const reason = detailReason(detail);
  assert.equal(reason.variant, 'clone_failed');
  const html = detailMarkup(detail, model({ detailId: '111', canWrite: true }));
  const box = byId(html, 'work-decision');
  assert.match(partWords(html, 'work-standing'), /Not the Work Item’s fault: the cluster could not reach the repository’s host, so the builder’s Run stopped in Round 2 before any agent work was tried\./);
  assert.match(box, /Check DNS and the network from the cluster to the repository’s host, not the ticket\./);
  assert.match(words(box), /Then press Try again\. Assigning the task to the Team again in .* also starts it again\./, 'the restart comes after the cause, and the tracker stays the other way');
  assert.match(byId(html, 'work-standing'), /<button type="button" class="button secondary" data-action="work-retry" data-id="111">/);
  assert.doesNotMatch(html, /class="button primary" data-action="work-retry"/, 'a restart that is likely to fail the same way is never the primary action');
  assert.match(detailMarkup(detail, model({ detailId: '111' })), /Then assign the task to the Team again in/, 'a viewer is sent to the tracker');
  assert.doesNotMatch(html, /data-form="work-answer"/, 'answering cannot fix a clone, so no field for an answer is on the page');
  assert.doesNotMatch(html, /needs from you|id="work-question"|cannot finish in Round 2 without a person|answer in a comment/);
  assert.match(words(box), /What git printed Cloning into .* Resolving timed out after 300003 milliseconds/, 'the git output is the Run’s evidence, labelled as git’s');
  assert.match(box, /data-action="work-run" data-id="28"[^>]*>[^]*?Show this Run/);
  assert.doesNotMatch(box, /shift stopped: builder reported stuck/, 'Ploeg’s sentence only repeats the cause, so it is left out');
  const plan = decisionPlan(detail, model({ detailId: '111', canWrite: true }), reason);
  assert.equal(plan.entries.length, 2);
  assert.deepEqual(plan.entries[0].actions, [], 'the cause is fixed in the cluster, so its step links nowhere');
  assert.doesNotMatch(plan.primary, /work-answer/);
});

test('a stopped Work Item offers Try again where the tracker sentence was, unless its reason has its own action', () => {
  const budget = demoDetail('110');
  const operator = decisionPlan(budget, model({ detailId: '110', canWrite: true }), detailReason(budget));
  const last = operator.entries.at(-1);
  assert.equal(last.text, 'Then press Try again. Assigning the task to the Team again in its tracker also starts it again. Find <strong>DEMO-10</strong> in the demo tracker.', 'the tracker stays findable as the other way');
  assert.match(last.actions[0], /^<button type="button" class="button primary" data-action="work-retry" data-id="110">[^]*<span class="button-label">Try again<\/span><\/button>$/, 'with no link-out to open, Try again is the one primary action');
  assert.match(last.actions[1], /Copy DEMO-10/);
  assert.equal(operator.primary, last.actions[0]);
  const page = detailMarkup(budget, model({ detailId: '110', canWrite: true }));
  assert.equal(page.match(/data-action="work-retry"/g).length, 1, 'the page shows the button once, at the top');
  assert.match(byId(page, 'work-standing'), /class="button primary" data-action="work-retry" data-id="110"/);

  const viewer = decisionPlan(budget, model({ detailId: '110' }), detailReason(budget));
  assert.match(viewer.entries.at(-1).text, /^Then assign the task to the Team again in its tracker\./);
  assert.doesNotMatch(detailMarkup(budget, model({ detailId: '110' })), /data-action="work-retry"/, 'a viewer gets no button: Ploeg would answer 403');

  const reviewed = demoDetail('109');
  reviewed.item.url = 'https://tracker.test/tasks/9';
  const withLinks = decisionPlan(reviewed, model({ detailId: '109', canWrite: true }), detailReason(reviewed));
  assert.match(withLinks.primary, /Open pull request #7/, 'the pull request to read stays the primary action');
  assert.equal(withLinks.entries.at(-1).text, 'Then press Try again. Assigning the task to the Team again in Vikunja also starts it again.');
  assert.match(withLinks.entries.at(-1).actions[0], /class="button secondary" data-action="work-retry" data-id="109"/);
  assert.match(withLinks.entries.at(-1).actions[1], /class="button secondary" href="https:\/\/tracker\.test\/tasks\/9"[^]*Open the task in Vikunja/);

  const stale = demoDetail('113');
  assert.match(decisionPlan(stale, model({ detailId: '113', canWrite: true }), detailReason(stale)).entries.at(-1).actions[0], /data-action="work-retry" data-id="113"/, 'a Work Item Ploeg stopped retrying restarts the same way');

  const manual = demoDetail('110');
  manual.item = { ...manual.item, provider: 'manual', externalId: '' };
  assert.equal(decisionPlan(manual, model({ detailId: '110', canWrite: true }), detailReason(manual)).entries.at(-1).text, 'Then press Try again.', 'a Work Item without a tracker task names no tracker');

  const asked = demoDetail('111');
  const question = detailMarkup(asked, model({ detailId: '111', canWrite: true }));
  assert.match(byId(question, 'work-standing'), /data-form="work-answer"/, 'the field stands at the top, so no button has to lead to it');
  assert.doesNotMatch(question, /data-action="work-retry"/, 'answering restarts it with the answer');

  const session = demoDetail('110');
  session.shifts[0].closeReason = 'operator_failed';
  session.item.latestShift = session.shifts[0];
  assert.doesNotMatch(detailMarkup(session, model({ detailId: '110', canWrite: true })), /data-action="work-retry"/, 'the session retries it');

  const approved = demoDetail('110');
  approved.shifts[0].closeReason = 'review_approved';
  approved.item = { ...approved.item, latestShift: approved.shifts[0], pullRequestState: 'open' };
  assert.equal(detailReason(approved).code, 'approved_to_merge');
  assert.doesNotMatch(detailMarkup(approved, model({ detailId: '110', canWrite: true })), /data-action="work-retry"/, 'merging finishes it');

  const taken = demoDetail('110');
  taken.shifts[0].closeReason = 'taken_over';
  taken.item.latestShift = taken.shifts[0];
  assert.doesNotMatch(detailMarkup(taken, model({ detailId: '110', canWrite: true })), /data-action="work-retry"/, 'hand-back continues it');
});

test('Try again is the quieter button whenever its confirmation adds a caution, also for an infrastructure cause', () => {
  const killed = demoDetail('112');
  const reason = detailReason(killed);
  assert.deepEqual([reason.code, reason.caution], ['writing_run_killed_repeatedly', 'Not the Work Item’s fault. Trying again is likely to fail the same way until the cluster is healthy, so check Status first.']);
  const plan = decisionPlan(killed, model({ detailId: '112', canWrite: true }), reason);
  assert.match(plan.entries.at(-1).actions[0], /^<button type="button" class="button secondary" data-action="work-retry" data-id="112">/);
  assert.equal(plan.primary, plan.entries.at(-1).actions[0]);
  const page = detailMarkup(killed, model({ detailId: '112', canWrite: true }));
  assert.match(byId(page, 'work-standing'), /<button type="button" class="button secondary" data-action="work-retry" data-id="112">/);
  assert.doesNotMatch(page, /class="button primary" data-action="work-retry"/);

  const gateway = demoDetail('113');
  assert.match(decisionPlan(gateway, model({ detailId: '113', canWrite: true }), detailReason(gateway)).primary, /class="button primary" data-action="work-retry" data-id="113"/, 'agents that failed by themselves leave Try again primary');
  for (const run of gateway.runs) if (run.outcome === 'failed') run.failureReason = 'infra_llm';
  const faulted = detailReason(gateway);
  assert.equal(faulted.caution, 'Not the Work Item’s fault. Trying again is likely to fail the same way until the model gateway is healthy, so check Status first.', 'failed Runs that all failed on infrastructure name the part that has to be healthy');
  assert.match(decisionPlan(gateway, model({ detailId: '113', canWrite: true }), faulted).primary, /class="button secondary" data-action="work-retry" data-id="113"/);
});

test('an agent that still waits for a worker does not count as agent work', () => {
  const shown = detail();
  const text = runs => /\d+ agent runs?(?: in \d+ attempts?)?/.exec(detailMarkup({ ...shown, runs, item: { ...shown.item, state: 'leased' } }, model({ detailId: '50' })))?.[0] ?? '';
  const [reviewer, builder, earlier] = shown.runs;
  assert.equal(text([reviewer, builder, earlier]), '3 agent runs in 2 attempts');
  assert.equal(text([{ ...reviewer, state: 'pending', startedAt: null, finishedAt: null, outcome: '', verdict: '' }, builder]), '1 agent run');
});

test('a Work Item somebody took control of says so, with the way to hand it back', () => {
  const held = detail();
  held.item.state = 'needs_human';
  Object.assign(held, { takeOver: { id: '7', state: 'taken_over', by: 'ryan', shiftId: '2', round: 1, branch: 'agent/x', requestedAt: '2026-12-20T09:00:00.000Z', yieldedAt: '2026-12-20T09:01:00.000Z', commit: null, workInProgress: null, pushed: null, detail: null, handedBackAt: null, handedBackShiftId: null } });
  const shown = work => detailMarkup(work, model({ detailId: '50', userId: 'ryan', userRole: 'operator' }));
  assert.match(shown(held), /data-form="work-hand-back"/);
  assert.doesNotMatch(shown(detail()), /data-form="work-hand-back"/);
});
