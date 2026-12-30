/** The key Ploeg gives the choice to do a step that changes code on one's own computer (Ploeg ADR-0230). */
export const ownComputer = 'own-computer';

/** Whether a Work Item's next step waits for a person who does it on their own computer. */
export function waitsForOwnComputer(item) {
  return item?.state === 'needs_human' && item.waitingForClient?.harness === ownComputer;
}

/** The Run a person took to their own computer and has not handed in yet, or null. */
export function runOnOwnComputer(detail) {
  return (detail?.runs ?? []).find(run => run.state === 'running' && run.harness === ownComputer) ?? null;
}
