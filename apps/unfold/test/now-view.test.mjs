import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nowPage } from '../public/screens/now/page.js';
import { byFinish, byWaitingSince, offersRetry, sinceLabel, shownIds, stateTruncated, visibleNow, waitingToRun } from '../public/screens/now/reading.js';
import { openTarget } from '../public/screens/now/words.js';
import { listReason, reasonGlyph } from '../public/core/reasons.js';
import { byId, words } from './markup-support.mjs';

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

const summary = (extra = {}) => ({ data: { demo: false, window: '24h', totals: { workItems: { queued: 2, stale: 1 }, runs: { pending: 1 }, spend: { settledUsd: 4.12, reservedUsd: 0.4 } }, ...extra }, error: null });
const view = (extra = {}) => ({ data: nowData(), error: null, since: '2026-09-20T09:10:00Z', summary: summary(), ...extra });

const draw = (data = {}, more = {}, input = {}) => nowPage(view({ data: { ...nowData(), ...data }, ...input }), { ...options, snoozes: [], canCancel: true, ...more }, nowAt);
const rowOf = (html, id) => byId(html, `now-row-w-${id}-row`);
const opened = (id, data = {}, more = {}) => rowOf(draw(data, { ...more, openRow: `w-${id}` }), id);
const review = (id, extra = {}) => ({ ...nowData().waiting[0], id, state: 'awaiting_review', title: `Change ${id}`, closeReason: null, latestShift: null, pullRequestUrl: `https://forge.test/acme/shop/pulls/${id}`, ...extra });

test('a version that waits for a choice leads to the comparison, and one whose CI did not pass to its checks', () => {
  const html = draw({ waiting: [review('784', { awaitsChoice: true }), review('785', { awaitsChoice: true, ci: { state: 'failure', checks: [{ context: 'lint', state: 'failure' }] } }), review('786', { awaitsChoice: false })] });
  assert.match(byId(html, 'now-choose-784'), /href="#work\/784"/);
  assert.match(byId(html, 'now-pr-785'), /href="https:\/\/forge\.test\/acme\/shop\/pulls\/785"/, 'failing checks come first');
  assert.match(byId(html, 'now-pr-786'), /href="https:\/\/forge\.test\/acme\/shop\/pulls\/786"/, 'a chosen version leads to its pull request');
  assert.doesNotMatch(html, /now-choose-78[56]/);
  assert.match(opened('784', { waiting: [review('784', { awaitsChoice: true })] }), /id="now-pr-784"[^>]*href="https:\/\/forge\.test\/acme\/shop\/pulls\/784"|href="https:\/\/forge\.test\/acme\/shop\/pulls\/784"[^>]*id="now-pr-784"/, 'the draft itself stays one press away');
});

test('a pull request whose CI did not pass needs a decision, and running CI stays a review', () => {
  const ci = state => ({ state, checks: [{ context: 'e2e / flux-local', state }, { context: 'lint', state: 'success' }] });
  const html = draw({ waiting: [review('784', { ci: ci('failure') }), review('785', { ci: ci('pending') }), review('786', { ci: ci('success') }), review('787')] });
  assert.match(words(rowOf(html, '784')), /CI did not pass\. Open the pull request’s checks\./);
  assert.match(rowOf(html, '784'), /data-tone="(danger|attention)"/);
  assert.match(words(rowOf(html, '785')), /The checks still run\./);
  for (const id of ['785', '786', '787']) assert.match(rowOf(html, id), /data-insight="now\.row\.review"/, `${id} stays a review`);
  for (const id of ['786', '787']) assert.match(rowOf(html, id), /data-tone="review"/);
  assert(html.indexOf('now-row-w-787') < html.indexOf('now-row-w-784'), 'what can be reviewed comes first');
});

test('a review keeps the agent verdict after its Run left the recent Runs, and never calls it a human review', () => {
  const pull = agentVerdict => ({ url: '', number: null, ...(agentVerdict ? { agentVerdict } : {}) });
  const said = extra => words(rowOf(draw({ waiting: [review('788', extra)], recent: [] }), '788'));
  assert.match(said({ pullRequest: pull('approve') }), /An agent reviewer approved it\./);
  assert.doesNotMatch(said({ pullRequest: pull() }), /approved/);
  assert.match(said({ harness: 'claude-code' }), /Claude Code/, 'versions of one task are told apart by their agent');
  assert.match(words(rowOf(draw(), '105')), /An agent reviewer approved it\./, 'the verdict of its latest Run');
});

