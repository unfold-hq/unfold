import { money, plural } from './format.js';
import { idByPlace, newestFirst, placeOf } from './ploeg-numbers.js';
import { runFailure, runOutcome } from './states.js';

const isNumber = value => typeof value === 'number' && Number.isFinite(value);

/** The states and outcomes a person can filter Runs on, as `{ value, label }`. */
export const runStateChoices = Object.freeze([{ value: 'pending', label: 'Pending' }, { value: 'running', label: 'Running' }, { value: 'finished', label: 'Finished' }]);
export const runOutcomeChoices = Object.freeze(['pr_opened', 'pr_updated', 'issue_updated', 'follow_up_created', 'no_change_needed', 'stuck', 'failed'].map(value => ({ value, label: runOutcome(value).label })));

/** Builds a valid Run filter: Ploeg only accepts an outcome with the finished state or no state, and a valid `since` keeps only finished Runs. */
export function runFilter(filter) {
  const since = sinceMoment(filter.since);
  const next = { team: filter.team || '', state: since ? 'finished' : filter.state || '', outcome: filter.outcome || '' };
  if (next.state && next.state !== 'finished') next.outcome = '';
  if (since) next.since = since;
  return next;
}

/** The `since` of a Runs filter as an ISO moment, or '' for a missing or invalid one. */
function sinceMoment(value) {
  const at = typeof value === 'string' && value ? Date.parse(value) : NaN;
  return Number.isFinite(at) ? new Date(at).toISOString() : '';
}

/** The Runs a filter with `since` lists: those that finished after that moment. Without `since`, every Run. */
export function sinceRuns(runs, since) {
  const start = since ? Date.parse(since) : NaN;
  if (!Number.isFinite(start)) return runs || [];
  return (runs || []).filter(run => Date.parse(run.finishedAt ?? '') > start);
}

const runRank = { running: 0, pending: 1 };
/** Orders Runs for the Runs page: running first, then pending, then finished; newest first within each. */
export function sortRuns(runs) {
  const newer = newestFirst(runs || [], run => run.startedAt);
  return [...(runs || [])].sort((a, b) => (runRank[a.state] ?? 2) - (runRank[b.state] ?? 2) || newer(a, b));
}

/** Folds a page of older Runs into the Runs on screen without duplicates. A fresh first page goes through `freshRuns`, which also drops the Runs that left it. */
export function mergeRuns(runs, page) {
  const byId = new Map((runs || []).map(run => [run.id, run]));
  for (const run of page || []) byId.set(run.id, run);
  return [...byId.values()];
}

const bigId = id => { try { return BigInt(id); } catch { return null; } };

/**
 * Applies a fresh first page of Runs (`{ runs, nextBefore }`) to the Runs on screen. The page replaces every Run in
 * its id range, so a Run that finished or left the filter changes or disappears; older pages loaded earlier stay,
 * unless the page does not reach the Runs on screen, which it then replaces so no Run in between goes missing.
 * @returns {{ runs: object[], nextBefore: string | null }}
 */
export function freshRuns(view, page) {
  const fresh = page?.runs || [];
  const cursor = page?.nextBefore ?? null;
  const ids = fresh.map(run => bigId(run.id));
  if (!view?.runs?.length || cursor === null || !fresh.length || ids.includes(null)) return { runs: fresh, nextBefore: cursor };
  const floors = idByPlace(ids, { lowest: true });
  const inPage = id => { const floor = floors.get(placeOf(id)); return floor !== undefined && id >= floor; };
  const shown = view.runs.filter(run => bigId(run.id) !== null);
  if (!shown.some(run => inPage(bigId(run.id)))) return { runs: fresh, nextBefore: cursor };
  const older = shown.filter(run => !inPage(bigId(run.id)));
  return { runs: [...fresh, ...older], nextBefore: older.length ? view.nextBefore ?? null : cursor };
}

/**
 * Finished Runs grouped by Work Item: groups ordered by their newest Run, Runs newest first inside each. Expects
 * `runs` newest first, as `sortRuns` orders them.
 * @returns {{ id: string, runs: object[] }[]}
 */
export function workGroups(runs) {
  const groups = new Map();
  for (const run of runs || []) {
    const id = String(run.workItemId ?? '');
    if (!groups.has(id)) groups.set(id, { id, runs: [] });
    groups.get(id).runs.push(run);
  }
  return [...groups.values()];
}

/**
 * What the listed Runs of one Work Item spent: the settled sum and the observed sum of those not settled, each named,
 * and how many reported neither. Never adds an unknown as zero.
 */
export function groupSpend(runs) {
  let settled = 0, observed = 0, settledRuns = 0, observedRuns = 0, unknown = 0;
  for (const run of runs) {
    if (isNumber(run.settledUsd)) { settled += run.settledUsd; settledRuns++; }
    else if (isNumber(run.observedUsd)) { observed += run.observedUsd; observedRuns++; }
    else unknown++;
  }
  if (!settledRuns && !observedRuns) return 'Spend not reported';
  const parts = [settledRuns ? `${money(settled)} settled` : '', observedRuns ? `${money(observed)} observed, not settled` : ''].filter(Boolean).join(' + ');
  return unknown ? `${parts}, ${plural(unknown, 'Run')} not reported` : parts;
}

/** The rounds the Runs of one Work Item were in: `Round 2`, `Rounds 1–3`, or '' when none is known. */
export function roundSpan(runs) {
  const rounds = runs.map(run => run.round).filter(round => isNumber(round) && round > 0);
  if (!rounds.length) return '';
  const low = Math.min(...rounds), high = Math.max(...rounds);
  return low === high ? `Round ${low}` : `Rounds ${low}–${high}`;
}

const firstLower = text => text ? text[0].toLowerCase() + text.slice(1) : '';
const sentences = text => String(text || '').split(/(?<=\.)\s+/).filter(Boolean);

const rerun = (runs, index) => runs.slice(0, index).some(later => later.role === runs[index].role && !runFailure(later)?.infra);

/** What the platform rather than the agent did wrong in the Runs of one Work Item, and what helps; '' when nothing did. Expects the newest Run first. */
export function infraNote(runs) {
  const failed = runs.map((run, index) => ({ failure: runFailure(run), again: rerun(runs, index) })).filter(({ failure }) => failure?.infra);
  if (!failed.length) return '';
  const open = failed.filter(({ again }) => !again);
  const kinds = new Map();
  for (const { failure } of open.length ? open : failed) kinds.set(failure.label, { failure, runs: (kinds.get(failure.label)?.runs ?? 0) + 1 });
  const named = [...kinds.values()].map(({ failure, runs: total }) => `${firstLower(failure.label)} (${plural(total, 'Run')})`).join(', ');
  if (!open.length) return `Not the agent’s fault: ${named}. Ploeg ran it again.`;
  const steps = [...new Set([...kinds.values()].flatMap(({ failure }) => sentences(failure.action)))].join(' ');
  return kinds.size === 1 ? `Not the agent’s fault. ${steps}` : `Not the agent’s fault: ${named}. ${steps}`;
}
