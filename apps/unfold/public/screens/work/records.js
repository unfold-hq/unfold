import { escape, safeUrl } from '../../core/dom.js';
import { taskIdText, trackerName } from '../../core/trackers.js';
import { money, plural, duration } from '../../core/format.js';
import { elapsedTag } from '../../core/elapsed.js';
import * as ui from '../../core/ui.js';
import { outcomeOf, runState, failureReason, runFailure, unreportedOutcome, closeReasonLabel } from '../../core/states.js';
import { verdictOf } from '../../core/early-read.js';
import { heldByTracker, termTitle, trackerReference } from '../../core/terms.js';
import { changeRequest } from '../../core/change-request.js';
import { byTurn } from '../../core/hand-over.js';

const cancellable = new Set(['ingested', 'queued', 'leased']);

export const stopped = new Set(['needs_human', 'stale', 'done', 'withdrawn']);

const waitsOnAPerson = new Set(['needs_human', 'awaiting_review', 'stale']);

export const pullRequestPath = /\/(?:pulls?|merge_requests)\/(\d+)\/?$/;

export const byId = (a, b) => { try { const x = BigInt(a.id), y = BigInt(b.id); return x < y ? -1 : x > y ? 1 : 0; } catch { return String(a.id).localeCompare(String(b.id)); } };

export const newestFirst = (a, b) => byId(b, a);

export const amount = value => typeof value === 'number' && Number.isFinite(value);

export const seconds = (from, to) => { const start = Date.parse(from); const end = Date.parse(to); return Number.isFinite(start) && Number.isFinite(end) && end >= start ? (end - start) / 1000 : null; };

export const moneyText = value => escape(money(value));

export const repoName = target => target ? `${target.owner}/${target.repo}` : '';

