import { auditActor, cancelledRun, withdrawnReason } from './states.js';

const recordedReason = /\((\w+)\)\s*$/;
const byPerson = 'withdrawn_by_operator';

const latest = (events, action, belongs = () => true) => events.filter(event => event.action === action && belongs(event))
  .reduce((last, event) => !last || Date.parse(event.at) > Date.parse(last.at) ? event : last, null);
const latestWithdrawal = (events, belongs) => latest(events, 'work_item.withdrawn', belongs);
const ofAttempt = run => event => String(event.detail?.shiftId) === String(run.shiftId);

const notOnTheBranch = /could not be put on (\S+): ([\s\S]+)$/;
const onTheBranch = /its work in progress is on (\S+) at \w+$/;

function takenOverWords(run, events) {
  const event = latest(events, 'operator.work_item.taken_over', ofAttempt(run));
  const stopped = `${event ? auditActor(event.actor, { personName: event.actorName }).name : 'A person'} stopped this agent`;
  if (notOnTheBranch.test(run.summary)) return `${stopped}. What it had not pushed yet could not be put on the branch.`;
  if (onTheBranch.test(run.summary)) return `${stopped}. What it had made is on the branch.`;
  return `${stopped} before it changed anything.`;
}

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
 * What a person reads as the account of a Run: its summary as the agent wrote it, or, for a Run that a person ended,
 * who did it in place of Ploeg's own words: `cancelled: … (withdrawn_by_operator)` for cancelled work, and "A person
 * took over the Run; its work in progress …" with git's output for a Run stopped to correct it or take it over.
 * @param {object} run
 * @param {object[]} [events] The Work Item's audit events.
 * @returns {string}
 */
export function runAccount(run, events = []) {
  if (run.outcome === 'yielded' && run.summary) return takenOverWords(run, events);
  if (!cancelledRun(run)) return run.summary ?? '';
  const code = recordedReason.exec(run.summary)?.[1] ?? '';
  return wordsFor(code, latestWithdrawal(events, ofAttempt(run))) ?? run.summary;
}

/**
 * Why the last changes of a Run that a person stopped are not on the branch, as git or Ploeg said it: for whoever looks
 * into it, so `runAccount` leaves it out. Empty when nothing was lost.
 * @param {object} run
 * @returns {string}
 */
export function unpushedReason(run) {
  return run.outcome === 'yielded' ? notOnTheBranch.exec(run.summary ?? '')?.[2].trim() ?? '' : '';
}
