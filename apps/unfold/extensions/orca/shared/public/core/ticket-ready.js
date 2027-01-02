import { briefOf } from './brief-conditions.js';
import { plural } from './format.js';

const readyLabels = ['ready', 'agent-ready', 'do-next'];
const unreadyLabels = ['needs-refinement', 'needs-info', 'blocked', 'on-hold', 'wontfix'];
const acceptance = /acceptance|acceptatie|done when|klaar (?:als|wanneer)|definition of done|definitie van klaar|verification|verificatie|^\s*[-*] \[ \]/im;

export const labelsOf = task => (Array.isArray(task?.labels) ? task.labels : []).map(label => String(label?.name ?? '').trim().toLowerCase()).filter(Boolean);

/** How many words a text has. */
export const wordsIn = text => (String(text).match(/\S+/g) || []).length;

/** Whether a brief says, in English or Dutch, how anyone sees that the task is done. */
export const namesAcceptance = text => acceptance.test(String(text ?? ''));

/** What a brief alone tells an agent: its length, and whether it names acceptance conditions (`ok` null when not found). */
export function briefFacts(text) {
  const brief = String(text ?? '').trim();
  if (!brief) return [{ ok: false, text: 'No brief: an agent would start from the title alone' }];
  return [{ ok: true, text: `Brief of ${plural(wordsIn(brief), 'word')}` }, namesAcceptance(brief) ? { ok: true, text: 'Names acceptance conditions' } : { ok: null, text: 'No acceptance conditions found in the brief' }];
}

/**
 * What Unfold can tell about a task before anyone spends on it, from the task alone: its board column or labels,
 * whether it has a brief and whether that brief names acceptance conditions. Each fact is `ok` true, false or null
 * (not found, which is not a failure). `state` is `ready` only when the tracker marks it ready and every fact holds,
 * `blocked` when a fact fails, else `check`. A list row that carries only a title (`titleOnly`) is not judged.
 * @param {object} task A task snapshot from `GET /api/task-sources/:source/tasks`.
 * @returns {{ state: 'ready'|'check'|'blocked', label: string, tone: string, facts: { ok: boolean|null, text: string }[] }}
 */
export function readiness(task) {
  if (task?.titleOnly) return { state: 'check', label: 'Brief not read yet', tone: 'neutral', facts: [{ ok: null, text: 'The list names only its title. Its brief and labels are not read yet' }] };
  const labels = labelsOf(task);
  const brief = String(task?.description ?? '').trim();
  const label = labels.find(name => readyLabels.includes(name));
  const marked = task?.boardReadiness === 'ready' || Boolean(label);
  const held = task?.boardReadiness === 'hold';
  const unready = labels.find(label => unreadyLabels.includes(label));
  const facts = [];
  if (unready) facts.push({ ok: false, text: `Labelled ${unready}` });
  else if (held) facts.push({ ok: false, text: 'The task is outside the Ready column' });
  else if (task?.boardReadiness === 'ready') facts.push({ ok: true, text: 'The task is in the Ready column' });
  else if (label) facts.push({ ok: true, text: `Labelled ${label}` });
  facts.push(...briefFacts(brief));
  if (facts.some(fact => fact.ok === false)) return { state: 'blocked', label: unready || held ? 'Not ready' : 'No brief', tone: 'attention', facts };
  if (marked && facts.every(fact => fact.ok === true)) return { state: 'ready', label: 'Marked ready', tone: 'success', facts };
  if (!marked) facts.unshift({ ok: null, text: 'Not labelled ready in the tracker' });
  return { state: 'check', label: 'Not marked ready', tone: 'neutral', facts };
}

/**
 * Whether a ticket meets the Definition of Ready agents need: nobody marked it as not ready, it says what must change,
 * and it says when it is done. `state` is `unread` for a row that carries only a title. `conditions` is the ticket's
 * own Definition of Done, as far as it is a list.
 * @param {object} task A task snapshot from `GET /api/task-sources/:source/tasks`.
 * @returns {{ state: 'ready'|'missing'|'unread', facts: { ok: boolean, text: string }[], conditions: string[] }}
 */
export function definitionOfReady(task) {
  if (task?.titleOnly) return { state: 'unread', facts: [], conditions: [] };
  const brief = String(task?.description ?? '').trim();
  const unready = labelsOf(task).find(label => unreadyLabels.includes(label));
  const done = namesAcceptance(brief);
  const facts = [
    ...(unready ? [{ ok: false, text: `Labelled ${unready}` }] : []),
    ...(task?.boardReadiness === 'hold' ? [{ ok: false, text: 'The task is outside the Ready column' }] : []),
    { ok: Boolean(brief), text: brief ? 'Says what must change' : 'Has no text yet, only a title' },
    { ok: done, text: done ? 'Says when it is done' : 'Does not say when it is done' },
  ];
  return { state: facts.every(({ ok }) => ok) ? 'ready' : 'missing', facts, conditions: briefOf(brief).conditions };
}
