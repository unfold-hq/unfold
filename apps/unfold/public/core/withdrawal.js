import { auditActor, cancelledRun, withdrawnReason } from './states.js';

const recordedReason = /\((\w+)\)\s*$/;
const byPerson = 'withdrawn_by_operator';

const latestWithdrawal = (events, belongs = () => true) => events.filter(event => event.action === 'work_item.withdrawn' && belongs(event))
  .reduce((last, event) => !last || Date.parse(event.at) > Date.parse(last.at) ? event : last, null);

const wordsFor = (code, event) => code === byPerson ? `${event ? auditActor(event.actor, { personName: event.actorName }).name : 'An operator'} cancelled the Work Item.` : withdrawnReason(code);

/**
 * How a withdrawn Work Item came to be withdrawn, in one sentence: the person who cancelled it by name when Ploeg's
 * audit log and Unfold know them, or what happened in the tracker. Null while the Work Item is not withdrawn.
 * @param {{ item: object, shifts?: object[], events?: object[] }} detail A Ploeg Work Item detail.
 * @returns {string | null}
 */
export function withdrawalWords({ item, shifts = [], events = [] }) {
  if (item?.state !== 'withdrawn') return null;
  const event = latestWithdrawal(events);
  return wordsFor(event?.detail?.reason ?? shifts.findLast(shift => shift.closeReason)?.closeReason, event) ?? 'Someone stopped this Work Item.';
}

/**
 * What a person reads as the account of a Run: its summary as the agent wrote it, or, for a Run that ended because its
 * work was cancelled, who or what cancelled it in place of Ploeg's `cancelled: … (withdrawn_by_operator)`.
 * @param {object} run
 * @param {object[]} [events] The Work Item's audit events.
 * @returns {string}
 */
export function runAccount(run, events = []) {
  if (!cancelledRun(run)) return run.summary ?? '';
  const code = recordedReason.exec(run.summary)?.[1] ?? '';
  return wordsFor(code, latestWithdrawal(events, event => String(event.detail?.shiftId) === String(run.shiftId))) ?? run.summary;
}
