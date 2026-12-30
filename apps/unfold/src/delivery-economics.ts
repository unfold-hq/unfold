import type { FactsPage, FactsPullRequest, FactsRun, WorkItemFacts } from './cards/facts.ts';
import type { FactsQuery } from './cards/service.ts';
import { ownComputer } from '../public/core/own-computer-rules.js';

/** The Insights windows this module measures. */
export type EconomicsWindow = '24h' | '7d' | '30d';
/** How long each window reaches back, in milliseconds. */
export const economicsWindows: Record<EconomicsWindow, number> = { '24h': 86_400_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000 };
/** Below this many merged Work Items, cost per merged Work Item is not divided out (the KPI baseline rule). */
export const minimumMergedSample = 20;
/** How many facts pages of 25 Work Items one reading walks before it stops and says it truncated. */
export const economicsPageBound = 20;
/** How many unsettled or unknown Runs the response lists one by one; the counts and totals cover all of them. */
export const economicsListBound = 50;

/** Why a Run's spend is left out of the settled total: it is still open, or its cost was never reported. */
export type SpendGap = 'unsettled' | 'unknown';
/** One Run whose spend is not added: `usd` is what is known so far (observed or reported), null when nothing is. */
export type OpenSpend = { workItemId: string; team: string; runId: string; status: SpendGap; usd: number | null };
/** K5 for the window: Ploeg's pull requests that merged with no change after the agents finished, of all that merged or closed. */
export type CleanMerge = { clean: number; merged: number; closed: number; rate: number | null };
/**
 * Work people did themselves (Ploeg ADR-0227), kept apart from every figure about agents and told without a name or a
 * Team: how many of those Work Items merged in the window, how many somebody works on now, and the settled model use
 * on the merged ones, such as the review of their pull requests.
 */
export type OwnWorkFigures = { merged: number; working: number; settledUsd: number };
/** One Team's share of the figures. */
export type TeamEconomics = { team: string; merged: number; settledUsd: number; costPerMergedUsd: number | null; unsettledRuns: number; unknownRuns: number; cleanMerge: CleanMerge };
/** The typical (median) time of the merged Work Items of a window from their first attempt to their merge: `agentSeconds` while an agent ran, `personSeconds` while no attempt was open, so that only a person could move it, or while a person did a step on their own computer. `workItems` is how many could be measured. */
export type DeliveryPace = { workItems: number; agentSeconds: number | null; personSeconds: number | null };
/** K2 over merged Work Items and K5 for one window, from Ploeg's delivery facts. `undone` is how many of the merged Work Items a later merged pull request took out again. Amounts are USD. */
export type DeliveryEconomics = {
  demo: false; window: EconomicsWindow; since: string; until: string;
  merged: number; undone: number; settledUsd: number; costPerMergedUsd: number | null; sampleTooSmall: boolean; minimumSample: number;
  unsettled: { runs: number; usd: number }; unknown: { runs: number }; openSpend: OpenSpend[]; openSpendTruncated: boolean;
  cleanMerge: CleanMerge; pace: DeliveryPace; teams: TeamEconomics[]; ownWork: OwnWorkFigures;
  scanned: number; truncated: boolean; runsTruncated: number;
};
/** The demo answer: it measures nothing and invents no model call or spend. */
export type DemoEconomics = { demo: true; window: EconomicsWindow };
/** The source of facts pages, as `PloegClient.factsPage` reads them. */
export type FactsSource = { factsPage(query: FactsQuery, fresh?: boolean): Promise<FactsPage> };
/** Whether the reader may see one Work Item's facts, such as the Tenant and Client check on its target repository. */
export type FactsReach = (facts: WorkItemFacts) => boolean;

/** Whether `value` names one of the Insights windows. */
export const isEconomicsWindow = (value: unknown): value is EconomicsWindow => typeof value === 'string' && Object.hasOwn(economicsWindows, value);

