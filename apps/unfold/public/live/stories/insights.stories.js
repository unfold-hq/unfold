import { pageHeader } from '../../core/ui.js';
import { insightsPage, windowSwitch } from '../../screens/insights/page.js';
import { meta } from './shared.js';

const now = Date.now();
const ago = minutes => new Date(now - minutes * 60_000).toISOString();
const team = (name, runs, workItems, spend, last) => ({ team: name, runs: { finished: 0, failed: 0, stuck: 0, running: 0, pending: 0, ...runs }, workItems: { awaitingReview: 0, needsHuman: 0, leased: 0, queued: 0, proposed: 0, stale: 0, done: 0, withdrawn: 0, ...workItems }, spend, lastActivityAt: ago(last) });

const data = {
  demo: false, window: '7d', unsettled: { count: 2, heldUsd: 6.4, accounts: [] },
  teams: [
    team('delivery', { finished: 61, failed: 6, stuck: 3 }, { awaitingReview: 4, needsHuman: 2, leased: 3, queued: 5, done: 21, withdrawn: 2 }, { settledUsd: 31.2, reservedUsd: 6 }, 3),
    team('research', { finished: 9, failed: 1 }, { awaitingReview: 1, proposed: 2, done: 3 }, { settledUsd: 4.18, reservedUsd: 0 }, 190),
  ],
  totals: {
    runs: { finished: 70, failed: 7, stuck: 3, running: 3, pending: 1 }, workItems: { awaitingReview: 5, needsHuman: 2, leased: 3, queued: 5, proposed: 2, stale: 1, done: 24, withdrawn: 2 }, spend: { settledUsd: 35.38, reservedUsd: 6 },
    fits: { tried: 24, fits: 6, fitsAfterTurn: 3, conflicts: 1, conflictsAfterTurn: 1, conflictedInReview: 2 },
  },
};

const clean = (merged, closed, unchanged) => ({ merged, closed, clean: unchanged, rate: merged + closed ? unchanged / (merged + closed) : null });
const economics = {
  demo: false, merged: 24, costPerMergedUsd: 1.31, minimumSample: 20, settledUsd: 31.44, truncated: false, scanned: 38, undone: 1, unsettled: { runs: 1, usd: 0.6 }, unknown: { runs: 1 },
  cleanMerge: clean(24, 2, 19), pace: { workItems: 24, agentSeconds: 1380, personSeconds: 15_600 }, ownWork: { merged: 3, working: 1, settledUsd: 0.2 },
  openSpend: [{ workItemId: '311', runId: '940', status: 'unsettled', usd: 0.6 }, { workItemId: '305', runId: '921', status: 'unknown', usd: null }], openSpendTruncated: false,
  teams: [{ team: 'delivery', merged: 21, costPerMergedUsd: 1.36, cleanMerge: clean(21, 2, 17) }, { team: 'research', merged: 3, costPerMergedUsd: null, cleanMerge: clean(3, 0, 2) }],
};

const delivery = (workItemId, title, kind, extra = {}) => ({ workItemId, title, externalRef: `ORDER-${workItemId}`, team: 'delivery', acceptance: { kind, at: kind === 'open' ? null : ago(1440) }, silentDueAt: null, doneBy: 'agent', undoneAt: null, tokenChargeBaseUsd: 1.2, unsettled: { runs: 0, usd: 0 }, unknownRuns: 0, ...extra });
const deliveries = {
  demo: false, truncated: false, scanned: 38, calendar: { silentAfterWorkingDays: 5, nonWorkingDates: ['2026-12-25'] },
  totals: { kinds: { merged: 2, approved: 1, silent: 1, open: 1 }, ownWork: 1, tokenChargeBaseUsd: 6.94, unsettledRuns: 1, unsettledUsd: 0.6 },
  rows: [
    delivery('311', 'Show the delivery date on the order confirmation', 'merged', { tokenChargeBaseUsd: 1.84, unsettled: { runs: 1, usd: 0.6 } }),
    delivery('309', 'Keep the reservation when a customer changes the pick-up location while the payment is still being processed', 'merged', { tokenChargeBaseUsd: 3.1, undoneAt: ago(300) }),
    delivery('308', 'Say why an order cannot be cancelled', 'approved', { doneBy: 'person', tokenChargeBaseUsd: 0.2 }),
    delivery('306', 'Send a reminder a day before the delivery', 'open', { silentDueAt: ago(-4320), team: 'research', unknownRuns: 1 }),
  ],
};

