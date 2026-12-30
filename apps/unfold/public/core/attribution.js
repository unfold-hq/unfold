import { escape } from './dom.js';
import { dateTime, percent, plural } from './format.js';

/** How many open attributions one bug may have: more than that is a systemic bug, not a card's (Ploeg ADR-0052). */
export const maxCracksPerBug = 3;

/** The states an attribution passes through, with how the page names them. */
export const crackStates = Object.freeze({
  proposed: Object.freeze({ label: 'Proposed', tone: 'attention', glyph: 'help-circle', detail: 'Waits for a second person' }),
  confirmed: Object.freeze({ label: 'Confirmed', tone: 'danger', glyph: 'x-circle', detail: 'Linked to the change' }),
  disputed: Object.freeze({ label: 'Disputed', tone: 'attention', glyph: 'alert', detail: 'Waits for a referee; it keeps counting' }),
  unlinked: Object.freeze({ label: 'Unlinked', tone: 'neutral', glyph: 'circle-slash', detail: 'A referee removed the link' }),
  evolved: Object.freeze({ label: 'Requirement changed', tone: 'neutral', glyph: 'refresh', detail: 'No link: the requirement changed' }),
});

/** The severities triage sets, with what each means. */
export const severityChoices = Object.freeze([
  Object.freeze({ value: 'S1', label: 'S1 · critical', hint: 'Outage, data loss or a security hole.' }),
  Object.freeze({ value: 'S2', label: 'S2 · major', hint: 'A main flow is broken and has no workaround.' }),
  Object.freeze({ value: 'S3', label: 'S3 · minor', hint: 'Something is wrong but there is a workaround.' }),
  Object.freeze({ value: 'S4', label: 'S4 · cosmetic', hint: 'Looks wrong, works.' }),
]);

/** The rules of tracing a bug, in the order a person meets them. */
export const traceRules = Object.freeze([
  'A link is an inquiry, not a verdict: it records that a bug came from an earlier change so the team can learn from it. It never scores a person.',
  'Ploeg only suggests candidates: earlier merged pull requests that touched the files this bug’s fix touched. It never links the bug to a change by itself.',
  'Usually the person who fixed the bug proposes the cause, with a severity and whether it was the primary or a contributing cause.',
  'Two people confirm: a second person who is neither the change’s owner (the person who approved or merged it) nor the proposer confirms it. Only then is the bug linked to the change.',
  'The change’s owner can dispute a confirmed link within five working days. The link keeps counting until a referee who took no part decides, and that decision is final.',
  'When the requirement changed rather than the code being wrong, mark Requirement changed: the change gets no link.',
]);

/** Whether two forge logins are one person; Ploeg compares them without case. */
export const sameLogin = (a, b) => Boolean(a) && Boolean(b) && String(a).toLowerCase() === String(b).toLowerCase();
const allowed = () => ({ allowed: true, why: '' });
const refused = why => ({ allowed: false, why });

/**
 * Which steps `viewer` may take on one attribution, mirroring Ploeg's rules so the page offers only those. Ploeg stays
 * authoritative and refuses anything else. Each entry is `{ allowed, why }`; `why` says why not when it matters.
 * @param {object} crack An attribution from `GET /api/ploeg/work-items/:id/cracks`.
 * @param {{ login: string|null, canAct: boolean, reason: string }} viewer
 * @param {{ now?: number }} [options]
 */
export function crackSteps(crack, viewer, { now = Date.now() } = {}) {
  const none = refused(viewer?.reason || '');
  if (!viewer?.canAct || !viewer.login) return { confirm: none, dispute: none, resolve: none, evolved: none };
  const me = viewer.login;
  const steward = sameLogin(me, crack.steward);
  const proposer = sameLogin(me, crack.proposedBy);
  const confirm = crack.state !== 'proposed' ? refused('') : steward ? refused('You own this change, so someone else confirms.') : proposer ? refused('You proposed it, so a second person confirms.') : allowed();
  const closed = crack.disputeUntil && now > Date.parse(crack.disputeUntil);
  const dispute = crack.state !== 'confirmed' || crack.resolution ? refused('') : !steward ? refused('') : closed ? refused('The five working days to dispute this link have passed.') : allowed();
  const involved = [crack.steward, crack.proposedBy, crack.confirmedBy?.[1], crack.disputedBy].some(person => sameLogin(me, person));
  const resolve = crack.state !== 'disputed' ? refused('') : involved ? refused('You took part in this link, so someone else referees.') : allowed();
  const evolved = crack.state !== 'proposed' ? refused('') : steward ? refused('The owner of a change does not decide that its requirement changed.') : allowed();
  return { confirm, dispute, resolve, evolved };
}