test('a waiting row says why it waits and what to do, and opens to the whole reason', () => {
  const html = draw();
  assert.match(words(rowOf(html, '108')), /Every Round ran, no result\. Open the Work Item/, 'plan_exhausted in needs_human says what happened, without hedging');
  assert.match(words(rowOf(html, '112')), /Cluster kept stopping the writer\. Look at the cluster \(evictions, node pressure, image pulls\), not the ticket\./);
  assert.match(words(rowOf(html, '101')), /Stopped; open for details\. Read its history to see what happened\./, 'a row without the reason fields still says something');
  assert.match(words(opened('112')), /the cluster stopped the writer 10 times before it could finish, so the work was never really tried\./);
  assert.match(words(opened('107')), /Clarifies “Define the research brief”\./, 'a proposal says where it came from');
  assert.match(words(opened('107')), /No routing rule matched a repository/);
  assert.match(words(opened('105')), /acme\/shop, on main/);
  assert.doesNotMatch(words(opened('105')), /No routing rule/);
});

test('each reason has its own glyph so rows do not repeat one icon', () => {
  assert.equal(reasonGlyph(listReason(nowData().waiting[3])), 'zap');
  assert.equal(reasonGlyph({ code: 'budget_exhausted' }), 'coins');
  assert.equal(reasonGlyph({ code: 'run_stuck' }), 'pause-circle');
  assert.equal(reasonGlyph({ code: 'unknown' }), 'help-circle');
  assert.equal(reasonGlyph({ code: 'stale_attempts', glyph: 'clock' }), 'clock');
});

test('the button of a row is named fully and goes where the decision is made', () => {
  const html = draw();
  assert.match(rowOf(html, '105'), /href="https:\/\/forge\.test\/acme\/shop\/pulls\/9"[^>]*aria-label="Open the pull request for “Round half-cent totals” \(opens in a new tab\)"/);
  assert.match(rowOf(html, '105'), /data-open-url="https:\/\/forge\.test\/acme\/shop\/pulls\/9"/, 'o opens the pull request of a review');
  assert.match(rowOf(html, '112'), /id="now-status-112"[^>]*>[\s\S]*?Check Status/, 'an infrastructure stop leads with Check Status');
  assert.match(rowOf(html, '107'), /href="#proposed\?id=107"[^>]*aria-label="Approve or reject “Clarify the research markets” on Proposed"/);
  assert.match(opened('108'), /href="https:\/\/tracker\.test\/tasks\/108"[^>]*>[\s\S]*?Open in Vikunja/);
  assert.match(opened('112'), /href="https:\/\/grafana\.example\.test\/d\/glide-loop\?var-team=delivery"[^>]*>[\s\S]*?Grafana/, 'infrastructure trouble links the Team dashboard');
  assert.doesNotMatch(opened('108'), /grafana/);
  assert.doesNotMatch(opened('112', {}, { grafanaUrl: '' }), /grafana/i, 'no link is invented without observability');
});

test('rows and their buttons carry data-insight names, so confusion signals say where they happened', () => {
  const html = draw();
  const named = new Set([...html.matchAll(/data-insight="(now\.row\.[a-z-]+)"/g)].map(match => match[1]));
  for (const name of ['now.row.review', 'now.row.needs-you', 'now.row.proposed', 'now.row.primary']) assert(named.has(name), name);
  assert.match(opened('105'), /data-insight="now\.row\.link"/);
});

