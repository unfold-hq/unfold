
const toMs = value => { if (typeof value === 'number') return Number.isFinite(value) ? value : null; const at = Date.parse(value ?? ''); return Number.isFinite(at) ? at : null; };
const openStates = new Set(['working', 'waiting', 'idle']);
const overlap = (a, b) => Math.max(0, Math.min(a.to, b.to) - Math.max(a.from, b.from));
const touches = (a, b) => a.from <= b.to && b.from <= a.to;

/**
 * The attempts (Shifts) of a Work Item as time windows, oldest first, numbered as the value stream numbers them. An
 * open Shift runs until `now`.
 * @param {object} detail A `GET /api/ploeg/work-items/<id>` response.
 * @param {number} now Epoch milliseconds.
 * @returns {{ id: string, attempt: number, from: number, to: number, open: boolean, branch: string }[]}
 */
export function shiftWindows(detail, now) {
  return (detail?.shifts ?? []).filter(shift => toMs(shift.openedAt) !== null).sort((a, b) => toMs(a.openedAt) - toMs(b.openedAt)).map((shift, index) => ({
    id: String(shift.id), attempt: index + 1, from: toMs(shift.openedAt), to: shift.closedAt ? Math.max(toMs(shift.closedAt) ?? now, toMs(shift.openedAt)) : now, open: !shift.closedAt, branch: String(shift.branch ?? ''),
  }));
}

/**
 * The Rounds of each attempt as time windows: from the first Run of the Round starting to the last one finishing, or
 * `now` while one still runs. A Round without a started Run has no window.
 * @returns {{ shiftId: string, round: number, from: number, to: number, runIds: string[] }[]}
 */
export function roundWindows(detail, now) {
  const rounds = new Map();
  for (const run of detail?.runs ?? []) {
    const from = toMs(run.startedAt);
    if (from === null || !run.round) continue;
    const to = run.state === 'running' ? now : toMs(run.finishedAt) ?? from;
    const key = `${run.shiftId ?? ''}#${run.round}`;
    const known = rounds.get(key) ?? { shiftId: String(run.shiftId ?? ''), round: Number(run.round), from, to, runIds: [] };
    known.from = Math.min(known.from, from);
    known.to = Math.max(known.to, to);
    known.runIds.push(String(run.id));
    rounds.set(key, known);
  }
  return [...rounds.values()].sort((a, b) => a.from - b.from);
}

/**
 * When a Linked Session took part in the Work Item: from when it was linked to it (`linkedAt`), or its start when it
 * was linked before it started or the link time is unknown, to its end, to `now` while it still works, waits or sits
 * idle, or to when it was last heard from once stale. Null without a start.
 * @returns {{ from: number, to: number, open: boolean } | null}
 */
export function sessionWindow(session, now) {
  const started = toMs(session?.startedAt);
  if (started === null) return null;
  const from = Math.max(started, toMs(session.linkedAt) ?? started);
  const open = openStates.has(session.state) && !session.endedAt;
  const to = open ? now : toMs(session.endedAt) ?? toMs(session.lastSeenAt) ?? from;
  return { from, to: Math.max(from, to), open };
}

/**
 * Where one Linked Session sits in a Work Item's story, derived from time alone and never stored: the attempt whose
 * open window it overlaps most (`during`), and in it the Round it overlaps most, or none when it fell between Rounds.
 * A session that overlaps no attempt sits `before` the first, `after` the last, or `between` two (after `shiftId`);
 * on a Work Item without attempts it is `alone`. `overlaps` lists the Runs of the Work Item that ran while it was open.
 * @param {object} session A presented Linked Session.
 * @param {object} detail The Work Item detail.
 * @param {number} now Epoch milliseconds.
 * @returns {{ sessionId: string, place: 'during'|'before'|'between'|'after'|'alone'|'unknown', shiftId: string|null, attempt: number|null, round: number|null, overlaps: { runId: string, role: string, round: number }[] }}
 */
export function attachSession(session, detail, now) {
  const window = sessionWindow(session, now);
  const empty = { sessionId: String(session?.id ?? ''), place: 'unknown', shiftId: null, attempt: null, round: null, overlaps: [] };
  if (!window) return empty;
  const runs = (detail?.runs ?? []).filter(run => toMs(run.startedAt) !== null);
  const overlaps = runs.filter(run => touches(window, { from: toMs(run.startedAt), to: run.state === 'running' ? now : toMs(run.finishedAt) ?? toMs(run.startedAt) }))
    .map(run => ({ runId: String(run.id), role: String(run.role || 'agent'), round: Number(run.round) || 0 }));
  const shifts = shiftWindows(detail, now);
  if (!shifts.length) return { ...empty, place: 'alone', overlaps };
  const ranked = shifts.map(shift => ({ shift, share: overlap(window, shift) })).filter(entry => entry.share > 0 || touches(window, entry.shift)).sort((a, b) => b.share - a.share || a.shift.from - b.shift.from);
  if (!ranked.length) {
    if (window.to < shifts[0].from) return { ...empty, place: 'before', overlaps };
    const previous = shifts.filter(shift => shift.to < window.from).at(-1);
    return previous === shifts.at(-1) ? { ...empty, place: 'after', shiftId: previous.id, attempt: previous.attempt, overlaps } : { ...empty, place: 'between', shiftId: previous?.id ?? null, attempt: previous?.attempt ?? null, overlaps };
  }
  const shift = ranked[0].shift;
  const round = roundWindows(detail, now).filter(entry => entry.shiftId === shift.id && touches(window, entry)).sort((a, b) => overlap(window, b) - overlap(window, a) || a.from - b.from)[0];
  return { sessionId: empty.sessionId, place: 'during', shiftId: shift.id, attempt: shift.attempt, round: round?.round ?? null, overlaps };
}

/** Where a session sits, in words: `During attempt 2, Round 3`, `Before Ploeg's first attempt`, `Between attempts 1 and 2`. */
export function attachmentWords(attached) {
  if (attached.place === 'during') return `During attempt ${attached.attempt}${attached.round ? `, Round ${attached.round}` : ', between Rounds'}`;
  if (attached.place === 'before') return 'Before Ploeg’s first attempt';
  if (attached.place === 'after') return `After Ploeg’s last attempt (${attached.attempt})`;
  if (attached.place === 'between') return attached.attempt ? `Between attempts ${attached.attempt} and ${attached.attempt + 1}` : 'Between attempts';
  if (attached.place === 'alone') return 'Ploeg has not started an attempt';
  return '';
}

