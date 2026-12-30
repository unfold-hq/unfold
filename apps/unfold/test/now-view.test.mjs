import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nowMarkup, digestCounts, digestSection, finishedSinceHref, sinceLabel, nextBaseline, visibleNow, shownIds, openTarget, byFinish, byWaitingSince, awayAfter, reasonGlyph, offersRetry, mayHoldMore, stateTruncated, runPage, groupLimit, subgroupLimit, waitingToRun } from '../public/now.js';
import { listReason } from '../public/core/reasons.js';
import { icon } from '../public/core/icons.js';

const at = '2026-09-20T10:00:00Z';
const nowAt = Date.parse('2026-09-20T10:00:00Z');
const options = { grafanaUrl: 'https://grafana.example.test/', singleKeys: true };
const target = { forge: 'forgejo', owner: 'acme', repo: 'shop', baseBranch: 'main' };
const shift = (closeReason, extra = {}) => ({ round: 2, closeReason, budgetUsd: 3, spentUsd: 1.5, reservedUsd: 0, closedAt: '2026-09-20T08:00:00Z', ...extra });

function nowData() {
  return {
    demo: false,
    teams: ['delivery', 'research'],
    fetchedAt: '2026-09-20T09:59:00Z',
    errors: {},
    waiting: [
      { id: '105', team: 'delivery', state: 'awaiting_review', title: 'Round half-cent totals', url: 'https://tracker.test/tasks/105', createdAt: '2026-09-20T07:00:00Z', updatedAt: '2026-09-20T09:00:00Z', provider: 'vikunja', externalId: 'VIK-105', target, closeReason: 'plan_exhausted', latestShift: shift('plan_exhausted'), spentUsd: 1.5, pullRequestUrl: 'https://forge.test/acme/shop/pulls/9' },
      { id: '101', team: 'delivery', state: 'needs_human', title: 'Review the rounding criteria', url: '', createdAt: at, updatedAt: '2026-09-19T20:00:00Z', spentUsd: null, pullRequestUrl: '' },
      { id: '108', team: 'delivery', state: 'needs_human', title: 'Show VAT per line', url: 'https://tracker.test/tasks/108', createdAt: at, updatedAt: '2026-09-20T09:30:00Z', provider: 'vikunja', externalId: 'VIK-108', target: null, closeReason: 'plan_exhausted', latestShift: shift('plan_exhausted', { spentUsd: 0 }), spentUsd: 0, pullRequestUrl: '' },
      { id: '112', team: 'delivery', state: 'needs_human', title: 'Add retry backoff', url: '', createdAt: at, updatedAt: '2026-09-20T09:40:00Z', provider: 'vikunja', externalId: 'VIK-112', infraFailures: 10, target, closeReason: 'writing_run_killed_repeatedly', latestShift: shift('writing_run_killed_repeatedly'), spentUsd: 0, pullRequestUrl: '' },
      { id: '107', team: 'research', state: 'proposed', title: 'Clarify the research markets', url: 'https://tracker.test/tasks/107', createdAt: '2026-09-20T09:50:00Z', updatedAt: at, provider: 'ploeg', externalId: 'run-46-1', target: null, closeReason: null, latestShift: null, spentUsd: null, pullRequestUrl: '', sourceWorkItemId: '104', sourceTitle: 'Define the research brief', createdKind: 'clarify', ready: false },
    ],
    running: [{ id: '40', workItemId: '102', workItemTitle: 'Regression investigation', team: 'delivery', role: 'implementer', round: 1, state: 'running', startedAt: '2026-09-20T09:30:00Z', authorizedUsd: 2.5, observedUsd: null, reservedModels: [], usage: null }],
    recent: [
      { id: '31', workItemId: '105', workItemTitle: 'Round half-cent totals', team: 'delivery', role: 'reviewer', round: 2, state: 'finished', startedAt: '2026-09-20T09:00:00Z', finishedAt: '2026-09-20T09:30:00Z', outcome: 'pr_opened', verdict: 'approve', failureReason: '', authorizedUsd: 2, observedUsd: null, reservedModels: ['gpt-x'], usage: null },
      { id: '30', workItemId: '103', workItemTitle: 'Order verification', team: 'delivery', role: '', round: 0, state: 'finished', startedAt: '2026-09-20T08:00:00Z', finishedAt: '2026-09-20T09:45:00Z', outcome: 'failed', verdict: '', failureReason: 'lease_lost', authorizedUsd: 0, observedUsd: null, reservedModels: [], usage: null },
    ],
  };
}

function needsItem(id, closeReason, extra = {}) {
  return { id, team: 'delivery', state: 'needs_human', title: `Blocked item ${id}`, url: '', createdAt: at, updatedAt: `2026-09-20T0${Number(id) % 9}:00:00Z`, provider: 'vikunja', externalId: `VIK-${id}`, target, closeReason, latestShift: shift(closeReason), spentUsd: 0, pullRequestUrl: '', ...extra };
}

const summary = (extra = {}) => ({ data: { demo: false, window: '24h', totals: { workItems: { queued: 2, stale: 1 }, runs: { pending: 1 }, spend: { settledUsd: 4.12, reservedUsd: 0.4 } }, ...extra }, error: null });
const view = (extra = {}) => ({ data: nowData(), error: null, since: '2026-09-20T09:10:00Z', summary: summary(), ...extra });

test('the Now page lists waiting work in the order Review, Needs you, Proposed, then what runs and what finished', () => {
  const html = nowMarkup(view(), options, nowAt);
  for (const title of ['Waiting on you', 'Ready for your review', 'Needs you', 'Proposed', 'In flight', 'Recently finished']) assert.match(html, new RegExp(title));
  const order = ['Ready for your review', 'Needs you<', 'Proposed<', 'In flight', 'Recently finished'].map(text => html.indexOf(text));
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'groups are out of order');
  assert.match(html, /<a class="list-row" href="#work\/105"[^>]*data-now-row/);
  assert.match(html, /href="#work\/102"[^>]*data-now-row/, 'a running Run opens its Work Item');
  assert.match(html, /href="#work\/103"[^>]*data-now-row/, 'a finished Run opens its Work Item');
});

test('a version that waits for a choice leads to the comparison, and one whose CI did not pass to its checks', () => {
  const version = (id, extra) => ({ ...nowData().waiting[0], id, title: `Change ${id}`, closeReason: null, latestShift: null, pullRequestUrl: `https://forge.test/acme/shop/pulls/${id}`, awaitsChoice: true, ...extra });
  const primaryOf = (html, id) => new RegExp(`now-action-primary"[^>]*><a[^>]*id="${id}"[^>]*>`).exec(html)?.[0] ?? '';
  const html = nowMarkup(view({ data: { ...nowData(), waiting: [version('784'), version('785', { ci: { state: 'failure', checks: [{ context: 'lint', state: 'failure' }] } }), version('786', { awaitsChoice: false })] } }), options, nowAt);
  assert.match(primaryOf(html, 'now-choose-784'), /href="#work\/784"/);
  assert.match(html, /id="now-pr-784"[^>]*href="https:\/\/forge\.test\/acme\/shop\/pulls\/784"|href="https:\/\/forge\.test\/acme\/shop\/pulls\/784"[^>]*id="now-pr-784"/, 'the draft itself stays one press away');
  assert.ok(primaryOf(html, 'now-pr-785'), 'failing checks come first');
  assert.ok(primaryOf(html, 'now-pr-786'), 'a chosen version leads to its pull request');
  assert.doesNotMatch(html, /now-choose-78[56]/);
});