test('the newest thing comes first within its kind, proposals by creation, and urgent work before all of it', () => {
  const rows = [
    { id: 'a', state: 'needs_human', updatedAt: '2026-09-20T08:00:00Z' },
    { id: 'b', state: 'needs_human', updatedAt: null },
    { id: 'c', state: 'needs_human', updatedAt: '2026-09-29T08:00:00Z' },
    { id: 'd', state: 'proposed', createdAt: '2026-09-25T08:00:00Z', updatedAt: '2026-09-01T08:00:00Z' },
  ];
  assert.deepEqual(byWaitingSince(rows).map(entry => entry.id), ['c', 'd', 'a', 'b']);
  const marked = [
    { id: 'new', provider: 'clickup', priority: 3, state: 'awaiting_review', createdAt: '2026-09-01T08:00:00Z', updatedAt: '2026-09-20T08:00:00Z' },
    { id: 'urgent', provider: 'clickup', priority: 4, state: 'awaiting_review', createdAt: '2026-09-01T08:00:00Z', updatedAt: '2026-09-10T08:00:00Z' },
  ].map(entry => ({ ...entry, title: `Item ${entry.id}` }));
  assert.deepEqual(byWaitingSince(marked).map(entry => entry.id), ['urgent', 'new']);
  const html = draw({ waiting: marked });
  assert(html.indexOf('now-row-w-urgent') < html.indexOf('now-row-w-new'), 'a newer Work Item does not push it down');
  assert.match(words(rowOf(html, 'urgent')), /Urgent/);
  assert.doesNotMatch(words(rowOf(html, 'new')), /Urgent/, 'high is not urgent');
  assert.deepEqual(byFinish([{ id: 'a', finishedAt: '2026-09-20T08:00:00Z' }, { id: 'b', finishedAt: null }, { id: 'c', finishedAt: '2026-09-20T09:00:00Z' }]).map(run => run.id), ['c', 'a', 'b']);
});

test('a list Ploeg could not give shows its error with a retry and never reads as empty', () => {
  const html = draw({ waiting: [], errors: { waiting: 'Ploeg could not provide its operator data.' } });
  assert.match(html, /Could not load what waits on you[\s\S]*Ploeg could not provide its operator data\./);
  assert.match(html, /id="now-retry-waiting"[^>]*data-action="now-retry"/, 'the retry button keeps a stable id so focus survives');
  assert.doesNotMatch(html, /Nothing waits/);
  assert.match(html, /Regression investigation/, 'the healthy lists still show');
  assert.match(draw({ errors: { running: 'x' } }), /Could not load what is running[\s\S]*id="now-retry-running"/);
});

test('while one of several Ploegs is away the page says whose work is missing', () => {
  assert.doesNotMatch(draw({ away: [] }), /now-away/);
  assert.match(words(draw({ away: ['Client'] })), /The work of Client is missing here Unfold cannot read it now, and shows it again as soon as it can\./);
  assert.match(words(draw({ away: ['Client', 'Lab'] })), /The work of Client and Lab is missing here/);
});

test('the page-level failure names the cause and offers the ways forward', () => {
  const page = error => nowPage({ data: null, error }, options, nowAt);
  const failure = page({ message: 'Ploeg could not be reached.' });
  assert.match(failure, /Could not reach Ploeg[\s\S]*Ploeg could not be reached\./);
  assert.match(failure, /id="now-retry-page"[^>]*data-action="now-retry"/);
  assert.match(failure, /href="#settings\/environment"/);
  const refused = page({ message: 'x', code: 'ploeg_credential_refused' });
  assert.match(refused, /Ploeg refuses Unfold/);
  assert.doesNotMatch(refused, /Could not reach Ploeg/);
  assert.match(page({ message: 'x', code: 'ploeg_unconfigured' }), /Ploeg is not connected[\s\S]*href="#settings\/ploegs"/);
  assert.match(page({ message: 'x', code: 'ploeg_scope' }), /Your account has no Ploeg Teams/);
  assert.match(page(null), /Loading…/);
  const stale = draw({}, {}, { error: { message: 'Ploeg did not answer.' } });
  assert.match(words(stale), /Could not refresh Ploeg did not answer\. Showing what Ploeg reported 1 min ago\s?\./);
  assert.match(stale, /id="now-retry-banner"[\s\S]*Round half-cent totals/, 'the last data stays visible');
});

test('Refresh stays away while a Try again button is on screen', () => {
  assert.equal(offersRetry(view()), false);
  assert.equal(offersRetry({ data: null, error: { message: 'x' } }), true);
  assert.equal(offersRetry({ data: null, error: { message: 'x', code: 'ploeg_unconfigured' } }), false);
  assert.equal(offersRetry(view({ error: { message: 'x' } })), true);
  assert.equal(offersRetry(view({ data: { ...nowData(), errors: { running: 'x' } } })), true);
});

