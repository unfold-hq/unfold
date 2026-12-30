/**
 * Ploeg's answer when a person takes an agent's answer (Ploeg ADR-0236). `by` is who took it, null when Ploeg finished
 * the Work Item before without one. `taskDone` says that the task in the tracker is finished along with it; it is false
 * for work without a task and while the tracker still has to take it.
 */
export type AnswerTaken = { workItemId: string; state: 'done'; by: string | null; taskDone: boolean; replayed: boolean };

/** Why Ploeg does not finish a Work Item on its answer, by its code. */
export const answerTakenRefusals: Readonly<Record<string, string>> = {
  no_answer_to_take: 'This Work Item does not wait on an answer any more. Refresh to see where it stands.',
};
const older = 'This Ploeg version cannot finish work on an answer. Finish the task in its tracker, or cancel this work, and ask an administrator to update Ploeg.';

/** Ploeg's refusal in plain words; null for an answer without words of its own. A Ploeg without the route answers 404 or 405 with no code. */
export function answerTakenRefused(status: number, code: string): { status: number; code: string; message: string } | null {
  if (Object.hasOwn(answerTakenRefusals, code)) return { status, code, message: answerTakenRefusals[code] };
  return status === 404 && !code || status === 405 ? { status: 501, code: 'ploeg_answer_taken_unsupported', message: older } : null;
}

const actor = (value: unknown): string | null => typeof value === 'string' && value && value.length <= 256 && !value.includes('\0') ? value : null;

/** Reads Ploeg's answer; null when it is about another Work Item or does not finish it. */
export function answerTaken(value: unknown, id: string): AnswerTaken | null {
  const { workItemId, state, by, taskDone, replayed } = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return String(workItemId ?? '') === id && state === 'done' ? { workItemId: id, state, by: actor(by), taskDone: taskDone === true, replayed: replayed === true } : null;
}
