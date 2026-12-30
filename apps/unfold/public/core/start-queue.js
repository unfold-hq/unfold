import { count as formatCount, namedDate, plural } from './format.js';
import { trackerOf } from './trackers.js';

/** How many agent pull requests may wait for your review before the Start lane says to decide first. */
export const reviewRoom = 4;

const readyLabels = ['ready', 'agent-ready', 'do-next'];
const unreadyLabels = ['needs-refinement', 'needs-info', 'blocked', 'on-hold', 'wontfix'];
const epic = task => /^epic\b/i.test(String(task?.title ?? '').trim()) || labelsOf(task).includes('epic');
const acceptance = /acceptance|done when|definition of done|verification|acceptatie|klaar als|^\s*[-*] \[ \]/im;
const moving = ['ingested', 'queued'];

export const labelsOf = task => (Array.isArray(task?.labels) ? task.labels : []).map(label => String(label?.name ?? '').trim().toLowerCase()).filter(Boolean);

const moment = value => { const at = Date.parse(value ?? ''); return Number.isFinite(at) ? at : 0; };
const words = text => (String(text).match(/\S+/g) || []).length;

/** The key a task has in the Now response's standings (`provider:externalId`). */
export const taskKey = task => `${task.provider}:${task.id}`;

/** What a brief alone tells an agent: its length, and whether it names acceptance conditions (`ok` null when not found). */
export function briefFacts(text) {
  const brief = String(text ?? '').trim();
  if (!brief) return [{ ok: false, text: 'No brief: an agent would start from the title alone' }];
  return [{ ok: true, text: `Brief of ${plural(words(brief), 'word')}` }, acceptance.test(brief) ? { ok: true, text: 'Names acceptance conditions' } : { ok: null, text: 'No acceptance conditions found in the brief' }];
}

/**
 * What Unfold can tell about a task before anyone spends on it, from the task alone: its ready or not-ready label,
 * whether it has a brief and whether that brief names acceptance conditions. Each fact is `ok` true, false or null
 * (not found, which is not a failure). `state` is `ready` only when a person labelled it ready and every fact holds,
 * `blocked` when a fact fails, else `check`. A list row that carries only a title (`titleOnly`) is not judged.
 * @param {object} task A task snapshot from `GET /api/task-sources/:source/tasks`.
 * @returns {{ state: 'ready'|'check'|'blocked', label: string, tone: string, facts: { ok: boolean|null, text: string }[] }}
 */
export function readiness(task) {
  if (task?.titleOnly) return { state: 'check', label: 'Brief not read yet', tone: 'neutral', facts: [{ ok: null, text: 'The list names only its title. Its brief and labels are not read yet' }] };
  const labels = labelsOf(task);
  const brief = String(task?.description ?? '').trim();
  const marked = labels.find(label => readyLabels.includes(label));
  const unready = labels.find(label => unreadyLabels.includes(label));
  const facts = [];
  if (unready) facts.push({ ok: false, text: `Labelled ${unready}` });
  else if (marked) facts.push({ ok: true, text: `Labelled ${marked}` });
  facts.push(...briefFacts(brief));
  if (facts.some(fact => fact.ok === false)) return { state: 'blocked', label: unready ? 'Not ready' : 'No brief', tone: 'attention', facts };
  if (marked && facts.every(fact => fact.ok === true)) return { state: 'ready', label: 'Marked ready', tone: 'success', facts };
  if (!marked) facts.unshift({ ok: null, text: 'Not labelled ready in the tracker' });
  return { state: 'check', label: 'Not marked ready', tone: 'neutral', facts };
}

const capital = text => text.charAt(0).toUpperCase() + text.slice(1);
const sentence = text => String(text ?? '').trim().replace(/[.\s]+$/, '');

/**
 * A task's priority in its tracker's own word, and its rank (higher goes first), from the tracker registry's priority
 * words: where 1 is the highest it ranks first. Null when the tracker set none.
 * @param {object} task
 * @returns {{ rank: number, name: string } | null}
 */
export function priorityOf(task) {
  const value = task?.priority;
  if (!Number.isSafeInteger(value) || value < 1) return null;
  const scale = trackerOf(task.provider)?.priorities;
  if (scale?.oneIsHighest) return value < scale.names.length ? { rank: scale.names.length - value, name: scale.names[value] } : null;
  return { rank: value, name: scale?.names[value] || `level ${value}` };
}

