import { runOnOwnComputer } from './own-computer-rules.js';

/** The Harnesses whose Runs stop at a safe point when a person takes them over (Ploeg ADR-0142): every ACP profile. */
export const yieldingHarnesses = Object.freeze(['acp']);

/** Why a Run of each Harness that cannot yield cannot be taken over, in plain words (Ploeg ADR-0142). */
export const harnessRefusals = Object.freeze({
  'claude-code': 'Claude Code Runs cannot stop between steps yet.',
  'claude-environment': 'A Run in a Team’s Claude environment cannot stop between steps: Ploeg only follows it there.',
  openhands: 'OpenHands Runs cannot stop between steps.',
  exec: 'A command Run is not an agent, so it has no step to stop at.',
  'own-computer': 'A person does this step on their own computer, so Ploeg has nothing to stop.',
});

const harnessFallback = 'This Run’s harness cannot stop at a safe point.';
const instead = 'Cancel it instead, or wait for it to finish.';

/** The plain sentence for Runs of `harnesses` that cannot yield, each harness named once, or '' when every one can. */
export function harnessRefusal(harnesses) {
  const blocking = [...new Set((harnesses ?? []).filter(harness => harness && !yieldingHarnesses.includes(harness)))];
  if (!blocking.length) return '';
  return `${blocking.map(harness => harnessRefusals[harness] ?? `The ${harness} harness cannot stop at a safe point.`).join(' ')} ${instead}`;
}

/** What each refusal of a take-over or hand-back means, in plain words (Ploeg ADR-0142). */
export const takeOverRefusals = Object.freeze({
  nothing_running: 'Nothing of this Work Item is running now, so there is nothing to take over. Refresh to see where it stands.',
  run_client_carried: 'This Run already runs in its person’s own Claude Code, so it is theirs; Ploeg cannot stop it between steps.',
  yield_unsupported: `${harnessFallback} ${instead}`,
  take_over_pending: 'Someone already took this Work Item over. Refresh to see who holds it and where its work is.',
  shift_changed: 'Ploeg started another attempt since you looked. Refresh, then take it over again if you still want to.',
  operator_owned: 'A workbench session drives this Work Item. Take it over from that session instead.',
  command_conflict: 'Ploeg already took a different take-over under this command. Refresh to see where it stands.',
  person_forbidden: 'This Work Item acts for another person. Only they, or an administrator acting for them, can take it over.',
  taken_over_by_another: 'Another person took this Work Item over. Only they, or an administrator acting for them, can hand it back or restart it.',
});

/**
 * The plain sentence for one refusal code. For `yield_unsupported` it names each Harness Ploeg's own message names,
 * since Ploeg's message lists them; an unknown code answers ''.
 */
export function takeOverRefusal(code, message = '') {
  if (code === 'yield_unsupported') {
    const named = Object.keys(harnessRefusals).filter(harness => new RegExp(`(?:^|[^a-z-])${harness}(?:$|[^a-z-])`).test(String(message)));
    return named.length ? harnessRefusal(named) : takeOverRefusals.yield_unsupported;
  }
  return Object.hasOwn(takeOverRefusals, code) ? takeOverRefusals[code] : '';
}

const runningStates = new Set(['leased', 'active']);

/** The newest take-over of a Work Item as Ploeg reports it, or null when nobody took it over or Ploeg is older. */
export function takeOverOf(detail) {
  const entry = detail?.takeOver;
  return entry && typeof entry === 'object' && !Array.isArray(entry) && entry.state ? entry : null;
}

const personOf = auditActor => /^operator:[^:]+:(.+)$/.exec(auditActor ?? '')?.[1];

/**
 * The person id a Work Item acts for, as far as Unfold can see it: who admitted it, whom Ploeg's audit log names
 * `operator:<consumer>:<person>`, or whom its waiting client-carried Run acts for. Null when Unfold cannot tell, such
 * as for tracker work whose user Ploeg maps itself; Ploeg then decides.
 */
export function actsFor(detail) {
  const admitted = (detail?.events ?? []).find(event => event.action === 'operator.work_item.admitted');
  return personOf(admitted?.actor) || detail?.item?.waitingForClient?.actsFor || null;
}

/** The Runs of the open Shift that are running now. */
export function runningRuns(detail) {
  const open = (detail?.shifts ?? []).find(shift => !shift.closedAt);
  return (detail?.runs ?? []).filter(run => run.state === 'running' && (!open || !run.shiftId || String(run.shiftId) === String(open.id)));
}

/**
 * Whether the viewer may take control of a Work Item now, from its detail: null when the button has no place (nothing
 * runs, a take-over is under way, a viewer), otherwise whether it is enabled, the reason Ploeg would refuse when it
 * is not with its refusal `code`, and `actFor`, the person an administrator acts for when that is someone else.
 * @param {object} detail A `GET /api/ploeg/work-items/<id>` response.
 * @param {{ id?: string, role?: string } | null} viewer
 * @returns {{ enabled: boolean, code: ''|'demo'|'person_forbidden'|'yield_unsupported', reason: string, actFor: string | null, runs: object[], shiftId: string | null } | null}
 */
export function takeControlOffer(detail, viewer) {
  if (!viewer?.id || !viewer.role || viewer.role === 'viewer') return null;
  if (!runningStates.has(detail?.item?.state)) return null;
  const current = takeOverOf(detail);
  if (current && (current.state === 'yielding' || current.state === 'taken_over')) return null;
  const runs = runningRuns(detail);
  if (!runs.length || runOnOwnComputer(detail)) return null;
  const open = (detail.shifts ?? []).find(shift => !shift.closedAt);
  const base = { runs, shiftId: open ? String(open.id) : null, actFor: null };
  if (detail.demo) return { ...base, enabled: false, code: 'demo', reason: 'The demo runs no agents, so nothing can be taken over.' };
  const person = actsFor(detail);
  if (person && person !== viewer.id && viewer.role !== 'admin') return { ...base, enabled: false, code: 'person_forbidden', reason: `This Work Item acts for ${person}. Only they, or an administrator acting for them, can take it over.` };
  const harnesses = harnessRefusal(runs.map(run => run.harness));
  if (harnesses) return { ...base, enabled: false, code: 'yield_unsupported', reason: harnesses };
  return { ...base, enabled: true, code: '', reason: '', actFor: person && person !== viewer.id ? person : null };
}

/**
 * Whether the viewer may hand a taken-over Work Item back: null unless it is parked `taken_over` and the viewer can
 * change work; disabled with the reason when someone else holds it and the viewer is not an administrator.
 * @returns {{ enabled: boolean, reason: string, actFor: string | null } | null}
 */
export function handBackOffer(detail, viewer) {
  const current = takeOverOf(detail);
  if (!current || current.state !== 'taken_over' || detail?.item?.state !== 'needs_human') return null;
  if (!viewer?.id || !viewer.role || viewer.role === 'viewer') return null;
  if (detail.demo) return { enabled: false, reason: 'The demo restarts nothing.', actFor: null };
  if (current.by !== viewer.id && viewer.role !== 'admin') return { enabled: false, reason: `${current.by} took this over. Only they, or an administrator acting for them, can hand it back.`, actFor: null };
  return { enabled: true, reason: '', actFor: current.by !== viewer.id ? current.by : null };
}
