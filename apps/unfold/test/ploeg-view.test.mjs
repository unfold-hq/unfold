import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activePloegLane, appendPage, attemptLabel, cancelDialogMarkup, cancelSummary, canStop, cellSummary, checkoutDialogMarkup, contextDialogMarkup, contextErrors, contextMarkup, contextReach, contextSize, decisionPlan, detailMarkup, laneBackLabel, linkLabel, mergeOverviews, ploegLanes, ploegReview, reasonGroups, refreshOverview, reviewFacts, roundLadder, runLogsMarkup, runAttempts, runGroups, runOrder, runResult, statusFacts, teamOverview, workItemRef, workMarkup } from '../public/ploeg.js';
import { accountParts, changeLines, writerAccount } from '../public/core/writer-account.js';
import { detailReason } from '../public/core/reasons.js';
import { grafanaTeam, runExplorer } from '../public/core/observability.js';
import { noCourse } from '../public/core/run-course.js';
import { ploegDemo } from '../src/ploeg-demo.ts';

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
  assert.match(html, /data-action="ploeg-lane" data-id="awaiting_review" aria-pressed="true">Ready for review<span class="count">1<\/span>/);
  assert.match(html, /data-action="ploeg-lane" data-id="needs_human" aria-pressed="false">Needs you<span class="count">4<\/span>/);
  assert.match(html, /<a class="list-row" href="#work\/105\?lane=awaiting_review&amp;team=delivery"[^>]*data-work-row data-id="105"/);
  assert.doesNotMatch(html, /data-id="101"/);
  assert.match(html, /<span class="chip" title="Every planned Round ran and no reviewer asked for more changes\.">[^]*?<span>No changes requested<\/span>/, 'a review row says what the reviewer did, not a close-reason code');
  assert.doesNotMatch(html, /Every Round ran/);
  const facts = workMarkup(model({ data, lane: 'awaiting_review', team: 'delivery', reviewFacts: { 105: reviewFacts(demoDetail('105')) } }));
  assert.match(facts, /<span>PR #5 · No agent verdict<\/span>/, 'once the detail is known the row names the pull request and the agent verdict');
  const stale = { 105: { ...reviewFacts(demoDetail('105')), updatedAt: '2000-01-01T00:00:00Z' } };
  assert.doesNotMatch(workMarkup(model({ data, lane: 'awaiting_review', team: 'delivery', reviewFacts: stale })), /PR #5/, 'facts from an older version of the Work Item are not shown');
  assert.doesNotMatch(html, /ploeg-metric|panel|ploeg-work-row/, 'no legacy classes');
  const empty = workMarkup(model({ data: { ...data, lanes: { ...data.lanes, awaiting_review: { items: [], nextCursor: null, cursors: {}, partial: false } } }, lane: 'awaiting_review' }));
  assert.match(empty, /No pull requests wait for your review/);
});

