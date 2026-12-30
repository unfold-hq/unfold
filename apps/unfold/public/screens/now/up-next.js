import { escape } from '../../core/dom.js';
import { count as formatCount, plural } from '../../core/format.js';
import { button, cluster, demoNote, emptyState, errorCodeNote, note, row, rows, segmented, skeleton, stack } from '../../components/index.js';
import { trackerOf, trackerOr } from '../../core/trackers.js';
import { anAdministrator } from '../../core/administrators.js';
import { labelsOf, whyHere, labelledTeam, takeable } from '../../core/start-queue.js';

/** How many tasks Up next lists before Show all. */
export const startLimit = 5;

function factsOf(entry, sourceName) {
  const { task } = entry;
  const labels = labelsOf(task);
  const effort = labels.find(name => name.startsWith('effort/'));
  const team = labelledTeam(task);
  return [task.identifier || `#${task.id}`, sourceName, labels.includes('spike') ? 'Spike' : '', effort ? `size ${effort.slice('effort/'.length).toUpperCase()}` : '', team ? `for ${team}` : ''].filter(Boolean).map(escape);
}

function startRow(entry, sourceName, saysReady) {
  const { task, sourceId, blocker } = entry;
  const title = task.title || `Task ${task.id}`;
  const opens = { action: 'start-open', data: { source: sourceId, task: task.id } };
  return row({
    ...opens, titleId: `start-row-${sourceId}-${task.id}`, titleData: { nowRow: true }, title, icon: blocker ? 'alert' : 'tasks', tone: blocker ? 'attention' : undefined,
    textHtml: [...factsOf(entry, sourceName), escape(blocker || `${saysReady && entry.readiness.state === 'ready' ? `${entry.readiness.label}. ` : ''}${whyHere(entry)}`)].join(' · '),
    controls: button({ ...opens, id: `start-hand-${sourceId}-${task.id}`, label: blocker ? 'Look' : 'Hand off', size: 'sm', ariaLabel: `${blocker ? 'Look at' : 'Hand off'} “${title}”` }),
  });
}

function boardSwitch(sources, queue, board) {
  if (sources.length < 2 || !queue.length) return '';
  const counts = Map.groupBy(queue, entry => entry.sourceId);
  const boards = sources.filter(source => counts.has(source.id)).map(source => ({ id: source.id, label: listName(source) || 'List without a name', count: counts.get(source.id).length }));
  return segmented({ label: 'Board', action: 'start-board', items: [{ id: '', label: 'All', count: queue.length }, ...boards].map(item => ({ ...item, selected: item.id === board })) });
}

const toggle = (action, label) => button({ id: action, label, size: 'sm', variant: 'ghost', action });

const unreadable = new Set(['unknown_connection', 'permission_required']);
const onlyANumber = /^List \d{6,}$/;

/** The name of a List for a person: empty when all Unfold knows of it is its number. */
const listName = source => onlyANumber.test(source.name ?? '') ? '' : source.name;

/**
 * What Up next lists: the first `startLimit` tasks an agent can take, in the tracker's order, each saying why
 * it is there and opening the hand-off sheet, with the review room above them. Show all lists every task with a board
 * switch when there are several boards; Include adds the tasks agents cannot take, each with its reason. `board` is
 * the chosen connection id, or empty for all; it applies while every task shows. `manage` offers Connections to an
 * Admin while no task source hands work to Ploeg.
 * @param {{ queue: object[]|null, sources: object[], error?: string, errorCode?: string, room: object|null, demo?: boolean, board?: string, all?: boolean, include?: boolean, manage?: boolean }} input
 * @returns {string}
 */
export function startBody({ queue, sources, error = '', errorCode = '', room, demo = false, board = '', all = false, include = false, manage = false }) {
  if (!sources.length) return emptyState({ icon: 'tasks', compact: true, title: 'No task connection hands work to Ploeg', body: `${escape(anAdministrator())} adds a List to a project. Its open tasks show up here to hand off.`, actions: manage ? button({ label: 'Open Projects', size: 'sm', href: '#projects', id: 'start-projects' }) : '' });
  if (error && !queue && unreadable.has(errorCode)) return emptyState({ icon: 'tasks', compact: true, title: 'Your open tasks are not shown here yet', body: `Ploeg starts work from this List, but does not let Unfold read it. Assign a task to its Team in ${escape(trackerNames(sources))} and it starts. ${manage ? 'To show the List here, whoever installed Ploeg adds its connection to readTrackers on Unfold’s consumer.' : `${escape(anAdministrator())} can turn this on.`}` });
  if (error && !queue) return emptyState({ icon: 'x-circle', compact: true, tone: 'danger', title: 'Could not list your tasks', body: `${escape(error)}${errorCodeNote(errorCode)}`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'start-reload', id: 'start-reload' }) });
  if (!queue) return skeleton({ rows: 3 });
  if (!queue.length) return emptyState({ icon: 'check-circle', compact: true, title: 'Nothing left to start', body: `Every open task is with Ploeg already. Make more work Ready in ${escape(trackerNames(sources))}.`, actions: button({ label: 'Open Tasks', size: 'sm', variant: 'ghost', href: '#tasks', id: 'start-tasks' }) });
  return stack([
    demo && sources.some(source => trackerOf(source.provider)?.fixture) ? demoNote('Fixture tasks · a hand-off needs a connected tracker and a live Ploeg') : '',
    room?.full ? note({ icon: 'alert', text: 'Decide on what waits first. You can still hand off; the work queues behind your review.' }) : '',
    ...queueParts({ queue, sources, board, all, include }),
  ]);
}

function queueParts({ queue, sources, board, all, include }) {
  const names = new Map(sources.map(source => [source.id, listName(source)]));
  const visible = include ? queue : queue.filter(entry => !entry.blocker);
  const chosen = all && board && visible.some(entry => entry.sourceId === board) ? board : '';
  const listed = chosen ? visible.filter(entry => entry.sourceId === chosen) : visible;
  const shown = all ? listed : listed.slice(0, startLimit);
  const takers = takeable(queue);
  const held = queue.length - takers.length;
  const marked = takers.length > 0 && takers.every(entry => entry.readiness.state === 'ready');
  return [
    note({ text: `In your tracker’s order${marked ? ', all marked ready' : ''}.` }),
    all ? boardSwitch(sources, visible, chosen) : '',
    shown.length
      ? rows(shown.map(entry => startRow(entry, sources.length > 1 && !chosen ? names.get(entry.sourceId) : '', !marked)), { label: 'Tasks to hand off', framed: true })
      : emptyState({ icon: 'help-circle', compact: true, title: 'No task agents can take right now', body: `${plural(held, 'open task')} ${held === 1 ? 'needs' : 'need'} something first. Include ${held === 1 ? 'it' : 'them'} to see why.` }),
    cluster([
      visible.length > startLimit ? toggle('start-all', all ? `Show the first ${formatCount(startLimit)}` : `Show all ${formatCount(visible.length)}`) : '',
      held ? toggle('start-include', include ? 'Hide tasks agents cannot take' : `Include tasks agents cannot take (${formatCount(held)})`) : '',
    ]),
  ];
}

function trackerNames(sources) {
  const names = [...new Set(sources.map(source => trackerOr(source.provider, '')).filter(Boolean))];
  return names.length ? names.join(' or ') : 'your tracker';
}
