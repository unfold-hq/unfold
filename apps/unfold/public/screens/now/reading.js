import * as format from '../../core/format.js';
import { verdict as verdictMeta, runFailure, runFailureText, stoppedWorkIds } from '../../core/states.js';
import { waitingGroup, failedRunsFault } from '../../core/reasons.js';
import { withTaskVerdicts } from '../../core/early-read.js';
import { onePerPullRequest } from '../../core/pull-request-rows.js';
import { answeredAlerts, offCourseRuns } from '../../core/off-course.js';
import { urgentFirst } from '../../core/urgency.js';

/** How many finished Runs the Now page lists; the rest are one link away on Runs. */
export const recentLimit = 6;

/** How many Runs one page of `GET /api/ploeg/runs` holds, which is what Now receives per Run group: the demo pages by 10, a live Ploeg by 25. */
export const runPage = { demo: 10, live: 25 };

/**
 * Whether a Run group of the Now response may hold more Runs than it lists: the server says so (`<group>Truncated`),
 * or, when it does not, the list fills a whole page.
 * @param {object} data
 * @param {'recent'|'running'} group
 * @returns {boolean}
 */
export function mayHoldMore(data, group) {
  const flag = data?.[`${group}Truncated`];
  if (typeof flag === 'boolean') return flag;
  const list = Array.isArray(data?.[group]) ? data[group] : [];
  return list.length >= (data?.demo ? runPage.demo : runPage.live);
}

/**
 * Whether the Now response lists fewer Work Items in `state` than Ploeg holds: the server read that state up to its cap
 * (`truncatedStates`).
 * @param {object} data
 * @param {string} state
 * @returns {boolean}
 */
export function stateTruncated(data, state) {
  return Array.isArray(data?.truncatedStates) && data.truncatedStates.includes(state);
}

export const waitingStates = ['awaiting_review', 'needs_human', 'proposed'];

export const amount = value => typeof value === 'number' && Number.isFinite(value);

export const moment = value => { const time = typeof value === 'number' ? value : Date.parse(value ?? ''); return Number.isFinite(time) ? time : null; };

const after = (value, since) => since !== null && moment(value) !== null && moment(value) > since;

function sinceText(start, now) {
  const clock = format.time(start);
  if (format.date(start) === format.date(now)) return clock;
  if (format.date(start) === format.date(now - 86400000)) return `yesterday ${clock}`;
  return format.dateTime(start);
}

/**
 * Names the start of a digest period: "Since 09:12" today, "Since yesterday 22:10", otherwise
 * "Since 28-09-2026 22:10". Empty for a missing or invalid moment.
 * @param {string|number|null} since
 * @param {number} [now]
 * @returns {string}
 */
export function sinceLabel(since, now = Date.now()) {
  const start = moment(since);
  return start === null ? '' : `Since ${sinceText(start, now)}`;
}

/**
 * Counts what changed after `since` in a `GET /api/ploeg/now` response: Work Items that became ready for
 * review or started needing you (by `updatedAt`), proposals created, and finished Runs. A group that failed
 * to load counts as null. `finishedCapped` is true when every listed Run is newer and the list may hold more
 * (see `mayHoldMore`), so the real number may be higher.
 * @param {object} data
 * @param {string|null} since
 * @returns {{ review: number|null, needsYou: number|null, proposed: number|null, finished: number|null, finishedCapped: boolean }}
 */
export function digestCounts(data, since) {
  const start = moment(since);
  const waiting = !data?.errors?.waiting && Array.isArray(data?.waiting) ? data.waiting : null;
  const recent = !data?.errors?.recent && Array.isArray(data?.recent) ? data.recent : null;
  const fresh = (group, field = 'updatedAt') => waiting ? waiting.filter(entry => ['awaiting_review', 'needs_human', 'proposed'].includes(entry.state) && waitingGroup(entry) === group && after(entry[field], start)).length : null;
  const finished = recent ? recent.filter(run => after(run.finishedAt, start)).length : null;
  const finishedCapped = Boolean(recent?.length) && finished === recent.length && mayHoldMore(data, 'recent');
  return { review: fresh('review'), needsYou: fresh('needs'), proposed: fresh('proposed', 'createdAt'), finished, finishedCapped };
}

