/**
 * Who a Run's question is for, as Ploeg ADR-0121 names the recipient, and how a screen says it. Only `person` parks
 * the Work Item for a person; the other two are answered inside the Shift.
 */
export const questionRecipients = Object.freeze({
  person: Object.freeze({ label: 'For a person', short: 'you' }),
  reviewer: Object.freeze({ label: 'For the reviewer', short: 'the reviewer' }),
  next_run: Object.freeze({ label: 'For the next Run', short: 'the next Run' }),
});

/** How a writer answered one reviewer finding (Ploeg ADR-0121, `answer.status`), and how a screen says it. */
export const findingAnswerKinds = Object.freeze({
  fixed: Object.freeze({ label: 'Fixed', tone: 'success', glyph: 'check-circle' }),
  disagree: Object.freeze({ label: 'Disagrees', tone: 'attention', glyph: 'alert' }),
  out_of_scope: Object.freeze({ label: 'Out of scope', tone: 'neutral', glyph: 'circle-slash' }),
  deferred: Object.freeze({ label: 'Deferred', tone: 'neutral', glyph: 'clock' }),
});

/** How serious a reviewer says a finding is (Ploeg ADR-0121, `severity`), and how a screen says it. */
export const findingSeverities = Object.freeze({
  blocking: Object.freeze({ label: 'Blocking', tone: 'danger' }),
  should_fix: Object.freeze({ label: 'Should fix', tone: 'attention' }),
  nit: Object.freeze({ label: 'Nit', tone: 'neutral' }),
});

/** The longest answer a person can give. With the quoted question it also fits Ploeg's 4096-character note. */
export const answerLimit = 2000;

/** The longest note a person leaves for the next Run, as Ploeg's note route allows it. */
export const noteLimit = 4096;
const noteStates = new Set(['queued', 'leased', 'active']);

/** Whether a person may leave a note on this Work Item now: Ploeg's note route takes only queued and running work. */
export function takesNotes(item) {
  return noteStates.has(item?.state);
}
const questionQuoteLimit = 1600;

const text = (value, max) => typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : '';
const newestFirst = (a, b) => { try { const x = BigInt(a.id), y = BigInt(b.id); return x < y ? 1 : x > y ? -1 : 0; } catch { return 0; } };
const verdicts = new Set(['approve', 'request_changes']);
const listed = value => Array.isArray(value) ? value : null;
const whole = value => Number.isInteger(value) && value >= 0 ? value : null;

function choices(entry) {
  const options = (listed(entry?.options) || []).slice(0, 4).map(option => ({ answer: text(option?.answer, 1000), consequence: text(option?.consequence, 2000), advised: option?.advised === true })).filter(option => option.answer);
  const background = text(entry?.background, 8000);
  return { ...(options.length > 1 ? { options } : {}), ...(background ? { background } : {}) };
}

/** What a chosen option sends as the answer: the answer and, below it, what the person was told follows from it. */
export function optionAnswer(option) {
  return (option.consequence ? `${option.answer}\n\n${option.consequence}` : option.answer).slice(0, answerLimit);
}

const askingLimit = 320;
const shortQuestion = 220;

/**
 * What a question asks, taken out of the text an agent wrote around it: its last one or two asking sentences without
 * what stands between brackets. A short text, or one without a sentence that asks, is returned whole.
 * @param {string} value
 * @returns {{ ask: string, whole: boolean }}
 */
export function askingPart(value) {
  const written = String(value ?? '').trim();
  if (written.length <= shortQuestion) return { ask: written, whole: true };
  const sentences = written.replace(/\s*\([^()]*\)/g, '').split(/(?<=[.!?])\s+|\n+/).map(part => part.trim()).filter(Boolean);
  const asking = sentences.filter(part => part.endsWith('?')).slice(-2);
  while (asking.length > 1 && asking.join(' ').length > askingLimit) asking.shift();
  const ask = asking.join(' ');
  return ask && ask.length <= askingLimit ? { ask, whole: false } : { ask: written, whole: true };
}

/**
 * What people already answered about this change, newest first: on this Work Item, and on the others of its pull
 * request as Ploeg lists them (`earlierAnswers`). `workItemId` is '' for this Work Item.
 * @returns {{ workItemId: string, text: string, answer: string, at: string | null }[]}
 */