test('malformed lists and unexpected states never break the page or vanish', () => {
  const stale = { id: '113', team: 'delivery', state: 'stale', title: 'Migrate the order export', url: '', createdAt: at, updatedAt: at, infraFailures: 10, spentUsd: null, pullRequestUrl: '' };
  const html = draw({ running: undefined, recent: null, waiting: [...nowData().waiting, stale] });
  assert.match(words(rowOf(html, '113')), /Migrate the order export Infrastructure kept failing/);
  assert.match(words(html), /6 things wait for you/);
  assert.doesNotMatch(html, /id="now-stale"/, 'the way to work that gave up does not repeat an item already listed');
  assert.match(draw(), /href="#work\?lane=stale"[^>]*id="now-stale"/, 'work Now cannot list is one link away');
});

test('every string from Ploeg is escaped and unsafe links are dropped', () => {
  const waiting = nowData().waiting;
  waiting[0].title = '<img src=x onerror=alert(1)>';
  waiting[0].pullRequestUrl = 'javascript:alert(1)';
  waiting[1].url = 'https://user:secret@tracker.test/1';
  waiting[4].sourceTitle = '<b>source</b>';
  const recent = [{ ...nowData().recent[1], workItemTitle: '<script>alert(1)</script>' }];
  for (const openRow of ['w-105', 'w-101', 'w-107']) {
    const html = draw({ waiting, recent }, { openRow });
    assert.doesNotMatch(html, /<img src=x|<script>|<b>source|javascript:|secret@/);
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  }
  assert.deepEqual(openTarget(waiting[0]), { href: 'https://tracker.test/tasks/105', label: 'task' }, 'an unsafe pull request link falls back to the tracker');
  assert.equal(openTarget({ ...waiting[0], url: 'javascript:alert(1)' }), null);
  assert.deepEqual(openTarget(nowData().waiting[0]), { href: 'https://forge.test/acme/shop/pulls/9', label: 'pull request' });
  assert.deepEqual(openTarget(nowData().waiting[2]), { href: 'https://tracker.test/tasks/108', label: 'task' });
});

test('a waiting state the server read only up to its cap says that more wait', () => {
  const waiting = Array.from({ length: 10 }, (_, index) => review(String(500 + index)));
  assert.match(words(draw({ waiting, truncatedStates: ['awaiting_review'] })), /10\+ things wait for you|More than 10 things wait for you/);
  assert.equal(stateTruncated({ truncatedStates: ['awaiting_review'] }, 'needs_human'), false, 'only the named state is truncated');
  assert.match(words(draw({ waiting })), /^10 things wait for you/);
});

test('a moment is named today, yesterday or by date', () => {
  const now = new Date(2026, 8, 30, 9, 30).getTime();
  assert.equal(sinceLabel(new Date(2026, 8, 30, 8, 5).toISOString(), now), 'Since 08:05');
  assert.equal(sinceLabel(new Date(2026, 8, 29, 22, 10).toISOString(), now), 'Since yesterday 22:10');
  assert.equal(sinceLabel(new Date(2026, 8, 27, 22, 10).toISOString(), now), 'Since 27-09-2026 22:10');
  assert.equal(sinceLabel(null, now), '');
});

test('a live refresh holds new rows behind a button instead of moving the list', () => {
  const data = nowData();
  const shown = shownIds(data);
  const next = nowData();
  next.waiting.push({ id: '120', team: 'delivery', state: 'needs_human', title: 'A brand new blocker', url: '', createdAt: at, updatedAt: at, spentUsd: null, pullRequestUrl: '' });
  next.waiting = next.waiting.filter(entry => entry.id !== '101');
  const { data: visible, held } = visibleNow(next, shown);
  assert.equal(held.waiting, 1);
  assert.deepEqual(visible.waiting.map(entry => entry.id), ['105', '108', '112', '107'], 'rows that left disappear and new ones wait');
  const html = draw(next, {}, { shown });
  assert.match(html, /data-action="now-show-new"[^>]*>[\s\S]*?Show 1 new Work Item/);
  assert.doesNotMatch(html, /A brand new blocker/);
  assert.match(words(html), /^5 things wait for you/, 'the sentence counts what really waits');
  assert.match(draw(next, {}, { shown: shownIds(next) }), /A brand new blocker/);
  assert.equal(visibleNow(next, { waiting: new Set(), recent: shown.recent }).held.waiting, 0, 'an empty list takes new rows directly');
  assert.deepEqual(visibleNow(next, null).held, { waiting: 0, recent: 0 });
});

