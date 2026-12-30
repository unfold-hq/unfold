import { escape } from '../../core/dom.js';
import { passesFilter, standingWords, taskFilters } from '../../core/handoff.js';
import { providerLabels, repoName } from '../../core/lookup.js';
import { button, callout, cluster, demoNote, demoSessionsText, emptyState, field, iconButton, row, rows, segmented, skeleton, stack, timeAgo } from '../../components/index.js';

const closedWords = { closed: 'Closed in the tracker', unknown: 'Status not known' };

/** The button that links a person's own account of `provider`, or opens Connections. */
export const linkAccount = (provider, variant = 'secondary') => button({ label: provider ? `Link ${providerLabels[provider] || provider}` : 'Open Connections', href: provider ? `#settings/accounts/${encodeURIComponent(provider)}` : '#settings/connections', size: 'sm', variant });

/** The tasks whose title or number holds the words of `search`. */
export function searchedTasks(tasks, search) {
  const words = search.trim().toLowerCase();
  return tasks.filter(task => `${task.id} ${task.title}`.toLowerCase().includes(words));
}

function holders(task) {
  const names = (task.assignees || []).map(person => person.username);
  return names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(', ');
}

function taskRow(task, { selectedId, standing, session }) {
  const known = standingWords(standing);
  return row({
    title: task.title, titleId: `task-row-${task.id}`, action: 'task-preview', data: { id: task.id }, selected: selectedId === String(task.id),
    icon: known && !known.live ? known.icon : undefined, live: known?.live, tone: known?.tone,
    meta: [
      escape(task.identifier || `#${task.id}`), escape(closedWords[task.status] ?? ''), escape(known?.words ?? holders(task)), escape(known?.team ?? ''), session ? 'Has a session' : '', task.updatedAt ? timeAgo(task.updatedAt) : '',
    ],
  });
}

function nothingShown({ source, searched, filter, search, page }) {
  if (searched.length && filter !== 'all') return emptyState({
    icon: filter === 'idle' ? 'check-circle' : 'work',
    title: filter === 'idle' ? 'Every task here is with Ploeg' : 'No task here is with Ploeg',
    body: filter === 'idle' ? 'Nothing on this page waits to be handed over.' : 'Hand a task to a Team and it shows up here while the agents work on it.',
    actions: button({ label: 'Show all tasks', size: 'sm', action: 'task-filter', data: { id: 'all' } }),
  });
  if (search.trim()) return emptyState({ icon: 'search', title: 'No tasks match', body: `Nothing on this page matches “${escape(search.trim())}”. Search covers titles and numbers.`, actions: button({ label: 'Clear search', size: 'sm', action: 'task-search-clear' }) });
  return emptyState({ icon: 'inbox', title: page > 1 ? 'No open tasks on this page' : 'No open tasks', body: `Open tasks in ${escape(source?.name || 'this connection')} show up here.`, actions: button({ label: 'Refresh', icon: 'refresh', size: 'sm', action: 'task-refresh' }) });
}

function failure({ error, errorCode, source }) {
  const unlinked = errorCode === 'source_unlinked';
  return emptyState({
    tone: unlinked ? 'attention' : 'danger', icon: unlinked ? 'link' : 'x-circle', title: unlinked ? 'Link your account first' : 'Could not load tasks', body: `<span role="alert">${escape(error)}</span>`,
    actions: unlinked ? linkAccount(source?.needsLink, 'primary') : button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'task-refresh' }),
  });
}

function pages({ page, nextPage }) {
  if (page <= 1 && !nextPage) return '';
  return cluster([
    button({ label: 'Previous', icon: 'chevron-left', variant: 'ghost', size: 'sm', action: 'task-page', data: { page: page - 1 }, disabled: page <= 1 }),
    `<span class="meta num">Page ${page}</span>`,
    button({ label: 'Next', variant: 'ghost', size: 'sm', action: 'task-page', data: { page: nextPage || '' }, disabled: !nextPage }),
  ], { align: 'between' });
}

/** The tasks that the search and the filter leave. */
export function shownTasks({ tasks, search, filter, standingOf }) {
  return searchedTasks(tasks, search).filter(task => passesFilter(filter, standingOf(task)));
}

/**
 * The tasks of one List: which List when there are several, a search, what is with Ploeg, and one line per task.
 * @param {{ source: object, sources: object[], tasks: object[], loading: boolean, error: string, errorCode: string, search: string, filter: string, owned: boolean, page: number, nextPage: number|null, selectedId: string, standingOf: (task: object) => object|null, sessionFor: (task: object) => object|undefined }} list `owned`: Ploeg runs this connection, so tasks have a standing.
 * @returns {string}
 */
export function taskList(list) {
  const { source, sources, tasks, loading, error, search, filter, owned, standingOf } = list;
  const searched = searchedTasks(tasks, search);
  const shown = shownTasks({ ...list, filter: owned ? filter : 'all' });
  const which = sources.length > 1 ? field({ id: 'task-source', label: 'List', labelHidden: true, type: 'select', value: source?.id, options: sources.map(entry => ({ value: entry.id, label: entry.name })) }) : '';
  const find = tasks.length ? field({ id: 'task-search', label: 'Search these tasks', labelHidden: true, type: 'search', placeholder: 'Search by title or number', value: search, autocomplete: 'off' }) : '';
  const filters = owned && tasks.length ? segmented({ label: 'Show tasks', action: 'task-filter', items: taskFilters.map(({ id, label }) => ({ id, label, count: id === 'all' ? null : searched.filter(task => passesFilter(id, standingOf(task))).length, selected: filter === id })) }) : '';
  const body = loading ? skeleton({ rows: 5 })
    : error ? failure(list)
    : shown.length ? rows(shown.map(task => taskRow(task, { selectedId: list.selectedId, standing: owned ? standingOf(task) : null, session: list.sessionFor(task) })), { label: 'Tasks' })
    : nothingShown({ ...list, searched, filter: owned ? filter : 'all' });
  return `<div class="task-list" id="task-list" aria-busy="${loading ? 'true' : 'false'}">${stack([which, find, filters, body, loading || error ? '' : pages(list)], { gap: 'sm' })}</div>`;
}

/** What the header of the page says: which List this is, and where its work goes. */
export function listSubtitle(source, { tasks, nextPage, page, loading, error }) {
  const where = `${source.name}, for ${repoName(source.repositoryId)}`;
  if (loading || error || !tasks.length || page > 1) return where;
  return `${nextPage ? `${tasks.length}+` : tasks.length} open in ${where}`;
}

/** The buttons in the header of the page. */
export const pageActions = ({ loading }) => `${iconButton({ icon: 'refresh', label: 'Refresh tasks', action: 'task-refresh', disabled: loading })}${button({ label: 'Connections', href: '#settings/connections' })}`;

/** What stands above the list: that the person's own account is not linked, and that this is the demo. */
export function listNotices({ source, links, errorCode, demo }) {
  const label = providerLabels[source?.needsLink] || source?.needsLink;
  const linked = (links || []).some(link => link.provider === source?.needsLink && link.linked);
  const unlinked = source?.needsLink && errorCode !== 'source_unlinked' && !linked;
  return [
    unlinked ? callout({ tone: 'attention', icon: 'link', title: `${label} is not linked`, body: `<p>${escape(source.name)} reads tasks with your own ${escape(label)} account.</p>`, actions: linkAccount(source.needsLink) }) : '',
    demo ? demoNote(demoSessionsText) : '',
  ];
}