/**
 * Whether Ploeg routes a task to a repository an agent can work in, from `GET /api/ploeg/connections`: the board
 * that shows the connection, a Team of yours on it, the task's one `repo/` label (or the board's repository or
 * default) and that repository's readiness. A List whose connection Ploeg holds (`source.held`) routes by its
 * binding, which that read leaves out. Without the connections read, a connection that names a repository routes.
 * @param {object} task
 * @param {{ id: string, name?: string, repositoryId?: string } | undefined} source
 * @param {object|null} connections
 * @returns {{ ok: true, repository: string } | { ok: false, reason: string }}
 */
export function routeOf(task, source, connections) {
  const binding = source?.held?.binding;
  if (source?.held && binding?.state !== 'shadowed') {
    if (binding?.state === 'active') return { ok: true, repository: source.repositoryId };
    return { ok: false, reason: binding?.state === 'awaiting_webhook' ? `Ploeg hears nothing from ${source.name || 'this List'} yet` : `${source.name || 'This List'} is not bound to a Team` };
  }
  if (!connections?.supported) return source?.repositoryId ? { ok: true, repository: source.repositoryId } : { ok: false, reason: 'This connection names no repository for agents to work in' };
  const board = (connections.boards || []).find(entry => (entry.sources || []).some(item => item.id === source?.id));
  if (!board) return { ok: false, reason: `Ploeg routes no board for ${source?.name || 'this connection'}` };
  const where = `the ${String(board.name || '').replace(/\s+board$/i, '') || 'task'} board`;
  if (board.sources.find(item => item.id === source.id)?.routed === false) return { ok: false, reason: `${capital(where)} does not route to this connection’s repository` };
  if (!board.teams?.length) return { ok: false, reason: `No Team of yours takes work from ${where}` };
  const repositories = connections.repositories || [];
  const allowed = [board.repository, board.default, ...(board.allow || [])].filter(Boolean);
  const hints = labelsOf(task).filter(label => label.startsWith('repo/'));
  let key = board.repository;
  if (!key && hints.length > 1) return { ok: false, reason: `More than one repo/ label (${hints.join(', ')}): keep exactly one` };
  if (!key && hints.length) {
    const known = repositories.find(repository => String(repository.key).toLowerCase() === hints[0].slice('repo/'.length));
    if (!known) return { ok: false, reason: `${hints[0]} names no repository Ploeg knows` };
    if (!allowed.includes(known.key)) return { ok: false, reason: `${hints[0]} is not allowed on ${where}` };
    key = known.key;
  }
  key ||= board.default;
  if (!key) return { ok: false, reason: `${capital(where)} needs a repo/ label on this task` };
  const repository = repositories.find(entry => entry.key === key);
  const name = repository?.label || repository?.repo || key;
  if (repository?.readiness === 'not_ready') return { ok: false, reason: `${name} is not ready for agents: ${sentence(repository.reason) || 'Ploeg gave no reason'}` };
  return { ok: true, repository: name };
}

/**
 * Why a task sits where it does in Up next, in the tracker's words: its priority and due date, or, when the tracker
 * set neither, its place in the list the tracker returned.
 * @param {{ task: object, position: number }} entry A `startQueue` entry.
 * @returns {string}
 */
export function whyHere(entry) {
  const parts = [];
  const priority = priorityOf(entry.task);
  if (priority) parts.push(`Priority ${priority.name}`);
  const due = namedDate(entry.task?.dueAt);
  if (due) parts.push(`${parts.length ? 'due' : 'Due'} ${due}`);
  return parts.length ? parts.join(' · ') : `Tracker order #${formatCount(entry.position + 1)}`;
}

/**
 * The tasks the Start lane offers, from every listed connection: open, not an epic, not with Ploeg in any state Now
 * reports, and not handed over from this page in the meantime. They keep the tracker's order: its priority first, then
 * the earliest due date, then the place in the list the tracker returned. Each entry says whether an agent can take
 * it; when not, `blocker` says why: Ploeg's own refusal, then routing (`routeOf`), then a failing `readiness` fact.
 * @param {{ sourceId: string, tasks: object[] }[]} lists
 * @param {Map<string, object>} standings `taskStandings` of the Now response.
 * @param {{ sourceId: string, taskId: string }[]} [handed]
 * @param {{ sources?: object[], connections?: object|null, refused?: Map<string, string> }} [routing] `refused` maps a `taskKey` to Ploeg's refusal in words.
 * @returns {{ task: object, sourceId: string, position: number, readiness: ReturnType<typeof readiness>, blocker: string }[]}
 */
