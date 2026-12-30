import { escape } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { count as formatCount, plural } from '../../core/format.js';
import { badge, button, demoNote, emptyState, errorCodeNote, listRow, skeleton } from '../../core/ui.js';
import { trackerOf, trackerOr } from '../../core/trackers.js';
import { anAdministrator } from '../../core/administrators.js';
import { labelsOf, whyHere, labelledTeam, takeable } from '../../core/start-queue.js';

/** How many tasks the Start lane lists before Show all. */
export const startLimit = 5;

export function readyBadge(state) {
  return badge({ label: state.label, tone: state.tone, glyph: state.state === 'ready' ? 'check' : state.state === 'blocked' ? 'alert' : 'help-circle', size: 'sm' });
}

function rowFacts(entry, sourceName, badges) {
  const { task } = entry;
  const labels = labelsOf(task);
  const facts = [];
  if (entry.blocker) facts.push(`<span class="start-why" data-blocked>${escape(entry.blocker)}</span>`);
  else {
    if (badges && entry.readiness.state === 'ready') facts.push(readyBadge(entry.readiness));
    facts.push(`<span class="start-why">${escape(whyHere(entry))}</span>`);
  }
  if (labels.includes('spike')) facts.push(badge({ label: 'Spike', tone: 'neutral', size: 'sm' }));
  facts.push(escape(task.identifier || `#${task.id}`));
  if (sourceName) facts.push(escape(sourceName));
  const effort = labels.find(name => name.startsWith('effort/'));
  if (effort) facts.push(escape(`size ${effort.slice('effort/'.length).toUpperCase()}`));
  const team = labelledTeam(task);
  if (team) facts.push(escape(`for ${team}`));
  return `<span class="now-facts"><span class="now-facts-list">${facts.map(fact => `<span>${fact}</span>`).join('')}</span></span>`;
}

function startRow(entry, sourceName, badges) {
  const { task, sourceId } = entry;
  const row = listRow({ action: 'start-open', data: { source: sourceId, task: task.id, nowRow: true }, id: `start-row-${sourceId}-${task.id}`, tone: entry.blocker ? 'attention' : 'neutral', lead: icon(entry.blocker ? 'alert' : 'tasks'), title: task.title || `Task ${task.id}`, meta: rowFacts(entry, sourceName, badges), trail: `<span class="start-row-go" aria-hidden="true">${icon('arrow')}Hand off</span>` });
  return `<li class="now-item start-item"${entry.blocker ? ' data-held' : ''}>${row}</li>`;
}

function boardSwitch(sources, queue, board) {
  if (sources.length < 2 || !queue.length) return '';
  const counts = new Map(sources.map(source => [source.id, 0]));
  for (const entry of queue) counts.set(entry.sourceId, (counts.get(entry.sourceId) ?? 0) + 1);
  const items = [{ id: '', label: `All ${formatCount(queue.length)}` }, ...sources.filter(source => counts.get(source.id)).map(source => ({ id: source.id, label: `${listName(source) || 'List without a name'} ${formatCount(counts.get(source.id))}` }))];
  return `<div class="start-boards" role="group" aria-label="Board">${items.map(item => `<button type="button" class="start-board" data-action="start-board" data-board="${escape(item.id)}" aria-pressed="${item.id === board}">${escape(item.label)}</button>`).join('')}</div>`;
}

function toggle({ action, label, pressed }) {
  return `<button type="button" class="button ghost sm" id="${escape(action)}" data-action="${escape(action)}" aria-pressed="${pressed}">${escape(label)}</button>`;
}

const unreadable = new Set(['unknown_connection', 'permission_required']);
const onlyANumber = /^List \d{6,}$/;

/** The name of a List for a person: empty when all Unfold knows of it is its number. */
const listName = source => onlyANumber.test(source.name ?? '') ? '' : source.name;

/**
 * What the Start lane lists, without its card: the first `startLimit` tasks an agent can take, in the tracker's order, each saying why
 * it is there and opening the hand-off sheet, with the review room above them. Show all lists every task with a board
 * switch when there are several boards; Include adds the tasks agents cannot take, each with its reason. `board` is
 * the chosen connection id, or empty for all; it applies while every task shows. `manage` offers Connections to an
 * Admin while no task source hands work to Ploeg. `titleId` is the element that names the list.
 * @param {{ queue: object[]|null, sources: object[], error?: string, errorCode?: string, room: object|null, demo?: boolean, board?: string, all?: boolean, include?: boolean, manage?: boolean, titleId?: string }} input
 * @returns {string}
 */