test('a pull request that becomes ready shows at once, also while stopped work waits', () => {
  const stopped = nowData().waiting.filter(entry => entry.state === 'needs_human');
  const shown = shownIds({ ...nowData(), waiting: stopped });
  const next = [review('130', { title: 'Ready for your eyes' }), ...stopped];
  const html = draw({ waiting: next }, {}, { shown });
  assert.match(html, /Ready for your eyes/);
  assert.doesNotMatch(html, /now-show-new/);
  assert.match(draw({ waiting: [...next, { ...stopped[0], id: '131', title: 'A second blocker' }] }, {}, { shown }), /Show 1 new Work Item/, 'a new blocker is announced');
});

const unsettledRow = (runId, workItemId, heldUsd, since) => ({ runId, workItemId, team: 'delivery', accountState: 'unknown', heldUsd, since });
const unsettled = rows => ({ count: rows.length, heldUsd: rows.reduce((sum, row) => sum + row.heldUsd, 0), accounts: rows });
const holding = (rows, extra = {}) => words(draw({}, {}, { summary: summary({ unsettled: unsettled(rows), unsettledError: null, ...extra }) }));

test('Now warns when Runs hold budget Ploeg cannot release, and offers no action that changes spend', () => {
  const rows = [unsettledRow('41', '101', 1.5, '2026-09-20T06:00:00Z'), unsettledRow('43', '105', 1.5, '2026-09-20T07:00:00Z'), unsettledRow('44', '108', 1.5, '2026-09-20T08:00:00Z')];
  const html = byId(draw({}, {}, { summary: summary({ unsettled: unsettled(rows), unsettledError: null }) }), 'now-unsettled');
  assert.match(words(html), /3 Runs hold budget Ploeg cannot release/);
  assert.deepEqual([...html.matchAll(/href="#work\/(\d+)"/g)].map(match => match[1]), ['101', '105', '108']);
  assert.match(words(html), /apps\/ploeg\/docs\/ops\/managed-workers\.md\s?, “Reconcile uncertainty”/);
  assert.doesNotMatch(html, /<button|data-action=|<form/, 'Unfold only makes the hold visible: no settle, release or retry action');
  assert.match(holding(rows.slice(0, 1)), /1 Run holds budget Ploeg cannot release/);
});

test('Now says a blocked but unsettled hold waits for settlement, not that its key could not be blocked', () => {
  const blocked = { ...unsettledRow('264', '184', 0.25, '2026-10-10T20:01:39Z'), accountState: 'blocked' };
  const said = holding([blocked]);
  assert.match(said, /keys are blocked, but Ploeg has not settled their spend an hour after they finished/);
  assert.match(said, /investigate-a-runs-spend\.md\s?, “Decide whether to wait or act”/);
  assert.doesNotMatch(said, /could not be blocked/);
  assert.match(holding([blocked, unsettledRow('41', '101', 1, '2026-10-10T06:00:00Z')]), /could not be blocked at the gateway/);
});

test('Now says nothing about held budget with none, without the list, or in the demo', () => {
  const held = [unsettledRow('41', '101', 1, at)];
  for (const said of [holding([]), holding([], { unsettled: null, unsettledError: { code: 'ploeg_unavailable', message: 'no' } }), holding(held, { demo: true }), words(draw())]) assert.doesNotMatch(said, /cannot release/);
});

function refusal(code, extra = {}) {
  return { provider: 'vikunja', externalId: '1612', externalScope: '10', team: 'delivery', title: 'ploeg: cap reviewer retries per Round', labels: [], code, reason: `Ploeg reason for ${code}`, allowedLabels: ['repo/infra', 'repo/unfold'], refusedAt: '2026-09-20T09:20:00Z', board: 'Unfold', url: 'https://vikunja.example.test/tasks/1612', link: 'task', ...extra };
}

