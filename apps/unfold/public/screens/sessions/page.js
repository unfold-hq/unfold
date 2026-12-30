import { button, emptyState, field, figures, page, row, rows, section, segmented, timeAgo, toolbar } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { money, plural } from '../../core/format.js';
import { isActive, repoName, teamName } from '../../core/lookup.js';
import { listStatus, sessionGroup, sessionGroups, sessionLine, sessionMatches, sessionSource, sessionSpend } from '../../core/session-list.js';

const everything = 'all';
const askingTones = new Set(['attention', 'review', 'danger', 'severe', 'live']);
const lineSaysItAll = session => ['running', 'waiting_input', 'exporting', 'failed'].includes(session.status) || (session.status === 'completed' && Boolean(session.review));

/** The filters of the list: `all`, then its groups. */
export const sessionFilters = Object.freeze([{ id: everything, title: 'All' }, ...sessionGroups]);

const shownOf = ({ sessions, bootstrap, filter, search }) => sessions.filter(session => (filter === everything || sessionGroup(session) === filter) && sessionMatches(session, search, bootstrap));
const configured = ({ repositories, teams }) => [plural(repositories.length, 'repository', 'repositories'), plural(teams.length, 'team')];

function sessionRow(session, bootstrap) {
  const status = listStatus(session, bootstrap);
  const line = sessionLine(session, bootstrap);
  return row({
    id: `session-row-${session.id}`, href: `#session/${encodeURIComponent(session.id)}`, title: session.title, icon: status.glyph, live: Boolean(status.live), tone: askingTones.has(status.tone) ? status.tone : undefined,
    text: line && lineSaysItAll(session) ? line : [status.label, line].filter(Boolean).join('. '),
    meta: [repoName(session.repositoryId), teamName(session.teamId), sessionSource(session), sessionSpend(session)].map(fact => escape(fact)), time: timeAgo(session.updatedAt),
  });
}

function noSessions({ bootstrap, canOperate }) {
  const title = 'No sessions yet';
  if (!canOperate) return emptyState({ icon: 'sessions', title, body: '<p>Sessions that operators start on this workbench appear here.</p>' });
  if (bootstrap.mode === 'demo') return emptyState({
    icon: 'sessions', title, body: '<p>Run the demonstration to watch a team reproduce a rounding bug, fix it and hand you the evidence. It makes real Git changes and runs real checks, without model calls or spend.</p>',
    actions: [button({ id: 'sessions-empty-demo', label: 'Run the demonstration', icon: 'play', variant: 'primary', action: 'quick-demo' }), button({ id: 'sessions-empty-new', label: 'Write a brief', action: 'new' })],
  });
  return emptyState({
    icon: 'sessions', title, body: `<p>Give a team an objective and a budget. You review what comes back before anything leaves the workbench. ${escape(configured(bootstrap).join(' and '))} are configured.</p>`,
    actions: button({ id: 'sessions-empty-new', label: 'Write a brief', variant: 'primary', action: 'new' }),
  });
}

const emptyGroups = Object.freeze({
  needs: { icon: 'check-circle', tone: 'success', title: 'Nothing needs you', body: '<p>Sessions that ask a question, stop with an error or finish for review show up here.</p>' },
  active: { icon: 'sessions', title: 'Nothing open', body: '<p>Sessions that are running, paused or not started yet show up here.</p>' },
  done: { icon: 'sessions', title: 'Nothing closed yet', body: '<p>Reviewed and cancelled sessions show up here.</p>' },
});

function nothingFound(model) {
  if (!model.sessions.length) return noSessions(model);
  if (model.search) return emptyState({ icon: 'search', compact: true, title: `No sessions match “${model.search}”`, body: '<p>Search looks at titles, repositories, teams, states and source tasks.</p>', actions: button({ id: 'sessions-clear-search', label: 'Clear search', icon: 'x', action: 'sessions-clear' }) });
  return emptyState({ compact: true, ...emptyGroups[model.filter] });
}

/**
 * The sessions of the list, in the groups of `sessionGroups` with the newest first, or why there are none.
 * @param {{ sessions: object[], bootstrap: object, filter: string, search: string, canOperate: boolean }} model
 * @returns {string}
 */
export function sessionsFound(model) {
  const shown = shownOf(model);
  if (!shown.length) return nothingFound(model);
  const newest = (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt));
  return page(sessionGroups.map(({ id, title }) => {
    const members = shown.filter(session => sessionGroup(session) === id).sort(newest);
    return members.length ? section({ id: `sessions-${id}`, title, count: members.length, body: rows(members.map(session => sessionRow(session, model.bootstrap)), { framed: true }) }) : '';
  }));
}

/** What a search came to, for a screen reader; '' without a search. */
export function sessionsCounted(model) {
  if (!model.search) return '';
  const { length } = shownOf(model);
  return length ? `${plural(length, 'session')} match “${model.search}”` : `No sessions match “${model.search}”`;
}

/** The choice between all sessions and one group of them, with how many each holds. */
export function sessionsFilter({ sessions, filter }) {
  const inGroup = id => id === everything ? sessions.length : sessions.filter(session => sessionGroup(session) === id).length;
  return segmented({ label: 'Show sessions', action: 'filter', items: sessionFilters.map(({ id, title }) => ({ id, label: title, count: inGroup(id), selected: id === filter })) });
}

function spendFigure({ sessions, bootstrap }) {
  const recorded = sessions.filter(session => session.costStatus !== 'demo');
  if (bootstrap.mode === 'demo' && !recorded.length) return { label: 'Recorded spend', value: 'None', means: 'The demo calls no models', quiet: true };
  const has = status => recorded.some(session => session.costStatus === status);
  return {
    label: 'Recorded spend', value: money(recorded.reduce((sum, { spentUsd }) => sum + (Number.isFinite(spentUsd) ? spentUsd : 0), 0)),
    means: has('unknown') ? 'Some sessions did not report spend' : has('observed') ? 'Some usage is still settling' : 'Over every session in this list',
  };
}

/** What this workbench has room for, what its sessions spent and what it is set up with; '' without sessions. */
export function workbenchPart({ sessions, bootstrap }) {
  if (!sessions.length) return '';
  const active = sessions.filter(isActive).length;
  const slots = bootstrap.maxConcurrentSessions;
  const [repositories, teams] = configured(bootstrap);
  return section({ id: 'sessions-workbench', title: 'This workbench', body: figures([
    { label: 'Active now', value: String(active), means: `Room for ${plural(slots, 'session')} at once`, tone: active > slots ? 'attention' : undefined },
    spendFigure({ sessions, bootstrap }),
    { label: 'Set up with', value: repositories, means: teams },
  ]) });
}

/**
 * The Sessions list: what needs a person first. The parts with an id are drawn again by themselves while a person
 * types in the search.
 * @param {{ sessions: object[], bootstrap: object, filter: string, search: string, canOperate: boolean }} model
 * @returns {string}
 */
export function sessionsPage(model) {
  const search = field({ id: 'session-search', type: 'search', label: 'Search sessions', labelHidden: true, placeholder: 'Search sessions', autocomplete: 'off', value: model.search });
  return page([
    model.sessions.length ? toolbar([`<div id="sessions-filter">${sessionsFilter(model)}</div>`, search]) : '',
    `<p class="sr-only" id="sessions-summary" role="status">${escape(sessionsCounted(model))}</p>`,
    `<div id="session-results">${sessionsFound(model)}</div>`,
    `<div id="sessions-aside">${workbenchPart(model)}</div>`,
  ]);
}
