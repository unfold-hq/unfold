import { eventInRange, eventMoment, reachesStart } from '../../controls/range-filter.js';
import { escape } from '../../core/dom.js';
import { count, plural, timeHtml } from '../../core/format.js';
import { eventDays, eventGroups, eventKind, eventStory, kindNouns, newerEvents } from '../../core/ploeg-feed.js';
import { auditActor } from '../../core/states.js';
import { button, cluster, emptyState, page, pageTabs, row, rows, section, skeleton, toolbar } from '../../core/ui.js';
import { choiceFilter, listEnd, teamFilter } from '../feeds/filters.js';
import { readFailure, staleNotice } from '../feeds/notices.js';

const askingTones = new Set(['attention', 'review', 'danger', 'severe']);

/** The two pages of Activity: what Ploeg recorded, and what people did. */
export const activityTabs = current => pageTabs({ label: 'Activity', pages: [{ href: '#activity', label: 'Work', current: current === 'events' }, { href: '#activity/actions', label: 'Who did what', current: current === 'actions' }] });

const titleOf = entry => entry.workItemTitle || `Work Item ${entry.workItemId}`;

function workOf(events) {
  const works = new Map();
  for (const entry of events) {
    const id = entry.workItemId ? String(entry.workItemId) : `event-${entry.id}`;
    if (!works.has(id)) works.set(id, { id, events: [] });
    works.get(id).events.push(entry);
  }
  return [...works.values()];
}

function actorOf(entry, user, { always = false } = {}) {
  const actor = auditActor(entry.actor, { userId: user?.id, personName: entry.actorName });
  return always || actor.kind === 'person' || actor.kind === 'tracker' ? `<span title="${escape(actor.title)}">${escape(actor.name)}</span>` : '';
}

function eventRow(entry, user, now) {
  const story = eventStory(entry);
  return row({ id: `activity-event-${entry.id}`, icon: story.glyph, title: story.label, text: story.detail, meta: [actorOf(entry, user, { always: true })], time: timeHtml(entry.at, { display: 'time', now }) });
}

function workRow(day, { id, events }, { user, now, unfolded, latest }) {
  const [entry] = events, story = eventStory(entry), key = `${day.key}-${id}`, open = events.length > 1 && Boolean(unfolded?.has(key)), known = Boolean(entry.workItemId);
  return row({
    id: `activity-${key}`, icon: story.glyph, tone: latest.has(entry.id) && askingTones.has(story.tone) ? story.tone : undefined,
    title: known ? titleOf(entry) : story.label, href: known ? `#work/${encodeURIComponent(entry.workItemId)}` : undefined,
    text: [known ? story.label : '', story.detail].filter(Boolean).join('. '), meta: [actorOf(entry, user), escape(entry.team ?? ''), events.length > 1 ? escape(plural(events.length, 'event')) : ''], time: timeHtml(entry.at, { display: 'time', now }),
    expand: events.length > 1 ? { action: 'activity-fold', data: { key }, label: `Events of ${titleOf(entry)}` } : undefined, open,
    more: open ? rows(events.map(each => eventRow(each, user, now)), { ordered: true, label: `Events of ${titleOf(entry)}, newest first` }) : '',
  });
}

function latestOfEach(events) {
  const seen = new Set();
  return new Set(events.filter(entry => !seen.has(entry.workItemId) && seen.add(entry.workItemId)).map(entry => entry.id));
}

function nothing(view, covered) {
  const deeper = Boolean(view.nextCursor) && !covered;
  if (!view.events.length && !view.until) return emptyState({ icon: 'activity', title: 'No activity yet', body: '<p>Events appear here as Ploeg queues, runs and reviews work for your Teams.</p>' });
  if (view.range && !view.kind) return emptyState({ icon: 'clock', title: 'No events in this time range', body: `<p>${deeper ? 'None of the events loaded so far. Load older events to look further back.' : 'Zoom out or choose another time range.'}</p>`, actions: button({ label: 'Zoom out', icon: 'zoom-out', size: 'sm', action: 'activity-range-zoom-out' }) });
  return emptyState({ icon: 'filter', title: `No ${kindNouns[view.kind] || 'matching'} events loaded`, body: `<p>${deeper ? 'Load older events, or show every kind.' : 'Show every kind to see the rest of the history.'}</p>`, actions: button({ label: 'Show all kinds', icon: 'x', size: 'sm', href: `#activity${view.team ? `?team=${encodeURIComponent(view.team)}` : ''}` }) });
}

function newEvents(view, matches) {
  const fresh = view.latest ? newerEvents(view, view.latest) : { events: [], gap: false }, waiting = fresh.events.filter(matches).length;
  return waiting ? cluster([button({ id: 'activity-show-new', label: fresh.gap ? `${count(waiting)}+ new events` : plural(waiting, 'new event'), icon: 'chevron-up', size: 'sm', variant: 'primary', action: 'activity-show-new' })]) : '';
}

/**
 * Activity: for each day one line for each Work Item with the last thing that happened to it, which opens into every
 * event of that day. Events a refresh found wait behind a button (`view.latest`) instead of moving the list.
 * @param {object} view `state.ploegFeed`, with `unfolded` the lines that stand open.
 * @param {string[]} teams
 * @param {{ user?: { id: string }|null, now?: number }} [options]
 */
export function activityPage(view, teams, { user = null, now = Date.now() } = {}) {
  const above = [toolbar([teamFilter('ploeg-feed-team', teams, view.team), choiceFilter({ id: 'ploeg-feed-kind', label: 'Kind', all: 'All kinds', options: eventGroups.map(([value, label]) => ({ value, label })), value: view.kind }), view.rangeControl ?? ''])];
  if (!view.events) return activityTabs('events') + page([...above, view.error ? readFailure(view.error, 'Activity') : `<div aria-busy="true">${skeleton({ variant: 'list', rows: 8 })}</div>`]);
  const matches = entry => (!view.kind || eventKind(entry.action).group === view.kind) && (!view.range || eventInRange(entry, view.range));
  const shown = view.events.filter(matches), context = { user, now, unfolded: view.unfolded, latest: latestOfEach(view.events) };
  const covered = Boolean(view.range && view.nextCursor && !view.rangeFilling && reachesStart(view.events, eventMoment, view.range, true));
  return activityTabs('events') + page([
    ...above, staleNotice(view), newEvents(view, matches),
    ...(shown.length ? eventDays(shown, now).map(day => section({ id: `activity-day-${day.key}`, title: day.label, body: rows(workOf(day.events).map(work => workRow(day, work, context)), { framed: true }) })) : [nothing(view, covered)]),
    listEnd({
      id: 'ploeg-feed-older', action: 'ploeg-feed-older', more: Boolean(view.nextCursor), covered, busy: view.mode === 'older', filling: Boolean(view.rangeFilling),
      outside: 'Older events fall outside this time range.', last: 'This is where the history starts.',
      loaded: `${plural(view.events.length, 'event')} loaded${view.kind || view.range ? `, ${count(shown.length)} ${view.range ? 'in this time range' : 'of this kind'}` : ''}`,
    }),
  ], { id: 'activity-feed' });
}