export function startBody({ queue, sources, error = '', errorCode = '', room, demo = false, board = '', all = false, include = false, manage = false, titleId }) {
  const names = new Map(sources.map(source => [source.id, listName(source)]));
  let body;
  if (!sources.length) body = emptyState({ icon: 'tasks', compact: true, title: 'No task connection hands work to Ploeg', body: `${escape(anAdministrator())} adds a List to a project. Its open tasks show up here to hand off.`, actions: manage ? button({ label: 'Open Projects', icon: 'arrow', size: 'sm', href: '#projects', id: 'start-projects' }) : '' });
  else if (error && !queue && unreadable.has(errorCode)) body = emptyState({ icon: 'tasks', compact: true, title: 'Your open tasks are not shown here yet', body: `Ploeg starts work from this List, but does not let Unfold read it. Assign a task to its Team in ${escape(trackerNames(sources))} and it starts. ${manage ? 'To show the List here, whoever installed Ploeg adds its connection to readTrackers on Unfold’s consumer.' : `${escape(anAdministrator())} can turn this on.`}` });
  else if (error && !queue) body = emptyState({ icon: 'x-circle', compact: true, tone: 'danger', title: 'Could not list your tasks', body: `${escape(error)}${errorCodeNote(errorCode)}`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'start-reload', id: 'start-reload' }) });
  else if (!queue) body = skeleton({ rows: 3 });
  else if (!queue.length) body = emptyState({ icon: 'check-circle', compact: true, title: 'Nothing left to start', body: `Every open task is with Ploeg already. Make more work Ready in ${escape(trackerNames(sources))}.`, actions: button({ label: 'Open Tasks', size: 'sm', variant: 'ghost', href: '#tasks', id: 'start-tasks' }) });
  else {
    const visible = include ? queue : queue.filter(entry => !entry.blocker);
    const chosen = all && board && visible.some(entry => entry.sourceId === board) ? board : '';
    const listed = chosen ? visible.filter(entry => entry.sourceId === chosen) : visible;
    const shown = all ? listed : listed.slice(0, startLimit);
    const takers = takeable(queue);
    const held = queue.length - takers.length;
    const marked = takers.length > 0 && takers.every(entry => entry.readiness.state === 'ready');
    const order = `<p class="start-order">In your tracker’s order · ${escape(takers.length ? `${plural(takers.length, 'task')} agents can take${marked ? ', all marked ready' : ''}` : 'no task agents can take')}</p>`;
    const controls = [
      visible.length > startLimit ? toggle({ action: 'start-all', label: all ? `Show the first ${formatCount(startLimit)}` : `Show all ${formatCount(visible.length)}`, pressed: all }) : '',
      held ? toggle({ action: 'start-include', label: `Include tasks agents cannot take (${formatCount(held)})`, pressed: include }) : '',
    ].join('');
    const list = shown.length
      ? `<ul class="list now-list start-list" aria-labelledby="${titleId}">${shown.map(entry => startRow(entry, sources.length > 1 && !chosen ? names.get(entry.sourceId) : '', !marked)).join('')}</ul>`
      : emptyState({ icon: 'help-circle', compact: true, title: 'No task agents can take right now', body: `${plural(held, 'open task')} ${held === 1 ? 'needs' : 'need'} something first. Include ${held === 1 ? 'it' : 'them'} to see why.` });
    body = `${order}${all ? boardSwitch(sources, visible, chosen) : ''}${list}${controls ? `<div class="start-controls">${controls}</div>` : ''}`;
  }
  const warn = room?.full && queue?.length ? `<p class="start-decide-first">${icon('alert')}<span>Decide on what waits first. You can still hand off; the work queues behind your review.</span></p>` : '';
  return `${demo && sources.some(source => trackerOf(source.provider)?.fixture) ? demoNote('Fixture tasks · a hand-off needs a connected tracker and a live Ploeg') : ''}${warn}${body}`;
}

function trackerNames(sources) {
  const names = [...new Set(sources.map(source => trackerOr(source.provider, '')).filter(Boolean))];
  return names.length ? names.join(' or ') : 'your tracker';
}
