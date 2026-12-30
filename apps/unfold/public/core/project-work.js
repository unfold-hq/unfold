const waiting = new Set(['needs_human', 'stale', 'proposed']);
const working = new Set(['ingested', 'queued', 'leased', 'active', 'own_work']);
const doneShown = 5;

const groups = [
  { key: 'waiting', title: 'Waiting on you', holds: state => waiting.has(state) },
  { key: 'review', title: 'Ready for review', holds: state => state === 'awaiting_review' },
  { key: 'working', title: 'Working', holds: state => working.has(state) },
  { key: 'done', title: 'Done', holds: state => !waiting.has(state) && !working.has(state) && state !== 'awaiting_review' },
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

/** How many answers between agents wait for a person's yes. */
export const proposedAnswers = coordination => coordination?.messages.filter(message => message.state === 'proposed').length ?? 0;

/** How many things in a project wait for a person: work that stopped, asks or is ready for review, and answers between agents. */
export const waitsHere = (work, coordination = null) => work.filter(({ state }) => waitsForPerson(state)).length + proposedAnswers(coordination);