/** A stored time in milliseconds, or null when it is missing or no time. */
export const at = (value: string | null | undefined): number | null => { if (!value) return null; const ms = Date.parse(value); return Number.isFinite(ms) ? ms : null; };
const within = (value: string | null | undefined, since: number, until: number): boolean => { const ms = at(value); return ms !== null && ms >= since && ms <= until; };
const amount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const rounded = (value: number): number => Math.round(value * 1e6) / 1e6;
const changeRequested = (state: string | null | undefined): boolean => ['changes_requested', 'request_changes'].includes(String(state ?? '').toLowerCase());

/** Whether a person did the Work Item themselves at the moment `ms`, so that what happened then is not the work of agents. */
export function doneByPerson({ workItem: { ownWork } }: WorkItemFacts, ms: number): boolean {
  const from = at(ownWork?.startedAt);
  return from !== null && from <= ms && ms < (at(ownWork!.handedOverAt) ?? Number.POSITIVE_INFINITY);
}

/** A Run that was cancelled while it waited for a worker. It cost nothing, so no figure counts it or asks for its cost. */
export const neverStarted = (run: FactsRun): boolean => run.state === 'finished' && run.startedAt === null && !amount(run.usage?.costUsd);

/**
 * A Run's spend: settled with its reported cost once it finished and holds no budget; unsettled while it runs or holds
 * budget, with the latest observed or reported cost; unknown when it finished without reporting a cost.
 */
export function runSpend(run: FactsRun, facts: WorkItemFacts): { status: 'settled' | SpendGap; usd: number | null } {
  const reported = amount(run.usage?.costUsd) ? run.usage!.costUsd! : null;
  if (run.state !== 'finished') {
    const live = facts.liveUsage.filter(entry => entry.runId === run.id && amount(entry.costUsd)).sort((a, b) => (at(b.observedAt) ?? 0) - (at(a.observedAt) ?? 0))[0];
    return { status: 'unsettled', usd: live ? live.costUsd : reported };
  }
  if ((facts.runBudgetHolds ?? []).some(hold => hold.runId === run.id && hold.reservedUsd > 0)) return { status: 'unsettled', usd: reported };
  return reported === null ? { status: 'unknown', usd: null } : { status: 'settled', usd: reported };
}

/**
 * When the agents handed a pull request over, as of `until`: the finish of the last writing Run of its Shift, else when
 * the pull request opened or was first seen. Ploeg records no ready-for-review moment, so this stands in for it.
 */
export function handedOverAt(pr: FactsPullRequest, facts: WorkItemFacts, until: number): number | null {
  const writers = facts.runs.filter(run => run.writes && run.shiftId !== null && run.shiftId === pr.shiftId).map(run => at(run.finishedAt)).filter((ms): ms is number => ms !== null && ms <= until);
  return writers.length ? Math.max(...writers) : at(pr.openedAt) ?? at(pr.firstSeenAt);
}

/** Whether a person asked for changes on a pull request, or pushed to it, after `from` and up to `until`. */
export function changedByPeople(pr: FactsPullRequest, facts: WorkItemFacts, from: number, until: number): boolean {
  const bots = new Set(facts.botLogins.map(login => login.toLowerCase()));
  const author = pr.author?.toLowerCase() ?? null;
  const inside = (value: string) => { const ms = at(value); return ms !== null && ms > from && ms <= until; };
  const person = (login: string) => !bots.has(login.toLowerCase());
  if (pr.reviews.some(review => changeRequested(review.state) && person(review.reviewer) && inside(review.receivedAt))) return true;
  if (pr.events.some(event => event.kind === 'review' && changeRequested(event.state) && person(event.actor) && inside(event.at))) return true;
  return author !== null && pr.events.some(event => (event.kind === 'push' || event.kind === 'force_push') && event.actor.toLowerCase() !== author && person(event.actor) && inside(event.at));
}

const changedAfterHandOff = (pr: FactsPullRequest, facts: WorkItemFacts, mergedAt: number): boolean => changedByPeople(pr, facts, handedOverAt(pr, facts, mergedAt) ?? Number.NEGATIVE_INFINITY, mergedAt);

type Interval = [number, number];

