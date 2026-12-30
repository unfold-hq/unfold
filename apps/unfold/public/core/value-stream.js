import { dayKey, formatLocale, time } from './format.js';
import { accessWords } from './states.js';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const steps = [minute, 5 * minute, 15 * minute, 30 * minute, hour, 2 * hour, 3 * hour, 6 * hour, 12 * hour, day, 2 * day, 7 * day, 14 * day, 30 * day, 90 * day];
const groupOrder = ['ticket', 'status', 'shift', 'run', 'people', 'pullRequest', 'ci', 'environment'];
const shortDay = at => new Intl.DateTimeFormat(formatLocale() === 'nl' ? 'nl-NL' : undefined, { day: 'numeric', month: 'short' }).format(at);
const toMs = value => { const at = Date.parse(value ?? ''); return Number.isFinite(at) ? at : null; };

const sessionStates = new Set(['working', 'waiting', 'idle']);
const sessionHarness = { 'claude-code': 'Claude Code', opencode: 'OpenCode', codex: 'Codex', acp: 'ACP agent' };

/**
 * One lane per person and harness for the Linked Sessions people ran on a Work Item, each session a bar from when it was
 * linked to the Work Item (`linkedAt`, or its start when that is later or unknown) to its end (open while it still
 * works, waits or sits idle) that links to its page. Sessions without a start are left out.
 * @returns {{ key: string, group: 'people', label: string, sublabel: string, url: null, bars: object[], marks: object[] }[]}
 */
export function sessionLanes(sessions = []) {
  const lanes = new Map();
  for (const session of sessions ?? []) {
    const started = toMs(session.startedAt);
    if (started === null) continue;
    const person = session.mine ? 'You' : session.ownerName || 'Someone';
    const harness = sessionHarness[session.harness] ?? String(session.harness || 'Agent');
    const key = `people:${person}#${harness}`;
    const lane = lanes.get(key) ?? { key, group: 'people', label: person, sublabel: harness, url: null, bars: [], marks: [] };
    const open = sessionStates.has(session.state) && !session.endedAt;
    const commits = Array.isArray(session.commits) ? session.commits.length : 0;
    const start = new Date(Math.max(started, toMs(session.linkedAt) ?? started)).toISOString();
    const end = open ? null : new Date(Math.max(toMs(start), toMs(session.endedAt ?? session.lastSeenAt) ?? started)).toISOString();
    lane.bars.push({ start, end, label: session.displayTitle || session.title || `${harness} session`, detail: `${harness} session · ${commits} ${commits === 1 ? 'commit' : 'commits'}`, tone: session.state === 'waiting' ? 'attention' : open ? 'review' : 'neutral', waiting: session.state === 'idle', href: `#linked-session/${encodeURIComponent(session.id)}` });
    lanes.set(key, lane);
  }
  return [...lanes.values()];
}

/**
 * The lanes of a Work Item's value-stream chart: the server's tracker, pull request, CI and environment lanes with a
 * Shift lane, one lane per Role and, given `sessions`, one lane per person running Linked Sessions between them.
 * `runTone(run)` gives a Run bar's `{ tone, label }`. Bars that never started are left out; a bar whose `end` is null
 * still runs.
 * @returns {{ key: string, group: string, label: string, sublabel: string, url: string|null, bars: object[], marks: object[] }[]}
 */
export function streamLanes({ stream, shifts = [], runs = [], runTone, sessions = [] }) {
  const lanes = [...(stream?.lanes || [])];
  const opened = shifts.filter(shift => toMs(shift.openedAt) !== null).sort((a, b) => toMs(a.openedAt) - toMs(b.openedAt));
  if (opened.length) {
    lanes.push({
      key: 'shift', group: 'shift', label: 'Attempts', sublabel: `${opened.length} ${opened.length === 1 ? 'attempt' : 'attempts'}`, url: null, marks: [],
      bars: opened.map((shift, index) => ({ start: shift.openedAt, end: shift.closedAt, label: `Attempt ${index + 1}`, detail: `${shift.round} ${shift.round === 1 ? 'Round' : 'Rounds'}${shift.closedAt ? '' : ' · still open'}`, tone: shift.closedAt ? 'neutral' : 'live', waiting: true })),
    });
  }
  const started = runs.filter(run => toMs(run.startedAt) !== null).sort((a, b) => toMs(a.startedAt) - toMs(b.startedAt));
  const roles = [...new Set(started.map(run => run.role || 'agent'))];
  for (const role of roles) {
    const own = started.filter(run => (run.role || 'agent') === role);
    lanes.push({
      key: `run:${role}`, group: 'run', label: role, sublabel: own.some(run => run.writes) ? accessWords.writes : accessWords.reads, url: null, marks: [],
      bars: own.map(run => {
        const result = runTone(run);
        return { start: run.startedAt, end: run.state === 'running' ? null : run.finishedAt ?? run.startedAt, label: run.round ? `Round ${run.round}` : result.label, detail: result.label, tone: result.tone, waiting: false, runId: run.id };
      }),
    });
  }
  lanes.push(...sessionLanes(sessions));
  return lanes.sort((a, b) => groupOrder.indexOf(a.group) - groupOrder.indexOf(b.group));
}

