const waiting = new Set(['needs_human', 'stale', 'proposed']);
const working = new Set(['ingested', 'queued', 'leased', 'active', 'own_work']);
const doneShown = 5;

const groups = [
  { key: 'waiting', title: 'Waiting on you', tone: 'attention', holds: state => waiting.has(state) },
  { key: 'review', title: 'Ready for review', tone: 'review', holds: state => state === 'awaiting_review' },
  { key: 'working', title: 'Working', tone: 'live', holds: state => working.has(state) },
  { key: 'done', title: 'Done', tone: 'neutral', holds: state => !waiting.has(state) && !working.has(state) && state !== 'awaiting_review' },
];

/** Whether a state waits for a person: work that stopped, asks, is proposed or is ready for review. */
export const waitsForPerson = state => waiting.has(state) || state === 'awaiting_review';

/** The work of a project by what it needs, with what waits for a person first and only the newest work that is done. */
export function projectWork(work) {
  return groups.map(({ holds, ...group }) => {
    const items = work.filter(({ state }) => holds(state));
    return { ...group, items: group.key === 'done' ? items.slice(0, doneShown) : items };
  });
}