function covered(intervals: Interval[]): number {
  let total = 0, reached = Number.NEGATIVE_INFINITY;
  for (const [from, to] of intervals.filter(([from, to]) => to > from).sort(([a], [b]) => a - b)) {
    total += Math.max(0, to - Math.max(from, reached));
    reached = Math.max(reached, to);
  }
  return total;
}

/** Whether a person did this Run on their own computer (Ploeg ADR-0230), so that it says nothing about an agent. */
export const ranByPerson = ({ harness }: Pick<FactsRun, 'harness'>): boolean => harness === ownComputer;

function paceOf(item: WorkItemFacts, since: number, until: number): { agent: number; person: number } | null {
  const merged = Math.max(...item.pullRequests.filter(pr => pr.shiftId !== null && within(pr.mergedAt, since, until)).map(pr => at(pr.mergedAt)!));
  const started = Math.min(...item.shifts.map(shift => at(shift.openedAt) ?? Number.POSITIVE_INFINITY));
  if (item.truncated.shifts || item.truncated.runs || !(merged > started)) return null;
  const clip = (from: string | null, to: string | null): Interval => [Math.max(started, at(from) ?? merged), Math.min(merged, at(to) ?? merged)];
  const ran = item.runs.filter(run => run.startedAt !== null), spans = (runs: FactsRun[]) => covered(runs.map(run => clip(run.startedAt, run.finishedAt)));
  return {
    agent: spans(ran.filter(run => !ranByPerson(run))),
    person: merged - started - covered(item.shifts.map(shift => clip(shift.openedAt, shift.closedAt))) + spans(ran.filter(ranByPerson)),
  };
}

/** The middle one of `values`, or null without any. */
export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b), middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
const medianSeconds = (durations: number[]): number | null => { const typical = median(durations); return typical === null ? null : Math.round(typical / 1000); };

/** When a later merged pull request took one of the Work Item's merged pull requests out again, or null while all of them are still in. Only Ploeg's pull requests count; without a merge time the moment Ploeg saw the revert stands in. */
export function undoneAt(facts: WorkItemFacts, until: number): number | null {
  const moments = facts.pullRequests.filter(pr => pr.shiftId !== null && pr.mergedAt).flatMap(pr => pr.reverts).map(revert => at(revert.mergedAt ?? revert.detectedAt)).filter((ms): ms is number => ms !== null && ms <= until);
  return moments.length ? Math.max(...moments) : null;
}

const rate = (clean: number, merged: number, closed: number): CleanMerge => ({ clean, merged, closed, rate: merged + closed > 0 ? clean / (merged + closed) : null });

/**
 * K2 over merged Work Items for a window: the settled Run spend of every Shift of each Work Item whose pull request
 * merged inside `[since, until]`, failed Runs included, divided by the number of those Work Items once there are at
 * least `minimumMergedSample`. Spend still open or never reported is listed apart and never added. K5 counts Ploeg's
 * pull requests (those with a Shift) merged or closed inside the window. What a person did themselves is in neither, and
 * stands in `ownWork`. `truncated` passes on that the facts were cut.
 */
