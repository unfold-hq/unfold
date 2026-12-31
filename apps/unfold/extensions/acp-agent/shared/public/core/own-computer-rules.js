/** Where a step runs that a person's own computer runs, as Ploeg names it (Ploeg ADR-0232). */
export const ownComputer = 'own-computer';

/** Whether a Work Item's next step waits for the computer of the person it acts for. */
export function waitsForOwnComputer(item) {
  return item?.state === 'needs_human' && item.waitingForClient?.runsOn === ownComputer;
}

/**
 * The step of a Work Item that waits for a person's own computer, or null. `mine` says whether that person is `userId`,
 * who is '' for somebody who may not act; `person` is whose computer it is, or '' when Ploeg does not know.
 * @returns {{ mine: boolean, role: string, person: string, runId: string, message: string } | null}
 */
export function ownStepOf(detail, userId = '') {
  if (!waitsForOwnComputer(detail?.item)) return null;
  const { role, actsFor, runId, message } = detail.item.waitingForClient, person = String(actsFor ?? '');
  return { mine: Boolean(userId) && person === String(userId), role: role ?? '', person, runId: String(runId ?? ''), message: message ?? '' };
}

/**
 * The person on whose computer a Run of the Work Item works now, or '' when none does. Ploeg's audit log says where each
 * Run was started; one that went back to the cluster has a later entry.
 */
export function runsOnComputerOf(detail) {
  const running = new Set((detail?.runs ?? []).filter(run => run.state === 'running').map(run => String(run.id)));
  const last = (detail?.events ?? []).filter(({ action, detail: said }) => ['run.started_on_own_computer', 'run.moved_to_cluster'].includes(action) && running.has(String(said?.run)))
    .toSorted((one, other) => Date.parse(other.at) - Date.parse(one.at))[0];
  return last?.action === 'run.started_on_own_computer' ? String(last.detail.actsFor ?? '') : '';
}

/**
 * The step that changes code when it may run on the person's own computer: only one harness builds the task, and the one
 * that does the step may run there. null when the Team, the step or the harness does not allow it.
 * @param {{ steps?: { role: string, name: string, writes: boolean, harness: string, harnesses: { key: string, ownComputer?: true }[] }[] } | undefined} team
 * @param {{ builders?: string[], steps?: { role: string, agent: string }[], agents?: { id: string, harness: string }[] }} chosen
 */
export function ownComputerStep(team, { builders = [''], steps = [], agents = [] } = {}) {
  if (builders.length !== 1) return null;
  return (team?.steps ?? []).find(step => {
    if (!step.writes) return false;
    const agent = agents.find(({ id }) => id === steps.find(({ role }) => role === step.role)?.agent);
    const offers = key => step.harnesses.find(harness => harness.key === key);
    return Boolean(offers(agent?.harness ?? (offers(builders[0]) ? builders[0] : step.harness))?.ownComputer);
  }) ?? null;
}