test('a pull request whose CI did not pass is listed under Needs you, not Ready for your review; running CI stays in review', () => {
  const ci = state => ({ state, checks: [{ context: 'e2e / flux-local', state }, { context: 'lint', state: 'success' }] });
  const review = (id, extra) => ({ ...nowData().waiting[0], id, state: 'awaiting_review', title: `Change ${id}`, closeReason: null, latestShift: null, pullRequestUrl: `https://forge.test/acme/shop/pulls/${id}`, ...extra });
  const data = { ...nowData(), waiting: [review('784', { ci: ci('failure') }), review('785', { ci: ci('pending') }), review('786', { ci: ci('success') }), review('787', {})] };
  const html = nowMarkup(view({ data }), options, nowAt);
  const needs = html.slice(html.indexOf('data-group="needs"'), html.indexOf('data-group="proposed"'));
  const ready = html.slice(html.indexOf('data-group="review"'), html.indexOf('data-group="needs"'));
  assert.match(needs, /id="now-row-w-784"/);
  assert.match(needs, /<span>CI did not pass<\/span>/);
  assert.match(needs, /title="CI did not pass on pull request #784, so it is not ready for review\. Not passing: e2e \/ flux-local\./);
  assert.match(needs, /id="now-pr-784"[\s\S]*?Failing checks/);
  assert.doesNotMatch(ready, /now-row-w-784/);
  for (const id of ['785', '786', '787']) assert.match(ready, new RegExp(`id="now-row-w-${id}"`), `${id} stays ready for review`);
  assert.match(ready, /<span>CI running<\/span>/);
  const counts = digestCounts(data, '2026-09-19T00:00:00Z');
  assert.deepEqual([counts.review, counts.needsYou], [3, 1]);
});

test('a review row keeps the agent verdict after its Run left the recent Runs', () => {
  const row = { ...nowData().waiting[0], id: '788', state: 'awaiting_review', title: 'Change 788', closeReason: null, latestShift: null, pullRequest: { url: '', number: null, agentVerdict: 'approve' } };
  const markup = waiting => nowMarkup(view({ data: { ...nowData(), waiting: [waiting], recent: [] } }), options, nowAt);
  assert.match(markup(row), /Agent approved/);
  assert.doesNotMatch(markup({ ...row, pullRequest: { url: '', number: null } }), /Agent approved/);
  assert.match(markup({ ...row, harness: 'claude-code' }), /<span>Claude Code<\/span>/, 'versions of one task are told apart by their agent');
});

test('a waiting row says why it waits and what to do, in words every pointer can read', () => {
  const html = nowMarkup(view(), options, nowAt);
  assert.match(html, /Every Round ran/, 'plan_exhausted in needs_human says what happened, without hedging');
  assert.match(html, /Cluster kept stopping the writer/);
  assert.match(html, /Stopped; open for details/, 'a row without the reason fields still gets a chip');
  assert.match(html, /<span class="now-why now-why-fix" title="Not the Work Item’s fault: the cluster stopped the writer 10 times before it could finish, so the work was never really tried\. Look at the cluster[^"]*">Look at the cluster \(evictions, node pressure, image pulls\), not the ticket\.<\/span>/, 'the fix leads the row and the sentence sits in its title and on the Work Item page');
  assert.match(html, /id="now-row-w-107"[\s\S]*?<span class="now-why" title="Clarifies “Define the research brief”\. No routing rule matched a repository[^"]*">Clarifies “Define the research brief”\.<\/span>/, 'a proposal says where it came from, with why it is not routed in the title');
  assert.match(html, /<span class="now-why now-why-fix" title="Ploeg stopped this Work Item without a reason Unfold recognises\.[^"]*">Open the Work Item and read its history\.<\/span>/);
});

test('Not routed is a secondary outline chip and the repository is a plain fact', () => {
  const html = nowMarkup(view(), options, nowAt);
  assert.match(html, /<span class="chip now-warning" data-tone="attention"[^>]*><svg[^>]*>[\s\S]*?<\/svg><span>Not routed<\/span>/);
  assert.equal(html.match(/>Not routed</g).length, 2, 'only the items without a target are Not routed');
  assert(html.indexOf('>Every Round ran, no result<', html.indexOf('id="now-row-w-108"')) < html.indexOf('>Not routed<', html.indexOf('id="now-row-w-108"')), 'the reason comes before the warning');
  assert(html.indexOf('>Needs refinement<', html.indexOf('id="now-row-w-107"')) < html.indexOf('>Not routed<', html.indexOf('id="now-row-w-107"')), 'on a proposal the warning is not the first chip');
  assert.match(html, /<span class="now-repo"><svg[^>]*>[\s\S]*?<\/svg><span title="acme\/shop, base branch main">acme\/shop<\/span><\/span>/, 'the repository reads owner\/repo, as on Work');
  assert.doesNotMatch(html, /class="chip"[^>]*title="acme\/shop/, 'the repository is not an inert chip');
  assert.doesNotMatch(html, /Clarification</, 'the proposal kind is part of the why line, not a third chip style');
});

test('each reason has its own glyph so rows do not repeat one icon', () => {
  const html = nowMarkup(view(), options, nowAt);
  const lead = id => html.slice(html.indexOf(`id="now-row-w-${id}"`)).match(/<span class="list-row-lead">(<svg[\s\S]*?<\/svg>)/)[1];
  assert.equal(reasonGlyph(listReason(nowData().waiting[3])), 'zap');
  assert.equal(reasonGlyph({ code: 'budget_exhausted' }), 'coins');
  assert.equal(reasonGlyph({ code: 'run_stuck' }), 'pause-circle');
  assert.equal(reasonGlyph({ code: 'unknown' }), 'help-circle');
  assert.equal(reasonGlyph({ code: 'stale_attempts', glyph: 'clock' }), 'clock');
  assert.equal(lead('112'), icon('zap'));
  assert.equal(lead('101'), icon('help-circle'));
  assert.equal(lead('108'), icon('pull-request'));
});

test('row actions put the primary action first, name it fully and go where the decision is made', () => {
  const html = nowMarkup(view(), options, nowAt);
  assert.match(html, /href="https:\/\/forge\.test\/acme\/shop\/pulls\/9"[^>]*aria-label="Open the pull request for “Round half-cent totals” \(opens in a new tab\)"/);
  assert.match(html, /<span class="now-action-primary" data-insight="now.row.primary"><a class="button secondary sm" href="https:\/\/forge\.test[\s\S]*?<\/a><\/span><span class="now-action-links" data-insight="now.row.link"><a class="button ghost sm" href="https:\/\/tracker\.test\/tasks\/105" target="_blank" rel="noopener noreferrer" id="now-tracker-105"/, 'the pull request comes before the tracker link');
  assert.match(html, /href="https:\/\/tracker\.test\/tasks\/108" target="_blank" rel="noopener noreferrer"[^>]*aria-label="Open “Show VAT per line” in Vikunja \(opens in a new tab\)"><span class="button-label">Open in Vikunja<\/span>/, 'the tracker link is a labelled button');
  assert.doesNotMatch(html, /class="button ghost sm icon-only"[^>]*id="now-(tracker|grafana)-/, 'no row link is icon-only');
  const tracker = html.match(/<a [^>]*id="now-tracker-108"[\s\S]*?<\/a>/)[0];
  assert.equal(tracker.split(icon('external', 'button-external')).length - 1, 1, 'one external icon, not one on each side');
  assert.match(html, /href="https:\/\/grafana\.example\.test\/d\/glide-loop\?var-team=delivery"[^>]*>[\s\S]*?<span class="button-label">Grafana</, 'infrastructure trouble links the Team dashboard');
  assert.match(html, /id="now-status-112"[^>]*>[\s\S]*?Check Status/, 'an infrastructure stop leads with Check Status');
  assert.equal(html.match(/grafana\.example\.test/g).length, 1, 'Grafana only for infrastructure reasons');
  assert.match(html, /href="#proposed\?id=107"[^>]*aria-label="Approve or reject “Clarify the research markets” on Proposed"[^>]*>[\s\S]*?Approve or reject/);
  assert.doesNotMatch(html, />Decide</);
  assert.match(html, /data-open-url="https:\/\/forge\.test\/acme\/shop\/pulls\/9"/, 'o opens the pull request of a review row');
  assert.match(html, /<div class="now-item-actions"><span class="now-action-primary" data-insight="now.row.primary"><\/span><span class="now-action-links" data-insight="now.row.link"><\/span><\/div>/, 'rows without actions keep the empty slots so the columns line up');
});

test('a review row shows the agent review of its latest Run, never as a human review', () => {
  const html = nowMarkup(view(), options, nowAt);
  const row = html.slice(html.indexOf('id="now-row-w-105"'), html.indexOf('</li>', html.indexOf('id="now-row-w-105"')));
  assert.match(row, /title="Agent review: approve\. Agent review is evidence, not a human review\."[\s\S]*?Agent approved/);
  assert.match(row, /Round 2/);
  const data = nowData();
  data.recent[0].verdict = '';
  const bare = nowMarkup(view({ data }), options, nowAt);
  assert.doesNotMatch(bare.slice(bare.indexOf('id="now-row-w-105"'), bare.indexOf('</li>', bare.indexOf('id="now-row-w-105"'))), /Agent review/);
});

test('money is nl-NL and unknown spend is never zero', () => {
  const html = nowMarkup(view(), options, nowAt);
  assert.match(html, /US\$\u00a01,50<\/span> of <span class="num money">US\$\u00a03,00/, 'a review row shows spend of the Shift budget');
  assert.match(html, /now-run-cap">Cost known when it ends · at most US\$\s2,50</, 'a running Run without observed spend says so');
  assert.doesNotMatch(html, /\$0\.00|\$1\.50/);
  const data = nowData();
  data.waiting[0].latestShift = null;
  data.waiting[0].spentUsd = null;
  assert.match(nowMarkup(view({ data }), options, nowAt), /Spend not reported/);
  assert.match(nowMarkup(view(), options, nowAt), /Spend · 24 h[\s\S]*?US\$\u00a04,12[\s\S]*?Settled · US\$\u00a00,40 held/);
});

test('finished Runs show outcome, agent verdict and failure in plain words, newest finish first', () => {
  const html = nowMarkup(view(), options, nowAt);
  assert.match(html, /Opened a pull request/);
  assert.match(html, />Agent approved</, 'an agent verdict is never presented as a human review');
  assert.match(html, /Failed<\/span><\/span><span>The worker stopped responding/);
  assert(html.indexOf('id="now-row-f-30"') < html.indexOf('id="now-row-f-31"'), 'the Run that finished last comes first');
  assert.deepEqual(byFinish([{ id: 'a', finishedAt: '2026-09-20T08:00:00Z' }, { id: 'b', finishedAt: null }, { id: 'c', finishedAt: '2026-09-20T09:00:00Z' }]).map(run => run.id), ['c', 'a', 'b']);
});

test('what waits on you lists the most recently updated Work Item first, proposals by creation', () => {
  const rows = [
    { id: 'a', state: 'needs_human', updatedAt: '2026-09-20T08:00:00Z' },
    { id: 'b', state: 'needs_human', updatedAt: null },
    { id: 'c', state: 'needs_human', updatedAt: '2026-09-29T08:00:00Z' },
    { id: 'd', state: 'proposed', createdAt: '2026-09-25T08:00:00Z', updatedAt: '2026-09-01T08:00:00Z' },
  ];
  assert.deepEqual(byWaitingSince(rows).map(entry => entry.id), ['c', 'd', 'a', 'b']);
  const html = nowMarkup(view({ data: { ...nowData(), waiting: [rows[0], rows[2]].map(entry => ({ ...entry, title: `Item ${entry.id}` })) } }), options, nowAt);
  assert(html.indexOf('id="now-row-w-c"') < html.indexOf('id="now-row-w-a"'), 'the newer Work Item comes first');
});

test('what somebody marked urgent in the tracker comes first and says so', () => {
  const rows = [
    { id: 'new', provider: 'clickup', priority: 3, state: 'awaiting_review', createdAt: '2026-09-01T08:00:00Z', updatedAt: '2026-09-20T08:00:00Z' },
    { id: 'urgent', provider: 'clickup', priority: 4, state: 'awaiting_review', createdAt: '2026-09-01T08:00:00Z', updatedAt: '2026-09-10T08:00:00Z' },
  ];
  assert.deepEqual(byWaitingSince(rows).map(entry => entry.id), ['urgent', 'new']);
  const html = nowMarkup(view({ data: { ...nowData(), waiting: rows.map(entry => ({ ...entry, title: `Item ${entry.id}` })) } }), options, nowAt);
  assert(html.indexOf('id="now-row-w-urgent"') < html.indexOf('id="now-row-w-new"'), 'a newer Work Item does not push it down');
  assert.equal([...html.matchAll(/<span class="chip" data-tone="severe" title="Priority set in [^"]+"><span>Urgent<\/span><\/span>/g)].length, 1, 'high is not urgent');
});

test('every moment is a time element, and a running Run shows its elapsed time as a duration', () => {
  const html = nowMarkup(view(), options, nowAt);
  assert.match(html, /<time class="num" datetime="PT30M" data-elapsed-since="\d+" title="Started [\d-]+ [\d:]+">30 min 00 s<\/time>/);
  assert.match(html, /<h2 class="now-digest-title" id="now-digest-title">Since <time class="num" datetime="2026-09-20T09:10:00\.000Z" title="[^"]+">\d\d:\d\d<\/time><span class="now-digest-ago"> · <time[^>]*>50 min ago<\/time><\/span><\/h2>/);
  assert.match(html, /<span class="now-when-label">Updated <\/span><time class="num" datetime="2026-09-20T09:00:00\.000Z"/);
});

test('a failed Ploeg group shows an inline error with retry and never renders as empty', () => {
  const data = nowData();
  data.waiting = [];
  data.errors = { waiting: 'Ploeg could not provide its operator data.' };
  const html = nowMarkup(view({ data }), options, nowAt);
  assert.match(html, /Could not load what waits on you/);
  assert.match(html, /Ploeg could not provide its operator data\./);
  assert.match(html, /id="now-retry-waiting"[^>]*data-action="now-retry"/, 'the retry button keeps a stable id so focus survives');
  assert.doesNotMatch(html, /Nothing waits on you/);
  assert.match(html, /Waiting on you<\/span><strong class="stat-value" data-quiet>—<\/strong><span class="stat-detail">Could not be loaded/, 'the stat says it is unknown, not zero');
  assert.match(html, /Recently finished/);
  assert.match(html, /Opened a pull request/, 'the healthy groups still render');
  const running = nowData();
  running.errors = { running: 'x' };
  assert.match(nowMarkup(view({ data: running }), options, nowAt), /Could not load what is running[\s\S]*id="now-retry-running"/);
  const recent = nowData();
  recent.errors = { recent: 'x' };
  assert.match(nowMarkup(view({ data: recent }), options, nowAt), /Could not load finished Runs[\s\S]*id="now-retry-recent"/);
});

test('with only reports waiting, Now says so instead of that nothing waits', () => {
  const data = nowData();
  data.waiting = [];
  data.refused = [];
  const read = extra => nowMarkup(view({ data }), { ...options, ...extra }, nowAt);
  const html = read({ yours: '<section class="now-reports"></section>', asks: true, reports: 5 });
  assert.doesNotMatch(html, /Nothing waits on you|Nothing to decide/);
  assert.match(html, /No Work Item waits on you/);
  assert.match(html, /Waiting on you[\s\S]*?>5<[\s\S]*?5 reports/, 'the number on top counts the reports below it');
  assert.match(read({ asks: true, reports: 1 }), /1 report</);
  assert.match(read({}), /Nothing waits on you/);
});

test('an empty queue is a positive, specific state', () => {
  const data = nowData();
  data.waiting = [];
  const html = nowMarkup(view({ data }), options, nowAt);
  assert.match(html, /Nothing waits on you/);
  assert.match(html, /1 Run is working; the last Run finished <time[^>]*>15 min ago<\/time>\./);
  assert.match(html, /Nothing waits on you[\s\S]*1 Work Item stopped retrying after repeated failures\./, 'stopped work stays visible under the all-clear');
  data.running = [];
  assert.match(nowMarkup(view({ data }), options, nowAt), /No Run is working right now; the last Run finished <time[^>]*>15 min ago<\/time>; 2 Work Items are queued\./);
  assert.match(nowMarkup(view({ data }), options, nowAt), /No Run is working[\s\S]*1 Run waits for a worker\./);
  assert.doesNotMatch(nowMarkup(view({ data }), options, nowAt), /In flight<span class="count"/, 'a zero count is left out');
  assert.doesNotMatch(nowMarkup(view({ data }), options, nowAt), /Waiting on you<span class="count"/);
});

test('the page-level failure names the cause and offers the ways forward', () => {
  const failure = nowMarkup({ data: null, error: { message: 'Ploeg could not be reached.' } }, options, nowAt);
  assert.match(failure, /Could not reach Ploeg/);
  assert.match(failure, /Ploeg could not be reached\./);
  assert.match(failure, /id="now-retry-page"[^>]*data-action="now-retry"/);
  assert.match(failure, /href="#settings\/environment"[^>]*>[\s\S]*?Check Environment/);
  const refused = nowMarkup({ data: null, error: { message: 'x', code: 'ploeg_credential_refused' } }, options, nowAt);
  assert.match(refused, /Ploeg refuses Unfold/);
  assert.doesNotMatch(refused, /Could not reach Ploeg/);
  assert.match(nowMarkup({ data: null, error: { message: 'x', code: 'ploeg_unconfigured' } }, options, nowAt), /Ploeg is not connected[\s\S]*href="#settings\/environment"/);
  assert.match(nowMarkup({ data: null, error: { message: 'x', code: 'ploeg_scope' } }, options, nowAt), /Your account has no Ploeg Teams/);
  const loading = nowMarkup({ data: null, error: null }, options, nowAt);
  assert.match(loading, /aria-busy="true"/);
  assert.match(loading, /Loading…/);
  assert.equal(loading.match(/class="stat now-stat now-stat-skeleton"/g).length, 4, 'the skeleton draws the four stat tiles as tiles');
  const stale = nowMarkup(view({ error: { message: 'Ploeg did not answer.' } }), options, nowAt);
  assert.match(stale, /Could not refresh[\s\S]*Ploeg did not answer\. Showing what Ploeg reported <time[^>]*>1 min ago<\/time>\./);
  assert.match(stale, /id="now-retry-banner"/);
  assert.match(stale, /Round half-cent totals/, 'the last data stays visible');
});

test('Refresh stays away while a Try again button is on screen', () => {
  assert.equal(offersRetry(view()), false);
  assert.equal(offersRetry({ data: null, error: { message: 'x' } }), true);
  assert.equal(offersRetry({ data: null, error: { message: 'x', code: 'ploeg_unconfigured' } }), false);
  assert.equal(offersRetry(view({ error: { message: 'x' } })), true);
  assert.equal(offersRetry(view({ data: { ...nowData(), errors: { running: 'x' } } })), true);
});

test('malformed groups and unexpected states never break the page or vanish', () => {
  const data = nowData();
  data.running = undefined;
  data.recent = null;
  data.waiting.push({ id: '113', team: 'delivery', state: 'stale', title: 'Migrate the order export', url: '', createdAt: at, updatedAt: at, infraFailures: 10, spentUsd: null, pullRequestUrl: '' });
  const html = nowMarkup(view({ data }), options, nowAt);
  assert.match(html, /Nothing in flight/);
  assert.match(html, /No Run has finished yet/);
  assert.match(html, /id="now-group-needs">[\s\S]*Migrate the order export/, 'a stale item lands with the items that need you');
  assert.match(html, /Infrastructure kept failing/);
  assert.doesNotMatch(html, /now-stale/, 'the stopped-retrying row does not repeat an item already listed');
});

test('stopped work Now cannot list is a normal row that links to Work', () => {
  const html = nowMarkup(view(), options, nowAt);
  assert.match(html, /<li class="now-item now-stale"><a class="list-row" href="#work\?lane=stale" id="now-stale-open" data-tone="severe">[\s\S]*?<span class="list-row-title">1 Work Item stopped retrying after repeated failures\.<\/span>[\s\S]*?See it in Work/);
  assert.doesNotMatch(html, /Now does not list/);
});

test('the Grafana link stays hidden without a configured dashboard URL', () => {
  const html = nowMarkup(view(), { singleKeys: true }, nowAt);
  assert.doesNotMatch(html, /grafana/, 'no Grafana link is invented without observability');
});

test('every string from Ploeg is escaped and unsafe links are dropped', () => {
  const data = nowData();
  data.waiting[0].title = '<img src=x onerror=alert(1)>';
  data.waiting[0].pullRequestUrl = 'javascript:alert(1)';
  data.waiting[1].url = 'https://user:secret@tracker.test/1';
  data.waiting[4].sourceTitle = '<b>source</b>';
  data.recent[0].workItemTitle = '<script>alert(1)</script>';
  const html = nowMarkup(view({ data }), options, nowAt);
  assert.doesNotMatch(html, /<img src=x|<script>|<b>source|javascript:|secret@/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.deepEqual(openTarget(data.waiting[0]), { href: 'https://tracker.test/tasks/105', label: 'task' }, 'an unsafe pull request link falls back to the tracker');
  assert.equal(openTarget({ ...data.waiting[0], url: 'javascript:alert(1)' }), null);
  assert.deepEqual(openTarget(nowData().waiting[0]), { href: 'https://forge.test/acme/shop/pulls/9', label: 'pull request' });
  assert.deepEqual(openTarget(nowData().waiting[2]), { href: 'https://tracker.test/tasks/108', label: 'task' });
});

test('the demo says it is one, once, and shows no spend', () => {
  const data = { ...nowData(), demo: true };
  const html = nowMarkup(view({ data, summary: summary({ demo: true }) }), options, nowAt);
  assert.equal(html.match(/class="demo-note"/g).length, 1);
  assert.match(html, /Illustrative records · no model calls, no spend/);
  assert.match(html, /data-demo[\s\S]*Demo · no model calls/, 'the running meter draws no spend in the demo');
  assert.match(html, /Spend · 24 h<\/span><strong class="stat-value" data-quiet>—<\/strong><span class="stat-detail">Demo · no model calls/, 'the demo spend tile shows no amount, like the meter');
  assert.doesNotMatch(html, /US\$\u00a04,12|US\$\u00a00,00/);
  assert.doesNotMatch(html, /1,50<\/span> of/, 'the demo does not show Shift spend');
});

test('the digest counts what changed since the last visit and welcomes a first visit', () => {
  const html = nowMarkup(view(), options, nowAt);
  assert.match(html, /<strong class="num">2<\/strong> need you/, 'two Work Items started needing you after 09:10');
  assert.match(html, /<strong class="num">1<\/strong> proposed/);
  assert.match(html, /<strong class="num">2<\/strong> Runs finished/);
  assert.doesNotMatch(html, /ready for review<\/button>/, 'a count of zero is left out');
  assert.match(html, /<button type="button" class="now-digest-jump" id="now-digest-needs" data-action="now-digest-jump" data-target="needs" title="Show on this page"><span class="status-dot" data-tone="attention" aria-hidden="true"><\/span><strong class="num">2<\/strong> need you<\/button>/, 'a digest count opens what it counts');
  assert.match(html, /id="now-digest-proposed"[^>]*data-target="proposed"/);
  assert.match(html, /id="now-digest-recent"[^>]*data-target="recent"/);
  for (const target of ['review', 'needs', 'proposed']) assert.match(html, new RegExp(`class="now-group" data-group="${target}"`), `the digest points at a ${target} group that is not on the page`);
  assert.equal(digestSection('needs'), '.now-group[data-group="needs"]');
  assert.equal(digestSection('recent'), '.now-recent');
  assert.equal(digestSection('elsewhere'), null);
  assert.match(html, /id="now-caught-up"[^>]*data-action="now-caught-up"/);
  const nothingWaits = { ...nowData(), waiting: [], refused: [] };
  const welcome = nowMarkup(view({ since: null, data: nothingWaits }), options, nowAt);
  assert.match(welcome, /Welcome to Unfold<\/h2> <p class="now-digest-body">Try it once with a made-up task: give it away, answer a question and decide on the result\. It takes about a minute and costs nothing\.<\/p>/);
  assert.match(welcome, /href="#practice" id="now-practice">.*Try it/);
  assert.doesNotMatch(nowMarkup(view({ since: null }), options, nowAt), /Welcome to Unfold/, 'work that waits comes before a welcome');
  assert.doesNotMatch(nowMarkup(view({ since: null, data: nothingWaits }), { ...options, yours: '<p>A session waits</p>' }, nowAt), /Welcome to Unfold/, 'a session that waits comes before a welcome');
  assert.doesNotMatch(nowMarkup(view({ since: null, data: nothingWaits }), { ...options, practised: true }, nowAt), /Welcome to Unfold/, 'nobody is asked to practise twice');
  assert.match(nowMarkup(view({ since: null, data: { ...nowData(), demo: true } }), options, nowAt), /Welcome to Unfold/, 'the demo always welcomes');
  const quiet = nowMarkup(view({ since: '2026-09-20T09:59:00Z' }), options, nowAt);
  assert.match(quiet, /Nothing new since <time[^>]*>\d\d:\d\d<\/time>/);
  assert.match(quiet, /5 Work Items still wait on you\./);
  assert.doesNotMatch(quiet, /now-caught-up/, 'nothing new means nothing to mark');
  const caught = nowMarkup(view({ since: '2026-09-20T09:59:00Z', caughtUp: true }), options, nowAt);
  assert.match(caught, /Marked as read at <time[^>]*>\d\d:\d\d<\/time>[\s\S]*5 Work Items still wait on you\./);
  assert.doesNotMatch(caught, /caught up<\/h2>/, 'caught up never contradicts the Work Items that still wait');
  assert.deepEqual(digestCounts(nowData(), '2026-09-20T09:10:00Z'), { review: 0, needsYou: 2, proposed: 1, finished: 2, finishedCapped: false });
  assert.deepEqual(digestCounts({ ...nowData(), errors: { waiting: 'x', recent: 'y' } }, at), { review: null, needsYou: null, proposed: null, finished: null, finishedCapped: false });
  const many = { ...nowData(), recent: Array.from({ length: runPage.live }, (_, index) => ({ id: String(index + 1), finishedAt: '2026-09-20T09:59:00Z' })) };
  assert.equal(digestCounts(many, '2026-09-20T09:00:00Z').finishedCapped, true, 'a full page of newer Runs may hide more');
  assert.match(nowMarkup(view({ data: many }), options, nowAt), /<strong class="num">25\+<\/strong> Runs finished/);
  const demoPage = { ...nowData(), demo: true, recent: many.recent.slice(0, runPage.demo) };
  assert.equal(digestCounts(demoPage, '2026-09-20T09:00:00Z').finishedCapped, true, 'the demo pages Runs by 10');
  assert.equal(digestCounts({ ...demoPage, recentTruncated: false }, '2026-09-20T09:00:00Z').finishedCapped, false, 'a server that says the page is complete is believed');
});

test('a Run list may hold more only when the server says so or the page is full', () => {
  assert.equal(mayHoldMore({ demo: false, running: Array(3).fill({}) }, 'running'), false);
  assert.equal(mayHoldMore({ demo: true, running: Array(10).fill({}) }, 'running'), true);
  assert.equal(mayHoldMore({ demo: false, running: Array(10).fill({}) }, 'running'), false);
  assert.equal(mayHoldMore({ demo: false, running: [], runningTruncated: true }, 'running'), true);
  const data = { ...nowData(), demo: true, running: Array.from({ length: 10 }, (_, index) => ({ ...nowData().running[0], id: String(index) })) };
  assert.match(nowMarkup(view({ data }), options, nowAt), /Running<\/span><strong class="stat-value">10\+<\/strong>/);
});

test('unread dots mark what changed since the last visit, only when they tell rows apart', () => {
  const html = nowMarkup(view(), options, nowAt);
  assert.match(html, /id="now-row-w-108"[^>]*data-unread/, 'rows that changed since the last visit carry the unread dot');
  assert.doesNotMatch(html, /id="now-row-w-101"[^>]*data-unread/);
  assert.match(html.slice(html.indexOf('id="now-row-w-108"')), /^[^]*?<span class="sr-only">New since your last visit\.<\/span>/, 'the dot has a text alternative');
  assert.doesNotMatch(html, /id="now-row-f-3[01]"[^>]*data-unread/, 'every finished Run is new, so the dots would say nothing');
  const all = nowMarkup(view({ since: '2026-09-19T00:00:00Z' }), options, nowAt);
  assert.doesNotMatch(all, /data-unread|New since your last visit/);
});

test('Needs you on Now follows the one rule of Work: flat rows with their chip unless two or more share a reason', () => {
  const distinct = ['plan_exhausted', 'fix_round_cap_reached', 'writing_run_failed_repeatedly', 'writing_run_killed_repeatedly', 'run stuck: builder round 2', 'budget exhausted: pool 1, spent 1, reserved 0'].map((code, index) => needsItem(String(210 + index), code));
  const flat = nowMarkup(view({ data: { ...nowData(), waiting: distinct } }), options, nowAt);
  assert.doesNotMatch(flat, /class="reason-band"/, 'six different reasons stay six flat rows');
  assert.equal((flat.match(/<span class="chip" data-tone="(attention|severe)"/g) || []).length, 6, 'every flat row carries its reason chip');
  const codes = ['run stuck: builder round 2', 'fix_round_cap_reached', 'plan_exhausted', 'fix_round_cap_reached', 'fix_round_cap_reached', 'budget exhausted: pool 1, spent 1, reserved 0', 'fix_round_cap_reached'];
  const rows = codes.map((code, index) => needsItem(String(300 + index), code));
  const html = nowMarkup(view({ data: { ...nowData(), waiting: rows } }), options, nowAt);
  assert.match(html, /<div class="now-group" data-group="needs" data-split role="group"/);
  assert.equal((html.match(/class="reason-band"/g) || []).length, 1, 'only the shared reason gets a band');
  assert.match(html, /<h3 class="reason-band-title" id="now-reason-fix_round_cap_reached">Reviewer still wants changes<span class="reason-band-count num"><span class="sr-only">, <\/span>4<span class="sr-only"> Work Items<\/span><\/span><\/h3><p class="reason-band-fix"/);
  assert(html.indexOf('id="now-row-w-300"') < html.indexOf('class="reason-band"'), 'the flat rows come before the groups');
  const band = html.slice(html.indexOf('class="reason-band"'));
  assert.equal((band.match(/<li class="now-item" data-insight="now\.row\.[a-z-]+">/g) || []).length, subgroupLimit + 0, 'a band lists its first rows');
  assert.match(band, /Show 1 more in Work/);
  assert.doesNotMatch(band, /class="now-why/, 'grouped rows leave the fix to their band');
});

test('a long flat group lists the first rows and points to the rest', () => {
  const data = nowData();
  data.waiting = Array.from({ length: groupLimit + 2 }, (_, index) => ({ ...nowData().waiting[4], id: String(400 + index), title: `Proposal ${index}` }));
  const html = nowMarkup(view({ data }), options, nowAt);
  assert.equal((html.match(/id="now-row-w-4\d\d"/g) || []).length, groupLimit);
  assert.match(html, /<a class="now-more" href="#proposed">Show 2 more in Proposed/);
  assert.match(html, /Proposed<\/span><span class="count">10<\/span>/, 'the group counts everything, not only what is shown');
});

test('a waiting state the server read only up to its cap says there are more and links to the full list', () => {
  const data = nowData();
  data.waiting = Array.from({ length: groupLimit + 2 }, (_, index) => ({ ...nowData().waiting[0], id: String(500 + index), title: `Review ${index}` }));
  data.truncatedStates = ['awaiting_review'];
  const html = nowMarkup(view({ data }), options, nowAt);
  assert.match(html, /<a class="now-more" href="#work\?lane=awaiting_review">Show 2\+ more in Work/);
  assert.match(html, /Ready for your review<\/span><span class="count" aria-label="More than 10">10\+<\/span>/);
  assert.match(html, /Waiting on you<span class="count" data-tone="attention" aria-label="More than 10">10\+<\/span>/);
  assert.match(html, /Waiting on you<\/span><strong class="stat-value"[^>]*>10\+<\/strong>/);
  assert.equal(stateTruncated(data, 'needs_human'), false, 'only the named state is truncated');
  const complete = nowMarkup(view(), options, nowAt);
  assert.doesNotMatch(complete, /\d\+</, 'a complete response claims no more');
});

test('the digest names its start today, yesterday or by date', () => {
  const now = new Date(2026, 8, 30, 9, 30).getTime();
  assert.equal(sinceLabel(new Date(2026, 8, 30, 8, 5).toISOString(), now), 'Since 08:05');
  assert.equal(sinceLabel(new Date(2026, 8, 29, 22, 10).toISOString(), now), 'Since yesterday 22:10');
  assert.equal(sinceLabel(new Date(2026, 8, 27, 22, 10).toISOString(), now), 'Since 27-09-2026 22:10');
  assert.equal(sinceLabel(null, now), '');
});

test('the digest baseline starts at the last visit and moves only after a real absence', () => {
  const now = Date.parse('2026-09-30T09:00:00Z');
  assert.equal(nextBaseline({ current: undefined, lastVisit: null, now }), null, 'a first visit has no baseline');
  assert.equal(nextBaseline({ current: undefined, lastVisit: '2026-09-29T22:10:00Z', now }), '2026-09-29T22:10:00Z');
  assert.equal(nextBaseline({ current: '2026-09-29T22:10:00Z', lastVisit: '2026-09-30T08:55:00Z', now }), '2026-09-29T22:10:00Z', 'a reload or a short detour keeps the baseline');
  assert.equal(nextBaseline({ current: '2026-09-29T22:10:00Z', lastVisit: '2026-09-30T08:00:00Z', now }), '2026-09-30T08:00:00Z', 'an hour away starts a new period');
  assert.equal(nextBaseline({ current: '2026-09-30T08:30:00Z', lastVisit: '2026-09-30T08:00:00Z', now }), '2026-09-30T08:30:00Z', 'a newer baseline (caught up) is kept');
  assert.equal(awayAfter, 30 * 60 * 1000);
});

test('a live refresh holds new rows behind an "N new" button instead of moving the list', () => {
  const data = nowData();
  const shown = shownIds(data);
  const next = nowData();
  next.waiting.push({ id: '120', team: 'delivery', state: 'needs_human', title: 'A brand new blocker', url: '', createdAt: at, updatedAt: at, spentUsd: null, pullRequestUrl: '' });
  next.waiting = next.waiting.filter(entry => entry.id !== '101');
  next.recent.unshift({ id: '32', workItemId: '104', workItemTitle: 'Fresh Run', team: 'research', role: 'analyst', round: 1, finishedAt: '2026-09-20T09:58:00Z', outcome: 'no_change_needed', verdict: '' });
  const { data: visible, held } = visibleNow(next, shown);
  assert.deepEqual(held, { waiting: 1, recent: 1 });
  assert.deepEqual(visible.waiting.map(entry => entry.id), ['105', '108', '112', '107'], 'rows that left disappear and new ones wait');
  const html = nowMarkup(view({ data: next, shown }), options, nowAt);
  assert(html.includes(`<div class="card-body"><button type="button" class="now-new" id="now-show-new-waiting" data-action="now-show-new">${icon('refresh')}<span>1 new Work Item · Show</span></button>`), 'the pill sits above the first row with a stable id and no external-link glyph');
  assert.match(html, /id="now-show-new-recent"[^>]*>[\s\S]*?1 new · Show/);
  assert.doesNotMatch(html, /A brand new blocker/);
  assert.match(html, /Waiting on you<span class="count" data-tone="attention">5<\/span>/, 'the header counts what really waits');
  assert.match(nowMarkup(view({ data: next, shown: shownIds(next) }), options, nowAt), /A brand new blocker/);
  const empty = visibleNow(next, { waiting: new Set(), recent: shown.recent });
  assert.equal(empty.held.waiting, 0, 'an empty list takes new rows directly');
  assert.deepEqual(visibleNow(next, null).held, { waiting: 0, recent: 0 });
});

test('a pull request that becomes ready shows at once in an empty list, also while stopped work waits', () => {
  const data = nowData();
  data.waiting = data.waiting.filter(entry => entry.state === 'needs_human');
  const shown = shownIds(data);
  const ready = { ...nowData().waiting.find(entry => entry.state === 'awaiting_review'), id: '130', title: 'Ready for your eyes' };
  const next = { ...data, waiting: [ready, ...data.waiting] };
  assert.deepEqual(visibleNow(next, shown).held, { waiting: 0, recent: 0 });
  const html = nowMarkup(view({ data: next, shown }), options, nowAt);
  assert.match(html, /Ready for your eyes/);
  assert.doesNotMatch(html, /now-show-new/);
  const blocked = { ...data.waiting[0], id: '131', title: 'A second blocker' };
  const held = nowMarkup(view({ data: { ...next, waiting: [...next.waiting, blocked] }, shown }), options, nowAt);
  assert.match(held, /1 new Work Item · Show/, 'a new blocker is announced');
});

test('the stat row links into Work, Runs and Insights with honest partial labels', () => {
  const html = nowMarkup(view(), options, nowAt);
  assert.match(html, /<div class="stat now-stat" data-tone="attention">[\s\S]*?Waiting on you[\s\S]*?>5<[\s\S]*?<span>1 to review<\/span><span>3 need you<\/span><span>1 proposed<\/span>/, 'the breakdown hides separators at line starts');
  assert.match(html, /href="#runs\?state=running"[^>]*>[\s\S]*?Running[\s\S]*?1 Run working · 1 waiting to start/, 'the Running tile words its detail as Insights does');
  assert.match(html, /href="#work\?lane=queued"[^>]*>[\s\S]*?Queued[\s\S]*?>2</);
  assert.match(html, /href="#insights\?window=24h"/);
  assert.equal((html.match(/<span class="stat-go" aria-hidden="true">/g) || []).length, 3, 'linked tiles show where they go; Waiting stays a summary');
  const unsupported = nowMarkup(view({ summary: { data: null, error: { message: 'no', code: 'ploeg_unsupported' } } }), options, nowAt);
  assert.match(unsupported, /Queued<\/span><strong class="stat-value" data-quiet>—<\/strong><span class="stat-detail">Not reported by this Ploeg/);
  assert.doesNotMatch(unsupported, /stopped retrying/);
  const pending = nowMarkup(view({ summary: { data: null, error: null } }), options, nowAt);
  assert.match(pending, /Queued<\/span><strong class="stat-value" data-quiet>—<\/strong><span class="stat-detail">Loading…/, 'the summary loads after the lists and says so meanwhile');
});

test('the keyboard hints follow the single-key preference', () => {
  assert.match(nowMarkup(view(), options, nowAt), /class="now-keys"[\s\S]*?<kbd class="kbd">j<\/kbd><kbd class="kbd">k<\/kbd>[\s\S]*?open PR or tracker/);
  assert.doesNotMatch(nowMarkup(view(), { singleKeys: false }, nowAt), /now-keys/);
});

const unsettledRow = (runId, workItemId, heldUsd, since) => ({ runId, workItemId, team: 'delivery', accountState: 'unknown', heldUsd, since });
const unsettled = rows => ({ count: rows.length, heldUsd: rows.reduce((sum, row) => sum + row.heldUsd, 0), accounts: rows });

test('Now warns in a severe callout when Runs hold budget Ploeg cannot release, and offers no action that changes spend', () => {
  const rows = [unsettledRow('41', '101', 1.5, '2026-09-20T06:00:00Z'), unsettledRow('43', '105', 1.5, '2026-09-20T07:00:00Z'), unsettledRow('44', '108', 1.5, '2026-09-20T08:00:00Z')];
  const html = nowMarkup(view({ summary: summary({ unsettled: unsettled(rows), unsettledError: null }) }), options, nowAt);
  const start = html.indexOf('now-unsettled');
  assert(start > 0, 'the callout is on the page');
  const block = html.slice(start, html.indexOf('</details>', start));
  assert.match(block, /<div class="callout" data-tone="severe">/);
  assert.match(block, /<p class="callout-title">3 Runs hold budget Ploeg cannot release<\/p>/);
  assert.match(block, /US\$\s4,50 in total/);
  assert.match(block, /<span class="disclosure-summary">Show the 3 Runs<\/span>/);
  assert.deepEqual([...block.matchAll(/href="#work\/(\d+)"/g)].map(match => match[1]), ['101', '105', '108']);
  assert.match(block, /<code>apps\/ploeg\/docs\/ops\/managed-workers\.md<\/code>, “Reconcile uncertainty”/);
  assert.doesNotMatch(block, /<button|data-action=|<form|callout-actions/, 'Unfold only makes the hold visible: no settle, release or retry action');
  assert(html.indexOf('now-unsettled') < html.indexOf('now-stats'), 'the callout sits above the stat row');

  const one = nowMarkup(view({ summary: summary({ unsettled: unsettled(rows.slice(0, 1)), unsettledError: null }) }), options, nowAt);
  assert.match(one, /1 Run holds budget Ploeg cannot release/);
  assert.match(one, /Show the Run</);
});

test('Now says a blocked but unsettled hold waits for settlement, not that its key could not be blocked', () => {
  const rows = [{ ...unsettledRow('264', '184', 0.25, '2026-10-10T20:01:39Z'), accountState: 'blocked' }];
  const html = nowMarkup(view({ summary: summary({ unsettled: unsettled(rows), unsettledError: null }) }), options, nowAt);
  const block = html.slice(html.indexOf('now-unsettled'), html.indexOf('</details>', html.indexOf('now-unsettled')));
  assert.match(block, /keys are blocked, but Ploeg has not settled their spend an hour after they finished/);
  assert.match(block, /investigate-a-runs-spend\.md<\/code>, “Decide whether to wait or act”/);
  assert.match(block, /key blocked · /);
  assert.doesNotMatch(block, /could not be blocked/);

  const mixed = nowMarkup(view({ summary: summary({ unsettled: unsettled([...rows, unsettledRow('41', '101', 1, '2026-10-10T06:00:00Z')]), unsettledError: null }) }), options, nowAt);
  assert.match(mixed, /could not be blocked at the gateway/);
});

test('Now shows no unsettled callout with none, without the list, or in the demo', () => {
  const quiet = [
    view({ summary: summary({ unsettled: unsettled([]), unsettledError: null }) }),
    view({ summary: summary({ unsettled: null, unsettledError: { code: 'ploeg_unavailable', message: 'no' } }) }),
    view({ summary: summary({ unsettled: null, unsettledError: { code: 'ploeg_unsupported', message: 'no' } }) }),
    view({ summary: summary({ demo: true, unsettled: unsettled([unsettledRow('41', '101', 1, at)]), unsettledError: null }) }),
    view(),
  ];
  for (const input of quiet) {
    const html = nowMarkup(input, options, nowAt);
    assert.doesNotMatch(html, /now-unsettled|cannot release/);
    assert.match(html, /now-stats/, 'Now still renders');
  }
});

function refusal(code, extra = {}) {
  return { provider: 'vikunja', externalId: '1612', externalScope: '10', team: 'delivery', title: 'ploeg: cap reviewer retries per Round', labels: [], code, reason: `Ploeg reason for ${code}`, allowedLabels: ['repo/infra', 'repo/unfold'], refusedAt: '2026-09-20T09:20:00Z', board: 'Unfold', url: 'https://vikunja.example.test/tasks/1612', link: 'task', ...extra };
}

test('Needs you lists a task Ploeg could not start first, says why in plain words and opens it in its tracker', () => {
  const data = { ...nowData(), refused: [refusal('label_missing')] };
  const html = nowMarkup(view({ data }), options, nowAt);
  assert.match(html, /id="now-group-needs"[\s\S]*Could not start[\s\S]*Review the rounding criteria/, 'the group leads Needs you');
  assert.match(html, /<span class="task-chip"><span class="task-chip-from">Vikunja<\/span> <span class="task-chip-ref">#1612<\/span><\/span>/, 'the row names the task reference as a task chip');
  assert.match(html, /ploeg: cap reviewer retries per Round/);
  assert.match(html, /The Unfold board needs a repo\/ label on this task\. Allowed: repo\/infra, repo\/unfold\./);
  assert.match(html, /<a class="button[^"]*"[^>]*href="https:\/\/vikunja\.example\.test\/tasks\/1612"[^>]*>[\s\S]*?Open in Vikunja/, 'a primary button opens the task itself');
  const open = html.match(/<a [^>]*id="now-refused-open-[^"]*"[\s\S]*?<\/a>/)[0];
  assert.equal(open.split(icon('external')).length + open.split(icon('external', 'button-external')).length - 2, 1, 'one external icon, not one on each side');
  const group = html.slice(html.indexOf('Could not start'), html.indexOf('aria-labelledby="now-group-needs"'));
  assert.doesNotMatch(group, /Work Item/, 'a refused task is not called a Work Item');
});

test('each refusal code has its own sentence and an unclassified one shows Ploeg’s reason', () => {
  const codes = ['label_missing', 'label_not_allowed', 'label_unregistered', 'multiple_labels', 'labels_unread', 'no_board_rule', 'target_not_ready', 'team_unknown', 'team_missing', 'team_cannot_write', 'budget_exhausted', 'harness_refuses_repository', 'binding_paused'];
  const sentences = codes.map(code => {
    const html = nowMarkup(view({ data: { ...nowData(), refused: [refusal(code, { labels: ['repo/infrastructure'] })] } }), options, nowAt);
    const match = /<span class="now-why now-why-fix"[^>]*>([^<]+)<\/span>/.exec(html.slice(html.indexOf('Could not start')));
    assert(match, `${code} has a sentence`);
    return match[1];
  });
  assert.equal(new Set(sentences).size, codes.length, 'no two codes share a sentence');
  assert.match(sentences[1], /repo\/infrastructure is not allowed on the Unfold board\. Use one of repo\/infra, repo\/unfold\./);
  const unclassified = nowMarkup(view({ data: { ...nowData(), refused: [refusal('unclassified', { reason: 'label "repo/x" names no registered target', allowedLabels: [] })] } }), options, nowAt);
  assert.match(unclassified, /label &quot;repo\/x&quot; names no registered target/);
});

test('an intake gate refusal (Ploeg ADR-0187) leads with Ploeg’s reason and ends with the fix a person can do', () => {
  const sentence = (code, extra) => {
    const html = nowMarkup(view({ data: { ...nowData(), refused: [refusal(code, extra)] } }), options, nowAt);
    return /<span class="now-why now-why-fix"[^>]*>([^<]+)<\/span>/.exec(html.slice(html.indexOf('Could not start')))[1];
  };
  assert.equal(sentence('team_unknown', { reason: 'The Team field reads "gold"; the Teams are bronze, silver.' }), 'The Team field reads &quot;gold&quot;; the Teams are bronze, silver. Pick one of the known Teams in the field, then take the task off the Team and assign it again.');
  assert.equal(sentence('team_missing', { team: '', reason: 'Which Team should take this card? Set the Team field. Teams that can take this repository: bronze, silver.' }), 'Which Team should take this card? Set the Team field. Teams that can take this repository: bronze, silver. Set the Team field, then take the task off the Team and assign it again.');
  assert.equal(sentence('team_cannot_write', { team: 'silver', reason: 'Team silver has no Role that writes code.' }), 'Team silver has no Role that writes code. Give the Team a writing Role, or pick another Team.');
  assert.equal(sentence('budget_exhausted', { team: 'bronze', reason: 'Team bronze has spent US$ 5,00 of its US$ 5,00 this week; it can take this card again from Monday 2 November 2026.' }), 'Team bronze has spent US$ 5,00 of its US$ 5,00 this week; it can take this card again from Monday 2 November 2026. Wait for the next period, raise the cap, or pick another Team.');
  assert.equal(sentence('harness_refuses_repository', { team: 'bronze', reason: 'Team bronze runs OpenHands for its builder Role, and OpenHands refuses a repository that ships .openhands/hooks.json, which acme/app does.' }), 'Team bronze runs OpenHands for its builder Role, and OpenHands refuses a repository that ships .openhands/hooks.json, which acme/app does. Pick a Team on another harness, or remove the file the harness refuses.');
  assert.equal(sentence('team_unknown', { reason: '' }), 'The Team field on this task names a Team Ploeg does not know. Pick one of the known Teams in the field, then take the task off the Team and assign it again.', 'without a reason the sentence still says what went wrong');
  assert.equal(sentence('team_missing', { team: '', reason: '' }), 'Nothing on this task names a Team: the field is empty, the board pins none and the assignee maps to none. Set the Team field, then take the task off the Team and assign it again.');
  assert.equal(sentence('team_cannot_write', { team: 'silver', reason: '' }), 'Team silver has no Role that writes code. Give the Team a writing Role, or pick another Team.');
  assert.equal(sentence('budget_exhausted', { team: 'bronze', reason: '' }), 'Team bronze has spent its budget for this period. Wait for the next period, raise the cap, or pick another Team.');
  assert.equal(sentence('harness_refuses_repository', { team: '', reason: '' }), 'A Role of the Team runs a harness that refuses this repository. Pick a Team on another harness, or remove the file the harness refuses.');
  assert.equal(sentence('a_code_from_the_future', { reason: 'the gate said no' }), 'Ploeg did not queue this task: the gate said no.', 'a code Unfold does not word falls back to Ploeg’s reason');
});

test('a refused task shows even when nothing else waits, and a tracker root or no link changes the button', () => {
  const data = { ...nowData(), waiting: [], refused: [refusal('label_missing', { url: 'https://vikunja.example.test', link: 'tracker', board: '' })] };
  const html = nowMarkup(view({ data }), options, nowAt);
  assert.doesNotMatch(html, /Nothing waits on you/);
  assert.match(html, /Could not start/);
  assert.match(html, /This board needs a repo\/ label on this task\./);
  assert.match(html, /href="https:\/\/vikunja\.example\.test\/?"[^>]*>[\s\S]*?Open Vikunja/);
  assert.match(html, /1 could not start/);
  assert.doesNotMatch(html, /Nothing to decide/, 'a task that could not start is something to decide');
  const bare = nowMarkup(view({ data: { ...nowData(), refused: [refusal('label_missing', { url: '', link: 'none' })] } }), options, nowAt);
  assert.doesNotMatch(bare, /id="now-refused-open-/);
});

test('a failed refusal read shows an inline notice with Try again and leaves every other section in place', () => {
  const data = { ...nowData(), refused: [], errors: { refused: 'Ploeg could not provide its operator data.' } };
  const input = view({ data });
  const html = nowMarkup(input, options, nowAt);
  assert.match(html, /Could not load tasks Ploeg could not start/);
  assert.match(html, /id="now-retry-refused"[^>]*data-action="now-retry"/);
  for (const text of ['Ready for your review', 'Review the rounding criteria', 'In flight', 'Recently finished']) assert.match(html, new RegExp(text));
  assert.equal(offersRetry(input), true);
  const older = nowMarkup(view(), options, nowAt);
  assert.doesNotMatch(older, /Could not start|Could not load tasks Ploeg could not start/, 'an older Ploeg without the list shows no group and no notice');
});

test('a refused task’s text and link are escaped', () => {
  const data = { ...nowData(), refused: [refusal('unclassified', { title: '<img src=x onerror=alert(1)>', reason: '<script>x</script>', url: 'javascript:alert(1)' })] };
  const html = nowMarkup(view({ data }), options, nowAt);
  assert.doesNotMatch(html, /<img src=x|<script>x|javascript:/);
});

test('waiting rows and their actions carry data-insight names, so confusion signals say where they happened', () => {
  const html = nowMarkup(view(), options, nowAt);
  const rows = new Set([...html.matchAll(/<li class="now-item" data-insight="(now\.row\.[a-z-]+)">/g)].map(match => match[1]));
  assert.deepEqual([...rows].sort(), ['now.row.needs-you', 'now.row.proposed', 'now.row.review'].filter(name => rows.has(name)).sort());
  assert(rows.has('now.row.needs-you') && rows.has('now.row.review'), 'Needs you and review rows are named');
  assert.match(html, /data-insight="now\.row\.primary"/);
  assert.match(html, /data-insight="now\.row\.link"/);
});

test('In flight lists what runs, then what waits to run, so handed-over work never drops out of sight', () => {
  const data = nowData();
  data.active = [
    { id: '102', team: 'delivery', state: 'leased', title: 'Regression investigation', createdAt: at, updatedAt: at, provider: 'vikunja', externalId: 'VIK-102', target },
    { id: '120', team: 'delivery', state: 'leased', title: 'Between two Rounds', createdAt: at, updatedAt: at, provider: 'vikunja', externalId: 'VIK-120', target },
    { id: '186', team: 'bronze', state: 'queued', title: 'Plan the TypeScript 7 route', createdAt: '2026-09-20T09:40:00Z', updatedAt: '2026-09-20T09:55:00Z', provider: 'vikunja', externalId: '1092', target },
    { id: '186', team: 'bronze', state: 'queued', title: 'Plan the TypeScript 7 route', createdAt: at, updatedAt: at, provider: 'vikunja', externalId: '1092', target },
  ];
  assert.deepEqual(waitingToRun(data).map(entry => entry.id), ['120', '186'], 'a Work Item with a running Run is listed once, as that Run');
  const html = nowMarkup(view({ data }), options, nowAt);
  const card = html.slice(html.indexOf('now-running'), html.indexOf('now-recent'));
  assert.match(card, /In flight<span class="count" data-tone="live" aria-label="1 Run running, 2 Work Items waiting to run">3<\/span>/);
  assert.ok(card.indexOf('now-row-r-40') < card.indexOf('now-row-q-120') && card.indexOf('now-row-q-120') < card.indexOf('now-row-q-186'), 'running first');
  assert.match(card, /<a class="list-row" href="#work\/186" id="now-row-q-186" data-tone="neutral" data-now-row data-flight="queued">/);
  assert.match(card, /Waiting for a worker[\s\S]*bronze[\s\S]*Queued <\/span><time[^>]*>5 min ago/);
  assert.match(card, /id="now-row-q-120" data-tone="live"[\s\S]*?Between Runs/);
});

test('an empty In flight card invites a hand-over when you can make one', () => {
  const data = { ...nowData(), running: [], active: [] };
  const quiet = view({ data, summary: summary({ totals: { workItems: { queued: 0 }, runs: { pending: 0 }, spend: {} } }) });
  const invite = nowMarkup(quiet, { ...options, handOver: true }, nowAt);
  assert.match(invite, /Nothing in flight[\s\S]*Hand a task to a team and follow it here, from queue to pull request\.[\s\S]*href="#tasks" id="now-hand-over"/);
  assert.doesNotMatch(nowMarkup(quiet, options, nowAt), /now-hand-over/, 'viewers and workbenches without a Ploeg task connection get no invitation');
});

test('an empty In flight card sends an Admin without a task source to a first project', () => {
  const data = { ...nowData(), running: [], active: [] };
  const quiet = view({ data, summary: summary({ totals: { workItems: { queued: 0 }, runs: { pending: 0 }, spend: {} } }) });
  assert.match(nowMarkup(quiet, { ...options, connect: true }, nowAt), /Nothing in flight[\s\S]*Make a project from your code and your tasks\.[\s\S]*href="#projects\/new" id="now-connect"/);
  assert.doesNotMatch(nowMarkup(quiet, options, nowAt), /now-connect/);
  assert.doesNotMatch(nowMarkup(view({ data: nowData() }), { ...options, connect: true }, nowAt), /now-connect/, 'running work needs no pointer to the set-up');
});

test('a failed active group keeps the running Runs and adds nothing', () => {
  const data = { ...nowData(), active: [{ id: '186', team: 'bronze', state: 'queued', title: 'Queued', createdAt: at, updatedAt: at }], errors: { active: 'Ploeg timed out' } };
  assert.equal(waitingToRun(data), null);
  const html = nowMarkup(view({ data }), options, nowAt);
  assert.match(html, /now-row-r-40/);
  assert.doesNotMatch(html, /now-row-q-186/);
});

test('Recently finished points to the rest of the Runs that finished since the last visit', () => {
  assert.doesNotMatch(nowMarkup(view(), options, nowAt), /now-recent-since/, 'every Run that finished since is already listed');
  const finished = id => ({ ...nowData().recent[0], id: String(id), finishedAt: `2026-09-20T09:${String(20 + id).padStart(2, '0')}:00Z` });
  const eight = { ...nowData(), recent: Array.from({ length: 8 }, (_, index) => finished(index + 1)) };
  const html = nowMarkup(view({ data: eight }), options, nowAt);
  assert.match(html, /<a class="now-more" id="now-recent-since" href="#runs\?state=finished&amp;since=2026-09-20T09%3A10%3A00\.000Z">Show 2 more finished since \d\d:\d\d in Runs/);
  assert.equal(finishedSinceHref('not a moment'), '#runs?state=finished');
  assert.doesNotMatch(nowMarkup(view({ data: eight, since: null }), options, nowAt), /now-recent-since/, 'a first visit has no since to link');
});

test('an In flight row names its models short, with the full gateway names in the title', () => {
  const data = nowData();
  data.running = [{ ...data.running[0], reservedModels: ['fireworks_ai/accounts/fireworks/models/glm-5p3-flash', 'fireworks-glm-5p3-flash', 'anthropic/claude-haiku-5-5'] }];
  const html = nowMarkup(view({ data }), options, nowAt);
  assert.match(html, /<span title="fireworks_ai\/accounts\/fireworks\/models\/glm-5p3-flash, fireworks-glm-5p3-flash, anthropic\/claude-haiku-5-5">glm-5p3-flash, Claude Haiku 5\.5<\/span>/);
  data.running = [{ ...data.running[0], reservedModels: [], harness: 'acp', harnessProfile: 'openhands', configuredModel: 'litellm_proxy/local' }];
  assert.match(nowMarkup(view({ data }), options, nowAt), /<span title="litellm_proxy\/local">OpenHands · local<\/span>/, 'a Run that reported no usage yet names its agent and the model it was set up with');
});

test('a row says which waiting changes touch the same file, why the agents stopped, and the answer when they changed nothing', () => {
  const data = nowData();
  const same = (...ids) => ids.map(id => ({ workItemId: id, title: `Update <express> ${id}`, number: Number(id) }));
  const review = { ...data.waiting[0], change: 'express goes to 4.20.0.', sameFiles: same('7', '8') };
  const parked = (id, closeReason, extra) => ({ ...data.waiting[2], id, question: undefined, closeReason, latestShift: shift(closeReason), ...extra });
  const html = rows => nowMarkup(view({ data: { ...data, waiting: rows, recent: [] } }), options, nowAt);
  const page = html([review]);
  assert.match(page, /“express goes to 4\.20\.0\.”[^]*Changes the same file as <span data-private>“Update &lt;express&gt; 7”<\/span> and 1 other</);
  assert.match(page, /title="Merge one, and the others may conflict with it or no longer be needed\. Same files: “Update &lt;express&gt; 7” \(pull request #7\), “Update &lt;express&gt; 8” \(pull request #8\)\."/);
  const row = page.slice(page.indexOf('now-row-w-105'));
  assert.doesNotMatch(row.slice(0, row.indexOf('</a>')), /<a /, 'the row itself is the link, so nothing inside it is one');
  assert.match(html([{ ...review, sameFiles: same('7') }]), /“Update &lt;express&gt; 7”<\/span><\/span>/);
  assert.doesNotMatch(html([{ ...review, sameFiles: undefined }]), /Changes the same file/);
  const ordered = (...orders) => html([{ ...review, pullRequestUrl: 'https://git.example/acme/shop/-/merge_requests/5', sameFiles: same('7', '8', '9').slice(0, orders.length).map((change, index) => ({ ...change, order: orders[index] })) }]);
  assert.match(ordered('fits', 'after', 'before'), /data-order="after"[^]*Goes in after <span data-private>“Update &lt;express&gt; 8”<\/span></, 'the change that has to go in first is what a person must know');
  assert.match(ordered('fits', 'before', 'before'), /Goes in before <span data-private>“Update &lt;express&gt; 8”<\/span> and 1 other</);
  assert.match(ordered('fits'), /title="Ploeg merged them on trial: both go in in any order\. Same files: “Update &lt;express&gt; 7” \(merge request !7\)\."[^]*Fits with <span data-private>“Update &lt;express&gt; 7”<\/span> in the same file</);
  const colleague = { workItemId: '', title: '', number: 12, url: 'https://git.example/acme/shop/-/merge_requests/12', order: 'after' };
  assert.match(html([{ ...review, sameFiles: [colleague] }]), /Goes in after <span data-private>merge request !12<\/span></);
  assert.match(html([parked('21', 'nothing_changed', { change: 'The shop does not use lodash.' })]), /The agent says: <\/span><span data-private>“The shop does not use lodash\.”/);
  const stopped = html([parked('22', 'run stuck: builder round 2', { stopped: 'The builder opened a pull request in Round 2 without a change in it.' })]);
  assert.match(stopped, /now-why-fix"[^>]*>The builder opened a pull request in Round 2 without a change in it\.</);
  assert.doesNotMatch(stopped, />Read the stuck reason on that Run/);
});