export function earlierAnswers(detail) {
  const own = detailQuestions(detail).filter(entry => entry.to === 'person' && entry.answer && entry.answeredBy === 'person').map(entry => ({ workItemId: '', text: entry.text, answer: entry.answer, at: null }));
  const others = (listed(detail?.earlierAnswers) || []).map(entry => ({ workItemId: text(entry?.workItemId, 32), text: text(entry?.text, 4096), answer: text(entry?.answer, 4096), at: text(entry?.answeredAt, 64) || null })).filter(entry => entry.workItemId && entry.text && entry.answer);
  return [...own.reverse(), ...others.reverse()];
}

/**
 * The questions of a Work Item detail (Ploeg ADR-0121 `questions`), oldest first, each with a known recipient and
 * text. An older ploegd sends none, and an entry Unfold cannot read is left out.
 * @returns {{ id: string, runId: string, shiftId: string | null, role: string, round: number | null, to: string, text: string, answer: string | null, answeredBy: string | null, waitingForPerson: boolean, options?: { answer: string, consequence: string, advised: boolean }[], background?: string }[]}
 */
export function detailQuestions(detail) {
  return (listed(detail?.questions) || []).map(entry => ({
    id: text(entry?.id, 128), runId: text(entry?.runId, 32), shiftId: text(entry?.shiftId, 32) || null, role: text(entry?.role, 100), round: whole(entry?.round),
    to: typeof entry?.to === 'string' && Object.hasOwn(questionRecipients, entry.to) ? entry.to : '', text: text(entry?.text, 4096),
    answer: text(entry?.answer, 4096) || null, answeredBy: text(entry?.answeredBy, 256) || null, waitingForPerson: entry?.waitingForPerson === true, ...choices(entry),
  })).filter(entry => entry.id && entry.to && entry.text);
}

/**
 * The questions to a person that the latest attempt asked and that all have an answer, while the Work Item still needs
 * a person: the answers are stored, and what did not happen is continuing the work. Empty when a question still waits.
 * @param {object | null | undefined} detail
 */
export function answeredNotResumed(detail) {
  if (detail?.item?.state !== 'needs_human') return [];
  const latest = text(detail.shifts?.[0]?.id, 32);
  const asked = detailQuestions(detail).filter(entry => entry.to === 'person' && (!entry.shiftId || !latest || entry.shiftId === latest));
  return asked.length && asked.every(entry => !entry.waitingForPerson && entry.answer) ? asked : [];
}

/**
 * What the check Ploeg makes before the first Run (Ploeg ADR-0123) asks a person: its question, or the split it
 * suggests when it finds the task too big. Null once the Work Item has a Shift or left `needs_human`, because a person
 * then sent it on and Ploeg does not check it again.
 * @param {{ state?: string, latestShift?: object | null, premiseCheck?: { verdict: string | null, question: string, reason: string, checkedAt: string | null } | null } | null | undefined} item
 * @returns {{ text: string, tooBig: boolean, at: string | null } | null}
 */
export function startCheck(item) {
  const check = item?.premiseCheck;
  if (item?.state !== 'needs_human' || item.latestShift || !['ask', 'too_big'].includes(check?.verdict)) return null;
  const asked = text(check.question, 4096) || text(check.reason, 4096);
  return asked ? { text: asked, tooBig: check.verdict === 'too_big', at: check.checkedAt ?? null } : null;
}

const asksNothing = new Set(['clone_failed', 'agent_failed', 'repository_refused', 'not_delivered']);

/**
 * The question a stopped Work Item waits on a person for, or null. In order: what Ploeg asked before the first Run
 * (`startCheck`, marked `beforeStart`); the oldest question to a person that
 * Ploeg marks `waitingForPerson` (it has an `id` to answer); the close message of a `question_for_person` Shift when
 * the detail lists no questions; and, for an older ploegd, the stuck reason of the Run that stopped the item, because
 * there an agent that needs a person says so. A stuck Run whose clone failed (`variant` `clone_failed`) asks nothing,
 * and neither does one whose agent broke (`agent_failed`), whose repository Ploeg refused (`repository_refused`) or whose change was never handed in (`not_delivered`), so their output is never a question. Only a `needs_human` Work Item waits on a question, and not once its pull
 * request merged. `reason` is the detail's `detailReason`.
 * @param {object | null | undefined} detail
 * @param {{ code?: string, variant?: string | null, headline?: string | null, run?: { id: string, role?: string, round?: number | null, text?: string } | null } | null} reason
 * @returns {{ id: string, text: string, typed: boolean, runId: string, role: string, round: number | null, at: string | null, beforeStart?: 'ask' | 'too_big', options?: { answer: string, consequence: string, advised: boolean }[], background?: string } | null}
 */
