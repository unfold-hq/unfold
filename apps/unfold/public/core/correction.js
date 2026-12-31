import { takeControlOffer } from './take-over.js';

/** The most characters a correction holds: Ploeg's limit for the note of a hand-back, 4096, less what Unfold adds to it. */
export const correctionLimit = 3800;

/** What is wrong with a correction as typed, or '' when it can be sent. */
export function correctionProblem(note) {
  const text = String(note ?? '').trim();
  if (!text) return 'Type what the agent should do instead.';
  return text.length > correctionLimit ? `Keep it under ${correctionLimit} characters.` : '';
}

/** Whether the agent of this Work Item is stopping now to go on with a correction. */
export const correcting = detail => ['asking', 'stopping'].includes(detail?.correction?.state);

/** Whether the viewer can correct the running agent: whoever may take control of it, and anybody who can write in the demo, which changes nothing. */
export function canCorrect(detail, viewer) {
  if (correcting(detail)) return false;
  const offer = takeControlOffer(detail, viewer);
  return Boolean(offer?.enabled || offer?.code === 'demo');
}

