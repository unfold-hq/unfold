/** The key Ploeg gives the choice to do a step that changes code on one's own computer (Ploeg ADR-0230). */
export const ownComputer = 'own-computer';

/** What a choice of agent is called in a list a person picks from, where their own computer is theirs. */
export const choiceName = ({ key, name }) => key === ownComputer ? 'You, on your own computer' : name;

/** Whether a Work Item's next step waits for a person who does it on their own computer. */
export function waitsForOwnComputer(item) {
  return item?.state === 'needs_human' && item.waitingForClient?.harness === ownComputer;
}

/** The Run a person took to their own computer and has not handed in yet, or null. */
export function runOnOwnComputer(detail) {
  return (detail?.runs ?? []).find(run => run.state === 'running' && run.harness === ownComputer) ?? null;
}

/** Who took a Run to their own computer, from Ploeg's audit log, or '' when `detail` does not hold that entry. */
function holderOf(detail, run) {
  const taken = (detail.events ?? []).filter(({ action, detail: said }) => action === 'run.claimed' && said?.harness === ownComputer && said.role === run.role && String(said.round) === String(run.round));
  return taken.sort((one, other) => Date.parse(other.at) - Date.parse(one.at))[0]?.detail.actsFor ?? '';
}

/**
 * The step of a Work Item that a person does on their own computer, or null. `state` is `waiting` or `taken`; `mine` says
 * whether it is that of `userId`, who is '' for somebody who may not act; `person` is whose it is, or '' when unknown.
 * @returns {{ state: 'waiting' | 'taken', mine: boolean, role: string, person: string, runId: string, startedAt: string, message: string } | null}
 */
export function ownStepOf(detail, userId = '') {
  if (waitsForOwnComputer(detail?.item)) {
    const { role, actsFor, runId, message } = detail.item.waitingForClient, person = String(actsFor ?? '');
    return { state: 'waiting', mine: Boolean(userId) && person === String(userId), role: role ?? '', person, runId: String(runId ?? ''), startedAt: '', message: message ?? '' };
  }
  const run = runOnOwnComputer(detail);
  if (!run) return null;
  const person = String(holderOf(detail, run));
  return { state: 'taken', mine: Boolean(userId) && (!person || person === String(userId)), role: run.role ?? '', person, runId: String(run.id), startedAt: run.startedAt ?? '', message: '' };
}