/**
 * Which steps `viewer` may take on a candidate play. The candidate does not name the card's steward, so the play's
 * merger stands in for it here; Ploeg checks the real steward.
 * @param {object} candidate A candidate from `GET /api/ploeg/work-items/:id/crack-candidates`.
 * @param {{ login: string|null, canAct: boolean, reason: string }} viewer
 * @param {number} open The bug's attributions that are proposed, confirmed or disputed.
 */
export function candidateSteps(candidate, viewer, open) {
  const none = refused(viewer?.reason || '');
  if (!viewer?.canAct || !viewer.login) return { propose: none, evolved: none, self: false };
  const self = sameLogin(viewer.login, candidate.mergedBy);
  if (candidate.attribution) return { propose: refused(''), evolved: refused(''), self };
  const propose = open >= maxCracksPerBug ? refused(`A bug links to at most ${maxCracksPerBug} changes.`) : allowed();
  const evolved = self ? refused('You merged this pull request, so you are probably its owner: someone else decides that its requirement changed.') : allowed();
  return { propose, evolved, self };
}

/**
 * Checks a step dialog's fields before anything is sent and returns `{ body, errors }`: the request body, and per
 * field the message to show. Empty optional fields are left out.
 * @param {string} step
 * @param {Record<string, FormDataEntryValue>} data
 */
export function stepRequest(step, data) {
  const text = key => String(data[key] ?? '').trim();
  const errors = {};
  const body = {};
  if (step === 'propose') {
    if (!['S1', 'S2', 'S3', 'S4'].includes(text('severity'))) errors.severity = 'Choose a severity.';
    if (!['primary', 'contributing'].includes(text('share'))) errors.share = 'Choose primary or contributing.';
    Object.assign(body, { severity: text('severity'), share: text('share') });
    if (text('discovery')) body.discovery = text('discovery');
    if (Number(text('play')) > 0) body.play = Number(text('play'));
  }
  if (step === 'confirm') { if (text('severity')) body.severity = text('severity'); if (text('share')) body.share = text('share'); }
  if (step === 'dispute') { if (!text('reason')) errors.reason = 'Say why the bug did not come from this change.'; body.reason = text('reason'); }
  if (step === 'resolve') { if (!['upheld', 'unlinked'].includes(text('resolution'))) errors.resolution = 'Choose uphold or unlink.'; body.resolution = text('resolution'); }
  if (step !== 'dispute' && text('note')) body.note = text('note');
  for (const key of ['note', 'reason']) if (text(key).length > 2000) errors[key] = 'At most 2000 characters.';
  return { body, errors };
}

const outcomeWords = { proposed: 'proposed', confirmed: 'confirmed', disputed: 'disputed', unlinked: 'unlinked', evolved: 'marked as a changed requirement' };

/**
 * What the page says after a step: in the demo that nothing was recorded and what Ploeg would have recorded,
 * otherwise what Ploeg recorded.
 * @param {string} step
 * @param {{ crack: object, demo: boolean, message: string }} result
 */
export function stepOutcome(step, result) {
  const crack = result.crack;
  const what = `${crack.card.title} → ${crack.bug.title}`;
  const state = outcomeWords[crack.state] ?? crack.state;
  const upheld = step === 'resolve' && crack.resolution === 'upheld' ? 'upheld and confirmed again' : state;
  if (result.demo) return { tone: 'neutral', title: 'Demo · nothing recorded', text: `Ploeg would now record the attribution ${what} as ${upheld}. ${result.message}` };
  return { tone: crack.state === 'confirmed' ? 'danger' : crack.state === 'proposed' ? 'attention' : 'success', title: `Attribution ${upheld}`, text: `Ploeg recorded ${what} as ${upheld} under your forge login.` };
}