export function startQueue(lists, standings, handed = [], { sources = [], connections = null, refused = new Map() } = {}) {
  const away = new Set(handed.map(entry => `${entry.sourceId}:${entry.taskId}`));
  const byId = new Map(sources.map(source => [source.id, source]));
  const due = task => moment(task.dueAt) || Infinity;
  return lists.flatMap(({ sourceId, tasks }, list) => (Array.isArray(tasks) ? tasks : [])
    .map((task, position) => ({ task, sourceId, position, list }))
    .filter(({ task }) => task.status === 'open' && !epic(task) && !standings.has(taskKey(task)) && !away.has(`${sourceId}:${task.id}`))
    .map(entry => {
      const state = readiness(entry.task);
      const route = routeOf(entry.task, byId.get(entry.sourceId) ?? { id: entry.sourceId }, connections);
      const failed = state.facts.find(fact => fact.ok === false);
      const blocker = refused.get(taskKey(entry.task)) || (route.ok ? '' : route.reason) || (state.state === 'blocked' ? failed?.text || state.label : '');
      return { ...entry, readiness: state, blocker };
    }))
    .sort((a, b) => (priorityOf(b.task)?.rank ?? 0) - (priorityOf(a.task)?.rank ?? 0) || due(a.task) - due(b.task) || a.position - b.position || a.list - b.list)
    .map(({ list, ...entry }) => entry);
}

const readInAMinute = 200;

/**
 * The tasks that suit somebody's first hand-over: an agent can take them and their brief says when they are done.
 * What a person marked ready goes first, then a brief that reads in a minute, then the tracker's order. `judged`
 * counts the tasks an agent can take whose brief was read, so a caller can say that none of them is clear, and `unread`
 * those of which only the title is known.
 * @param {ReturnType<typeof startQueue>} queue
 * @returns {{ tasks: ReturnType<typeof startQueue>, judged: number, unread: number }}
 */
export function firstTasks(queue, limit = 3) {
  const free = queue.filter(({ blocker }) => !blocker);
  const judged = free.filter(({ task }) => !task.titleOnly);
  const marked = ({ readiness: { state } }) => Number(state === 'ready');
  const long = ({ task }) => Number(words(task.description ?? '') > readInAMinute);
  const clear = judged.filter(({ task }) => acceptance.test(String(task.description ?? '')));
  return { tasks: clear.sort((a, b) => marked(b) - marked(a) || long(a) - long(b)).slice(0, limit), judged: judged.length, unread: free.length - judged.length };
}

/** Why a `firstTasks` entry suits, in words. */
export const firstTaskWhy = ({ readiness: { state } }) => state === 'ready' ? 'Marked ready, and it says when it is done.' : 'It says when it is done.';

/**
 * How much review room is left: the agent pull requests that wait for you now, out of `reviewRoom`. Null when Now
 * could not list what waits.
 * @param {object|null} data A `GET /api/ploeg/now` response.
 * @returns {{ used: number, size: number, full: boolean } | null}
 */
export function roomOf(data, size = reviewRoom) {
  if (!data || data.errors?.waiting) return null;
  const used = (Array.isArray(data.waiting) ? data.waiting : []).filter(entry => entry.state === 'awaiting_review').length;
  return { used, size, full: used >= size };
}

/**
 * The hand-offs made from this page that Now does not show as moving yet, or that are still queued and can be
 * taken back. A hand-off drops out once Ploeg reports the work running or waiting on a person.
 * @param {object[]} handed
 * @param {Map<string, object>} standings
 * @returns {object[]}
 */
export function pendingHandoffs(handed, standings) {
  return handed.filter(entry => { const standing = standings.get(entry.key); return !standing || moving.includes(standing.state); });
}

/** The Team a task's own `team/<name>` label asks for, or empty. */
export function labelledTeam(task) {
  const label = labelsOf(task).find(name => name.startsWith('team/'));
  return label ? label.slice('team/'.length) : '';
}

/** The tasks an agent can take, as the Start lane counts them. */
export const takeable = queue => (queue ?? []).filter(entry => !entry.blocker);

/** The Team a sheet starts on: the one the task's `team/<name>` label asks for, else the one last used for this connection, else the first, each only while it is on offer. */
export function suggestedTeam(teams, remembered, labelled = '') {
  if (!Array.isArray(teams) || !teams.length) return '';
  if (teams.some(team => team.id === labelled)) return labelled;
  return teams.some(team => team.id === remembered) ? remembered : teams[0].id;
}
