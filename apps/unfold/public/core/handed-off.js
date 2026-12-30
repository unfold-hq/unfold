const needsYou = new Set(['needs_human', 'stale']);
const finished = new Set(['done', 'withdrawn']);

/**
 * Where a handed-off row stands: `needs` (it waits on a person), `review` (its pull request is ready), `running`,
 * `finished` or `waiting` (Ploeg has not picked it up yet, or gave no answer about it).
 * @param {{ workItem: object | null }} row One entry of `GET /api/handoffs`.
 * @returns {'needs' | 'review' | 'running' | 'finished' | 'waiting'}
 */
export function handedStanding(row) {
  const state = row?.workItem?.state;
  if (!state) return 'waiting';
  if (needsYou.has(state)) return 'needs';
  if (state === 'awaiting_review') return 'review';
  if (finished.has(state)) return 'finished';
  return 'running';
}

