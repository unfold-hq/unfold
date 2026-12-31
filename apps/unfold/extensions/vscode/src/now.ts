import type { Core } from './core.js';
import type { PloegNow, PloegNowItem, PloegRunRow } from './ploeg-types.js';
import { plainTitle } from './status.ts';

/** What the status bar says: counts of review, needs-you and running work, and while exactly one Run runs, its Role and elapsed time. */
export function statusSummary(core: Core, now: PloegNow | undefined, at = Date.now()): { text: string; tooltip: string; warning: boolean; focus?: PloegRunRow } {
  const waiting = now?.waiting ?? [];
  const review = waiting.filter(item => nowGroup(item) === 'review').length;
  const needs = waiting.filter(item => nowGroup(item) === 'needs').length;
  const runs = now?.running ?? [];
  const focus = runs.length === 1 ? runs[0] : undefined;
  const live = focus ? `$(sync~spin) ${[focus.role, focus.startedAt ? core.elapsedClock(Math.max(0, (at - Date.parse(focus.startedAt)) / 1000)) : ''].filter(Boolean).join(' ')}` : runs.length ? `$(sync~spin) ${runs.length}` : '';
  const parts = [review ? `$(git-pull-request) ${review}` : '', needs ? `$(bell-dot) ${needs}` : '', live].filter(Boolean);
  const counts = [review ? `${review} ready for your review` : '', needs ? `${needs} need${needs === 1 ? 's' : ''} you` : '', runs.length ? `${runs.length} running` : ''].filter(Boolean);
  const detail = runs.slice(0, 5).map(run => `${plainTitle(run.workItemTitle) || `Work Item ${run.workItemId}`}: ${run.role}`);
  return { text: parts.length ? `$(layers) ${parts.join('  ')}` : '$(layers) Unfold', tooltip: [counts.length ? counts.join(' · ') : 'Nothing waits on you', ...detail].join('\n'), warning: needs > 0, focus };
}

/** Which Ploeg Work Items on Now raise a notification, as `unfold.notifications.workItems` sets it. */
export type WorkItemPolicy = 'all' | 'decisions-and-failures' | 'none';

export type NowGroup = 'review' | 'needs' | 'proposed' | 'running';

/** The number of a forge pull request in its URL, or undefined when the URL names none. */
export function pullRequestNumber(url: string | undefined): string | undefined {
  return /\/(?:pulls?|merge_requests)\/(\d+)\/?$/.exec(url ?? '')?.[1];
}

const ciDidNotPass = new Set(['failure', 'error']);

/** Which Now group a waiting Work Item belongs to. Stopped retrying is a Needs you item, as in the browser, and so is a pull request whose CI did not pass: it is not ready for review. */
export function nowGroup(item: Pick<PloegNowItem, 'state' | 'ci'>): NowGroup | undefined {
  if (item.state === 'awaiting_review') return item.ci && ciDidNotPass.has(item.ci.state) ? 'needs' : 'review';
  if (item.state === 'needs_human' || item.state === 'stale') return 'needs';
  if (item.state === 'proposed') return 'proposed';
  return undefined;
}

const groupStates: Partial<Record<NowGroup, string>> = { review: 'awaiting_review', needs: 'needs_human', proposed: 'proposed' };

/** Whether Ploeg holds more Work Items in a waiting group than the Now response lists, as the server reports in `truncatedStates`. */
export function groupTruncated(now: PloegNow | undefined, group: NowGroup): boolean {
  const state = groupStates[group];
  return Boolean(state && now?.truncatedStates?.includes(state));
}

/** How many Work Items wait on this person: ready for review, or needing them. */
export function waitingCount(now: PloegNow | undefined): number {
  return (now?.waiting ?? []).filter(item => ['review', 'needs'].includes(nowGroup(item) ?? '')).length;
}

/** The words of one waiting Work Item row: its title, the line beside it, the tooltip and what a screen reader says. */
export function describeItem(core: Core, item: PloegNowItem, demo: boolean): { label: string; description: string; heading: string; lines: string[]; accessible: string } {
  const meta = core.workItemState(item.state);
  const reason = core.listReason(item, { demo });
  const pr = pullRequestNumber(item.pullRequestUrl);
  const label = plainTitle(item.title) || `Work Item ${item.id}`;
  const description = [reason?.chip, pr ? `PR #${pr}` : '', item.state === 'proposed' && item.sourceTitle ? `from ${item.sourceTitle}` : '', item.team, demo ? 'illustration' : '', core.relative(item.updatedAt)].filter(Boolean).join(' · ');
  const settled = demo ? 'demo fixture, no model calls or spend' : `settled ${core.money(item.spentUsd ?? undefined)}`;
  const lines = [label, reason ? reason.sentence : meta.description ?? '', reason ? reason.action : '', `Team ${item.team} · ${item.attempts === 1 ? '1 attempt' : `${item.attempts} attempts`} · ${settled} · updated ${core.relative(item.updatedAt)}`].filter(Boolean);
  const state = reason?.code === 'ci_failed' ? 'Not ready for review' : meta.label;
  return { label, description, heading: reason ? `${state} · ${reason.chip}` : state, lines, accessible: `${label}, ${state}${reason ? `, ${reason.chip}` : ''}, team ${item.team}` };
}

/** The words of one running Run row. Cost is the gateway's reading so far, never settled spend, and a demo shows none. */
export function describeRun(core: Core, run: PloegRunRow, demo: boolean, now = Date.now()): { label: string; description: string; lines: string[] } {
  const elapsed = run.startedAt ? core.duration(Math.max(0, Math.round((now - Date.parse(run.startedAt)) / 1000))) : '';
  const observed = !demo && typeof run.observedUsd === 'number' ? run.observedUsd : undefined;
  const description = [run.role, run.round ? `Round ${run.round}` : '', run.team, elapsed, observed === undefined ? '' : `${core.money(observed)} so far`, demo ? 'illustration' : ''].filter(Boolean).join(' · ');
  const label = plainTitle(run.workItemTitle) || `Work Item ${run.workItemId}`;
  const lines = [label, `${run.role} is running${run.round ? ` in Round ${run.round}` : ''} for team ${run.team}${elapsed ? `, for ${elapsed}` : ''}.`, demo ? 'Demo fixture: no model calls or spend.' : observed === undefined ? `Cost so far: ${core.notReported}.` : `Observed at the gateway so far: ${core.money(observed)}. Not settled yet.`];
  return { label, description, lines };
}
