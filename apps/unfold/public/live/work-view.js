import { safeUrl } from '../core/dom.js';
import { openTaskLabel, taskIdText, trackerOf } from '../core/trackers.js';
import { closeReasonLabel } from '../core/states.js';
import { liveSentence } from './parts.js';
import { collisionSentence, collisions, collisionsOf, runningRunsOf } from '../core/collisions.js';
import { detailQuestions, takesNotes } from '../core/blackboard.js';
import { linkedWaitReason } from '../core/linked-waiting.js';
import { attachSession, attachmentWords, workTracks } from '../core/session-tracks.js';

const harnesses = Object.freeze({ 'claude-code': 'Claude Code', claude_code: 'Claude Code', opencode: 'OpenCode', codex: 'Codex', openhands: 'OpenHands', cursor: 'Cursor' });

/** The gap in seconds after which a timeline folds the quiet time between two entries shut. */
export const foldGapSeconds = 10 * 60;

const toMs = value => { const at = typeof value === 'number' ? value : Date.parse(value ?? ''); return Number.isFinite(at) ? at : null; };
const isAmount = value => typeof value === 'number' && Number.isFinite(value);
const initial = name => String(name || '?').trim().split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase() || '?';
const heading = /^#{1,6}\s*(.+)$/;
const boldLine = /^\*\*([^*]+)\*\*:?$/;
const namesConditions = /^(?:acceptance|done when|definition of done|verification|acceptatie|klaar als|klaar wanneer|definitie van klaar|verificatie)/i;
const listItem = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.+)$/;
const plainTitle = /^([^:]{1,40}):$/;
const doneSentence = /^(?:done when|klaar als|klaar wanneer)[\s:]+(.{3,})$/i;
const capital = text => `${text[0].toUpperCase()}${text.slice(1)}`;

function saidDone(lines) {
  const conditions = lines.flatMap(line => doneSentence.exec(line.trim())?.[1] ?? []).map(capital);
  return { text: lines.filter(line => !doneSentence.test(line.trim())).join('\n').replace(/\n{3,}/g, '\n\n').trim(), conditions };
}

