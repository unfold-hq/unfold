const byId = (a, b) => Number(a.id) - Number(b.id);
const sameStep = (a, b) => a.shiftId === b.shiftId && a.round === b.round && a.role === b.role;

/**
 * The Run that goes on where `run` got stuck, or null when a person was asked. Ploeg runs a step again after a stuck Run
 * only for the agent a person chose for that (Ploeg ADR-0222).
 */
export function takenOverBy(run, runs) {
  if (run.outcome !== 'stuck' || !run.shiftId) return null;
  return [...runs ?? []].sort(byId).find(other => !other.shadow && byId(run, other) < 0 && sameStep(run, other)) ?? null;
}

/** Who goes on where a Run got stuck, as one sentence, or '' when a person was asked. */
export function handOverNote(run, runs) {
  const next = takenOverBy(run, runs);
  return next ? `${next.agent?.name ?? 'Another agent'} ${next.state === 'finished' ? 'went' : 'goes'} on with this step.` : '';
}

/** The Runs of one step, oldest first, in a group for each agent: a stuck Run is the last one of its agent. */
export function byTurn(runs) {
  const turns = [];
  for (const run of runs) if (turns.length && turns.at(-1).at(-1).outcome !== 'stuck') turns.at(-1).push(run); else turns.push([run]);
  return turns;
}