/** The earliest and latest moment the lanes cover, with `now` as the end of anything still running; null without any moment. */
export function streamExtent(lanes, now) {
  const moments = lanes.flatMap(lane => [...lane.bars.flatMap(bar => [toMs(bar.start), bar.end === null ? now : toMs(bar.end)]), ...lane.marks.map(mark => toMs(mark.at))]).filter(at => at !== null);
  if (!moments.length) return null;
  const from = Math.min(...moments);
  const to = Math.max(...moments, lanes.some(lane => lane.bars.some(bar => bar.end === null)) ? now : -Infinity);
  return { from, to: Math.max(to, from + minute) };
}

/** The window the agents worked in: from the first Shift or Run to the end of the stream, padded by a twentieth on each side; null when there is no agent work. */
export function agentExtent(lanes, now) {
  const agents = lanes.filter(lane => lane.group === 'shift' || lane.group === 'run');
  const work = streamExtent(agents, now);
  const all = streamExtent(lanes, now);
  if (!work || !all) return null;
  const pad = Math.max(minute, (all.to - work.from) / 20);
  return { from: Math.max(all.from, work.from - pad), to: all.to + Math.min(pad, Math.max(0, now - all.to)) };
}

/** A moment as a short day and a clock time, as the first tick of a day reads. */
function dayAndTime(at) {
  return `${shortDay(at)} ${time(new Date(at).toISOString())}`;
}

/** Axis ticks for a window: at most about `most` (six by default), on whole minutes, hours or local days. */
export function streamTicks({ from, to }, most = 6) {
  const span = to - from;
  const step = steps.find(size => span / size <= most) ?? steps.at(-1);
  const offset = new Date(from).getTimezoneOffset() * minute;
  const first = Math.ceil((from - offset) / step) * step + offset;
  const ticks = [];
  let previousDay = '';
  for (let at = first; at <= to; at += step) {
    const today = dayKey(new Date(at).toISOString());
    const label = step >= day ? shortDay(at) : today !== previousDay ? dayAndTime(at) : time(new Date(at).toISOString());
    ticks.push({ at, share: ((at - from) / span) * 100, label });
    previousDay = today;
  }
  return ticks;
}

/**
 * The value stream's headline figures from its lanes: time since the task was created (or its lead time once
 * closed), the wait before the first Run, and the time spent in agents, CI, review and from merge to deploy. A figure
 * without a fact is null.
 */
export function streamStats(lanes, { stream, now }) {
  const sum = (group, keep = () => true) => {
    const bars = lanes.filter(lane => lane.group === group).flatMap(lane => lane.bars).filter(keep);
    if (!bars.length) return null;
    return bars.reduce((total, bar) => total + Math.max(0, (bar.end === null ? now : toMs(bar.end)) - toMs(bar.start)), 0) / 1000;
  };
  const created = toMs(stream?.trackerCreatedAt) ?? toMs(stream?.admittedAt);
  const extent = streamExtent(lanes, now);
  const firstRun = Math.min(...lanes.filter(lane => lane.group === 'run').flatMap(lane => lane.bars.map(bar => toMs(bar.start))));
  return {
    total: created !== null && extent ? (Math.max(extent.to, created) - created) / 1000 : null,
    closed: Boolean(stream?.closed),
    beforeFirstRun: created !== null && Number.isFinite(firstRun) ? Math.max(0, firstRun - created) / 1000 : null,
    agents: sum('run'),
    ci: sum('ci', bar => !bar.waiting),
    review: sum('pullRequest', bar => bar.label === 'In review'),
    deploy: sum('environment', bar => bar.end !== null),
  };
}
