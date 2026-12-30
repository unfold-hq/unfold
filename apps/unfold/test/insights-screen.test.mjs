import './trackers-support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canDecide, costFileGaps, costMonths, insightsWindow, mergeRate } from '../public/core/insights.js';
import { state } from '../public/core/state.js';
import { insightsPage, windowSwitch } from '../public/screens/insights/page.js';
import { sameFiles, wentWrong } from '../public/screens/insights/went-wrong.js';
import { summaryTotals } from '../src/ploeg.ts';
import { now, summary } from './feeds-support.mjs';
import { wordsOn } from './words-support.mjs';

const draw = (view, options) => insightsPage({ window: '7d', data: summary('7d'), error: null, open: new Set(), ...view }, { now, ...options });
const partOf = (html, id) => html.split(/(?=<(?:section|details class="section)[^>]*\bid="insights-)/).find(part => part.startsWith('<') && part.slice(0, part.indexOf('>')).includes(`id="insights-${id}"`)) ?? '';
const wordsIn = (html, id) => wordsOn(partOf(html, id));
const clean = (merged, closed, unchanged) => ({ merged, closed, clean: unchanged, rate: merged + closed ? unchanged / (merged + closed) : null });
const economics = (extra = {}) => ({
  demo: false, window: '7d', merged: 24, settledUsd: 30, costPerMergedUsd: 1.25, minimumSample: 20, unsettled: { runs: 0, usd: 0 }, unknown: { runs: 0 }, openSpend: [], openSpendTruncated: false,
  cleanMerge: clean(24, 1, 15), teams: [{ team: 'bronze', merged: 24, costPerMergedUsd: 1.25, cleanMerge: clean(24, 1, 15) }], scanned: 30, truncated: false, ...extra,
});
const team = (name, done, withdrawn) => ({ ...summary('7d').teams[0], team: name, workItems: { ...summary('7d').teams[0].workItems, done, withdrawn } });
const ofTeams = (teams, more = {}) => ({ data: { ...summary('7d'), teams, totals: summaryTotals(teams) }, ...more });

test('Insights opens on 7 days, where a quiet day still shows what landed', () => {
  assert.equal(insightsWindow, '7d');
  assert.equal(state.ploegSummary.window, insightsWindow);
  assert.match(windowSwitch('30d'), /aria-pressed="true" data-action="ploeg-window" data-id="30d"/);
});

test('the demo counts the Runs of the window and spends nothing', () => {
  assert.deepEqual(summary('24h').totals.runs, { pending: 1, running: 1, finished: 24, failed: 13, stuck: 1 });
  assert.deepEqual(summary('7d').totals.runs, { pending: 1, running: 1, finished: 33, failed: 16, stuck: 2 });
  assert.deepEqual(summary('30d').totals.spend, { settledUsd: 0, reservedUsd: 0 });
  assert.equal(summary('24h').totals.workItems.proposed, 2);
});

test('Insights leads with one sentence, then what lands, the Runs, the deliveries and where the work stands', () => {
  const html = draw(ofTeams([team('bronze', 18, 23), team('silver', 0, 0)], { economics: economics() }));
  assert.match(html, /24 pieces of work were merged in the last 7 days, for US\$\s30,00/);
  assert.deepEqual([...html.matchAll(/<(?:section|details class="section)[^>]*\bid="insights-([a-z]+)"/g)].map(match => match[1]), ['short', 'outcomes', 'runs', 'work', 'deliveries', 'teams']);
  assert.match(html, /href="#settings\/notifications"/);
  for (const href of ['#runs?state=finished', '#runs?state=finished&amp;outcome=failed', '#work?lane=awaiting_review', '#work?lane=needs_human', '#work?lane=leased', '#work?lane=queued', '#proposed']) assert(html.includes(`href="${href}"`), href);
  assert.match(wordsIn(html, 'runs'), /Runs finished 58 Failed and stuck Runs included\. Failed 30 52% of finished Runs\./);
});

test('what lands is said with its sample, and a sample that is too small is not divided', () => {
  const outcomes = more => wordsIn(draw(ofTeams([team('bronze', 18, 23)], more)), 'outcomes');
  const full = outcomes({ economics: economics() });
  assert.match(full, /Merge rate 96% 24 of 25 pull requests merged\./, 'the 23 tickets withdrawn before an agent made anything do not count');
  assert.match(full, /Cost per merged Work Item US\$ 1,25 24 merged\. US\$ 30,00 settled\./);
  assert.match(full, /Merged as the agent left it 60% 15 of 25 merged without a change by a person\./);
  assert.doesNotMatch(full, /left out of the cost/);
  const small = outcomes({ economics: economics({
    merged: 3, settledUsd: 3.1, costPerMergedUsd: null, unsettled: { runs: 1, usd: 0.2 }, unknown: { runs: 1 }, cleanMerge: clean(3, 0, 2), truncated: true, scanned: 500,
    openSpend: [{ workItemId: '7', runId: '70', status: 'unsettled', usd: 0.2 }, { workItemId: '8', runId: '80', status: 'unknown', usd: null }],
  }) });
  assert.match(small, /Cost per merged Work Item 3 merged Too few to divide by: needs 20\. US\$ 3,10 settled\. 2 Runs not settled, not added\. Only the newest 500 Work Items\./);
  assert.match(small, /67% 2 of 3 merged without a change by a person\. Too few to say much\./);
  assert.match(small, /2 Runs of merged work left out of the cost Work Item 7, Run 70: not settled, US\$ 0,20 so far Work Item 8, Run 80: cost not reported/);
  const none = outcomes({ economics: economics({ merged: 0, settledUsd: 0, costPerMergedUsd: null, cleanMerge: clean(0, 0, 0), teams: [] }) });
  assert.match(none, /Merge rate – No pull request merged or closed in the last 7 days\. Cost per merged Work Item – No Work Item merged in the last 7 days\. Merged as the agent left it – No pull request merged or closed in the last 7 days\./);
  assert.match(outcomes({}), /Merge rate – Loading…/);
  assert.match(outcomes({ economicsError: { code: 'ploeg_unsupported' } }), /– Not reported by this Ploeg/);
  assert.match(outcomes({ economicsError: { code: 'ploeg_unavailable' } }), /– Could not be loaded/);
  assert.equal(mergeRate({ merged: 0, closed: 0 }), null);
});

test('the figures for each Team fold away, and a Team with nothing merged has a dash instead of an amount', () => {
  const html = draw(ofTeams([team('bronze', 18, 23), team('silver', 0, 0)], { economics: economics(), open: new Set(['insights-teams']) })), teams = partOf(html, 'teams');
  assert.match(teams, /Merge rate[\s\S]*Cost per merged/);
  const rowOf = name => wordsOn(teams.match(new RegExp(`<tr[^>]*><th scope="row"[^>]*>${name}</th>[\\s\\S]*?</tr>`))[0]);
  assert.match(rowOf('bronze'), /96% US\$ 0,00 US\$ 0,00 US\$ 1,25/);
  assert.match(rowOf('silver'), /– US\$ 0,00 US\$ 0,00 –/);
});

test('the demo invents no spend and no sample', () => {
  const html = draw({ data: summary('7d', true), economics: { demo: true, window: '7d' }, deliveries: { demo: true }, open: new Set(['insights-teams']) }, { mayExport: true }), words = wordsOn(html);
  assert.doesNotMatch(words, /US\$|Too few|left out of the cost/);
  assert.match(words, /Merge rate 95% 21 of 22 pull requests merged\./);
  assert.match(words, /Spent Nothing The demo calls no model\./);
  assert.match(words, /The demo calls no model, so there is no model cost or Acceptance to show\./);
  assert.match(words, /The demo has no cost to export\./);
});

test('spend that Ploeg does not report is said, a page that loads has no figures, and no Team is a page of its own', () => {
  const data = { ...summary('24h'), totals: { ...summary('24h').totals, spend: { settledUsd: null, reservedUsd: null } } };
  assert.match(wordsIn(draw({ data }), 'runs'), /Spent Not reported What running Runs hold is not reported\./);
  assert.match(draw({ data: null }), /aria-busy="true"/);
  const nobody = draw({ data: { ...summary('7d'), teams: [], totals: summaryTotals([]) } });
  assert.match(nobody, /No Teams are visible to your account/);
  assert.doesNotMatch(nobody, /id="insights-runs"/);
});

test('where the work stands never contradicts itself: Runs on stopped work and a window with nothing finished', () => {
  const data = summary('24h'), totals = { ...data.totals, runs: { ...data.totals.runs, finished: 0, failed: 0, stuck: 0, running: 1, pending: 0 }, workItems: { ...data.totals.workItems, leased: 0 } };
  const words = more => wordsOn(draw({ window: '24h', data: { ...data, totals: { ...totals, workItems: { ...totals.workItems, ...more } } } }));
  assert.match(words({}), /Running 0 1 Run still marked running on stopped work/);
  assert.match(words({}), /Failed 0 No Run finished in the last 24 hours\./);
  assert.match(words({ leased: 1 }), /Running 1 1 Run working/);
});

test('budget that Ploeg cannot release is counted, or it says why it cannot be', () => {
  const words = (extra, demo = false) => wordsIn(draw({ data: { ...summary('7d', demo), ...extra } }), 'work');
  assert.match(words({ unsettled: { count: 2, heldUsd: 4.5, accounts: [] } }), /Budget that Ploeg cannot release 2 US\$ 4,50 held by finished Runs$/);
  assert.match(words({ unsettled: { count: 0, heldUsd: 0, accounts: [] } }), /Budget that Ploeg cannot release 0$/);
  assert.match(words({ unsettled: null, unsettledError: { code: 'ploeg_unavailable' } }), /Could not be loaded$/);
  assert.match(words({ unsettled: null, unsettledError: { code: 'ploeg_unsupported' } }), /Not reported by this Ploeg$/);
});

test('a gap in the setup reads as guidance and a real failure offers Try again, also beside older data', () => {
  const failed = error => draw({ data: null, error });
  const old = failed({ code: 'ploeg_unsupported', message: '' });
  assert.match(old, /This Ploeg version has no activity data yet[\s\S]*href="#work"/);
  assert.doesNotMatch(old, /role="alert"|data-action="ploeg-reload"/);
  assert.match(failed({ code: 'ploeg_unconfigured' }), /Ploeg is not connected[\s\S]*href="#settings\/environment"/);
  assert.match(failed({ code: 'ploeg_scope' }), /Your account has no Ploeg Teams/);
  const down = failed({ code: 'ploeg_unavailable', message: 'Ploeg could not be reached <now>.' });
  assert.match(down, /role="alert"[\s\S]*Could not load Insights[\s\S]*Ploeg could not be reached &lt;now&gt;\.[\s\S]*data-action="ploeg-reload"/);
  const stale = draw({ error: { code: 'ploeg_unavailable', message: 'Timed out.' }, loadedAt: Date.parse('2026-09-10T08:48:00Z') });
  assert.match(wordsOn(stale), /^Could not refresh Showing data from \d\d:48\. Timed out\. Try again/);
  assert.match(stale, /role="status"[\s\S]*id="insights-runs"/);
  assert.match(wordsOn(draw({ error: { message: 'Timed out.' } })), /^Could not refresh Showing the last data Unfold read\. Timed out\./);
});

test('Insights says how often pull requests got in each other’s way, once Ploeg counts it', () => {
  const none = { tried: 0, fits: 0, fitsAfterTurn: 0, conflicts: 0, conflictsAfterTurn: 0, conflictedInReview: 0 }, words = fits => wordsOn(sameFiles({ ...none, ...fits }, '7 days'));
  assert.equal(sameFiles(undefined, '7 days'), '', 'an older Ploeg does not count it');
  assert.equal(sameFiles(none, '7 days'), '');
  assert.match(words({ tried: 12, fits: 3, fitsAfterTurn: 2, conflicts: 1, conflictsAfterTurn: 1, conflictedInReview: 1 }), /Shared a file 7 Of 12 times an agent delivered\. Solved by the agent 2 Of 3 times it was asked to\. Go in one by one 2 The review says which one goes first\. Conflicted in review 1 Something else went in first\.$/);
  assert.match(words({ conflictedInReview: 4 }), /same time\. Conflicted in review 4/, 'a Team that tries nothing still sees what it costs');
});

const ledger = {
  demo: false, window: '30d', scanned: 3, truncated: false, calendar: { nonWorkingDates: ['2026-12-25'], silentAfterWorkingDays: 10 },
  totals: { kinds: { merged: 1, approved: 0, silent: 1, closed_without_acceptance: 0, open: 1 }, tokenChargeBaseUsd: 3.5, unsettledUsd: 0.2, unsettledRuns: 1 },
  rows: [
    { workItemId: '41', externalRef: 'VIK-41', title: 'Round <totals>', team: 'delivery', acceptance: { kind: 'merged', at: '2026-10-05T09:00:00Z' }, silentDueAt: null, tokenChargeBaseUsd: 1.25, unsettled: { runs: 0, usd: 0 }, unknownRuns: 0 },
    { workItemId: '42', externalRef: 'VIK-42', title: 'Quiet one', team: 'delivery', acceptance: { kind: 'silent', at: '2026-10-17T00:00:00Z' }, silentDueAt: null, tokenChargeBaseUsd: 2.25, unsettled: { runs: 0, usd: 0 }, unknownRuns: 1 },
    { workItemId: '43', externalRef: 'VIK-43', title: 'Waiting', team: 'delivery', acceptance: { kind: 'open', at: null }, silentDueAt: '2026-11-10T00:00:00Z', tokenChargeBaseUsd: 0, unsettled: { runs: 1, usd: 0.2 }, unknownRuns: 0 },
  ],
};

test('Deliveries say how each piece of work was accepted, what its models cost and what is not settled yet', () => {
  const view = { window: '30d', data: summary('30d'), deliveries: ledger, open: new Set(['insights-accepted']) }, html = draw(view), words = wordsIn(html, 'deliveries');
  assert.match(html, /<a [^>]*href="#work\/41"[^>]*>Round &lt;totals&gt;<\/a>/);
  assert.match(words, /1 merged, 1 accepted by silence and 1 open\. US\$ 3,50 in model use\. US\$ 0,20 not settled yet\./);
  assert.match(words, /Merged on 05-10-2026 VIK-41 delivery US\$ 1,25/);
  assert.match(words, /Accepted by silence on 17-10-2026 VIK-42 delivery 1 Run not reported US\$ 2,25/);
  assert.match(words, /Open, accepted on 10-11-2026 if nobody decides VIK-43 delivery US\$ 0,20 of 1 Run not settled yet US\$ 0,00/);
  assert.match(words, /nobody decided for 10 working days .*Monday to Friday, less 1 configured date\..*Unfold charges nothing for them\./);
  assert.match(html, /href="\/api\/ploeg\/deliveries\?window=30d&amp;format=csv" download/);
  assert.match(wordsIn(draw({ deliveriesError: { code: 'ploeg_unsupported' } }), 'deliveries'), /Not reported by this Ploeg/);
  assert.match(wordsIn(draw({ deliveries: { ...ledger, rows: [], totals: { ...ledger.totals, kinds: {} } } }), 'deliveries'), /No Work Item was attempted in the last 7 days\./);
});

test('the cost of a month downloads as CSV or Parquet, one file at a time, for whoever decides about work', () => {
  const january = Date.parse('2027-01-04T09:00:00Z'), costs = (view, options) => partOf(draw({ deliveries: ledger, ...view }, { mayExport: true, now: january, ...options }), 'costs');
  assert.deepEqual([costMonths(january)[0], costMonths(january)[1], costMonths(january).at(-1)], [{ id: '2027-01', label: 'January 2027, so far' }, { id: '2026-12', label: 'December 2026' }, { id: '2026-01', label: 'January 2026' }]);
  assert.match(costs({}), /<option value="2027-01" selected>January 2027, so far<\/option>/);
  assert.match(costs({}), /href="\/api\/ploeg\/cost-export\?month=2027-01&amp;format=csv"/);
  const december = costs({ costMonth: '2026-12' });
  assert.match(december, /href="\/api\/ploeg\/cost-export\?month=2026-12&amp;format=parquet"/);
  assert.match(december, /aria-label="Download the cost of December 2026 as Parquet"/);
  assert.equal(costs({}, { mayExport: false }), '');
  const busy = costs({ costFile: { label: 'January 2027, so far', loading: true } });
  assert.equal(busy.match(/aria-disabled="true"/g).length, 2);
  assert.match(wordsOn(busy), /Adding up January 2027, so far\./);
  assert.deepEqual([canDecide({ role: 'viewer' }), canDecide(undefined), canDecide({ role: 'operator' }), canDecide({ role: 'admin' })], [false, false, true, true]);
});

test('a downloaded cost file says what it adds up to and which Runs it leaves out, for comparing it with an invoice', () => {
  const whole = { label: 'December 2026', usd: 125.26, settledRuns: 449, freeRuns: 0, unsettledRuns: 0, unreportedRuns: 0, unownedWorkItems: 0, truncated: false };
  const said = file => wordsIn(draw({ deliveries: ledger, costFile: { ...whole, ...file } }, { mayExport: true }), 'costs');
  assert.match(said({}), /December 2026: US\$ 125,26 for 449 Runs Every Run of this period is in it\. .*Sessions and questions to Ask are on the invoice of your model provider, but not in this file\./);
  assert.deepEqual(costFileGaps(whole), []);
  assert.deepEqual(costFileGaps({ ...whole, freeRuns: 6, unsettledRuns: 1, unreportedRuns: 1122, unownedWorkItems: 2, truncated: true }).map(line => line.split(/[:,.]/)[0]), ['The file is incomplete', '6 Runs used a model and count as US$\u00a00', '1', '1 Run is not settled yet', '2 Work Items are not in it']);
  assert.doesNotMatch(said({ freeRuns: 1 }), /Every Run of this period/);
});

test('Insights says where agents went wrong and what makes it happen less, and nothing while nobody was called', () => {
  const at = Date.parse('2026-12-25T12:00:00Z'), latest = { workItemId: '7', title: 'Show <VAT>', at: '2026-12-25T10:00:00Z' };
  const course = {
    alerts: 3, runs: 2, right: 1, fine: 0, unanswered: 2, unnoticed: 1, untold: 0, untoldSince: '2026-12-18T12:00:00Z', since: '2026-12-18T12:00:00Z', truncated: false,
    problems: [
      { problem: 'repeat', title: 'Runs the same command again and again', prevent: 'Try the command.', alerts: 2, right: 1, fine: 0, latest },
      { problem: 'off_brief', title: 'Works on something the task does not ask for', prevent: 'Say what does not belong.', alerts: 1, right: 0, fine: 0, latest },
    ],
  };
  const words = (more = {}, name = '7 days') => wordsOn(wentWrong({ ...course, ...more }, name, at));
  assert.match(wentWrong(course, '7 days', at), /<a href="#work\/7">Show &lt;VAT&gt;<\/a>/);
  assert.match(words(), /Runs the same command again and again Try the command\. Latest: Show <VAT>, 2 h ago 1 right 2 times/);
  assert.match(words(), /Say what does not belong\. Latest: Show <VAT>, 2 h ago Nobody answered 1 time/);
  assert.match(words(), /3 alerts on 2 Runs: 1 right and 2 not answered\. People corrected 1 agent without an alert\.$/);
  assert.match(words({ alerts: 0, problems: [] }), /No alerts\. People corrected 1 agent without an alert\.$/);
  assert.doesNotMatch(words(), /Nobody was told/);
  assert.match(words({ untold: 1 }), /Nobody was told about 1 agent in the last 7 days It went off course/);
  assert.match(words({ untold: 2, since: '2026-11-25T12:00:00Z', untoldSince: '2026-12-11T12:00:00Z' }, '30 days'), /Nobody was told about 2 agents in the last 14 days They went off course/);
  assert.match(words({ truncated: true }), /there may be more/);
  for (const nothing of [null, undefined, { demo: true, window: '7d' }, { ...course, alerts: 0, unnoticed: 0, problems: [] }]) assert.equal(wentWrong(nothing, '7 days', at), '');
});