function refusalRow(refused, data = {}, more = {}) {
  const html = draw({ waiting: [], ...data, refused }, more);
  const { provider, externalId } = refused[0];
  const row = byId(html, `now-refused-${provider}-${externalId}-row`) || byId(html, [...html.matchAll(/ id="([^"]*1612[^"]*-row)"/g)][0]?.[1] ?? 'none');
  return { html, row, text: words(/<p class="row-text">(.*?)<\/p>/s.exec(row)?.[1] ?? '') };
}

test('a task Ploeg could not start waits for a person, says why in plain words and opens in its tracker', () => {
  const { html, row, text } = refusalRow([refusal('label_missing')], { waiting: nowData().waiting });
  assert.match(words(html), /^6 things wait for you/);
  assert.match(words(row), /ploeg: cap reviewer retries per Round/);
  assert.equal(text, 'The Unfold board needs a repo/ label on this task. Allowed: repo/infra, repo/unfold.');
  assert.match(row, /href="https:\/\/vikunja\.example\.test\/tasks\/1612"[^>]*>[\s\S]*?Open in Vikunja/);
  assert.doesNotMatch(words(row), /Work Item/, 'a refused task is not called a Work Item');
});

test('each refusal code has its own sentence and an unclassified one shows Ploeg’s reason', () => {
  const codes = ['label_missing', 'label_not_allowed', 'label_unregistered', 'multiple_labels', 'labels_unread', 'no_board_rule', 'target_not_ready', 'team_unknown', 'team_missing', 'team_cannot_write', 'budget_exhausted', 'harness_refuses_repository', 'binding_paused'];
  const sentences = codes.map(code => refusalRow([refusal(code, { labels: ['repo/infrastructure'] })]).text);
  assert(sentences.every(Boolean));
  assert.equal(new Set(sentences).size, codes.length, 'no two codes share a sentence');
  assert.equal(sentences[1], 'repo/infrastructure is not allowed on the Unfold board. Use one of repo/infra, repo/unfold.');
  assert.match(refusalRow([refusal('unclassified', { reason: 'label "repo/x" names no registered target', allowedLabels: [] })]).text, /label "repo\/x" names no registered target/);
});

test('an intake gate refusal (Ploeg ADR-0187) leads with Ploeg’s reason and ends with the fix a person can do', () => {
  const sentence = (code, extra) => refusalRow([refusal(code, extra)]).text;
  assert.equal(sentence('team_unknown', { reason: 'The Team field reads "gold"; the Teams are bronze, silver.' }), 'The Team field reads "gold"; the Teams are bronze, silver. Pick one of the known Teams in the field, then take the task off the Team and assign it again.');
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
  const { html, row, text } = refusalRow([refusal('label_missing', { url: 'https://vikunja.example.test', link: 'tracker', board: '' })]);
  assert.match(words(html), /^1 thing waits for you/);
  assert.match(text, /^This board needs a repo\/ label on this task\./);
  assert.match(row, /href="https:\/\/vikunja\.example\.test\/?"[^>]*>[\s\S]*?Open Vikunja/);
  assert.doesNotMatch(refusalRow([refusal('label_missing', { url: '', link: 'none' })]).row, /Open (in )?Vikunja/);
});

test('refusals Ploeg could not give show a notice with Try again and leave the rest in place', () => {
  const data = { refused: [], errors: { refused: 'Ploeg could not provide its operator data.' } };
  const html = draw(data);
  assert.match(html, /Could not load tasks Ploeg could not start[\s\S]*id="now-retry-refused"[^>]*data-action="now-retry"/);
  for (const text of ['Review the rounding criteria', 'Regression investigation', 'Finished lately']) assert.match(html, new RegExp(text));
  assert.equal(offersRetry(view({ data: { ...nowData(), ...data } })), true);
  assert.doesNotMatch(draw(), /Could not load tasks/, 'an older Ploeg without the list shows no notice');
});

test('a refused task’s text and link are escaped', () => {
  const { html } = refusalRow([refusal('unclassified', { title: '<img src=x onerror=alert(1)>', reason: '<script>x</script>', url: 'javascript:alert(1)' })]);
  assert.doesNotMatch(html, /<img src=x|<script>x|javascript:/);
});