/** The ids on screen: every waiting Work Item and finished Run of `data`. */
export function shownIds(data) {
  return { waiting: new Set((data?.waiting || []).map(entry => entry.id)), recent: new Set((data?.recent || []).map(run => run.id)) };
}

/**
 * Keeps the list still during a live refresh: waiting Work Items and finished Runs that `shown` does not
 * list yet are held back and counted, rows already on screen update in place and rows that left disappear.
 * `shown` null shows everything. A group that shows nothing yet takes new rows directly: reviews, proposals and what
 * needs a person each count as a group, so a pull request never hides behind a button in an empty list. A repair of a
 * pull request that is on screen takes that row's place at once.
 * @param {object|null} data
 * @param {{ waiting: Set<string>, recent: Set<string> }|null} shown
 * @returns {{ data: object|null, held: { waiting: number, recent: number } }}
 */
export function visibleNow(data, shown) {
  if (!data || !shown) return { data, held: { waiting: 0, recent: 0 } };
  const keep = (list, ids) => {
    const rows = Array.isArray(list) ? list : [];
    const onScreen = entry => ids.has(entry.id) || Boolean(entry.samePullRequest?.some(other => ids.has(other.id)));
    if (!rows.some(onScreen)) return { rows, held: 0 };
    const visible = rows.filter(onScreen);
    return { rows: visible, held: rows.length - visible.length };
  };
  const pullRequests = onePerPullRequest(Array.isArray(data.waiting) ? data.waiting : []);
  const grouped = Object.values(Object.groupBy(pullRequests, entry => waitingGroup(entry))).map(rows => keep(rows, shown.waiting));
  const inPlace = new Set(grouped.flatMap(group => group.rows));
  const waiting = { rows: pullRequests.filter(entry => inPlace.has(entry)), held: grouped.reduce((sum, group) => sum + group.held, 0) };
  const recent = keep(data.recent, shown.recent);
  return { data: { ...data, waiting: waiting.rows, recent: recent.rows }, held: { waiting: waiting.held, recent: recent.held } };
}

/** Finished Runs newest first by the moment they finished; Runs without a finish time keep their order at the end. */
export function byFinish(runs) {
  return (runs || []).map((run, index) => ({ run, index, at: moment(run.finishedAt) })).sort((a, b) => (b.at ?? -Infinity) - (a.at ?? -Infinity) || a.index - b.index).map(entry => entry.run);
}

/** Waiting Work Items, urgent ones first, then newest first by the moment they started waiting: created for a proposal, last updated otherwise; Work Items without that time keep their order at the end. */
export function byWaitingSince(entries) {
  return (entries || []).map((entry, index) => ({ entry, index, at: moment(entry.state === 'proposed' ? entry.createdAt : entry.updatedAt) })).sort((a, b) => urgentFirst(a.entry, b.entry) || (b.at ?? -Infinity) - (a.at ?? -Infinity) || a.index - b.index).map(item => item.entry);
}

export function latestVerdict(entry, runs) {
  const run = byFinish(withTaskVerdicts(runs)).find(candidate => candidate.workItemId === entry.id && !candidate.shadow && candidate.verdict && candidate.verdict !== 'none' && !candidate.verdict.startsWith('task_'));
  const said = run?.verdict || entry.pullRequest?.agentVerdict;
  return said ? verdictMeta(said) : null;
}

const firstSentence = text => {
  const line = String(text ?? '').split('\n').map(part => part.trim()).find(Boolean) || '';
  const end = /[.!?](?=\s|$)/.exec(line);
  return end ? line.slice(0, end.index + 1) : line;
};

export function staleCount(view) {
  if (view.data.waiting.some(entry => entry.state === 'stale')) return 0;
  const stale = view.summary?.data?.totals?.workItems?.stale;
  return amount(stale) ? stale : 0;
}

/**
 * The Work Items in flight that no running Run stands for: queued or received ones waiting for a worker, and leased
 * ones between two Runs. Each comes once, in the order Ploeg listed them. Null when the active group failed to load.
 * @param {object} data A `GET /api/ploeg/now` response.
 * @returns {object[] | null}
 */