export function deliveryEconomics(facts: WorkItemFacts[], { window, since, until, truncated = false }: { window: EconomicsWindow; since: number; until: number; truncated?: boolean }): DeliveryEconomics {
  const seen = new Set<string>();
  const teams = new Map<string, { merged: number; settled: number; unsettled: number; unknown: number; clean: number; prMerged: number; prClosed: number }>();
  const teamOf = (name: string) => { let entry = teams.get(name); if (!entry) teams.set(name, entry = { merged: 0, settled: 0, unsettled: 0, unknown: 0, clean: 0, prMerged: 0, prClosed: 0 }); return entry; };
  const open: OpenSpend[] = [];
  const paces: { agent: number; person: number }[] = [];
  const own: OwnWorkFigures = { merged: 0, working: 0, settledUsd: 0 };
  let merged = 0, undone = 0, settled = 0, unsettledRuns = 0, unsettledUsd = 0, unknownRuns = 0, runsTruncated = 0, clean = 0, prMerged = 0, prClosed = 0;
  for (const item of facts) {
    if (seen.has(item.workItem.id)) continue;
    seen.add(item.workItem.id);
    const team = item.workItem.team;
    for (const pr of item.pullRequests) {
      const ended = at(pr.mergedAt) ?? at(pr.closedAt);
      if (pr.shiftId === null || ended !== null && doneByPerson(item, ended)) continue;
      if (pr.mergedAt && within(pr.mergedAt, since, until)) {
        const isClean = !changedAfterHandOff(pr, item, at(pr.mergedAt)!);
        prMerged++; teamOf(team).prMerged++;
        if (isClean) { clean++; teamOf(team).clean++; }
      } else if (!pr.mergedAt && pr.state === 'closed' && within(pr.closedAt, since, until)) { prClosed++; teamOf(team).prClosed++; }
    }
    if (item.workItem.state === 'needs_human' && doneByPerson(item, until)) own.working++;
    const merges = item.pullRequests.filter(pr => within(pr.mergedAt, since, until)).map(pr => at(pr.mergedAt)!);
    if (!merges.length) continue;
    if (doneByPerson(item, Math.max(...merges))) {
      own.merged++;
      own.settledUsd += item.runs.map(run => runSpend(run, item)).reduce((sum, spend) => spend.status === 'settled' ? sum + spend.usd! : sum, 0);
      continue;
    }
    const entry = teamOf(team);
    merged++; entry.merged++;
    if (undoneAt(item, until) !== null) undone++;
    const pace = paceOf(item, since, until);
    if (pace) paces.push(pace);
    if (item.truncated.runs) runsTruncated++;
    for (const run of item.runs) {
      if (run.shiftId === null || neverStarted(run)) continue;
      const spend = runSpend(run, item);
      if (spend.status === 'settled') { settled += spend.usd!; entry.settled += spend.usd!; continue; }
      if (spend.status === 'unsettled') { unsettledRuns++; entry.unsettled++; if (spend.usd !== null) unsettledUsd += spend.usd; }
      else { unknownRuns++; entry.unknown++; }
      open.push({ workItemId: item.workItem.id, team, runId: run.id, status: spend.status, usd: spend.usd });
    }
  }
  const per = (usd: number, count: number) => count >= minimumMergedSample ? rounded(usd / count) : null;
  return {
    demo: false, window, since: new Date(since).toISOString(), until: new Date(until).toISOString(),
    merged, undone, settledUsd: rounded(settled), costPerMergedUsd: per(settled, merged), sampleTooSmall: merged < minimumMergedSample, minimumSample: minimumMergedSample,
    unsettled: { runs: unsettledRuns, usd: rounded(unsettledUsd) }, unknown: { runs: unknownRuns },
    openSpend: open.slice(0, economicsListBound), openSpendTruncated: open.length > economicsListBound,
    cleanMerge: rate(clean, prMerged, prClosed),
    pace: { workItems: paces.length, agentSeconds: medianSeconds(paces.map(pace => pace.agent)), personSeconds: medianSeconds(paces.map(pace => pace.person)) },
    teams: [...teams].sort(([a], [b]) => a.localeCompare(b)).map(([name, entry]) => ({ team: name, merged: entry.merged, settledUsd: rounded(entry.settled), costPerMergedUsd: per(entry.settled, entry.merged), unsettledRuns: entry.unsettled, unknownRuns: entry.unknown, cleanMerge: rate(entry.clean, entry.prMerged, entry.prClosed) })),
    ownWork: { ...own, settledUsd: rounded(own.settledUsd) },
    scanned: seen.size, truncated: truncated || runsTruncated > 0, runsTruncated,
  };
}

const everyone: FactsReach = () => true;

/** The facts a window reading found, and whether a page bound stopped it. */
export type WindowFacts = { facts: WorkItemFacts[]; truncated: boolean };

/**
 * Reads the facts of every Work Item with activity since `since`, page by page up to `maxPages`, and keeps the Teams in
 * `teams` and the Work Items `reaches` accepts; the rest never reach a figure. `truncated` says the bound stopped it.
 */