const normalized = text => String(text ?? '').toLowerCase().replace(/^\s*illustrative[^:]*:\s*/, '').replace(/[“”"'’.,;:—–-]+/g, ' ').replace(/\s+/g, ' ').trim();

export const overlaps = (a, b) => { const x = normalized(a); const y = normalized(b); if (x.length < 12 || y.length < 12) return false; return x.includes(y.slice(0, 40)) || y.includes(x.slice(0, 40)); };

export const newTab = '<span class="sr-only"> (opens in a new tab)</span>';

/**
 * How a Work Item is referred to: the tracker key (`Vikunja #624`, `DEMO-8`), `From Run 53` for work an agent
 * created, or `#<id>` when nothing else is known, including a machine identifier no tracker shows a person.
 */
export function workItemRef(item) {
  const external = String(item?.externalId ?? '').trim();
  if (item?.provider === 'ploeg') { const run = /^run-(\d+)-\d+$/.exec(external); return run ? `From Run ${run[1]}` : `#${item.id}`; }
  if (!trackerReference(item)) return `#${item?.id ?? ''}`;
  const name = trackerName(item?.provider);
  return name ? `${name} ${taskIdText(item?.provider, external)}` : external;
}

export function latestShift(detail) {
  return detail.shifts?.[0] || detail.item.latestShift || null;
}

export function prLink(detail) {
  const runs = [...(detail.runs || [])].sort(newestFirst);
  const checkpoint = (detail.checkpoints || []).find(entry => safeUrl(entry.prUrl));
  const own = safeUrl(detail.item.ownWork?.pullRequest?.url);
  if (own && !detail.item.ownWork.handedOverAt) return own;
  const link = runs.flatMap(run => [...(run.links || [])].reverse()).find(entry => pullRequestPath.test(entry) && safeUrl(entry));
  return checkpoint?.prUrl || link || own || '';
}

export const failed = run => run.outcome === 'failed' || run.outcome === 'stuck' || Boolean(run.failureReason);

/**
 * Numbers the attempts at one job: Runs of the same Shift, Round, Role and access, oldest first. Only jobs Ploeg ran
 * more than once get an entry, and an agent that goes on where another one got stuck starts again at one.
 * `machineFailures` counts the earlier attempts that failed for an infrastructure reason, and `next` is the attempt that
 * followed this one, if any.
 * @returns {Map<string, { attempt: number, total: number, machineFailures: number, next: number | null }>}
 */
export function runAttempts(runs) {
  const jobs = new Map();
  for (const run of runs || []) {
    if (!run.shiftId) continue;
    const key = `${run.shiftId}:${run.round ?? 0}:${run.role ?? ''}:${run.writes ? 'w' : 'r'}`;
    if (!jobs.has(key)) jobs.set(key, []);
    jobs.get(key).push(run);
  }
  const attempts = new Map();
  for (const ordered of [...jobs.values()].flatMap(job => byTurn([...job].sort(byId)))) {
    if (ordered.length < 2) continue;
    let machineFailures = 0;
    ordered.forEach((run, index) => {
      attempts.set(String(run.id), { attempt: index + 1, total: ordered.length, machineFailures, next: index + 1 < ordered.length ? index + 2 : null });
      if (failureReason(run.failureReason)?.infra) machineFailures += 1;
    });
  }
  return attempts;
}

/** Whether Ploeg closed a Run before a worker started it, so it ran nothing and cost nothing. */
export function neverStarted(run) {
  return run.state === 'finished' && !run.startedAt;
}

/** What a Run of `detail` reported, as one state meta: the verdict of a reading Run, otherwise its outcome, otherwise its state. `label` is the short form and `title` the full one. */
export function runResult(run, detail = null) {
  if (run.state === 'stopped') return runState('stopped');
  if (run.state !== 'finished') return run.state === 'running' ? runState('running') : { ...runState('pending'), label: 'Waiting for a worker' };
  if (!run.writes && run.verdict) { const meta = verdictOf(run, detail); return { ...meta, label: meta.short, title: meta.label }; }
  if (run.outcome) { const meta = outcomeOf(run); return { ...meta, label: meta.short || meta.label, title: meta.label }; }
  if (run.failureReason) return { ...runFailure(run), tone: 'danger' };
  return unreportedOutcome(run);
}

export const capital = value => value ? value[0].toUpperCase() + value.slice(1) : value;

export function runSeconds(run, now) {
  if (run.state === 'running') return seconds(run.startedAt, new Date(now).toISOString());
  return seconds(run.startedAt, run.finishedAt);
}

export function runTime(run, now) {
  if (run.state === 'running') return elapsedTag(run.startedAt, now);
  const time = runSeconds(run, now);
  return time === null ? '' : `<span class="num">${escape(duration(time))}</span>`;
}

/** A readable label for a Run link: the pull request, merge request, issue or commit it points at, otherwise its host. */
export function linkLabel(url) {
  const safe = safeUrl(url);
  if (!safe) return '';
  const path = new URL(safe).pathname;
  if (pullRequestPath.test(path)) return changeRequest(safe).title;
  const issue = /\/issues\/(\d+)\/?$/.exec(path);
  if (issue) return `Issue #${issue[1]}`;
  if (/\/commits?\/[0-9a-f]{7,40}\/?$/i.test(path)) return `Commit ${path.split('/').filter(Boolean).at(-1).slice(0, 7)}`;
  return new URL(safe).host;
}

/**
 * Whether a cancel would change something: the Work Item waits for or holds a worker, its latest Shift is still open, a
 * Run has not finished, or it waits on a person while no tracker holds a task that could be closed instead.
 */
export function canStop(detail) {
  const shift = latestShift(detail);
  return cancellable.has(detail.item.state) || (waitsOnAPerson.has(detail.item.state) && !heldByTracker(detail.item)) || Boolean(shift && !shift.closedAt) || (detail.runs || []).some(run => run.state !== 'finished');
}

/**
 * Whether a cancel depends on the tracker task: the Work Item stopped, nothing of it is live, and a tracker holds its
 * task. Ploeg then withdraws it only when it can no longer read that task.
 */
export const settledByItsTask = detail => waitsOnAPerson.has(detail.item.state) && heldByTracker(detail.item) && !canStop(detail);

/** The session that drives this Work Item, newest first, from the sessions Unfold runs for the person. */
export function drivingSession(detail, sessions) {
  return (sessions || []).filter(session => String(session.execution?.workItemId ?? '') === String(detail.item.id)).sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))[0] || null;
}

export function betweenRuns(detail) {
  return detail.item.state === 'leased' && detail.runs.length > 0 && detail.runs.every(run => run.state === 'finished');
}

export const workItemLink = run => `<a href="#work/${escape(run.workItemId)}">${escape(run.title || `Work Item ${run.workItemId}`)}</a>`;

export function shiftMeter(shift, demo, label = 'Attempt budget') {
  return ui.meter({ settled: shift.spentUsd, reserved: shift.reservedUsd, authorized: shift.budgetUsd, demo, label });
}

export function shiftLine(shift) {
  const when = shift.closedAt ? `closed ${ui.timeAgo(shift.closedAt)}` : `opened ${ui.timeAgo(shift.openedAt)}`;
  return `<span title="${escape(termTitle('round'))}">${escape(plural(shift.round, 'Round'))}</span> · ${when} · ${escape(closeReasonLabel(shift.closeReason))}`;
}

export const viewerOf = model => model.userId ? { id: model.userId, role: model.userRole } : null;