export function waitingToRun(data) {
  if (data?.errors?.active) return null;
  const running = new Set((data?.errors?.running ? [] : data?.running || []).map(run => String(run.workItemId)));
  const seen = new Set();
  return (Array.isArray(data?.active) ? data.active : []).filter(entry => {
    const id = String(entry?.id ?? '');
    if (!id || running.has(id) || seen.has(id) || !['ingested', 'queued', 'leased'].includes(entry.state)) return false;
    seen.add(id);
    return true;
  });
}

/**
 * Splits the running Runs of a Now response into the ones that work and the leftovers: Runs Ploeg still marks running
 * although it stopped their Work Item (`needs_human`), so they hold budget without working. A Work Item keeps its
 * first leftover Run. With the waiting group missing every Run counts as working.
 * @param {object} data A `GET /api/ploeg/now` response.
 * @returns {{ working: object[], leftover: Map<string, object> }}
 */
export function splitRunning(data) {
  const runs = Array.isArray(data?.running) ? data.running : [];
  const stopped = stoppedWorkIds(data);
  const leftover = new Map();
  const working = [];
  for (const run of runs) {
    const id = String(run?.workItemId ?? '');
    if (!stopped.has(id)) { working.push(run); continue; }
    if (!leftover.has(id)) leftover.set(id, run);
  }
  return { working, leftover };
}

/**
 * Whether the Now page currently shows a "Try again" button: the page failed, a refresh failed over older
 * data, or one of its groups failed. The page's own Refresh button stays hidden while one is on screen.
 * @param {object} input `state.now`.
 * @returns {boolean}
 */
export function offersRetry(input) {
  if (input?.error) return !['ploeg_unconfigured', 'ploeg_scope'].includes(input.error.code) || Boolean(input.data);
  const errors = input?.data?.errors || {};
  return Boolean(errors.waiting || errors.running || errors.recent || errors.refused);
}

/**
 * The counts of the loop, from one reading of the Now response: `decide` (pull requests and proposals waiting on you),
 * `stuck` (Work Items Ploeg stopped on), `refused` (tasks Ploeg could not start), `stale` (Work Items that stopped
 * retrying, from the summary), `offCourse` (running agents that need a person), `running` (running Runs and Work Items
 * waiting to run). `needYou` adds decide, stuck, refused and offCourse, the same number the Now badge shows. A group Ploeg could not list is null.
 * @param {object} view `state.now` with `data` normalised.
 * @returns {{ decide: number|null, stuck: number|null, refused: number|null, stale: number, offCourse: number, running: number|null, needYou: number|null }}
 */
export function loopCounts(view) {
  const data = view.data;
  const waiting = data.errors?.waiting ? null : data.waiting;
  const decide = waiting ? waiting.filter(entry => ['review', 'proposed'].includes(waitingGroup(entry))).length : null;
  const stuck = waiting ? waiting.filter(entry => waitingGroup(entry) === 'needs').length : null;
  const stale = waiting ? staleCount(view) : 0;
  const refused = data.errors?.refused ? null : data.refused.length;
  const running = data.errors?.running ? null : data.running.length + (waitingToRun(data)?.length ?? 0);
  const offCourse = offCourseRuns(data, answeredAlerts).length;
  const needYou = decide === null || stuck === null ? null : decide + stuck + (refused ?? 0) + offCourse;
  return { decide, stuck, refused, stale, offCourse, running, needYou };
}

export function unsnoozed(leftover, quiet) {
  const hidden = new Set(quiet.snoozed.filter(item => item.kind === 'work').map(item => String(item.entry.id)));
  return hidden.size ? new Map([...leftover].filter(([id]) => !hidden.has(id))) : leftover;
}

export function failures(runs) {
  const failed = new Map();
  for (const run of byFinish(runs)) {
    if (run.outcome !== 'failed' || run.shadow) continue;
    const key = String(run.workItemId);
    failed.set(key, [...(failed.get(key) || []), run]);
  }
  return new Map([...failed].map(([key, list]) => {
    const [run] = list;
    return [key, { label: runFailure(run)?.label || 'Failed', text: firstSentence(runFailureText(run).reason), ...failedRunsFault(list), role: run.role || '', round: run.round || null, count: list.length }];
  }));
}