test('At work lists what runs, then what waits to run, so handed-over work never drops out of sight', () => {
  const active = [
    { id: '102', team: 'delivery', state: 'leased', title: 'Regression investigation', createdAt: at, updatedAt: at, provider: 'vikunja', externalId: 'VIK-102', target },
    { id: '120', team: 'delivery', state: 'leased', title: 'Between two Rounds', createdAt: at, updatedAt: at, provider: 'vikunja', externalId: 'VIK-120', target },
    { id: '186', team: 'bronze', state: 'queued', title: 'Plan the TypeScript 7 route', createdAt: '2026-09-20T09:40:00Z', updatedAt: '2026-09-20T09:55:00Z', provider: 'vikunja', externalId: '1092', target },
    { id: '186', team: 'bronze', state: 'queued', title: 'Plan the TypeScript 7 route', createdAt: at, updatedAt: at, provider: 'vikunja', externalId: '1092', target },
  ];
  const data = { ...nowData(), active };
  assert.deepEqual(waitingToRun(data).map(entry => entry.id), ['120', '186'], 'a Work Item with a running Run is listed once, as that Run');
  const work = words(byId(draw({ active }), 'now-work'));
  assert.match(work, /^At work Regression investigation The implementer works on it\..*Between two Rounds.*Plan the TypeScript 7 route Waiting for a worker\./);
  assert.equal(waitingToRun({ ...data, errors: { active: 'Ploeg timed out' } }), null);
  const unread = byId(draw({ active, errors: { active: 'Ploeg timed out' } }), 'now-work');
  assert.match(unread, /Regression investigation/);
  assert.doesNotMatch(unread, /TypeScript 7/);
});

test('a row says which waiting changes touch the same file, why the agents stopped, and the answer when they changed nothing', () => {
  const same = (...ids) => ids.map(id => ({ workItemId: id, title: `Update <express> ${id}`, number: Number(id) }));
  const change = { ...nowData().waiting[0], change: 'express goes to 4.20.0.', sameFiles: same('7', '8') };
  const said = (waiting, id) => words(opened(id, { waiting: [waiting], recent: [] }));
  assert.match(said(change, '105'), /express goes to 4\.20\.0\..*Changes the same file as “Update <express> 7” \(pull request #7\) and “Update <express> 8” \(pull request #8\)\. Merge one, and the others may conflict with it or no longer be needed\./);
  assert.doesNotMatch(opened('105', { waiting: [change] }), /<express>/);
  assert.doesNotMatch(said({ ...change, sameFiles: undefined }, '105'), /Changes the same file/);
  const ordered = (...orders) => said({ ...change, pullRequestUrl: 'https://git.example/acme/shop/-/merge_requests/5', sameFiles: same('7', '8', '9').slice(0, orders.length).map((entry, index) => ({ ...entry, order: orders[index] })) }, '105');
  assert.match(ordered('fits', 'after', 'before'), /Goes in after “Update <express> 8”/, 'the change that has to go in first is what a person must know');
  assert.match(ordered('fits', 'before', 'before'), /Goes in before “Update <express> 8” \(merge request !8\) and “Update <express> 9”/);
  assert.match(ordered('fits'), /Fits with “Update <express> 7” \(merge request !7\) in the same file\./);
  assert.match(said({ ...change, sameFiles: [{ workItemId: '', title: '', number: 12, url: 'https://git.example/acme/shop/-/merge_requests/12', order: 'after' }] }, '105'), /Goes in after merge request !12/);
  const parked = (id, closeReason, extra) => ({ ...nowData().waiting[2], id, question: undefined, closeReason, latestShift: shift(closeReason), ...extra });
  const answered = parked('21', 'nothing_changed', { change: 'The shop does not use lodash.' });
  assert.match(said(answered, '21'), /“The shop does not use lodash\.”/);
  assert.match(opened('21', { waiting: [answered], recent: [] }), /href="#work\/21"[^>]*id="now-read-21"|id="now-read-21"[^>]*href="#work\/21"/, 'the button leads to the answer, not to another attempt');
  const stopped = said(parked('22', 'run stuck: builder round 2', { stopped: 'The builder opened a pull request in Round 2 without a change in it.' }), '22');
  assert.match(stopped, /The builder opened a pull request in Round 2 without a change in it\./);
  assert.doesNotMatch(stopped, /Read the stuck reason on that Run/);
});