const courseAlerts = {
  alerts: 5, runs: 4, right: 3, fine: 1, unanswered: 1, unnoticed: 1, untold: 2, untoldSince: ago(20_000), since: ago(10_080), truncated: false,
  problems: [
    { problem: 'loop', title: 'Tried the same thing again and again', prevent: 'Say in the task how the change can be tested, so that the agent knows when it is done.', alerts: 3, right: 2, fine: 1, latest: { workItemId: '306', title: 'Send a reminder a day before the delivery', at: ago(200) } },
    { problem: 'scope', title: 'Changed files outside the task', prevent: 'Name the part of the code that the task is about.', alerts: 2, right: 1, fine: 0, latest: { workItemId: '309', title: 'Keep the reservation when a customer changes the pick-up location', at: ago(1500) } },
  ],
};

const onboarding = { started: 1, targetSeconds: 900, waitingSince: null, agent: { count: 1, p50: 660, p90: 660 }, task: { ready: null, afterReadiness: { count: 1, p50: 2100, p90: 2100 } } };
const uptake = {
  smallestGroup: 5, notices: { state: 'counted', sent: 41, opened: 30, moments: [{ trigger: 'question', label: 'A question or tool permission waits for you', sent: 24, opened: 22 }, { trigger: 'review', label: 'A pull request is ready for your review', sent: 11, opened: 8 }, { trigger: 'budget', label: 'A Work Item crossed a budget threshold', sent: 6, opened: 0 }] },
  help: { people: 6, opened: 19, unanswered: 2, asked: [{ guide: 'review', count: 7 }, { guide: 'spend', count: 4 }] }, practice: { started: 6, finished: 5 },
};

const nothingYet = { ...data, unsettled: { count: 0, heldUsd: 0 }, teams: [team('delivery', {}, { queued: 1 }, { settledUsd: 0, reservedUsd: 0 }, 5)], totals: { runs: { finished: 0, failed: 0, stuck: 0, running: 0, pending: 0 }, workItems: { awaitingReview: 0, needsHuman: 0, leased: 0, queued: 1, proposed: 0, stale: 0, done: 0, withdrawn: 0 }, spend: { settledUsd: 0, reservedUsd: 0 } } };

function draw({ unfolded = [], mayExport = true, ...more }) {
  const view = { window: '7d', loading: false, error: null, data, economics, economicsError: null, deliveries, deliveriesError: null, courseAlerts, onboarding, uptake, ...more, open: new Set(unfolded) };
  return `${pageHeader({ title: 'Insights', subtitle: 'What the work brings, what it costs and where it stands.', actions: windowSwitch(view.window) })}${insightsPage(view, { mayExport, now })}`;
}

export default meta({ title: 'Screens/Insights', frame: 'page', render: draw });

export const AWeek = { args: {} };
export const Unfolded = { args: { unfolded: ['insights-left-out', 'insights-counting', 'insights-accepted', 'insights-teams'], costFile: { label: 'November 2026', usd: 112.4, settledRuns: 214, freeRuns: 2, unsettledRuns: 1, unreportedRuns: 0, unownedWorkItems: 0, truncated: false } } };
const unread = { courseAlerts: null, onboarding: null, uptake: null };
export const StillReading = { args: { economics: null, deliveries: null, ...unread } };
export const NothingYet = { args: { data: nothingYet, economics: { ...economics, merged: 0, costPerMergedUsd: null, settledUsd: 0, undone: 0, unsettled: { runs: 0, usd: 0 }, unknown: { runs: 0 }, cleanMerge: clean(0, 0, 0), pace: null, ownWork: null, openSpend: [], teams: [] }, deliveries: { ...deliveries, rows: [], totals: { kinds: {}, ownWork: 0, tokenChargeBaseUsd: 0, unsettledRuns: 0, unsettledUsd: 0 } }, ...unread } };
const refused = { error: { code: '', message: 'Ploeg did not answer in 10 seconds.' } };
export const Loading = { args: { data: null, loading: true } };
export const NotReachable = { args: { data: null, ...refused } };
export const Older = { args: { loadedAt: now - 600_000, ...refused } };