export function waitingQuestion(detail, reason) {
  const item = detail?.item;
  if (item?.state !== 'needs_human' || reason?.code === 'merged_untracked') return null;
  const check = startCheck(item);
  if (check) return { id: '', text: check.text, typed: true, runId: '', role: '', round: null, at: check.at, beforeStart: check.tooBig ? 'too_big' : 'ask' };
  const runs = detail.runs || [];
  const when = runId => { const run = runs.find(entry => String(entry.id) === String(runId)); return run?.finishedAt || run?.startedAt || null; };
  const waiting = detailQuestions(detail).find(entry => entry.to === 'person' && entry.waitingForPerson);
  if (waiting) return { id: waiting.id, text: waiting.text, typed: true, runId: waiting.runId, role: waiting.role, round: waiting.round, at: when(waiting.runId), ...choices(waiting) };
  if (reason?.code === 'person_question') {
    if (answeredNotResumed(detail).length) return null;
    const headline = text(reason.headline, 4096);
    return headline ? { id: '', text: headline, typed: true, runId: '', role: '', round: null, at: null } : null;
  }
  if (reason?.code !== 'run_stuck' || asksNothing.has(reason.variant) || !reason.run?.text) return null;
  return { id: '', text: reason.run.text, typed: false, runId: String(reason.run.id), role: reason.run.role || '', round: Number.isInteger(reason.run.round) ? reason.run.round : null, at: when(reason.run.id) };
}

/**
 * The note Unfold sends with a restart when the question has no id Ploeg can store an answer under: the question
 * quoted, then the answer. Ploeg records the person who sends it as its author, so the text does not name them.
 * @param {{ text: string, role?: string, round?: number | null, beforeStart?: 'ask' | 'too_big' }} question
 * @param {string} answer
 * @returns {string}
 */
export function answerNote(question, answer) {
  const asked = String(question.text).length > questionQuoteLimit ? `${String(question.text).slice(0, questionQuoteLimit - 1)}…` : String(question.text);
  if (question.beforeStart) return `${question.beforeStart === 'too_big' ? 'Before the work started, Ploeg found it too big for one pull request and suggested a split' : 'Before the work started, Ploeg asked a question'}, and a person answered.\n\n${question.beforeStart === 'too_big' ? 'Suggested split' : 'Question'}: “${asked}”\n\nAnswer: ${String(answer).trim()}`;
  const who = question.role ? `the ${question.role}` : 'an agent';
  return `A person answered the question ${who} asked${question.round ? ` in Round ${question.round}` : ''}.\n\nQuestion: “${asked}”\n\nAnswer: ${String(answer).trim()}`;
}

/**
 * Checks an answer or a note before it is sent: required, and at most `limit` characters.
 * @returns {string} the problem, or '' when it can be sent
 */
export function writeError(value, limit, empty) {
  const body = String(value ?? '').trim();
  if (!body) return empty;
  if (body.length > limit) return `Keep it to at most ${limit} characters.`;
  return '';
}

const combined = readers => readers.some(run => run.verdict === 'request_changes') ? 'request_changes' : readers.some(run => run.verdict === 'approve') ? 'approve' : 'none';
const verdictOf = value => ['approve', 'request_changes', 'none'].includes(value) ? value : null;

function computed(runs) {
  const rounds = new Map();
  for (const run of runs || []) {
    if (run.writes || run.state !== 'finished') continue;
    const key = `${run.shiftId ?? ''}:${run.round ?? 0}`;
    if (!rounds.has(key)) rounds.set(key, { key, shiftId: run.shiftId ?? null, round: Number(run.round) || 0, reviewers: [], shadows: [] });
    rounds.get(key)[run.shadow === true ? 'shadows' : 'reviewers'].push(run);
  }
  return [...rounds.values()]
    .filter(entry => entry.reviewers.some(run => verdicts.has(run.verdict)))
    .map(entry => ({ ...entry, acting: combined(entry.reviewers) }))
    .map(entry => ({ ...entry, shadows: entry.shadows.filter(run => verdicts.has(run.verdict) && run.verdict !== entry.acting).map(run => ({ ...run, verdict: run.verdict })) }))
    .filter(entry => entry.shadows.length);
}

/**
 * Each review Round where a shadow reviewer's verdict differs from the acting reviewers', newest first. Ploeg's own
 * `reviewDisagreements` (Ploeg ADR-0121) wins when the detail carries it; an older ploegd's Runs are compared the way
 * Ploeg's review loop combines verdicts (any `request_changes` wins, Ploeg ADR-0017). A shadow never acts (Ploeg
 * ADR-0096), so what happened next followed `acting`. Each shadow carries the verdict Ploeg recorded for it.
 * @param {object[] | null | undefined} runs
 * @param {unknown} [reported] the detail's `reviewDisagreements`, when it has one
 * @returns {{ key: string, shiftId: string | null, round: number, acting: string, reviewers: object[], shadows: object[] }[]}
 */
