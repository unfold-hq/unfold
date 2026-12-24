/** How often a page reads Ploeg again, in milliseconds, while the Work Item on it moves. */
export const movingPace = 3000;
/** The same for Now while work it lists moves, and while none does: new work starts elsewhere, so Now looks for it more often. */
export const nowMovingPace = 5000;
export const nowRestingPace = 10000;
/** How often it reads what the agents spent, while the Work Item moves. */
export const spendPace = 10000;
/** The same while nothing on the page moves. */
export const restingPace = 30000;
/** How long after its last change work still counts as moving: its next step, its checks and its cost follow within minutes. */
export const settlesAfter = 10 * 60 * 1000;

/** Whether a Work Item can change any moment: an agent has it, or Ploeg changed it a short while ago. */
export function moves(item, now = Date.now()) {
  if (!item) return false;
  if (item.state === 'leased') return true;
  const changed = Date.parse(item.updatedAt ?? '');
  return Number.isFinite(changed) && now - changed < settlesAfter;
}

/** How often the page of `item` reads it again. */
export function itemPace(item, now = Date.now()) {
  return moves(item, now) ? movingPace : restingPace;
}

/** How often Now reads itself again, from its last `GET /api/ploeg/now` response. */
export function nowPace(data, now = Date.now()) {
  return data?.running?.length || data?.active?.some(item => moves(item, now)) ? nowMovingPace : nowRestingPace;
}
