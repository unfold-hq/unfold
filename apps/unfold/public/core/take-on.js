import { listReason } from './reasons.js';

/** Who may approve, hand back and stop work: the roles Proposed, Now and the Work Item page already allow. */
export const mayTakeOn = user => user?.role === 'admin' || user?.role === 'operator';

const takenOver = item => item?.state === 'needs_human' && listReason(item)?.code === 'taken_over';

/**
 * The work a person can take on, from one `GET /api/ploeg/now` answer: proposals to approve, Work Items a person
 * took over and can hand back, and what runs or waits in the queue and can be stopped. Each list keeps Ploeg's order.
 * @param {{ waiting?: object[], active?: object[] } | null} data
 * @returns {{ approve: object[], handBack: object[], stop: object[] }}
 */
export function takeOnLists(data) {
  const waiting = Array.isArray(data?.waiting) ? data.waiting : [];
  const active = Array.isArray(data?.active) ? data.active : [];
  return {
    approve: waiting.filter(item => item.state === 'proposed'),
    handBack: waiting.filter(takenOver),
    stop: active.filter(item => item.state === 'leased' || item.state === 'queued'),
  };
}