export async function readWindowFacts(source: FactsSource, { since, teams, reaches = everyone, fresh = false, maxPages = economicsPageBound }: { since: number; teams: readonly string[]; reaches?: FactsReach; fresh?: boolean; maxPages?: number }): Promise<WindowFacts> {
  const allowed = new Set(teams);
  return await walkFacts(source, { since, fresh, maxPages, keep: entry => allowed.has(entry.workItem.team) && reaches(entry) });
}

async function walkFacts(source: FactsSource, { since, fresh, maxPages, keep }: { since: number; fresh: boolean; maxPages: number; keep: FactsReach }): Promise<WindowFacts> {
  const facts: WorkItemFacts[] = [];
  let before: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const result = await source.factsPage({ since: new Date(since).toISOString(), limit: 25, ...(before ? { before } : {}) }, fresh);
    facts.push(...result.facts.filter(keep));
    if (!result.nextBefore) return { facts, truncated: false };
    before = result.nextBefore;
  }
  return { facts, truncated: true };
}

/** How long the figures of one Insights window share one reading of Ploeg's facts, in milliseconds. */
export const sharedReadingMs = 60_000;
/** How long after its start a reading still counts as fresh: Insights asks for three figures with one Refresh. */
export const freshReadingMs = 5_000;
type SharedReading = { startedAt: number; reading: Promise<WindowFacts> };
const sharedReadings = new WeakMap<FactsSource, Map<string, SharedReading>>();

/**
 * `readWindowFacts` for an Insights window, read once for all its figures: Insights asks for cost per merged Work Item,
 * Deliveries and what went wrong side by side, and each walks the same pages. A reading younger than `sharedReadingMs`
 * is used again, or one younger than `freshReadingMs` when the caller asks for `fresh`. The Teams and `reaches` are
 * applied for each caller, after the reading. A reading that failed is not kept.
 */
export async function readInsightsFacts(source: FactsSource, { window, teams, reaches = everyone, now, fresh = false, maxPages = economicsPageBound }: { window: EconomicsWindow; teams: readonly string[]; reaches?: FactsReach; now: number; fresh?: boolean; maxPages?: number }): Promise<WindowFacts> {
  let readings = sharedReadings.get(source);
  if (!readings) sharedReadings.set(source, readings = new Map());
  const key = `${window} ${maxPages}`;
  let shared = readings.get(key);
  const age = shared ? now - shared.startedAt : Infinity;
  if (!shared || age < 0 || age >= (fresh ? freshReadingMs : sharedReadingMs)) {
    const entry: SharedReading = { startedAt: now, reading: walkFacts(source, { since: now - economicsWindows[window], fresh, maxPages, keep: everyone }) };
    const forget = () => { if (readings.get(key) === entry) readings.delete(key); };
    entry.reading.then(() => setTimeout(forget, sharedReadingMs).unref(), forget);
    readings.set(key, shared = entry);
  }
  const { facts, truncated } = await shared.reading;
  const allowed = new Set(teams);
  return { facts: facts.filter(entry => allowed.has(entry.workItem.team) && reaches(entry)), truncated };
}

/**
 * Reads the facts of every Work Item with activity inside the window, page by page up to `maxPages`, keeps the Teams
 * in `teams` and the Work Items `reaches` accepts, and measures them with `deliveryEconomics`. It says it truncated
 * when the bound stopped it.
 */
export async function readDeliveryEconomics(source: FactsSource, { window, teams, reaches, now = Date.now(), fresh = false, maxPages = economicsPageBound }: { window: EconomicsWindow; teams: readonly string[]; reaches?: FactsReach; now?: number; fresh?: boolean; maxPages?: number }): Promise<DeliveryEconomics> {
  const since = now - economicsWindows[window];
  const { facts, truncated } = await readInsightsFacts(source, { window, teams, reaches, now, fresh, maxPages });
  return deliveryEconomics(facts, { window, since, until: now, truncated });
}