function sectionEnd(lines, start) {
  const title = lines[start].trim();
  const [bold, plain] = [boldLine.test(title), plainTitle.test(title)];
  const listed = plain ? lines.findIndex((line, index) => index > start && listItem.test(line)) : -1;
  const next = lines.findIndex((line, index) => {
    if (index <= start || !line.trim()) return false;
    if (/^#{1,6}\s/.test(line.trim()) || ((bold || plain) && boldLine.test(line.trim()))) return true;
    return plain && index > listed && !listItem.test(line) && !/^\s/.test(line);
  });
  return next < 0 ? lines.length : next;
}

/**
 * The brief of a Work Item and the acceptance conditions it lists: the list items under the first heading that names
 * acceptance, done-when, the definition of done or verification, in English or Dutch. A line that is
 * bold from start to end counts as a heading, and so does a short line that names them and ends in a colon. The text
 * leaves that section out when it holds nothing but the list. Without such a heading, a line that begins with "Done
 * when" or its Dutch counterpart is a condition, and leaves the text as well.
 * @param {string} text Markdown.
 * @returns {{ text: string, conditions: string[] }}
 */
export function briefOf(text) {
  const source = String(text ?? '').trim();
  const lines = source.split('\n');
  const titleOf = line => (heading.exec(line.trim()) ?? boldLine.exec(line.trim()) ?? plainTitle.exec(line.trim()))?.[1].trim() ?? '';
  const start = lines.findIndex(line => namesConditions.test(titleOf(line)));
  if (start < 0) return lines.some(line => doneSentence.test(line.trim())) ? saidDone(lines) : { text: source, conditions: [] };
  const end = sectionEnd(lines, start);
  const section = lines.slice(start + 1, end).filter(line => line.trim());
  const conditions = section.flatMap(line => listItem.exec(line)?.[1].trim() ?? []);
  if (conditions.length < section.length || !conditions.length) return { text: source, conditions };
  return { text: [lines.slice(0, start), lines.slice(end)].map(part => part.join('\n').trim()).filter(Boolean).join('\n\n'), conditions };
}

function origin(detail, session) {
  const item = detail.item;
  if (session) return { kind: 'unfold', label: `Started in Unfold${session.ownerName ? ` by ${session.ownerName}` : ''}`, by: session.ownerName || '', initials: initial(session.ownerName || 'Unfold'), sessionId: session.id };
  if (item.parentId || item.followUpOf) return { kind: 'follow-up', label: `Follow-Up of #${item.parentId ?? item.followUpOf}`, by: '', initials: 'F', sessionId: null };
  if (item.provider === 'manual') return { kind: 'unfold', label: 'Started in Unfold', by: '', initials: 'U', sessionId: null };
  const provider = trackerOf(item.provider)?.label ?? String(item.provider ?? 'Tracker');
  return { kind: 'tracker', label: `From ${provider} ${taskIdText(item.provider, item.externalId)}`, by: '', initials: provider[0] ?? 'T', sessionId: null };
}

function conditionsOf(brief, proofs) {
  return brief.conditions.map((text, index) => {
    const found = proofs.filter(proof => proof.condition === index);
    const state = found.some(proof => proof.state === 'proven') ? 'proven' : found.some(proof => proof.state === 'claimed') ? 'claimed' : found.some(proof => proof.state === 'running') ? 'running' : 'open';
    return { index, text, state, proofs: found.map(proof => proof.label), note: found.find(proof => proof.note)?.note ?? '' };
  });
}

function runEntry(run) {
  const ending = run.state === 'running' ? 'live' : run.machine ? 'machine' : run.status === 'failed' || run.status === 'stuck' ? 'failed' : run.status === 'cancelled' ? 'cancelled' : run.status === 'pending' ? 'pending' : run.outcome === 'yielded' ? 'taken' : 'done';
  return { kind: 'run', move: null, stepless: run.stepless === true, at: run.startedAt, end: run.finishedAt, id: run.id, n: run.n, attempt: run.attempt, role: run.role, writes: run.writes, ending, seconds: run.seconds, costUsd: run.costUsd, tokensIn: run.tokensIn, failure: run.failure?.label ?? '', verdict: run.verdict, said: run.said ?? '', cause: run.cause ?? '' };
}

function burstsOf(entries) {
  const out = [];
  for (const entry of entries) {
    const last = out.at(-1);
    const same = last?.kind === 'run' && entry.kind === 'run' && last.ending === 'machine' && entry.ending === 'machine' && last.role === entry.role && last.attempt === entry.attempt;
    if (!same) { out.push(entry.kind === 'run' ? { ...entry, count: 1, firstN: entry.n, members: [{ id: entry.id, n: entry.n }] } : entry); continue; }
    out[out.length - 1] = { ...last, id: entry.id, members: [...last.members, { id: entry.id, n: entry.n }], end: entry.end, seconds: last.seconds + entry.seconds, costUsd: last.costUsd === null && entry.costUsd === null ? null : (last.costUsd ?? 0) + (entry.costUsd ?? 0), n: entry.n, count: last.count + 1 };
  }
  return out;
}

function answersOf(detail) {
  const given = (detail.events ?? []).filter(event => event.action === 'question.answered').sort((a, b) => (toMs(a.at) ?? 0) - (toMs(b.at) ?? 0));
  const answered = detailQuestions(detail).filter(question => question.to === 'person' && question.answer);
  const paired = given.length === answered.length;
  return given.map((event, index) => ({ kind: 'reply', at: toMs(event.at), who: event.actorName || 'Someone', role: paired ? answered[index].role : '', question: paired ? answered[index].text : '', text: paired ? answered[index].answer : '' }));
}

function readerAfter(live, at) {
  const run = live.runs.find(each => each.startedAt !== null && at !== null && each.startedAt >= at) ?? null;
  return run ? { role: run.role, n: run.n, attempt: run.attempt, at: run.startedAt } : null;
}

function notesOf(live, detail) {
  return (detail.events ?? []).filter(event => event.action === 'operator.note.added').map(event => ({ kind: 'note', at: toMs(event.at), who: event.actorName || 'Someone', readBy: readerAfter(live, toMs(event.at)) }));
}

function entriesOf(live, { detail, brief, asks, context, linked, messages, origin: from, session }) {
  const list = [];
  const created = toMs(detail.item.createdAt);
  list.push({ kind: 'brief', at: created, who: from.by || (from.kind === 'unfold' ? 'Someone' : 'The tracker'), text: brief.text, conditions: brief.conditions.length });
  for (const attempt of live.attempts) list.push({ kind: 'admit', at: attempt.openedAt, attempt: attempt.n, budgetUsd: attempt.budgetUsd });
  for (const attempt of live.unstarted ?? []) list.push({ kind: 'unstarted', at: attempt.openedAt, end: attempt.closedAt, reason: attempt.closeReason ? closeReasonLabel(attempt.closeReason) : '', withdrawn: attempt.closeReason.startsWith('withdrawn') });
  const move = live.moves.findLast(each => each.live) ?? null;
  for (const run of live.runs) if (run.startedAt !== null) list.push({ ...runEntry(run), move: run.state === 'running' && move && run.id === live.followed?.id ? { title: move.title, calls: move.calls.length } : null });
  for (const file of context?.items ?? []) list.push({ kind: 'context', at: toMs(file.addedAt), who: file.addedBy || 'Someone', name: file.name, note: file.note || '', steering: file.phase === 'while_steering' });
  for (const ask of asks?.items ?? []) list.push({ kind: 'ask', at: toMs(ask.createdAt), who: ask.askerName || 'Someone', question: ask.question, answer: ask.status === 'answered' ? ask.answer : '', status: ask.status, fromRecord: ask.source === 'record', costUsd: isAmount(ask.costUsd) ? ask.costUsd : null });
  for (const message of messages) {
    const at = toMs(message.at);
    const flying = live.runs.find(run => run.startedAt !== null && at !== null && run.startedAt <= at && (run.finishedAt === null || run.finishedAt > at)) ?? null;
    list.push({ kind: 'steer', at, who: message.by || 'You', text: message.text, flying: flying ? { role: flying.role, n: flying.n, attempt: flying.attempt } : null, readBy: readerAfter(live, at) });
  }
  list.push(...answersOf(detail), ...session ? [] : notesOf(live, detail));
  for (const session of linked?.sessions ?? []) list.push({ kind: 'linked', at: toMs(session.lastSeenAt ?? session.startedAt), who: session.ownerName || 'Someone', harness: harnesses[session.harness] ?? String(session.harness ?? 'Agent'), branch: session.branch || '', commits: Array.isArray(session.commits) ? session.commits.length : Number(session.commits) || 0, state: session.state || '', place: attachmentWords(attachSession(session, detail, live.now)) });
  const ordered = burstsOf(list.filter(entry => entry.at !== null).sort((a, b) => a.at - b.at));
  const firstRun = live.runs.find(run => run.startedAt !== null)?.startedAt ?? null;
  const withFolds = [];
  let busyUntil = null;
  let previous = null;
  for (const entry of ordered) {
    if (busyUntil !== null && (entry.at - busyUntil) / 1000 >= foldGapSeconds) {
      const waiting = firstRun === null || entry.at <= firstRun;
      const reason = previous?.kind === 'unstarted' ? previous.withdrawn ? 'Off the Team’s queue until it was handed back' : 'Until Ploeg opened the next attempt' : waiting ? 'Waiting for a worker' : 'Between Runs';
      withFolds.push({ kind: 'fold', at: busyUntil, seconds: Math.round((entry.at - busyUntil) / 1000), reason });
    }
    previous = entry;
    const until = entry.kind === 'run' && entry.ending === 'live' ? live.now : entry.end ?? entry.at;
    busyUntil = Math.max(busyUntil ?? until, until);
    withFolds.push(entry);
  }
  return withFolds;
}

function decisionsOf(live, { detail, session, linked, sentence }) {
  const list = [];
  if (live.state === 'needs_human' || live.state === 'stale') list.push({ kind: 'stop', tone: live.state === 'stale' ? 'severe' : 'attention', title: sentence.head, detail: sentence.sub });
  if (live.state === 'awaiting_review') list.push({ kind: 'review', tone: 'review', title: sentence.head, detail: sentence.sub, pullRequest: live.pullRequest });
  if (session && session.status === 'waiting_input') list.push({ kind: 'session', tone: 'attention', title: 'An agent asked you something', detail: 'Answer it on this page; the Run waits until you do.', sessionId: session.id });
  for (const each of linked?.sessions ?? []) if (each.state === 'waiting') list.push({ kind: 'linked', tone: 'attention', title: each.mine ? linkedWaitReason(each).sentence : `${each.ownerName || 'Someone'}’s ${harnesses[each.harness] ?? 'agent'} session waits for them`, detail: `${harnesses[each.harness] ?? 'An agent'} on ${each.branch || 'its branch'}. Unfold does not run it, so answer it where it runs.`, sessionId: each.id });
  for (const clash of collisionsOf(collisions({ sessions: linked?.sessions ?? [], runs: runningRunsOf(detail) }), { workItemId: detail.item.id })) {
    const first = clash.members.find(member => member.kind === 'session');
    list.push({ kind: 'collision', tone: 'attention', title: collisionSentence(clash), detail: 'Their edits and pushes can overwrite each other. Stop or pause one, or move it to its own branch.', sessionId: first.id });
  }
  return list;
}

function rolesOf(live) {
  const roles = new Map();
  for (const run of live.runs) {
    const seat = roles.get(run.role) ?? { role: run.role, agent: '', initials: initial(run.role), runs: 0, lost: 0, seconds: 0, costUsd: null, writes: run.writes, status: 'done', live: false };
    seat.runs += 1;
    if (run.agent) seat.agent = run.agent;
    if (run.machine) seat.lost += 1;
    seat.seconds += run.seconds;
    if (run.costUsd !== null) seat.costUsd = (seat.costUsd ?? 0) + run.costUsd;
    seat.status = run.state === 'running' ? 'live' : run.machine ? 'machine' : run.status;
    seat.live = run.state === 'running';
    roles.set(run.role, seat);
  }
  return [...roles.values()];
}

function leaseOf(live) {
  if (!live.lease) return { state: live.runs.some(run => run.failure?.key === 'lease_lost') ? 'lost' : 'free', holder: null, branch: live.branch, secondsLeft: null, share: null };
  const total = live.lease.expiresAt !== null && live.lease.renewedAt !== null ? Math.max(1, (live.lease.expiresAt - live.lease.renewedAt) / 1000) : null;
  const left = live.lease.secondsLeft;
  return { state: left !== null && left <= 0 ? 'expired' : 'held', holder: live.running?.role ?? null, branch: live.branch, secondsLeft: left, share: total !== null && left !== null ? Math.max(0, Math.min(1, left / total)) : null };
}

function tapeOf(live, asks) {
  const segments = live.runs.filter(run => run.costUsd !== null && run.costUsd > 0).map(run => ({ kind: run.state === 'running' ? 'live' : run.machine ? 'lost' : 'run', usd: run.costUsd, label: `${run.role} · Run ${run.n}${run.machine ? ' · lost to a machine' : ''}` }));
  const asked = (asks?.items ?? []).reduce((sum, ask) => sum + (isAmount(ask.costUsd) ? ask.costUsd : 0), 0);
  if (asked > 0) segments.push({ kind: 'ask', usd: asked, label: 'Asks' });
  const held = live.running && live.spend.budgetUsd !== null && live.spend.attemptUsd !== null ? Math.max(0, live.spend.budgetUsd - live.spend.attemptUsd) : 0;
  if (held > 0) segments.push({ kind: 'held', usd: held, label: 'Held for the running Run' });
  const total = segments.filter(segment => segment.kind !== 'held').reduce((sum, segment) => sum + segment.usd, 0);
  const scale = Math.max(total + held, live.spend.budgetUsd ?? 0, 0.01);
  return { segments, totalUsd: segments.length ? total : null, heldUsd: held || null, budgetUsd: live.spend.budgetUsd, scaleUsd: scale };
}

function presenceOf(live, linked, viewer) {
  const list = [{ kind: 'person', name: viewer, initials: initial(viewer), detail: 'viewing now' }];
  if (live.running) list.push({ kind: 'agent', name: live.running.role, initials: initial(live.running.role), detail: 'working now' });
  for (const each of linked?.sessions ?? []) if (each.state !== 'ended') list.push({ kind: 'linked', name: `${harnesses[each.harness] ?? 'Agent'}${each.ownerName ? ` · ${each.ownerName}` : ''}`, initials: initial(harnesses[each.harness] ?? 'Agent'), detail: each.branch ? `linked · ${each.branch}` : 'linked' });
  return list;
}

/**
 * One view of a Work Item for the Work Item pages: the live model plus everything people did around it. Where the
 * Work Item came from (a session started in Unfold, a tracker task or a Follow-Up), its brief and acceptance
 * conditions, one timeline of the brief, the attempts, the Runs, context, Asks, steering and linked agent sessions
 * with long quiet stretches folded, what waits on a person, each Role, the lease, the spend as a tape and who
 * is here now.
 * @param {object} input
 * @param {object} input.live A `liveModel` result.
 * @param {object} input.detail The Ploeg Work Item detail the live model was built from.
 * @param {{ items: object[] }|null} [input.asks] Unfold's Asks about this Work Item.
 * @param {{ items: object[] }|null} [input.context] The context files Ploeg keeps for it.
 * @param {{ sessions: object[] }|null} [input.linked] Agent sessions people linked to it.
 * @param {object[]} [input.sessions] Unfold sessions; the one whose execution names this Work Item is its origin.
 * @param {object|null} [input.stream] The Work Item's value stream, whose pull request pushes join the commit spine.
 * @param {{ at: string, text: string, by?: string }[]} [input.messages] Steering messages sent to that session.
 * @param {{ condition: number, label: string, state: 'proven'|'claimed'|'running', note?: string }[]} [input.proofs]
 *   Proof for each acceptance condition. Proposed: Ploeg does not report it yet, so the app passes none.
 * @param {string} [input.viewer] The signed-in person's name.
 * @param {boolean} [input.canOperate] Whether the signed-in person may steer and add context; a viewer only reads and asks.
 * @returns {object}
 */
export function workView({ live, detail, asks = null, context = null, linked = null, sessions = [], messages = [], proofs = [], viewer = 'You', canOperate = true, stream = null }) {
  const session = (sessions ?? []).find(each => String(each.execution?.workItemId ?? '') === String(detail.item.id)) ?? null;
  const from = origin(detail, session);
  const url = safeUrl(detail.item.url);
  const brief = briefOf(detail.item.descriptionMarkdown ?? detail.item.description ?? session?.objective ?? '');
  const sentence = liveSentence(live);
  const closed = ['done', 'withdrawn'].includes(live.state);
  return {
    live,
    id: live.id,
    title: live.title,
    origin: from,
    task: { url, openLabel: openTaskLabel(detail.item.provider), files: context?.items ?? [], notes: detail.personNotes ?? [] },
    session: session ? { id: session.id, status: session.status } : null,
    sentence,
    brief: { text: brief.text, conditions: conditionsOf(brief, proofs), proofsReported: proofs.length > 0 },
    entries: entriesOf(live, { detail, brief, asks, context, linked, messages, origin: from, session }),
    decisions: decisionsOf(live, { detail, session, linked, sentence }),
    roles: rolesOf(live),
    lease: leaseOf(live),
    tape: tapeOf(live, asks),
    presence: presenceOf(live, linked, viewer),
    tracks: { model: workTracks({ detail, sessions: linked?.sessions ?? [], stream, now: live.now }), detail: { shifts: detail.shifts ?? [], runs: detail.runs ?? [] }, sessions: linked?.sessions ?? [] },
    allowance: asks?.allowance ?? null,
    canSteer: Boolean(session) && !closed && canOperate,
    canNote: !session && canOperate && takesNotes(detail.item),
    canAddContext: !closed && canOperate,
    steerReason: closed ? 'This Work Item is closed.' : !canOperate ? 'Your role reads this Work Item; a developer steers it.' : session ? '' : 'No agent works on this now. Leave a note once it runs again, or say what is missing in the box at the top.',
    canAsk: Boolean(asks) && !asks.error,
    closed,
  };
}