export function reviewDisagreements(runs, reported) {
  const known = runs || [];
  const rounds = listed(reported)
    ? reported.map(entry => {
      const shiftId = text(entry?.shiftId, 32) || null;
      const round = whole(entry?.round) ?? 0;
      const acting = verdictOf(entry?.primaryVerdict);
      const said = verdictOf(entry?.shadowVerdict);
      const id = text(entry?.shadowRunId, 32);
      if (!acting || !said || !id || acting === said) return null;
      const run = known.find(candidate => String(candidate.id) === id);
      const reviewers = known.filter(candidate => !candidate.writes && !candidate.shadow && candidate.state === 'finished' && (candidate.shiftId ?? null) === shiftId && candidate.round === round);
      return { key: `${shiftId ?? ''}:${round}:${id}`, shiftId, round, acting, reviewers, shadows: [{ ...(run || { id, findings: '' }), role: run?.role || text(entry?.shadowRole, 100), verdict: said, shadow: true }] };
    }).filter(Boolean)
    : computed(known);
  return rounds
    .map(entry => ({ ...entry, reviewers: [...entry.reviewers].sort(newestFirst), shadows: [...entry.shadows].sort(newestFirst) }))
    .sort((a, b) => (Number(b.shiftId) || 0) - (Number(a.shiftId) || 0) || b.round - a.round);
}

/**
 * The list-level summary of a Work Item's latest disagreement for Now: its Round and the two verdicts, or null.
 * @returns {{ round: number, acting: string, shadow: string } | null}
 */
export function disagreementSummary(runs, reported) {
  const latest = reviewDisagreements(runs, reported)[0];
  return latest ? { round: latest.round, acting: latest.acting, shadow: latest.shadows[0].verdict } : null;
}

function lastWritten({ shiftId, answer, lastRaisedRound }, runs) {
  if (answer) return answer.round;
  const writers = runs.filter(run => run.writes && run.state === 'finished' && (run.shiftId ?? null) === shiftId && run.round > (lastRaisedRound ?? Infinity));
  return writers.length ? Math.min(...writers.map(run => run.round)) : null;
}

function approvedAfter(finding, runs) {
  const written = lastWritten(finding, runs);
  if (!written || (finding.lastRaisedRound ?? 0) > written) return null;
  const later = runs.filter(run => !run.writes && !run.shadow && run.state === 'finished' && (run.shiftId ?? null) === finding.shiftId && run.round > written);
  const rounds = [...new Set(later.map(run => run.round))].sort((a, b) => a - b);
  return rounds.find(round => combined(later.filter(run => run.round === round)) === 'approve') ?? null;
}

const approvedRoundsOf = (runs, shiftId) => {
  const reviews = runs.filter(run => !run.writes && !run.shadow && run.state === 'finished' && verdicts.has(run.verdict) && (run.shiftId ?? null) === shiftId);
  return [...new Set(reviews.map(run => run.round))].filter(round => combined(reviews.filter(run => run.round === round)) === 'approve');
};

/** The newest attempt with a verdict, when it is newer than the finding's own and its last review approved. */
function approvedByLaterAttempt({ shiftId }, runs) {
  const reviews = runs.filter(run => !run.writes && !run.shadow && run.state === 'finished' && verdicts.has(run.verdict));
  const newest = Math.max(...reviews.map(run => Number(run.shiftId) || 0));
  if (!(newest > Number(shiftId))) return false;
  const attempt = reviews.filter(run => Number(run.shiftId) === newest);
  return approvedRoundsOf(attempt, attempt[0].shiftId).includes(Math.max(...attempt.map(run => run.round)));
}

/**
 * What became of a finding nobody answered: `later` when a newer attempt was approved, `with` when the reviewers approved
 * in the very Round that raised it, `waiting` while its attempt is open and a writer may still answer, else `none`.
 */
function endOf(finding, { runs, shifts }) {
  if (approvedByLaterAttempt(finding, runs)) return 'later';
  if (finding.answer) return 'none';
  if (approvedRoundsOf(runs, finding.shiftId).includes(finding.lastRaisedRound)) return 'with';
  return !shifts || shifts.some(shift => String(shift.id) === String(finding.shiftId) && !shift.closedAt) ? 'waiting' : 'none';
}

