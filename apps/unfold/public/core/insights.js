import { count, listed, money, percent, plural } from './format.js';
import { wordLocale } from './language.js';

/** The Insights time windows as `[id, label]`. */
export const ploegWindows = [['24h', '24 hours'], ['7d', '7 days'], ['30d', '30 days']];
/** The window Insights opens on when the address names none. */
export const insightsWindow = '7d';
/** @param {string} id */
export const windowLabel = id => ploegWindows.find(([known]) => known === id)?.[1] ?? String(id ?? '');

/** Whether the signed-in person may approve, reject or cancel Ploeg work and take its cost along. Viewers may not. */
export const canDecide = user => user?.role === 'admin' || user?.role === 'operator';

/** The merged Work Items cost per merged Work Item needs before it divides, as the server's `minimumSample` also says. */
export const minimumMerged = 20;

/** The share of the agents' pull requests that merged, of those merged or closed; null while there is none. A ticket withdrawn before an agent made a pull request is not in it. */
export function mergeRate({ merged, closed }) {
  return merged + closed > 0 ? merged / (merged + closed) : null;
}

/** What the demo's Work Items say about merging, because it calls no model and so has no economics. */
export const demoOutcome = workItems => ({ merged: workItems.done, closed: workItems.withdrawn });

/** Why a figure from `/api/ploeg/economics` or `/api/ploeg/deliveries` is not there, or '' when it is. */
export const missingWords = (answer, error) => error?.code === 'ploeg_unsupported' ? 'Not reported by this Ploeg' : error ? 'Could not be loaded' : answer ? '' : 'Loading…';

const sentences = (...items) => items.filter(Boolean).map(item => `${item}.`).join(' ');
const truncatedNote = economics => economics.truncated ? `Only the newest ${count(economics.scanned)} Work Items` : '';

/**
 * The cost per merged Work Item of a window, from `/api/ploeg/economics`: the figure once at least `minimumSample`
 * Work Items merged, otherwise the count and that the sample is too small. Spend not settled is never in the figure;
 * `means` says how many Runs it left out.
 * @returns {{ value: string, means: string, quiet: boolean }}
 */
export function costPerMerged(economics, windowName) {
  const open = economics.unsettled.runs + economics.unknown.runs, left = open ? `${plural(open, 'Run')} not settled, not added` : '';
  if (!economics.merged) return { value: '–', quiet: true, means: sentences(`No Work Item merged in the last ${windowName}`, truncatedNote(economics)) };
  const small = economics.costPerMergedUsd === null;
  return {
    value: small ? `${count(economics.merged)} merged` : money(economics.costPerMergedUsd), quiet: small,
    means: sentences(small ? `Too few to divide by: needs ${count(economics.minimumSample)}` : `${count(economics.merged)} merged`, `${money(economics.settledUsd)} settled`, left, truncatedNote(economics)),
  };
}

/** The clean-merge rate of the window: pull requests merged with no change after the agents finished, of those merged or closed. */
export function cleanMerge(entry, windowName, minimum = minimumMerged) {
  const closed = entry.merged + entry.closed;
  if (entry.rate === null) return { value: '–', quiet: true, means: `No pull request merged or closed in the last ${windowName}.` };
  return { value: percent(entry.rate), quiet: false, means: sentences(`${count(entry.clean)} of ${count(closed)} merged without a change by a person`, closed < minimum ? 'Too few to say much' : '') };
}

/** The words for each Acceptance kind of `/api/ploeg/deliveries`. */
export const acceptanceLabels = { merged: 'Merged', approved: 'Approved', silent: 'Accepted by silence', closed_without_acceptance: 'Closed without acceptance', open: 'Open' };

/** How the window's Deliveries add up, in one sentence. */
export function deliveriesTotal(ledger) {
  const { kinds, ownWork, tokenChargeBaseUsd, unsettledRuns, unsettledUsd } = ledger.totals;
  const parts = [...Object.entries(acceptanceLabels).filter(([kind]) => kinds[kind]).map(([kind, label]) => `${count(kinds[kind])} ${label.toLowerCase()}`), ownWork ? `${count(ownWork)} done by a person` : ''].filter(Boolean);
  return sentences(parts.length ? listed(parts) : '', `${money(tokenChargeBaseUsd)} in model use`, unsettledRuns ? `${money(unsettledUsd)} not settled yet` : '', truncatedNote(ledger));
}

/** How many calendar months back the cost files reach, this month included. */
const costMonthsBack = 13;

/** The UTC calendar months the cost files offer, newest first: `{ id: 'YYYY-MM', label }`. This month says it is not over. */
export function costMonths(now = Date.now()) {
  const today = new Date(now), name = new Intl.DateTimeFormat(wordLocale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return Array.from({ length: costMonthsBack }, (_, back) => {
    const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 1));
    return { id: start.toISOString().slice(0, 7), label: back ? name.format(start) : `${name.format(start)}, so far` };
  });
}

/** What a downloaded cost file leaves out and why, one sentence for each reason. */
export function costFileGaps({ freeRuns, unsettledRuns, unreportedRuns, unownedWorkItems, truncated }) {
  return [
    truncated ? 'The file is incomplete: this period has more work than one file reads, and the oldest is missing.' : '',
    freeRuns ? `${plural(freeRuns, 'Run')} used a model and ${freeRuns === 1 ? 'counts' : 'count'} as ${money(0)}: the model is free, or the model gateway has no price for it. Give it one there if your provider charges for it.` : '',
    unreportedRuns ? `${plural(unreportedRuns, 'Run')} ${unreportedRuns === 1 ? 'is' : 'are'} not in it, because the model gateway booked no cost for ${unreportedRuns === 1 ? 'it' : 'them'}. Usually ${unreportedRuns === 1 ? 'it' : 'they'} stopped before the model answered.` : '',
    unsettledRuns ? `${plural(unsettledRuns, 'Run')} ${unsettledRuns === 1 ? 'is' : 'are'} not settled yet. Download the file again later to include ${unsettledRuns === 1 ? 'it' : 'them'}.` : '',
    unownedWorkItems ? `${plural(unownedWorkItems, 'Work Item')} ${unownedWorkItems === 1 ? 'is' : 'are'} not in it, because the repository belongs to more than one owner.` : '',
  ].filter(Boolean);
}
