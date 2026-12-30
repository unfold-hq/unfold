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

const order = Object.freeze({ needs: 0, review: 1, running: 2, waiting: 3, finished: 4 });

/**
 * What a person handed off in the order an AI client lists it: what needs the person, then pull requests ready for
 * review, then what runs, what Ploeg has not picked up and what finished, each newest hand-off first.
 * @param {object[]} rows
 * @returns {object[]}
 */
export function orderHanded(rows) {
  return [...(Array.isArray(rows) ? rows : [])].sort((a, b) => order[handedStanding(a)] - order[handedStanding(b)] || String(b.at).localeCompare(String(a.at)));
}