test('a pull request whose reviewer kept failing reads as unreviewed in the review lane and on its page', () => {
  const base = ploegDemo.items.find(item => item.id === '105');
  const item = { ...structuredClone(base), latestShift: { ...structuredClone(base.latestShift), closeReason: 'review_failed' } };
  const html = workMarkup(model({ data: teamOverview(overview('delivery', [item])), lane: 'awaiting_review', team: 'delivery' }));
  assert.match(html, /<span class="chip" data-tone="attention" title="The reviewer Run kept failing, so no agent reviewed this pull request\. Review it yourself\.">[^]*?<span>Agent review unavailable<\/span>/);
  assert.doesNotMatch(html, /No changes requested|Agent approved/);
  const facts = workMarkup(model({ data: teamOverview(overview('delivery', [item])), lane: 'awaiting_review', team: 'delivery', reviewFacts: { 105: { ...reviewFacts(demoDetail('105')), updatedAt: item.updatedAt } } }));
  assert.match(facts, /<span>PR #5 · Agent review unavailable<\/span>/);
  const unreviewed = detail();
  unreviewed.shifts[0].closeReason = 'review_failed';
  unreviewed.item.latestShift = unreviewed.shifts[0];
  const review = ploegReview(unreviewed);
  assert.equal(review.closeReason, 'review_failed');
  assert.match(review.closeMeaning, /^No agent reviewed this pull request/);
});

test('the Needs you lane shows flat rows with their reason chip when no reason repeats', () => {
  const items = ploegDemo.items.filter(item => item.team === 'delivery');
  const html = workMarkup(model({ data: teamOverview(overview('delivery', items)), lane: 'needs_human' }));
  assert.match(html, /<ul class="work-groups"><li class="work-flat">/);
  assert.doesNotMatch(html, /class="reason-band"/, 'a reason no other Work Item shares gets no header');
  for (const chip of ['Every Round ran, no result', 'Reviewer still wants changes', 'Cluster kept stopping the writer', 'Needs a decision']) assert.match(html, new RegExp(`<span class="chip" data-tone="attention" title="[^"]*"><span>${chip}</span></span>`), chip);
  assert.match(html, /<span>Not routed<\/span>/, 'the routing warning stays on its row');
  assert.match(html, /Vikunja DEMO-9<\/span><span class="work-row-repo">[^]*?<\/span><span title="Round: [^"]+">Round 4<\/span>/);
  assert.doesNotMatch(html, /work-row-attempts/, 'rows count Rounds, not a second word for Runs');
  assert.match(html, /class="work-row-facts dots"/, 'row facts join with dots that never start a line');
  assert.doesNotMatch(html, /work-row-spend/, 'demo rows show no budget meter: nothing was spent');
  assert.doesNotMatch(html, new RegExp(`US\\$${space}0,00`));
  assert.match(html, /<span class="sr-only">Updated <\/span><time class="num" datetime=/);
  const all = workMarkup(model({ data: teamOverview(overview('delivery', items)), lane: 'open' }));
  assert.match(all, /<span class="state-badge"><span class="badge" data-tone="attention" data-state="needs_human">[^]*?Needs you<\/span><span class="state-reason" data-tone="attention">Reviewer still wants changes<\/span>/, 'the Open lane shows each state with its reason');
  assert.match(all, /<span class="sr-only">Created <\/span><time class="num" datetime=/, 'a newest-first lane dates rows by creation, the order it lists them in');
  const research = workMarkup(model({ data: teamOverview(overview('research', ploegDemo.items.filter(item => item.team === 'research'))), lane: 'closed' }));
  assert.match(research, /data-id="116"[^]*?<span class="badge" data-tone="neutral" data-state="rejected">[^]*?Rejected<\/span>/, 'a rejected proposal is a neutral Rejected, never a green Done');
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
  assert.match(html, /Showing the loaded pages of each Team\./);
  assert.match(html, /data-action="ploeg-more"/);
  assert.match(html, /research · DEMO-10/, 'rows name their Team when all Teams show');
  const failed = mergeOverviews([{ team: 'delivery', data: delivery }, { team: 'research', error: { message: 'Ploeg did not answer.' } }]);
  assert.deepEqual(failed.errors, [{ team: 'research', message: 'Ploeg did not answer.' }]);
  const partial = workMarkup(model({ data: failed }));
  assert.match(partial, /Could not read Team research/);
  assert.match(partial, /The list and its counts leave out Team research\./);
  assert.match(partial, /data-action="ploeg-lane" data-id="needs_human" aria-pressed="true">Needs you<span class="count">4\+<\/span>/, 'counts say they are a lower bound while a Team is missing');
  assert.match(partial, /data-action="ploeg-refresh" data-id="partial">Try again/, 'Try again is told apart from the toolbar Refresh');
  const none = mergeOverviews([{ team: 'delivery', error: { message: 'down' } }, { team: 'research', error: { message: 'down' } }]);
  assert.equal(none.available, false);
  const unavailable = workMarkup(model({ data: none }));
  assert.match(unavailable, /Could not load Work[^]*down[^]*data-action="ploeg-refresh" data-id="unavailable"/);
  assert.doesNotMatch(unavailable, /work-toolbar/, 'no toolbar Refresh beside the card that has its own Try again');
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

test('grouping bands only reasons two or more Work Items share, after the flat rows, largest first', () => {
  const base = ploegDemo.items.find(item => item.id === '108');
  const other = ploegDemo.items.find(item => item.id === '109');
  const items = [{ ...other, id: '2' }, ...['7', '3', '9'].map(id => ({ ...base, id }))];
  const groups = reasonGroups(items);
  assert.deepEqual(groups.map(group => [group.grouped, group.reason.chip, group.items.map(item => item.id)]), [[false, 'Reviewer still wants changes', ['2']], [true, 'Every Round ran, no result', ['7', '3', '9']]]);
  const html = workMarkup(model({ data: teamOverview(overview('delivery', items)), lane: 'needs_human' }));
  assert.match(html, /<li class="work-group" role="group" aria-labelledby="work-group-1"><div class="reason-band" data-tone="attention" title="[^"]+"><span class="reason-band-icon" aria-hidden="true"><svg[^]*?<\/svg><\/span><h3 class="reason-band-title" id="work-group-1">Every Round ran, no result<span class="reason-band-count num"><span class="sr-only">, <\/span>3<span class="sr-only"> Work Items<\/span><\/span><\/h3><p class="reason-band-fix" title="[^"]+">Open the Work Item to see whether the writer changed nothing or the reviewer still wants changes\.<\/p><\/div>/);
  const band = html.slice(html.indexOf('class="reason-band"'));
  assert.doesNotMatch(band, /<span>Every Round ran, no result<\/span>/, 'rows in a band leave the reason to it');
  assert.match(band, /<span>Not routed<\/span>/, 'rows keep their own routing warning');
});

test('rows show spend only when there is some, or while a Work Item runs, and never in the demo', () => {
  const running = { ...ploegDemo.items.find(item => item.id === '102'), latestShift: { round: 1, budgetUsd: 3, spentUsd: null, reservedUsd: 0.2, closeReason: '' } };
  const spent = { ...ploegDemo.items.find(item => item.id === '109'), latestShift: { round: 4, budgetUsd: 3, spentUsd: 1.25, reservedUsd: 0, closeReason: 'fix_round_cap_reached', closedAt: at } };
  const idle = { ...ploegDemo.items.find(item => item.id === '110'), latestShift: { round: 1, budgetUsd: 3, spentUsd: 0, reservedUsd: 0, closeReason: 'budget exhausted', closedAt: at } };
  const live = { ...teamOverview(overview('delivery', [running, spent, idle])), demo: false };
  const all = workMarkup(model({ data: live, lane: 'open' }));
  assert.match(all, /Not reported of <span class="num">US\$\u00a03,00<\/span>/, 'a running Work Item without a settlement reads Not reported');
  assert.match(all, /<span class="num">US\$\u00a01,25<\/span> of <span class="num">US\$\u00a03,00<\/span>/);
  assert.equal((all.match(/work-row-spend"/g) || []).length, 2, 'the Work Item that spent nothing shows no meter');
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
  assert.deepEqual(review.instructionFiles, ['CLAUDE.md', '.claude/'], 'only the latest Shift findings are scanned');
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
  assert.match(html, /No pull request link reported/);
  assert.match(html, /Find it on the forge by its branch/);
  assert.doesNotMatch(html, /Open pull request/);
});

test('a ready-for-review item leads with a status panel: the headline, the primary action and every figure', () => {
  const html = detailMarkup(detail(), model({ detailId: '50', lane: 'awaiting_review' }));
  assert.match(html, /<h3 class="work-status-headline" id="work-status-headline">Ready for your review · Agent approved PR #9 after 2 Rounds<\/h3>/, 'the headline states what happened');
  assert.ok(html.indexOf('id="ploeg-item-title"') < html.indexOf('id="work-status"') && html.indexOf('id="work-status"') < html.indexOf('id="work-decision"'), 'the status panel heads the detail, above the review box');
  assert.match(html, /<div class="work-status-actions"><a class="button primary" href="https:\/\/forge.test\/acme\/shop\/pulls\/9" target="_blank" rel="noopener noreferrer" data-link-out="pr">[^]*Open pull request #9[^]*<\/a><\/div><\/div>/, 'the panel carries the primary action');
  assert.equal((html.match(/>Open pull request #9</g) || []).length, 2, 'the primary action in the status panel and in the phone action bar');
  assert.match(html, /<div class="work-sticky-actions" role="group" aria-label="Next step"><a class="button primary"[^>]*>[^]*Open pull request #9/);
  const panel = html.slice(html.indexOf('id="work-status"'), html.indexOf('id="work-decision"'));
  assert.deepEqual([...panel.matchAll(/<h4 class="work-status-label overline" id="work-status-(\w+)">/g)].map(match => match[1]), ['agents', 'change'], 'the agents and the change, and no flow group without delivery facts');
  assert.deepEqual([...panel.matchAll(/<span class="stat-label">([^<]*)<\/span>/g)].map(match => match[1]), ['Spend', 'Tokens', 'Run time', 'Roles', 'Pull request', 'Checks', 'Change', 'Approval']);
  assert.match(panel, new RegExp(`<strong class="meter-value">US\\$${space}1,23</strong>`), 'money in nl-NL with two decimals');
  assert.match(panel, /<strong class="stat-value">#9<\/strong>/);
  assert.doesNotMatch(panel, /unfold-card|rarity|Ticket card|plays|Unsigned/i, 'no card traces on the Work Item page');
  const box = html.slice(html.indexOf('id="work-decision"'), html.indexOf('id="work-brief"'));
  assert.doesNotMatch(box, /<div class="work-receipt">/, 'the box leaves the figures to the status panel');
  assert.doesNotMatch(box, /Open pull request #9/, 'the box does not repeat the primary action');
  assert.match(box, /<button type="button" class="button ghost work-jump" data-action="work-run" data-id="14">Read the findings/);
  assert.match(box, /Pull request #9 reported by the writer/);
  assert.match(box, new RegExp(`Within its US\\$${space}2,50 budget`));
  assert.match(box, /The agent reviewer approved[^]*Agent review is evidence, not a human review\./);
  assert.match(box, /<p class="meta work-checklist-note">1 not reported: CI<\/p>/, 'CI is never shown green; the unknown folds into a muted line');
  assert.match(box, /Findings name instruction files[^]*<code>CLAUDE\.md<\/code> <code>\.claude\/<\/code> are named in the findings\. Check them in the diff before you merge\./);
  const titles = [...box.matchAll(/<li class="work-check" data-tone="(\w+)">[^]*?<p class="work-check-title">([^<]*)/g)].map(match => [match[1], match[2]]);
  assert.equal(titles[0][1], 'Findings name instruction files', 'what needs attention comes first');
  assert.match(box, /<details class="disclosure" id="work-forge-50"><summary><span class="disclosure-summary">What happens when you merge, ask for changes or close it<\/span>/);
  assert.match(box, /<dt>Merge<\/dt><dd>Ploeg marks the Work Item Done\.<\/dd>[^]*<dt>Request changes<\/dt>[^]*<dt>Close without merging<\/dt><dd>The Work Item comes back to you as Needs you\.<\/dd>/);
  assert.doesNotMatch(html, /<form|style=/);
});

test('with delivery facts, the status panel reads tokens, the diff, checks, approval and flow from them', () => {
  const card = { workItemId: '50', state: 'in_review', totals: { inputTokens: 433100, outputTokens: 21700, runSeconds: 300, runs: 2, rounds: 2 }, roles: [{ role: 'builder', runs: 1 }, { role: 'reviewer', runs: 1 }], plays: [{ number: 9, state: 'open', url: 'https://forge.test/acme/shop/pulls/9', additions: 120, deletions: 8, changedFiles: 4, ci: { state: 'success' } }], steward: { name: 'ryan', source: 'approver' }, flow: { leadTime: { seconds: 86400 * 23, start: 'tracker_created', end: 'now', running: true }, cycleTime: { seconds: 300, start: 'first_run', end: 'now', running: true } } };
  const groups = statusFacts(detail(), card, { now: Date.parse('2026-10-11T12:00:00Z') });
  const facts = Object.fromEntries(groups.flatMap(group => group.facts.map(fact => [fact.label, fact])));
  assert.match(facts.Tokens.value, /433,1K in · 21,7K out/);
  assert.equal(facts['Run time'].value, '5 min');
  assert.equal(facts.Roles.value, 'builder ×1 · reviewer ×1');
  assert.equal(facts.Change.value, '+120 −8');
  assert.equal(facts.Change.detail, '4 files');
  assert.equal(facts.Checks.value, 'CI passed');
  assert.equal(facts.Approval.value, 'ryan');
  const html = detailMarkup(detail(), model({ detailId: '50', lane: 'awaiting_review', card }));
  const box = html.slice(html.indexOf('id="work-decision"'), html.indexOf('id="work-brief"'));
  assert.match(box, /CI passed/, 'the review box repeats the reported CI state');
  assert.doesNotMatch(box, /not reported: CI|No CI result/, 'the review box does not contradict the reported CI state');
});

test('before a merge the review box says what CI checked, and a lone review bot does not pass for the tests', () => {
  const boxWith = ci => {
    const card = { workItemId: '50', state: 'in_review', totals: {}, roles: [], plays: [{ number: 9, state: 'open', url: 'https://forge.test/acme/shop/pulls/9', ci }] };
    const html = detailMarkup(detail(), model({ detailId: '50', lane: 'awaiting_review', card }));
    return html.slice(html.indexOf('id="work-decision"'), html.indexOf('id="work-brief"'));
  };
  const passed = (...names) => names.map(context => ({ context, state: 'success' }));
  assert.match(boxWith({ state: 'success', checks: passed('review-bot') }), /CI passed<\/p><p class="meta">Only one check ran: review-bot\.<\/p>/);
  const full = boxWith({ state: 'success', checks: [...passed('lint', 'types', 'test 1', 'test 2'), { context: 'dependency-audit', state: 'failure' }] });
  assert.match(full, /4 checks ran\. Did not pass, and may fail without stopping the merge: dependency-audit\./);
  for (const ci of [null, { state: 'unknown', checks: [] }]) {
    const box = boxWith(ci);
    assert.match(box, /data-tone="neutral">[^]*No CI result<\/p><p class="meta">The forge reported none, so nothing shows that the tests ran on this change\./);
    assert.doesNotMatch(box, /not reported: CI/);
  }
});

test('a duration that also counts working hours says so, and never reads as if nobody worked', () => {
  const span = { from: '2026-12-24T20:15:00Z', to: '2026-12-24T21:40:00Z', seconds: 5100, workingSeconds: 0, running: true, start: 'tracker_created', end: 'now' };
  const groups = statusFacts(detail(), { workItemId: '50', state: 'leased', totals: { runs: 1 }, roles: [], plays: [], flow: { statuses: [], leadTime: span, cycleTime: span } }, { now: Date.parse('2026-12-24T21:40:00Z') });
  const cycle = groups.find(group => group.id === 'flow').facts.find(fact => fact.label === 'Cycle time');
  assert.deepEqual([cycle.value, cycle.detail], ['1 h 25 min', '0 h in working hours · so far']);
});

test('with more than one attempt the page says which figures are of all attempts and which of this one', () => {
  const card = { workItemId: '50', state: 'awaiting_review', totals: { runs: 3, shifts: 2, costUsd: 2.5 }, roles: [], plays: [] };
  const spend = shown => statusFacts(shown, card, {}).flatMap(group => group.facts).find(fact => fact.label === 'Spend').detailHtml;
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

test('the status panel shows the row of steps and what is known, and keeps every figure one click away', () => {
  const html = detailMarkup(detail(), model({ detailId: '50', lane: 'awaiting_review' }));
  const panel = html.slice(html.indexOf('id="work-status"'), html.indexOf('</section>', html.indexOf('id="work-status"')));
  assert.match(panel, /<span class="work-status-total"/);
  assert.match(panel, /<p class="work-known">US\$[^<]*1,23[^<]* of US\$[^<]*2,50<\/p>/, 'no checks, diff or approval are known, so none is named');
  assert(panel.indexOf('class="step-row"') < panel.indexOf('id="work-figures"'));
  assert.match(panel, /<details class="disclosure plain" id="work-figures"><summary data-action="fold" data-id="work-figures">/);
  assert.match(panel, /data-action="work-run" data-id="14"/);
  assert.doesNotMatch(panel, /data-id="12"/, 'a Run of an earlier attempt is no step of this one');
  const flying = detailMarkup(detail(), model({ detailId: '50', lane: 'awaiting_review', flags: { 'work.live-view': true } }));
  assert.doesNotMatch(flying, /class="step-row"/, 'the live view draws its own stages');
});

test('what an attempt cost never drops when its last Run ends before the cost settles', () => {
  const amounts = (state, runs) => /<p class="work-known">([^<]*)/.exec(detailMarkup({ ...detail(), item: { ...detail().item, state }, shifts: [{ ...detail().shifts[0], spentUsd: 0.05, closedAt: state === 'leased' ? null : later }], runs }, model({ detailId: '50', lane: 'open' })))?.[1].replace(/\s/g, ' ');
  const [reviewer, builder] = detail().runs;
  const cost = (run, costUsd, costStatus = 'observed') => ({ ...run, costStatus, usage: { costUsd } });
  assert.match(amounts('leased', [{ ...reviewer, state: 'running', finishedAt: null, verdict: '', outcome: null, costStatus: 'unknown', usage: null }, cost(builder, 0.22)]), /0,22 so far of/);
  assert.match(amounts('awaiting_review', [cost(reviewer, 0.07), cost(builder, 0.22)]), /0,29 of/);
  assert.match(amounts('awaiting_review', [{ ...reviewer, costStatus: 'unknown', usage: null }, cost(builder, 0.22)]), /0,22 so far of/, 'a Run without a reported cost leaves the amount open');
});

test('the cost of an attempt counts what the agent at work spent, and nothing of an earlier attempt', () => {
  const line = (runs, costUsd) => /<p class="work-known">([^<]*)/.exec(detailMarkup({ ...detail(), item: { ...detail().item, state: 'leased' }, shifts: [{ ...detail().shifts[0], spentUsd: 0.05, closedAt: null }], runs }, model({ detailId: '50', lane: 'open', card: { workItemId: '50', state: 'running', plays: [], roles: [], live: { runningRuns: 1, runSeconds: 40, observedAt: later, usageComplete: false, costUsd } } })))?.[1].replace(/\s/g, ' ');
  const [reviewer, builder] = detail().runs;
  const ended = { ...builder, costStatus: 'observed', usage: { costUsd: 0.05 } };
  const working = { ...reviewer, state: 'running', finishedAt: null, verdict: '', outcome: null, costStatus: 'unknown', usage: null };
  assert.match(line([working, ended], 0.18), /0,18 so far of/);
  assert.match(line([working, ended, { ...ended, id: '7', shiftId: 'an-earlier-attempt', usage: { costUsd: 1 } }], 1.18), /0,18 so far of/);
  assert.match(line([working, ended], 0.02), /0,05 so far of/, 'an older running total never lowers the amount');
});

test('a reviewer that left no review reads as no review, and an earlier reader’s findings are not taken for one', () => {
  const box = last => {
    const shown = detail();
    const [reviewer, builder] = shown.runs;
    const html = detailMarkup({ ...shown, runs: [{ ...reviewer, verdict: '', findings: '', ...last }, builder, { ...reviewer, id: '11', role: 'tests', round: 0, verdict: '', findings: 'No test covers the rounding.' }] }, model({ detailId: '50', lane: 'awaiting_review' }));
    return html.slice(html.indexOf('id="work-decision"'), html.indexOf('id="work-brief"'));
  };
  assert.match(box({}), /data-tone="attention">[^]*?No agent reviewed this change[^]*?The reviewer finished without leaving a review\. Look at the change yourself/);
  assert.match(box({}), /data-action="work-run" data-id="14">Show what the reviewer did/);
  assert.match(box({ outcome: 'failed' }), /No agent reviewed this change[^]*?The reviewer kept failing\./);
  assert.match(box({ findings: 'Looks right.' }), /The reviewer reported no change needed but gave no verdict\.[^]*data-id="14">Read the findings/);
});

test('a ready-for-review item whose CI did not pass says it is not ready, lists the checks and leads with them, not the review', () => {
  const play = ci => ({ number: 9, state: 'open', url: 'https://forge.test/acme/shop/pulls/9', branch: 'agent/50', ci, reviews: [] });
  const cancelled = { state: 'failure', checks: [{ context: 'e2e / flux-local', state: 'failure' }, { context: 'e2e / kubeconform', state: 'failure' }], headSha: 'abc', capturedAt: '2026-10-11T12:00:00Z' };
  const html = detailMarkup(detail(), model({ detailId: '50', lane: 'awaiting_review', card: { workItemId: '50', plays: [play(cancelled)] } }));
  assert.match(html, /<h3 class="work-status-headline" id="work-status-headline">CI did not pass on pull request #9, so it is not ready for review\.<\/h3>/);
  assert.match(html, /<div class="work-status-actions"><a class="button primary" href="https:\/\/forge.test\/acme\/shop\/pulls\/9"[^>]*data-link-out="pr">[^]*?See why CI did not pass[^]*?<\/a><\/div>/);
  assert.doesNotMatch(html, />Open pull request #9</, 'review is not offered as the next step');
  const box = html.slice(html.indexOf('id="work-decision"'), html.indexOf('id="work-brief"'));
  assert.match(box, /Not ready for review/);
  assert.doesNotMatch(box, /Ready for your review/);
  const titles = [...box.matchAll(/<li class="work-check" data-tone="(\w+)">[^]*?<p class="work-check-title">([^<]*)/g)].map(match => [match[1], match[2]]);
  assert.deepEqual(titles[0], ['danger', 'CI did not pass on pull request #9, so it is not ready for review.'], 'the CI result comes first');
  assert.match(box, /Not passing: <code>e2e \/ flux-local<\/code> <code>e2e \/ kubeconform<\/code>\./);

  const running = detailMarkup(detail(), model({ detailId: '50', lane: 'awaiting_review', card: { workItemId: '50', plays: [play({ state: 'pending', checks: [], headSha: 'abc', capturedAt: '2026-10-11T12:00:00Z' })] } }));
  assert.match(running, /id="work-status-headline">CI is still running on pull request #9\. Review waits until it passes\.<\/h3>/);
  assert.match(running, />Follow CI on pull request #9</);
  assert.match(running, /Ready for your review/);

  const passed = detailMarkup(detail(), model({ detailId: '50', lane: 'awaiting_review', card: { workItemId: '50', plays: [play({ state: 'success', checks: [], headSha: 'abc', capturedAt: '2026-10-11T12:00:00Z' })] } }));
  assert.match(passed, /id="work-status-headline">Ready for your review · Agent approved PR #9 after 2 Rounds<\/h3>/, 'passed CI keeps the review');
  assert.match(passed, />Open pull request #9</);
});

test('a needs-you item explains why with Ploeg’s own words, the evidence Runs and what to do in the tracker', () => {
  const html = detailMarkup(demoDetail('109'), model({ detailId: '109' }));
  assert.match(html, /Why this needs you/);
  assert.doesNotMatch(html, /work-decision-headline/, 'the reason is said once, in the status line, not again as a box headline');
  assert.equal((html.match(/Reviewer still wants changes/g) || []).length, 2, 'once in the status headline and once in the decision box');
  assert.match(html, /“the reviewer kept asking for changes and the fix-round cap was reached; a person is asked to take over”/);
  assert.match(html, /data-action="work-run" data-id="44"/);
  assert.match(html, /Read the findings\. Finish the branch by hand, or tell the next attempt what must change, in the ticket or when you press Try again\.<\/p><div class="work-step-actions"><a class="button primary" href="https:\/\/forge\.example\.invalid\/example\/order-service\/pulls\/7"[^>]*data-link-out="pr">[^]*Open pull request #7[^]*<button type="button" class="button ghost work-jump" data-action="work-run" data-id="44">Read the reviewer’s findings/, 'the step says which button to press: the pull request first, then the findings');
  assert.match(html, /Then assign the task to the Team again in Vikunja\./);
  assert.doesNotMatch(html, /proposed Ploeg work/, 'the page never advertises the roadmap');
  assert.match(html, /<div class="work-sticky-actions" role="group" aria-label="Next step"><a class="button primary"[^>]*>[^]*Open pull request #7/, 'phones carry the same primary action');
  assert.doesNotMatch(html, /Open the task in|>Open Vikunja</, 'no tracker link when Ploeg reported none');
  const linked = demoDetail('109');
  linked.item.url = 'https://tracker.test/tasks/9';
  assert.match(detailMarkup(linked, model({ detailId: '109' })), /<a class="button secondary" href="https:\/\/tracker.test\/tasks\/9" target="_blank" rel="noopener noreferrer" data-link-out="tracker">[^]*Open the task in Vikunja/);
  assert.match(detailMarkup(demoDetail('109'), model({ detailId: '109', trackerUrl: 'https://tracker.test/' })), />Open Vikunja</, 'only the tracker root is known, so the link says so');
  const stuck = detailMarkup(demoDetail('111'), model({ detailId: '111' }));
  assert.match(stuck, /Agent is stuck[^]*The builder reported that it cannot finish in Round 2 without a person\./);
  assert.doesNotMatch(stuck, /<blockquote class="work-quote">/, 'Ploeg’s sentence repeats the stuck reason the question already shows, so it is left out');
  assert.equal((stuck.match(/every source in the repository stops at 2023/g) || []).length, 4, 'once as what the builder needs from you, once in the Run body, and in Activity’s quote and raw JSON');
  assert.doesNotMatch(stuck, /<p class="work-run-summary">Illustrative: the brief asks/, 'the Run summary is dropped when the stuck reason already says it');
  assert.match(stuck, /<details class="work-run" id="work-run-28" data-tone="attention">/, 'the Run stays closed: the box already shows why it is stuck');
});

test('a writer that spent its model allowance reads as one plain sentence, with what the agent printed folded away', () => {
  const detail = demoDetail('111');
  const spent = 'last agent message: Error: litellm.BadRequestError: Litellm_proxyException - Budget has been exceeded! Key=ploeg-0c3699a2bb3b (sk-...0h6g) Current cost: 2.059854912, Max budget: 2.0 | {"code":-32603}';
  detail.shifts[0].closeReason = 'writing_run_failed_repeatedly';
  detail.item.latestShift = detail.shifts[0];
  Object.assign(detail.runs.find(run => run.id === '28'), { outcome: 'failed', failureReason: 'agent_error', stuckReason: spent, round: 1 });
  detail.events.unshift({ id: '999', action: 'work_item.needs_human', at, detail: { reason: 'shift stopped: builder failed 3 times in round 1 without writing the branch — a person should look at why the run keeps dying' } });
  const html = detailMarkup(detail, model({ detailId: '111' }));
  const box = html.slice(html.indexOf('id="work-decision"'), html.indexOf('id="work-brief"'));
  assert.match(box, /The builder failed three times in Round 1 without writing the branch, so Ploeg stopped trying\./);
  assert.doesNotMatch(box, /<blockquote class="work-quote">/, 'Ploeg’s sentence only repeats the reason');
  assert.match(box, /<p class="work-evidence-text">It spent [^<]*2[.,]06 of the [^<]*2[.,]00 Ploeg authorized for it, so the model gateway refused its next call and the agent stopped\.<\/p><details class="disclosure plain"><summary><span class="disclosure-summary">What the agent printed<\/span>/);
  assert.match(box, /Split the ticket or raise the Role’s per-Run allowance, then retry the Work Item\./);
});

test('merged work that was reverted says so, and how to have it made again', () => {
  const detail = demoDetail('111');
  Object.assign(detail.item, { state: 'done', provider: 'vikunja' });
  detail.events = [{ id: '1001', action: 'pull_request.reverted', at, detail: {} }, { id: '1000', action: 'work_item.done', at, detail: { reason: 'pull request merged' } }];
  const html = detailMarkup(detail, model({ detailId: '111' }));
  const box = html.slice(html.indexOf('id="work-decision"'), html.indexOf('id="work-brief"'));
  assert.match(box, /Reverted/);
  assert.match(box, /The pull request was merged, and a later pull request took the change out again\./);
  assert.match(box, /take the task off the Team in Vikunja and assign it again/);
  assert.doesNotMatch(box, /The pull request was merged\./);
  assert.doesNotMatch(box, /work-undo/, 'what is out already is not offered again');
  assert.match(detailMarkup({ ...detail, revertedBy: { number: 88, mergedAt: at } }, model({ detailId: '111' })), /The pull request was merged, and (<a [^>]*>)?pull request #88/);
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
  const box = html.slice(html.indexOf('id="work-decision"'), html.indexOf('id="work-brief"'));
  assert.doesNotMatch(box, /plan complete/, 'the misleading sentence stays in Activity only');
  assert.match(html, /<span class="work-event-detail">Plan complete; a person is asked to review and merge<\/span>/, 'Activity keeps Ploeg’s words, in the same form as the Activity page');
  assert.match(box, /<div class="work-warning" data-tone="attention">[^]*<strong>Not routed\.<\/strong>/);
  assert.match(box, /Add a repository label or a routing rule to the task\.<\/p><div class="work-step-actions"><span class="work-find">Find <strong class="mono">DEMO-8<\/strong> in Vikunja<\/span><button type="button" class="button secondary" data-action="work-copy-ref" data-value="DEMO-8">[^]*Copy DEMO-8/, 'without a link the step names the task to find, with a Copy button');
  assert.doesNotMatch(html, /disabled/, 'no disabled primary action');
  assert.doesNotMatch(box, /Ploeg reported no link/, 'the Find and Copy controls say it without an apology');
  assert.doesNotMatch(html, /work-sticky-actions/, 'no phone action bar without an action to open');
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

test('a failed driving session sends the person to that session, never to a tracker', () => {
  const failed = demoDetail('108');
  failed.item = { ...failed.item, provider: 'manual', externalId: '', url: 'https://forge.test/acme/app.git' };
  failed.shifts.at(-1).closeReason = 'operator_failed';
  if (failed.item.latestShift) failed.item.latestShift.closeReason = 'operator_failed';
  const sessions = [{ id: 'old-run', createdAt: '2026-09-19T10:00:00Z', execution: { workItemId: '108' } }, { id: 'new-run', createdAt: '2026-09-20T10:00:00Z', execution: { workItemId: '108' } }];
  const plan = decisionPlan(failed, model({ sessions }), detailReason(failed));
  assert.equal(plan.entries.length, 1, 'one step: open the session');
  assert.match(plan.primary, /class="button primary" href="#session\/new-run"[^]*Open the session/, 'the newest driving session');
  const html = detailMarkup(failed, model({ detailId: '108', sessions }));
  assert.doesNotMatch(html.slice(0, html.indexOf('id="work-brief"')), /tracker|forge\.test/i,'a manual Work Item has no task to open and no tracker to re-assign in');
  assert.match(decisionPlan(failed, model(), detailReason(failed)).primary, /href="#sessions"[^]*Open Sessions/, 'without the session at hand it opens Sessions');
});

test('a failed session Ploeg ran is duplicated or closed from the Work Item page, never tried again', () => {
  const failed = demoDetail('108');
  failed.item = { ...failed.item, provider: 'manual', externalId: '', url: '' };
  failed.shifts.at(-1).closeReason = 'operator_failed';
  if (failed.item.latestShift) failed.item.latestShift.closeReason = 'operator_failed';
  const session = { id: 's1', status: 'failed', costStatus: 'settled', failure: { message: 'The agent runtime rejected a request or reported a failure.' }, execution: { workItemId: '108' } };
  const loaded = { decision: '<div id="session-decision" tabindex="-1">failed</div>' };
  const onePage = decisionPlan(failed, model({ sessions: [session], flags: { 'work.unified': true }, session: loaded }), detailReason(failed));
  const [step] = onePage.entries;
  assert.match(step.text, /^The agent runtime rejected a request or reported a failure\. Start a new session for the same work, or close this Work Item/);
  assert.match(step.actions[0], /class="button primary" data-action="duplicate"[^]*Duplicate as a new session/);
  assert.match(step.actions[1], /class="button secondary" data-action="work-session-close" data-id="s1"[^]*Close this Work Item/);
  assert.match(step.actions[2], /data-action="work-section" data-id="session-decision"[^]*Why it failed/, 'on the one page it jumps to the session failure shown on it');
  assert.match(onePage.primary, /data-action="duplicate"/);
  assert.match(step.note, /^A session Ploeg ran cannot start again\./);
  for (const plan of [onePage, decisionPlan(failed, model({ sessions: [session] }), detailReason(failed)), decisionPlan(failed, model({ sessions: [{ ...session, costStatus: 'unknown' }] }), detailReason(failed))]) {
    const html = `${plan.entries.map(entry => `${entry.text} ${entry.actions.join('')} ${entry.note ?? ''}`).join('')}${plan.primary}`;
    assert.doesNotMatch(html, /Try again|work-session-retry|runs the same brief/, 'the server refuses to restart a session Ploeg ran, so the page never offers it');
  }
  const elsewhere = decisionPlan(failed, model({ sessions: [session] }), detailReason(failed));
  assert.match(elsewhere.primary, /class="button primary" href="#session\/s1"[^]*Open the session/, 'without the one page the session page, which carries Duplicate, is the way to start anew');
  assert.match(elsewhere.entries[0].actions[1], /class="button secondary" data-action="work-session-close"/);
  assert.match(elsewhere.entries[0].note, /Open the session and press Duplicate as a new session/);
  const notLoaded = decisionPlan(failed, model({ sessions: [session], flags: { 'work.unified': true } }), detailReason(failed));
  assert.doesNotMatch(notLoaded.entries[0].actions.join(''), /Why it failed|data-action="duplicate"|href="#session\//, 'without the session loaded there is nothing to duplicate or jump to, so no dead control');
  assert.match(notLoaded.primary, /class="button primary" data-action="work-session-close"/);
  const closed = decisionPlan(failed, model({ sessions: [{ ...session, workItemClosedAt: '2026-09-20T12:00:00Z' }] }), detailReason(failed));
  assert.doesNotMatch(closed.entries[0].actions.join(''), /work-session-close/);
  const viewer = decisionPlan(failed, model({ sessions: [session], canCancel: false }), detailReason(failed));
  assert.match(viewer.primary, /href="#session\/s1"[^]*Open the session/, 'someone who cannot operate only gets the link');
});

test('a budget stop shows its meter in the decision box and never zero money in the demo', () => {
  const html = detailMarkup(demoDetail('110'), model({ detailId: '110' }));
  const box = html.slice(html.indexOf('id="work-decision"'), html.indexOf('id="work-brief"'));
  assert.match(box, new RegExp(`The attempt’s budget of US\\$${space}0,04 could not pay for the next Round\\.<`));
  assert.match(box, /<div class="work-decision-meter"><div class="meter" data-demo>[^]*Demo · no model calls/);
  assert.doesNotMatch(html, new RegExp(`US\\$${space}0,00`));
  assert.match(box, /Then assign the task to the Team again in its tracker\.<\/p><div class="work-step-actions"><span class="work-find">Find <strong class="mono">DEMO-10<\/strong> in the demo tracker<\/span><button type="button" class="button secondary" data-action="work-copy-ref" data-value="DEMO-10">/, 'the tracker is the next step, named and copyable');
});

test('what a person rarely needs is one row with its title and a line, and stays open for who opens it', () => {
  const sections = ['work-linked-handoff', 'work-rounds', 'work-actions', 'work-activity', 'work-tech'];
  const recorded = { ...detail(), events: [{ action: 'shift.closed', at, actor: 'ploegd', detail: {} }] };
  const page = openSections => detailMarkup(recorded, model({ detailId: '50', lane: 'awaiting_review', userRole: 'admin', actions: { records: [], nextBefore: null }, openSections: new Set(openSections) }));
  const row = (html, id) => new RegExp(`<details class="card fold[^"]*" id="${id}"( open)?><summary class="fold-summary" data-action="fold" data-id="${id}"><h3 class="card-title" id="${id}-title">[^]*?</h3><span class="fold-note">[^<]`).exec(html);
  const folded = page([]);
  for (const id of sections) assert.equal(row(folded, id)?.[1], undefined, `${id} is folded`);
  for (const id of sections) assert(row(folded, id), `${id} says what is in it`);
  const positions = sections.map(id => folded.indexOf(`id="${id}"`));
  assert.deepEqual(positions, positions.toSorted((a, b) => a - b), 'the rows keep one order');
  assert(folded.indexOf('id="work-brief"') < positions[0], 'the decision, the delivery and the brief come before them');
  const remembered = page(['work-rounds']);
  assert.equal(row(remembered, 'work-rounds')[1], ' open');
  assert.equal(row(remembered, 'work-activity')[1], undefined);
});

test('Your Claude Code is open when a Run waits for the person', () => {
  const waiting = detail();
  waiting.item.waitingForClient = { actsFor: 'u1', role: 'builder', round: 1, provider: 'claude' };
  const html = detailMarkup(waiting, model({ detailId: '50', openSections: new Set() }));
  assert.match(html, /<section class="card" id="work-linked-handoff"/);
  assert.match(html, /Start in my Claude/);
});

test('the page says each thing once: checkpoints fold into Activity, an empty story is one line and failures read as a cause', () => {
  const html = detailMarkup(demoDetail('109'), model({ detailId: '109' }));
  assert.doesNotMatch(html, /work-checkpoints|work-ladder-list/);
  assert.match(html, /<p class="work-detail-facts dots">[^]*data-link-out="pr">[^]*Pull request #7/, 'the pull request is one fact in the header');
  assert.match(html, /Updated <a class="work-inline-link" href="https:\/\/forge\.example\.invalid\/example\/order-service\/pulls\/7"[^>]*>pull request #7/, 'Activity names the pull request once, as a link');
  assert.doesNotMatch(html, /Updated the pull request Pull request/);
  assert.match(html, /<p class="work-run-group">Round 4<\/p>/, 'Runs are grouped by Round for phones');
  assert.match(html, /<span class="work-run-round">Round 4 · <\/span>reader/, 'and name their Round in the row on wide screens');
  const withdrawn = detailMarkup(demoDetail('115'), model({ detailId: '115' }));
  assert.match(withdrawn, /<p class="work-note" id="work-rounds">[^]*The attempt closed <time[^]*before any Run started: the task was unassigned from the Team\./);
  assert.doesNotMatch(withdrawn, /class="card flush" id="work-rounds"/);
  const legacy = detailMarkup(demoDetail('113'), model({ detailId: '113' }));
  assert.match(legacy, /3 Runs, all failed or stuck\. These Runs ran before attempts were recorded/);
  assert.match(legacy, /<p class="work-log">Illustrative log tail/, 'a log tail keeps the mono font');
  const killed = detailMarkup(demoDetail('112'), model({ detailId: '112' }));
  assert.match(killed, /Cause: infrastructure, not the agent\. If it keeps happening, check the nodes and the network\./);
  assert.doesNotMatch(killed, /Who to call|retries automatically/, 'Ploeg stopped retrying this Work Item, so the page does not say it retries');
  const stuck = detailMarkup(demoDetail('111'), model({ detailId: '111' }));
  assert.match(stuck, /<p class="work-run-reason">The brief asks for 2026 market sizes/, 'a stuck reason in prose keeps the body font');
});

test('repeated Runs of one job are numbered, so a silent Run after two infrastructure failures reads as Run 3 of 3', () => {
  const runs = [
    { id: '196', shiftId: '113', round: 1, role: 'builder', writes: true, state: 'finished', outcome: 'failed', failureReason: 'idle' },
    { id: '193', shiftId: '113', round: 1, role: 'builder', writes: true, state: 'finished', outcome: 'failed', failureReason: 'infra_node' },
    { id: '189', shiftId: '113', round: 1, role: 'builder', writes: true, state: 'finished', outcome: 'failed', failureReason: 'infra_node' },
    { id: '190', shiftId: '113', round: 1, role: 'reviewer', writes: false, state: 'finished', outcome: 'no_change_needed' },
  ];
  const attempts = runAttempts(runs);
  assert.deepEqual(attempts.get('189'), { attempt: 1, total: 3, machineFailures: 0, next: 2 });
  assert.deepEqual(attempts.get('196'), { attempt: 3, total: 3, machineFailures: 2, next: null });
  assert.equal(attempts.has('190'), false, 'a job that ran once carries no attempt label');
  assert.equal(attemptLabel(attempts.get('196')), 'Run 3 of 3 · after 2 infrastructure failures');
  assert.equal(attemptLabel(attempts.get('189')), 'Run 1 of 3');
  const html = detailMarkup(demoDetail('112'), model({ detailId: '112' }));
  assert.match(html, /implementer<\/strong><span class="meta">[^<]*<span class="work-run-round">Round 1 · <\/span>writer · Run 10 of 10 · after 9 infrastructure failures/);
  assert.match(html, /Ploeg ran it again as Run 2\./, 'a retried infrastructure failure names the Run that followed it');
});

test('Runs are grouped by Shift and Round, failures first, newest Round first', () => {
  const runs = [
    { id: '1', shiftId: '6', round: 1, state: 'finished', outcome: 'pr_opened' },
    { id: '2', shiftId: '7', round: 1, state: 'finished', outcome: 'pr_opened' },
    { id: '3', shiftId: '7', round: 2, state: 'finished', outcome: 'no_change_needed' },
    { id: '4', shiftId: '7', round: 1, state: 'finished', outcome: 'failed', failureReason: 'infra_node' },
  ];
  assert.deepEqual(runGroups(runs, '7').map(group => [group.label, group.runs.map(run => run.id)]), [['Round 1', ['4', '2']], ['Round 2', ['3']], ['Earlier attempt · Round 1', ['1']]]);
  assert.deepEqual(runGroups([{ id: '9', round: 0, state: 'finished', outcome: 'failed' }]).map(group => group.label), ['']);
});

test('the Round ladder is Roles by Rounds with retries counted, and Runs list failures first', () => {
  const ladder = roundLadder(ploegDemo.details['109'].runs);
  assert.deepEqual(ladder.roles, ['implementer', 'reviewer', 'second-reviewer']);
  assert.deepEqual(ladder.rounds, [1, 2, 3, 4]);
  assert.deepEqual(ladder.cells.reviewer[2].map(run => run.id), ['42']);
  assert.deepEqual(ladder.cells.implementer[2], []);
  assert.equal(ladder.writes.implementer, true);
  assert.equal(roundLadder(ploegDemo.details['112'].runs).cells.implementer[1].length, 10);
  const html = detailMarkup(demoDetail('112'), model({ detailId: '112' }));
  const implementer = html.slice(html.indexOf('data-group="run"'), html.indexOf('</li>', html.indexOf('data-group="run"')));
  assert.equal(implementer.match(/data-action="work-run"/g).length, 10, 'each retry is its own bar on its Role lane');
  assert.match(html, /Show 2 more Runs/);
  const mixed = [{ id: '5', state: 'finished', outcome: 'pr_opened' }, { id: '6', state: 'running', outcome: '' }, { id: '3', state: 'finished', outcome: 'failed', failureReason: 'infra_node' }, { id: '4', state: 'finished', outcome: 'stuck' }];
  assert.deepEqual(runOrder(mixed).map(run => run.id), ['4', '3', '6', '5']);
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

const decisionBox = html => html.slice(html.indexOf('id="work-decision"'), html.indexOf('id="work-brief"'));

test('a Work Item whose Runs all wait for a worker never reads as running', () => {
  const html = detailMarkup(...waitingDetail('leased', 2));
  assert.match(html, /id="work-status-headline">Waiting for a worker · tests in Round 1</);
  assert.match(decisionBox(html), /Round 1 is waiting for a worker\./);
  assert.match(decisionBox(html), /Nothing is needed now\./);
  assert.doesNotMatch(decisionBox(html), /Round 1 is running|Running now/);
});

test('a waiting Work Item says what its earlier attempts failed on, and stops saying that nothing is needed once they repeat', () => {
  const [waiting, view] = waitingDetail('leased', 2);
  const [pending] = waiting.runs;
  const refused = id => ({ ...pending, id, state: 'finished', outcome: 'failed', failureReason: 'infra_node', summary: 'could not mint a push credential', startedAt: '2026-09-20T09:50:00Z', finishedAt: `2026-09-20T09:5${id}:00Z` });
  const boxAfter = (...runs) => decisionBox(detailMarkup({ ...waiting, runs: [pending, ...runs] }, view));
  assert.match(boxAfter(refused('1')), /The last attempt failed\. Cause: no access to the forge\. Ploeg retries it automatically\./);
  assert.match(boxAfter(refused('1')), /Nothing is needed now\./);
  assert.match(boxAfter(refused('1'), refused('2'), refused('3')), /3 attempts failed\. Cause: /);
  assert.doesNotMatch(boxAfter(refused('1'), refused('2'), refused('3')), /Nothing is needed now/);
  assert.doesNotMatch(boxAfter({ ...refused('1'), role: 'implementer' }), /attempt failed/, 'another Role’s failure is not this Run’s');
  const between = detailMarkup({ ...waiting, runs: [refused('1'), refused('2'), refused('3')] }, view);
  assert.match(between, /id="work-status-headline">Between Runs</);
  assert.match(decisionBox(between), /No Run works on this right now\. Ploeg opens the next one by itself\.[\s\S]*3 attempts failed\. Cause: /);
  assert.doesNotMatch(decisionBox(between), /is running|Running now/);
});

test('work no worker picks up says how long it waits and who can help, instead of that nothing is needed', () => {
  for (const state of ['leased', 'queued']) {
    const box = decisionBox(detailMarkup(...waitingDetail(state, 25)));
    assert.match(box, /No worker has picked this up for 25 min\. If no other work of this Team is running, ask an administrator to check the Team’s workers\./, state);
    assert.doesNotMatch(box, /Nothing is needed now/, state);
  }
});

test('work Ploeg retries later on purpose does not ask anyone to check the workers', () => {
  const [held, view] = waitingDetail('queued', 25);
  const box = decisionBox(detailMarkup({ ...held, item: { ...held.item, nextEligibleAt: '2026-09-20T11:00:00Z' } }, view));
  assert.match(box, /Nothing is needed now\./);
  assert.doesNotMatch(box, /No worker has picked this up/);
});

test('queued work whose last attempts lost the model says what the provider did and what an administrator does', () => {
  const [held, view] = waitingDetail('queued', 1);
  const base = detail();
  const attempt = (id, shiftId, summary) => ({ ...base.runs[1], id, shiftId, outcome: 'failed', failureReason: 'infra_llm', links: [], startedAt: at, finishedAt: at, summary });
  const box = (cause, count = 1) => decisionBox(detailMarkup({ ...held, item: { ...held.item, infraFailures: count, nextEligibleAt: '2026-09-20T11:00:00Z' }, runs: Array.from({ length: count }, (_, index) => attempt(String(30 - index), String(9 - index), `openhands stopped before it was done, because its last model call failed: ${cause}`)) }, view));
  const refused = box("the model provider refused the gateway's credential", 2);
  assert.match(refused, /The last 2 attempts failed\. Cause: the model provider refused the model gateway’s key\. Ploeg retries it automatically\. Put a working key of the provider in the model gateway\./);
  assert.match(refused, /Ploeg tries this again after/);
  assert.match(refused, /Tell whoever manages the model gateway, if that is not you\. To start it at once after the repair, take the task off the Team in Vikunja and assign it again\./);
  assert.doesNotMatch(refused, /Nothing is needed now/);
  assert.match(box('the model provider is unavailable'), /The last attempt failed\. Cause: the model provider has an outage\.[^]*Nothing is needed now/);
});

test('a writer that changed nothing shows its own Run as the reason and points at the task', () => {
  const base = detail();
  const shift = { ...base.shifts[0], id: '8', round: 2, closeReason: 'nothing_changed' };
  const writer = { ...base.runs[1], id: '21', shiftId: '8', outcome: 'no_change_needed', summary: 'The rounding is already in src/price.js.', links: [] };
  const html = detailMarkup({ ...base, item: { ...base.item, state: 'needs_human', latestShift: shift }, shifts: [shift], runs: [writer], checkpoints: [] }, model({ detailId: '50' }));
  assert.match(html, /An answer, no change/);
  assert.match(decisionBox(html), /The rounding is already in src\/price\.js\./);
  assert.match(decisionBox(html), /If it settles the task, close the task/);
  const answered = detailMarkup({ ...base, item: { ...base.item, state: 'needs_human', latestShift: shift }, shifts: [shift], runs: [{ ...writer, problem: 'Which products have no VAT?', solution: 'Only the gift card.' }], checkpoints: [] }, model({ detailId: '50' }));
  assert.match(answered, /The agent’s own answer: nobody checked it\./);
  assert.doesNotMatch(answered, /verify it against|Problem and solution/);
  assert.match(answered, /<\/span>Asked<\/h4>[^]+<\/span>Answer<\/h4>/);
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
  assert.match(demo, /Findings name an instruction file[^]*<code>AGENTS\.md<\/code> is named in the findings\. Check it in the diff before you merge\./);
  assert.match(demo, /No verdict/);
  assert.match(demo, /The reviewer reported no change needed but gave no verdict\./);
  const unknown = detail();
  unknown.shifts[0].spentUsd = null;
  const html = detailMarkup(unknown, model({ detailId: '50' }));
  assert.match(html, /<span class="stat-label">Spend<\/span><strong class="stat-value is-text" data-quiet>Not known yet<\/strong>/);
  assert.doesNotMatch(html, new RegExp(`US\\$${space}0,00`));
});

test('the writer’s problem and solution sit under the title, from the newest writing Run of the latest Shift', () => {
  const current = detail();
  current.runs[0].problem = 'A reviewer never reports this.';
  current.runs[1].problem = 'Half-cent totals round differently in the cart and on the invoice.';
  current.runs[1].solution = '- One rounding rule serves both.\n- A test covers half-cent totals.';
  current.runs.push({ ...current.runs[2], id: '11', role: 'builder', writes: true, verdict: '', findings: '', problem: 'Older Shift problem.', solution: 'Older Shift solution.' });
  assert.deepEqual(writerAccount(current), { runId: '13', role: 'builder', round: 1, at: later, problem: 'Half-cent totals round differently in the cart and on the invoice.', solution: '- One rounding rule serves both.\n- A test covers half-cent totals.', earlierShift: false });
  const html = detailMarkup(current, model({ detailId: '50', lane: 'awaiting_review' }));
  assert.ok(html.indexOf('id="work-account"') > html.indexOf('id="ploeg-item-title"') && html.indexOf('id="work-account"') < html.indexOf('id="work-decision"'), 'between the title and the decision box');
  assert.match(html, /<section class="work-account" id="work-account" aria-labelledby="work-account-title"><h3 class="sr-only" id="work-account-title">Problem and solution<\/h3>/);
  assert.match(html, /data-side="problem"><h4 class="work-account-label"><span class="work-account-index" aria-hidden="true">01<\/span>Problem<\/h4><div data-private class="prose work-account-text"><p>Half-cent totals round differently/);
  assert.match(html, /data-side="solution"><h4 class="work-account-label"><span class="work-account-index" aria-hidden="true">02<\/span>Solution<\/h4><div data-private class="prose work-account-text"><ul>/);
  assert.match(html, /Written by<\/span><span>builder<\/span><span>Round 1<\/span><time/);
  assert.match(html, /The agent’s own account: verify it against pull request #9\./);
  assert.match(html, /data-action="work-run" data-id="13"/);
  assert.doesNotMatch(html, /A reviewer never reports this|Older Shift problem/);
  const lost = structuredClone(current);
  lost.runs[1].summary = 'the writer changed the checkout but delivered none of it';
  assert.match(detailMarkup(lost, model({ detailId: '50' })), /work-account-caveat">This was never handed in: it is not in pull request #9\.</);
  lost.runs[1].summary = 'the writer opened a pull request without a change';
  assert.match(detailMarkup(lost, model({ detailId: '50' })), /work-account-caveat">This is not in pull request #9: it holds no change\.</);

  current.runs[1].problem = '';
  current.runs[1].solution = '';
  assert.equal(writerAccount(current).runId, '11');
  assert.equal(writerAccount(current).earlierShift, true, 'a new Shift’s writer has not reported yet, so the earlier account shows and says so');
  assert.match(detailMarkup(current, model({ detailId: '50' })), /<span>Round 1<\/span><span>earlier attempt<\/span>/);
  current.runs.at(-1).solution = '';
  assert.match(detailMarkup(current, model({ detailId: '50' })), /Solution<\/h4><p class="work-account-missing">Not reported\.<\/p>/, 'a missing half says so instead of leaving a hole');

  current.runs.pop();
  assert.equal(writerAccount(current), null);
  assert.doesNotMatch(detailMarkup(current, model({ detailId: '50' })), /work-account/, 'no card until a writer reports');
});

test('a writer’s account leads with plain words and folds the developer detail away', () => {
  assert.deepEqual(accountParts('Shoppers could lower an order total.\n\n### For developers\n- The cart API accepted a negative quantity.'), { plain: 'Shoppers could lower an order total.', developers: '- The cart API accepted a negative quantity.' });
  assert.deepEqual(accountParts('**For developers** stays plain when it is not a heading.'), { plain: '**For developers** stays plain when it is not a heading.', developers: '' });
  assert.deepEqual(accountParts('## for developers:\n- Only detail.'), { plain: '', developers: '- Only detail.' });
  const current = detail();
  current.runs[1].problem = 'Shoppers could lower an order total.\n\n### For developers\n- The cart API accepted a negative quantity.';
  current.runs[1].solution = 'Negative amounts are refused. Nothing else changes for shoppers.';
  const html = detailMarkup(current, model({ detailId: '50', lane: 'awaiting_review' }));
  assert.match(html, /data-side="problem"><h4 class="work-account-label">.*?Problem<\/h4><div data-private class="prose work-account-text"><p>Shoppers could lower an order total\.<\/p><\/div><details class="work-account-dev"><summary>For developers<\/summary><div data-private class="prose work-account-dev-text"><ul><li>The cart API accepted/);
  assert.doesNotMatch(html, /data-side="solution">.*?work-account-dev/, 'an account without the heading has no fold');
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
  assert.match(html, /id="work-account"/);
  assert.match(html, /illustrative content, not a result of an executed Run/);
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

test('every demo Work Item renders its title as the focus target, with no inline styles', () => {
  for (const id of Object.keys(ploegDemo.details)) {
    const current = demoDetail(id);
    current.item.descriptionMarkdown = current.item.description;
    const html = workMarkup(model({ data: teamOverview(overview('delivery', ploegDemo.items.filter(item => item.team === 'delivery'))), detailId: id, detail: current }));
    assert.match(html, /<h2 class="work-detail-title" id="ploeg-item-title" tabindex="-1">/, id);
    assert.doesNotMatch(html, /style=|<script/, id);
  }
});

test('Cancel is offered to operators on live work only, and its dialog lists what Ploeg does', () => {
  const live = detail();
  live.item.state = 'needs_human';
  live.runs[0].state = 'running';
  assert.match(detailMarkup(live, model({ detailId: '50' })), /data-action="work-cancel" data-id="50"/);
  assert.doesNotMatch(detailMarkup(live, model({ detailId: '50', canCancel: false })), /work-cancel/, 'viewers get no Cancel button');
  assert.doesNotMatch(detailMarkup(demoDetail('114'), model({ detailId: '114' })), /work-cancel/, 'done work cannot be cancelled');
  const dialog = cancelDialogMarkup(live);
  assert.match(dialog, /<h2 id="confirm-title">Cancel this Work Item\?<\/h2>/);
  assert.match(dialog, /<ul class="work-consequences"><li><svg[^]*?<\/svg><span>Withdraws the Work Item\.<\/span><\/li><li><svg[^]*?<\/svg><span>Stops 1 running Run\./, 'the main consequence comes first');
  assert.match(dialog, /Blocks the model keys of those Runs/);
  assert.match(dialog, /Revokes the forge tokens/);
  assert.match(dialog, /Comments on the task in Vikunja/);
  assert.match(dialog, /This cannot be undone/);
  assert.match(dialog, /take the task off the Team in [^.]+ and assign it again/);
  assert.match(dialog, /<button type="submit" class="button secondary" value="keep" autofocus>Keep it<\/button><button type="submit" class="button danger" value="cancel">Cancel Work Item<\/button>/);
  const stopped = cancelDialogMarkup(demoDetail('109'));
  assert.match(stopped, /<ul class="work-consequences"><li><svg[^]*?<\/svg><span>Withdraws the Work Item\.<\/span><\/li><li><svg[^]*?<\/svg><span>Comments on the task in Vikunja/, 'nothing runs, so the dialog promises no stopped Runs');
  assert.doesNotMatch(stopped, /Stops any Run/);
  assert.match(cancelDialogMarkup(demoDetail('102')), /Withdraws the Work Item and closes its open attempt\./);
  const demo = cancelDialogMarkup(demoDetail('109'), { demo: true });
  assert.match(demo, /Not available in the demo/);
  assert.match(demo, /value="cancel" disabled>Cancel Work Item/);
});

test('the Work Item page offers its branch for checkout, in VS Code or as a git command, and never in the demo', () => {
  const live = detail();
  assert.match(detailMarkup(live, model({ detailId: '50' })), /data-action="work-checkout" title="Check out agent\/vik-50">/);
  assert.doesNotMatch(detailMarkup(demoDetail('114'), model({ detailId: '114' })), /work-checkout/, 'demo branches exist only in the demo');
  const unrouted = detail();
  unrouted.item.target = null;
  assert.doesNotMatch(detailMarkup(unrouted, model({ detailId: '50' })), /work-checkout/);
  const dialog = checkoutDialogMarkup(live, null, { origin: 'https://unfold.example' });
  assert.match(dialog, /<h2 id="confirm-title">Check out this branch<\/h2>/);
  assert.match(dialog, /href="vscode:\/\/unfold-hq\.unfold-workbench\/checkout\?workItem=50&amp;origin=https%3A%2F%2Funfold\.example"/);
  assert.match(dialog, /<pre data-private class="work-checkout-command mono">git fetch origin agent\/vik-50 &amp;&amp; git worktree add \.\.\/shop-agent-vik-50 agent\/vik-50 &amp;&amp; cd \.\.\/shop-agent-vik-50 &amp;&amp; git merge --ff-only origin\/agent\/vik-50<\/pre>/);
  assert.match(dialog, /Checked it out before\?[^<]*<\/p><pre data-private class="work-checkout-command mono">cd \.\.\/shop-agent-vik-50 &amp;&amp; git pull --rebase origin agent\/vik-50<\/pre>/, 'an agent replaces its commits when it corrects them');
  assert.match(dialog, /adds a worktree for the branch beside that clone and opens it in a new window/);
  assert.match(dialog, /data-action="work-copy-command"/);
  assert.match(dialog, /a clone of acme\/shop open in VS Code/);
  assert.equal(checkoutDialogMarkup(demoDetail('114'), null), '');
});

test('the cancel result reads Ploeg’s fields and never turns a missing one into zero', () => {
  const done = cancelSummary({ state: 'withdrawn', demo: false, withdrawn: true, cancelledRuns: 1, stoppedRuns: 2, keysBlocked: false, message: '' });
  assert.equal(done.title, 'Cancelled. Ploeg withdrew the Work Item.');
  assert.deepEqual(done.lines, ['Runs stopped: 2', 'Runs cancelled before they started: 1', 'Ploeg has not confirmed the model key block yet. Its sweep retries it.']);
  assert.equal(done.tone, 'attention', 'unblocked model keys can still spend, so the result is not green');
  assert.deepEqual(done.items.map(entry => entry.tone), ['success', 'success', 'attention']);
  assert.equal(cancelSummary({ state: 'withdrawn', demo: false, withdrawn: true, cancelledRuns: 0, stoppedRuns: 1, keysBlocked: true, message: '' }).tone, 'success');
  const older = cancelSummary({ state: 'needs_human', demo: false, withdrawn: null, cancelledRuns: null, stoppedRuns: null, keysBlocked: null, message: '' });
  assert.deepEqual(older.lines, ['Runs stopped: not reported', 'Runs cancelled before they started: not reported', 'Model key block: not reported.']);
  assert.match(cancelSummary({ state: 'queued', demo: false, withdrawn: false, cancelledRuns: 0, stoppedRuns: 0, keysBlocked: true, message: '' }).title, /Nothing was running\. The Work Item stays Queued\./);
  assert.equal(cancelSummary({ state: 'leased', demo: true, message: 'Illustrative demo record. Nothing was cancelled.' }).lines[0], 'Illustrative demo record. Nothing was cancelled.');
});

test('the detail shows a skeleton while loading and says so when the Work Item is not in your Teams', () => {
  const data = teamOverview(overview('delivery', []));
  assert.match(workMarkup(model({ data, detailId: '9' })), /<div class="work-detail work-detail-loading" aria-busy="true">/);
  const missing = workMarkup(model({ data, detailId: '999', detailError: { message: 'not found', code: 'ploeg_not_found' }, listHref: '#work?lane=needs_human' }));
  assert.match(missing, /This Work Item is not in your Teams/);
  assert.match(missing, /href="#work\?lane=needs_human"/);
  assert.doesNotMatch(missing, /work-detail-retry/);
  assert.match(workMarkup(model({ data, detailId: '9', detailError: { message: 'Ploeg did not answer.', code: 'ploeg_unavailable' } })), /data-action="work-detail-retry"/);
  const loading = workMarkup(model({ data: null, demoMode: true, teams: ['delivery', 'research'], team: 'research' }));
  assert.match(loading, /aria-busy="true" aria-label="Loading Work Items"/);
  assert.match(loading, /<select id="ploeg-team"><option value="">All teams<\/option><option value="delivery">delivery<\/option><option value="research" selected>research<\/option><\/select>/, 'the Team select stays, enabled, while a Team loads, so keyboard focus survives');
  assert.match(loading, /class="demo-note"/, 'the demo note does not jump in after loading');
  assert.match(workMarkup(model({ data: null })), /<select id="ploeg-team-loading" disabled><option>All teams<\/option><\/select>/, 'before the Teams are known a placeholder holds their place');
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
  assert.match(html, /<p class="work-run-notice" role="alert">[^]*Run 999 is not on this Work Item\./);
  assert.doesNotMatch(detailMarkup(detail(), model({ detailId: '50' })), /work-run-notice/);
});

test('a Round cell explains itself by its failures, not by the Run that never started, and costs nothing for it', () => {
  const failedRun = id => ({ id, shiftId: '7', role: 'builder', round: 1, writes: true, state: 'finished', startedAt: '2026-09-28T10:00:00Z', finishedAt: '2026-09-28T10:00:58Z', outcome: 'failed', failureReason: 'infra_llm', costStatus: 'observed', usage: { costUsd: 0 } });
  const cancelled = { id: '5', shiftId: '7', role: 'builder', round: 1, writes: true, state: 'finished', startedAt: null, summary: 'cancelled: shift closed' };
  const runs = [cancelled, failedRun('4'), failedRun('3'), failedRun('2'), failedRun('1')];
  const summary = cellSummary(runs);
  assert.equal(summary.run.id, '4');
  assert.equal(summary.tally, '5 Runs: 4 failed, 1 not started');
  assert.deepEqual(cellSummary([cancelled]), { run: cancelled, tally: '' });
  const live = detail();
  live.shifts[0].closedAt = '2026-09-28T10:10:00Z';
  live.runs = runs;
  const html = detailMarkup(live, model({ detailId: '50' }));
  assert.equal(html.match(/class="stream-bar" data-tone="[a-z]+"[^>]*data-action="work-run"/g).length, 4, 'the value stream draws the four Runs that started and leaves out the one that never did');
  assert.match(html, /<span class="work-fact" title="Round 2 of the latest attempt\. Attempt: [^"]+ Round: [^"]+">4 agent runs in 2 attempts<\/span>/, 'the header says how much agent work it took in plain words, with the glossary terms on hover');
  assert.doesNotMatch(html, /<span class="work-fact">Round \d/, 'the header does not lead with the Round jargon');
  const row = html.slice(html.indexOf('id="work-run-5"'));
  assert.doesNotMatch(row.slice(0, row.indexOf('</summary>')), /Not reported/, 'a Run that never started has no cost to report');
  assert.match(row, /Nothing ran/);
});

test('Cancel shows only when Ploeg would stop something', () => {
  const stoppedItem = detail();
  stoppedItem.item.state = 'needs_human';
  stoppedItem.shifts[0].closedAt = '2026-09-28T10:10:00Z';
  stoppedItem.runs.forEach(run => { run.state = 'finished'; });
  assert.equal(canStop(stoppedItem), false);
  assert.doesNotMatch(detailMarkup(stoppedItem, model({ detailId: '50' })), /work-cancel/, 'a stopped item with a closed Shift offers no no-op Cancel');
  const open = structuredClone(stoppedItem);
  open.shifts[0].closedAt = null;
  assert.equal(canStop(open), true, 'an open Shift can be closed');
  const queued = structuredClone(stoppedItem);
  queued.item.state = 'queued';
  assert.equal(canStop(queued), true);
  const unified = extra => model({ detailId: '50', flags: { 'work.unified': true }, ...extra });
  assert.doesNotMatch(detailMarkup(stoppedItem, unified()), /work-cancel/, 'the unified page offers no no-op Cancel on a stopped item either');
  assert.match(detailMarkup(open, unified()), /data-action="work-cancel" data-id="50"/);
  assert.doesNotMatch(detailMarkup(open, unified({ canCancel: false })), /work-cancel/, 'viewers get no Cancel button on the unified page');
});

test('on the one page the header and the review card open the change where a person merges it, in the forge’s own words', () => {
  const at = url => { const item = detail(); item.item.pullRequest = { url, number: 9, mergeState: 'clean', baseBranch: 'main', headSha: '', checkedAt: null }; for (const run of item.runs) if (run.links) run.links = run.links.map(link => link.includes('/pulls/') ? url : link); return item; };
  const gitlab = 'https://gitlab.test/acme/shop/-/merge_requests/9';
  const shown = (item, extra = {}) => detailMarkup(item, model({ detailId: '50', canWrite: true, flags: { 'work.unified': true }, ...extra }));
  const card = html => html.slice(html.indexOf('id="work-decision"'), html.indexOf('Before you merge'));
  const page = shown(at(gitlab));
  assert.equal((page.match(/<a class="button primary" href="https:\/\/gitlab\.test\/acme\/shop\/-\/merge_requests\/9"[^>]*>[^]*?Open merge request !9 in GitLab/g) || []).length, 2, 'once in the header, once in the card');
  assert.ok(page.indexOf('Open merge request !9 in GitLab') < page.indexOf('The task'), 'the first one stands above everything else');
  assert.match(card(page), /What you do now[^]*Look at the change in GitLab\. Is it good\? Press <strong>Merge<\/strong> there, and this work is done\. Is it not\? Send it back and say what is missing\.[^]*No conflicts[^]*Agent reviewer approved[^]*Open merge request !9 in GitLab[^]*data-action="work-send-back"/);
  assert.equal((page.match(/data-action="work-send-back"/g) || []).length, 1, 'Send back stands beside it and nowhere else');
  assert.doesNotMatch(card(page), /pull request/i, 'GitLab knows no pull request');

  const reading = shown(at(gitlab), { canWrite: false });
  assert.match(card(reading), /Press <strong>Merge<\/strong> there, and this work is done\.<\/p>/, 'who cannot send it back is not told to');
  assert.doesNotMatch(reading, /work-send-back/);
  assert.match(card(shown(at('https://github.com/acme/shop/pull/9'))), /Look at the change on GitHub\.[^]*Open pull request #9/);

  const conflicting = at(gitlab);
  conflicting.item.pullRequest.mergeState = 'conflicted';
  assert.match(card(shown(conflicting)), /It conflicts with main, so it cannot be merged yet\. Send it back and ask the agents to resolve that\./);
  assert.doesNotMatch(card(shown(conflicting)), /Press <strong>Merge|No conflicts/);
  const draft = at(gitlab);
  draft.item.pullRequest.draft = true;
  assert.match(card(shown(draft)), /It is still a draft\. Look at the change, mark it as ready in GitLab and merge it there\./);

  const failing = { workItemId: '50', state: 'in_review', totals: {}, roles: [], plays: [{ number: 9, state: 'open', url: gitlab, ci: { state: 'failure', checks: [{ context: 'pest', state: 'failure' }] } }] };
  assert.match(card(shown(at(gitlab), { card: failing })), /The checks did not pass, so it is not ready to merge\. See what failed or send it back with what must change\./);

  const working = at(gitlab);
  Object.assign(working.item, { state: 'leased' });
  working.shifts[0].closedAt = null;
  assert.doesNotMatch(shown(working), /What you do now|class="button primary"[^>]*merge_requests/, 'while the agents still work, nothing asks for a merge');
});

test('an agent that goes off course stands above the task, with what fits its problem and the ways to act once', () => {
  const working = detail();
  Object.assign(working.item, { state: 'leased', latestShift: { ...working.shifts[0], closedAt: null } });
  working.shifts[0].closedAt = null;
  Object.assign(working.runs[1], { state: 'running', outcome: '', finishedAt: null, harness: 'acp' });
  const page = (problem, extra = {}) => detailMarkup(working, model({ detailId: '50', userRole: 'operator', flags: { 'work.unified': true }, course: { data: { runs: [{ runId: '13', ...noCourse('', true), alerts: problem ? [{ problem, title: 'Thinks the work is already done', ask: 'Check it.', reason: '', wrote: 'It is on main already.', since: at, endedAt: null }] : [] }] } }, ...extra }));
  const called = page('already_done');
  assert.ok(called.indexOf('The agent thinks the work is already done') < called.indexOf('The task'));
  assert.match(called, /It wrote: “It is on main already\.”/);
  const box = markup => markup.slice(markup.indexOf('work-off-course'), markup.indexOf('The task'));
  assert.match(box(called), /data-action="work-cancel"/, 'work that is done already is cancelled');
  assert.doesNotMatch(box(page('repeat')), /data-action="work-cancel"/);
  assert.doesNotMatch(box(page('already_done', { canCancel: false })), /data-action="work-cancel"/);
  const controls = markup => markup.match(/data-action="work-take-control"/g)?.length ?? 0;
  assert.deepEqual([controls(page(null)), controls(called)], [1, 1], 'Take control stands in the box or in its own panel, never in both');
  assert.match(page('already_done', { takeOverResult: { error: 'Ploeg is away.' } }), /Ploeg is away\./, 'a refused Take control still says why');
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

test('the Context card lists attached files, flags steering uploads and says which Run a new file reaches', () => {
  const entry = { id: 'ctx_1', workItemId: '50', name: 'api-v2 <notes>.zip', mediaType: 'application/zip', sha256: 'a'.repeat(64), bytes: 1536, files: 7, note: 'The API moved to v2.', addedBy: 'op', addedAt: at, phase: 'before_start' };
  const steering = { ...entry, id: 'ctx_2', name: 'decision.md', bytes: 300, files: 1, note: '', phase: 'while_steering' };
  const open = detail();
  open.item.state = 'leased';
  open.item.latestShift = { ...open.shifts[0], closedAt: null };
  const html = contextMarkup(open, model({ detailId: '50', canAddContext: true, context: { items: [entry, steering], demo: false, error: '' } }));
  assert.match(html, /<h3 class="card-title" id="work-context-title">.*Context<\/h3>/);
  assert.match(html, /api-v2 &lt;notes&gt;\.zip/, 'a file name is escaped');
  assert.match(html, /1[.,]5 KiB/);
  assert.match(html, /7 files/);
  assert.match(html, /1 file</);
  assert.match(html, /added by op/);
  assert.match(html, /The API moved to v2\./);
  assert.equal((html.match(/Added while steering/g) || []).length, 1, 'only the steering upload carries the chip');
  assert.match(html, /Reaches the next Run, not the one running now\./);
  assert.match(html, /role="status" aria-live="polite"/);
  assert.match(html, /data-action="work-context-add"/);

  const fresh = detail();
  fresh.shifts = [];
  fresh.item.latestShift = null;
  fresh.item.state = 'queued';
  const before = contextMarkup(fresh, model({ detailId: '50', canAddContext: true, context: { items: [], demo: false, error: '' } }));
  assert.match(before, /No files yet\. What you add goes to every Run from now on\./);
  assert.match(before, /data-action="work-context-add"/, 'one row still offers the upload');
  assert.doesNotMatch(contextMarkup(fresh, model({ detailId: '50', canAddContext: true, context: null })), /No files/, 'nothing is claimed before the files are read');
  assert.match(contextMarkup({ ...open }, model({ detailId: '50', canAddContext: true, context: { items: [], demo: false, error: '' } })), /What you add goes to the next Run, not the one running now\./);
  assert.doesNotMatch(contextMarkup(fresh, model({ detailId: '50', canAddContext: false, context: { items: [], demo: false, error: '' } })), /work-context-add/, 'a viewer reads the list without the upload control');
  assert.equal(contextReach(detail()).text, 'Every Run claimed from now on gets these files.');

  const demo = contextMarkup(fresh, model({ detailId: '50', canAddContext: true, context: { items: [], demo: true, error: '' } }));
  assert.match(demo, /The demo does not store context files\./);
  assert.doesNotMatch(demo, /work-context-add/, 'the demo offers no upload it would only refuse');
  const closed = detail();
  closed.item.state = 'done';
  assert.match(contextMarkup(closed, model({ detailId: '50', canAddContext: true, context: { items: [], demo: false, error: '' } })), /closed, so it takes no more context/);
  const failed = contextMarkup(fresh, model({ detailId: '50', canAddContext: true, context: { items: [], demo: false, error: 'Ploeg could not be reached.' }, contextResult: { tone: 'danger', title: 'Ploeg did not store the file', text: 'unsafe archive' } }));
  assert.match(failed, /role="alert"[^>]*>.*Ploeg did not store the file/);
  assert.match(failed, /<p class="work-context-error" role="alert">.*Ploeg could not be reached\./);
  assert.match(detailMarkup(fresh, model({ detailId: '50', canAddContext: true, context: null })), /id="work-context"/, 'the Work Item page carries the Context card');

  const dialog = contextDialogMarkup(open);
  assert.match(dialog, /data-form="work-context" data-id="50"/);
  assert.match(dialog, /<label class="field-label" for="work-context-file">File<\/label><input id="work-context-file" name="file" type="file" accept="\.zip,\.tar\.gz,\.tgz,\.md,\.txt,\.json,\.yaml,\.yml,\.pdf,\.png,\.jpg"/);
  assert.match(dialog, /<textarea id="work-context-note" name="note" rows="3" maxlength="500"/);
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
  assert.match(html, /Pod <span class="mono">sbx-worker-a<\/span>/);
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
  assert.match(several, /2 pods: <span class="mono">a<\/span>, <span class="mono">b<\/span> · <span class="live-dot"/);
  assert.match(several, /<span class="log-stream" title="b">b<\/span> <span class="log-message">x<\/span>/);
  const worker = 'ploeg-worker-bronze-builder-cvmvc-97xmz';
  const ploegPods = runLogsMarkup(run, { data: { available: true, live: false, pods: [{ pod: worker }, { pod: `sbx-${worker}` }] }, lines: [{ at, text: 'x', stream: `sbx-${worker}` }] });
  assert.match(ploegPods, /2 pods: <span class="log-stream">worker<\/span> <span class="mono">ploeg-worker-[^<]*<\/span>, <span class="log-stream">sandbox<\/span> <span class="mono">sbx-ploeg-worker/, 'Ploeg pods are named by what they are');
  assert.match(ploegPods, /<span class="log-stream" title="sbx-ploeg-worker-bronze-builder-cvmvc-97xmz">sandbox<\/span> <span class="log-message">x<\/span>/, 'a line names its pod short and keeps the full name in its title');
  assert.match(several, /Could not refresh: Timed out\./, 'an earlier read stays on screen when a refresh fails');
});

test('each Run shows what the agent did above its Pod logs', () => {
  const html = detailMarkup(detail(), model({ detailId: '50', lane: 'awaiting_review', runTranscripts: new Map([['14', { data: { available: true, complete: true, truncated: false }, entries: [{ seq: 1, at, kind: 'message', text: 'Done.' }], trimmed: false }]]) }));
  const transcript = html.indexOf('id="work-run-transcript-14"');
  assert.ok(transcript > 0 && transcript < html.indexOf('id="work-run-logs-14"'));
  assert.match(html, /data-run-transcript="14"[^]*<p>Done\.<\/p>/);
});

test('the live view shows the health the Run row’s badge shows, says why calls are missing, and replaces the Running now box', async () => {
  const { liveViewMarkup } = await import('../public/ploeg.js');
  const base = detail();
  const running = { ...base.runs[1], id: '15', state: 'running', finishedAt: null, outcome: null, startedAt: '2026-09-20T10:00:00Z', costStatus: 'observed', usage: { costUsd: 0.95 }, authorizedUsd: 1 };
  const live = { ...base, item: { ...base.item, state: 'leased' }, runs: [running, ...base.runs] };
  const entries = [{ seq: 1, kind: 'tool_call', at: '2026-09-20T10:13:00Z', toolCallId: 't1', title: 'Run tests', toolKind: 'execute', status: 'completed', input: 'npm test' }];
  const runTranscripts = new Map([['15', { data: { available: true, complete: false }, entries, trimmed: false }]]);
  const now = Date.parse('2026-09-20T10:14:00Z');
  const served = { data: { health: 'watch', combined: { health: 'watch', source: 'signals' }, reason: 'A command has had no output for 6 min; the idle stop is at 10 min', deciding: 'quiet', signals: [], judge: null, history: [], judgeState: 'off', stale: false, demo: false, asOf: new Date(now).toISOString() } };
  const runHealth = new Map([['15', served]]);
  const page = detailMarkup(live, model({ detailId: '50', now, runTranscripts, runHealth, flags: { 'work.live-view': true } }));
  assert.match(page, /<span class="work-run-health-badge"><span class="badge sm" data-tone="attention"[^>]*>.*?<span class="sr-only">Health: <\/span>Watch<\/span>/, 'the badge reads Health: Watch to a screen reader and Watch on screen');
  assert.match(page, /Watch: A command has had no output for 6 min; the idle stop is at 10 min\./, 'the live view says the badge’s word and reason');
  assert.doesNotMatch(page, /Off track/, 'the live view never computes its own, different answer while the server’s is there');
  assert.doesNotMatch(page, /id="work-decision"/, 'with the live view on, a leased Work Item has no separate Running now box');
  assert.match(page, /data-action="work-run"/, 'every hop opens its Run');
  const own = liveViewMarkup(live, model({ detailId: '50', now, runTranscripts }));
  assert.match(own, /Off track: US\$\s?0,95 of US\$\s?1,00 authorized spent \(95 %\)/, 'before the server entry is read, the live view computes the same rules from the Run and its raw entries');
  const demo = liveViewMarkup(live, model({ detailId: '50', now, runTranscripts: new Map([['15', { data: { available: false, reason: 'demo' }, entries: [] }]]) }));
  assert.match(demo, /The demo records no transcripts, so its calls are not shown\./);
  const old = liveViewMarkup(live, model({ detailId: '50', now, runTranscripts: new Map([['15', { data: { available: false, reason: 'unsupported' }, entries: [] }]]) }));
  assert.match(old, /This Ploeg does not report transcripts, so its calls are not shown\./);
  assert.match(liveViewMarkup(live, model({ detailId: '50', now })), /Loading its calls…/);
  assert.match(liveViewMarkup(live, model({ detailId: '50', now, runTranscripts: new Map([['15', { data: null, entries: [], error: { message: 'offline' } }]]) })), /Its calls could not be read\./);
});

test('the Run row badge reads Health: and its word to a screen reader', async () => {
  const { runHealthBadge } = await import('../public/ploeg.js');
  const badge = runHealthBadge({ state: 'running' }, { data: { health: 'unknown', reason: 'Ploeg did not report this Run\'s limits', signals: [] } });
  assert.match(badge, /<span class="sr-only">Health: <\/span>Not known<\/span>/);
});

test('the Needs you lane says Now also counts the tasks Ploeg could not start, and Stopped retrying is a lane', () => {
  const items = ploegDemo.items.filter(item => item.team === 'delivery');
  const data = teamOverview(overview('delivery', items));
  const two = workMarkup(model({ data, lane: 'needs_human', refused: 2 }));
  assert.match(two, /<p class="work-list-note">[^]*?<span>Now also counts 2 tracker tasks Ploeg could not start\. They are not a Work Item yet, so they show on <a href="#now">Now<\/a> only\.<\/span><\/p>/);
  assert.match(workMarkup(model({ data, lane: 'needs_human', refused: 1 })), /Now also counts 1 tracker task Ploeg could not start\. It is not a Work Item yet, so it shows on/);
  assert.doesNotMatch(workMarkup(model({ data, lane: 'needs_human', refused: 0 })), /work-list-note/);
  assert.doesNotMatch(workMarkup(model({ data, lane: 'queued', refused: 2 })), /work-list-note/, 'only the Needs you lane explains the gap');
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
  const box = html.slice(html.indexOf('id="work-decision"'), html.indexOf('</section>', html.indexOf('id="work-decision"')));
  assert.match(box, /Not the Work Item’s fault: the cluster could not reach the repository’s host, so the builder’s Run stopped in Round 2 before any agent work was tried\./);
  assert.match(box, /Check DNS and the network from the cluster to the repository’s host, not the ticket\./);
  assert.match(box, /Then press Try again\. Assigning the task to the Team again in [^<]* also starts it again\.<\/p><div class="work-step-actions"><button type="button" class="button secondary" data-action="work-retry" data-id="111">/, 'the restart is offered after the cause, as the quieter button, and the tracker stays the other way');
  assert.doesNotMatch(html, /class="button primary" data-action="work-retry"/, 'a restart that is likely to fail the same way is never the primary action');
  assert.match(html, /<div class="work-status-actions"><button type="button" class="button secondary" data-action="work-retry" data-id="111">/, 'the status panel carries the same quieter button');
  assert.match(html, /<div class="work-sticky-actions" role="group" aria-label="Next step"><button type="button" class="button secondary" data-action="work-retry" data-id="111">/, 'and so does the phone bar');
  assert.match(detailMarkup(detail, model({ detailId: '111' })), /Then assign the task to the Team again in/, 'a viewer is sent to the tracker');
  assert.doesNotMatch(html, /data-action="work-answer-open"/, 'answering cannot fix a clone, so no Answer is offered anywhere on the page');
  assert.doesNotMatch(html, /needs from you|class="work-question"|cannot finish in Round 2 without a person|Or answer in/);
  assert.match(box, /<details class="disclosure plain" open><summary><span class="disclosure-summary">What git printed<\/span>[^]*Resolving timed out after 300003 milliseconds/, 'the git output is the Run’s evidence, open and labelled as git’s');
  assert.match(box, /data-action="work-run" data-id="28"[^>]*>Show this Run/);
  assert.doesNotMatch(box, /shift stopped: builder reported stuck/, 'Ploeg’s sentence only repeats the cause, so it is left out');
  const plan = decisionPlan(detail, model({ detailId: '111', canWrite: true }), reason);
  assert.equal(plan.entries.length, 2);
  assert.deepEqual(plan.entries[0].actions, [], 'the cause is fixed in the cluster, so its step links nowhere');
  assert.doesNotMatch(plan.primary, /work-answer-open/);
});

test('a stopped Work Item offers Try again where the tracker sentence was, unless its reason has its own action', () => {
  const budget = demoDetail('110');
  const operator = decisionPlan(budget, model({ detailId: '110', canWrite: true }), detailReason(budget));
  const last = operator.entries.at(-1);
  assert.equal(last.text, 'Then press Try again. Assigning the task to the Team again in its tracker also starts it again.');
  assert.match(last.actions[0], /^<button type="button" class="button primary" data-action="work-retry" data-id="110">[^]*<span class="button-label">Try again<\/span><\/button>$/, 'with no link-out to open, Try again is the one primary action');
  assert.match(last.actions[1], /<span class="work-find">Find <strong class="mono">DEMO-10<\/strong>/, 'the tracker stays findable as the other way');
  assert.equal(operator.primary, last.actions[0], 'the status panel and the phone bar carry the same button');
  const page = detailMarkup(budget, model({ detailId: '110', canWrite: true }));
  assert.match(page, /<div class="work-sticky-actions" role="group" aria-label="Next step"><button type="button" class="button primary" data-action="work-retry" data-id="110">/);

  const viewer = decisionPlan(budget, model({ detailId: '110' }), detailReason(budget));
  assert.equal(viewer.entries.at(-1).text, 'Then assign the task to the Team again in its tracker.');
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
  assert.match(question, /data-action="work-answer-open"/);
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
  assert.equal(plan.primary, plan.entries.at(-1).actions[0], 'the status panel and the phone bar carry the same quieter button');
  const page = detailMarkup(killed, model({ detailId: '112', canWrite: true }));
  assert.match(page, /<div class="work-status-actions"><button type="button" class="button secondary" data-action="work-retry" data-id="112">/);
  assert.match(page, /<div class="work-sticky-actions" role="group" aria-label="Next step"><button type="button" class="button secondary" data-action="work-retry" data-id="112">/);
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
  const [reviewer, builder] = shown.runs;
  assert.equal(text([reviewer, builder]), '2 agent runs in 2 attempts');
  assert.equal(text([{ ...reviewer, state: 'pending', startedAt: null, finishedAt: null, outcome: '', verdict: '' }, builder]), '1 agent run in 2 attempts');
});