/**
 * The findings of a Work Item detail (Ploeg ADR-0121 `findings`), in the order first raised, each with its severity,
 * place and the writer's answer when it has one. `approvedRound` is the first Round after that answer, or
 * after the next writer when none answered it, in which the reviewers approved without raising it again. `end` says what
 * became of one that has no such Round (`endOf`). Absent on an older ploegd; an entry Unfold cannot read is left out.
 * @returns {{ id: string, shiftId: string | null, runId: string, role: string, round: number | null, lastRaisedRound: number | null, shadow: boolean, severity: object | null, title: string, body: string, place: string, answer: { status: string, meta: object, reason: string, runId: string, role: string, round: number | null } | null, approvedRound: number | null, end: 'later' | 'with' | 'waiting' | 'none', unanswered: boolean }[]}
 */
export function workItemFindings(detail) {
  return (listed(detail?.findings) || []).map(entry => {
    const answer = entry?.answer && typeof entry.answer === 'object' && Object.hasOwn(findingAnswerKinds, entry.answer.status)
      ? { status: entry.answer.status, meta: findingAnswerKinds[entry.answer.status], reason: text(entry.answer.reason, 4096), runId: text(entry.answer.runId, 32), role: text(entry.answer.role, 100), round: whole(entry.answer.round) }
      : null;
    const shiftId = text(entry?.shiftId, 32) || null;
    const lastRaisedRound = whole(entry?.lastRaisedRound);
    const path = text(entry?.path, 1024);
    const line = Number.isInteger(entry?.line) && entry.line > 0 ? entry.line : null;
    return {
      id: text(entry?.id, 128), shiftId, runId: text(entry?.runId, 32), role: text(entry?.role, 100), round: whole(entry?.round), lastRaisedRound,
      shadow: entry?.shadow === true, severity: Object.hasOwn(findingSeverities, entry?.severity) ? findingSeverities[entry.severity] : null,
      title: text(entry?.title, 4096), body: text(entry?.body, 16000), place: path ? `${path}${line ? `:${line}` : ''}` : '', answer, approvedRound: approvedAfter({ shiftId, answer, lastRaisedRound }, detail.runs || []), end: endOf({ shiftId, answer, lastRaisedRound }, { runs: detail.runs || [], shifts: listed(detail.shifts) }), unanswered: !answer && entry?.unanswered === true,
    };
  }).filter(entry => entry.id && entry.title).slice(0, 200);
}

/** The findings a writing Run answered, from the detail's `findings`. */
export function answeredBy(detail, run) {
  return workItemFindings(detail).filter(entry => entry.answer && entry.answer.runId === String(run?.id));
}

/**
 * Every question to a person a stopped Work Item still waits on, oldest first, so a person answers them all before the
 * Round resumes. Empty unless Ploeg lists questions.
 */
export function waitingQuestions(detail) {
  if (detail?.item?.state !== 'needs_human') return [];
  return detailQuestions(detail).filter(entry => entry.to === 'person' && entry.waitingForPerson).map(entry => ({ id: entry.id, text: entry.text, typed: true, runId: entry.runId, role: entry.role, round: entry.round, at: null, ...choices(entry) }));
}

/**
 * What resuming the parked Round would do, as Ploeg offers it (Ploeg ADR-0121 `resume`), or null when Ploeg offers no
 * resume or an older ploegd sends none. `readyAfter` says whether answering `answered` question ids is enough for Ploeg
 * to accept the resume.
 * @returns {{ shiftId: string, askedRound: number, fromRound: number, roundCapUsd: number, poolUsd: number, ready: boolean, waitingQuestionIds: string[], readyAfter(answered: string[]): boolean } | null}
 */
export function resumeOffer(detail) {
  const offer = detail?.resume;
  if (!offer || typeof offer !== 'object' || Array.isArray(offer)) return null;
  const amount = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
  const fromRound = whole(offer.fromRound), askedRound = whole(offer.askedRound), roundCapUsd = amount(offer.roundCapUsd), poolUsd = amount(offer.poolUsd);
  if (!fromRound || !askedRound || roundCapUsd === null || poolUsd === null || typeof offer.ready !== 'boolean') return null;
  const waitingQuestionIds = (listed(offer.waitingQuestionIds) || []).filter(id => typeof id === 'string');
  return { shiftId: text(offer.shiftId, 32), askedRound, fromRound, roundCapUsd, poolUsd, ready: offer.ready, waitingQuestionIds, readyAfter: answered => offer.ready || waitingQuestionIds.every(id => answered.includes(id)) };
}
