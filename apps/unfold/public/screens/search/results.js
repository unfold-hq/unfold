import { keyLabel } from '../../core/keys.js';
import { rereadWorkItems } from '../../core/search.js';
import { originFact } from '../../core/search-entries.js';
import { button, count, emptyState, kbd, matched, searchResults, searchWindow, statusLine, timeAgo } from '../../core/ui.js';

const keys = [[['↑', '↓'], 'Move'], [['↵'], 'Open'], [['Esc'], 'Close']];

/** The inside of the search window before anything is found. `offline` says that this account has no Work Items. */
export const searchFrame = ({ offline = false } = {}) => searchWindow({
  id: 'palette', title: 'Search and commands', label: 'Search pages, commands and Work Items', placeholder: 'Search or jump to…', closeAction: 'palette-close', keys,
  tip: offline ? '' : 'Type a number or paste a task link to open its Work Item',
  help: 'Type a page, a command, a Work Item title or number, or paste the link of a task. Arrow keys choose a result, Enter opens it, Escape closes the search.',
});

function trail(entry, { singleKeys = true, mac = false }) {
  const press = entry.enter ? ['↵'] : entry.keys?.length && (!entry.single || singleKeys) ? entry.keys.map(key => keyLabel(key, mac)) : null;
  return [entry.count ? count(entry.count.value, { tone: entry.count.tone, label: entry.count.label }) : '', entry.time ? timeAgo(entry.time) : '', press ? `<span aria-hidden="true">${kbd(press)}</span>` : ''];
}

function factLines(facts, ranges) {
  let offset = 0;
  return facts.map(fact => {
    if (originFact.test(fact)) return matched(fact);
    const start = offset;
    offset += fact.length + 3;
    return matched(fact, ranges.filter(([from, to]) => from < start + fact.length && to > start).map(([from, to]) => [Math.max(from, start) - start, Math.min(to, start + fact.length) - start]));
  });
}

const found = options => ({ entry, match }) => ({
  key: entry.id, icon: entry.icon, tone: entry.tone, state: entry.standing, disabled: Boolean(entry.disabled), action: entry.action || 'palette-run', value: entry.value,
  title: matched(entry.label, match.label), above: entry.parent ? matched(entry.parent, match.parent) : '', trail: trail(entry, options),
  facts: entry.facts?.length ? factLines(entry.facts, match.meta) : entry.meta ? [matched(entry.meta, match.meta)] : [],
});

/**
 * The results of `searchPalette` for the list in the window.
 * @param {object[]} groups
 * @param {number} [active] The result that Enter opens.
 * @param {{ singleKeys?: boolean, mac?: boolean }} [options] Which keys the lines may name, and how.
 */
export const resultsMarkup = (groups, active = 0, options = {}) => searchResults(groups.map(group => ({ ...group, results: group.results.map(found(options)) })), { id: 'palette', active });

/**
 * What stands above the list when a search found nothing: what was searched and what search covers. `lookedUp` says
 * that Ploeg was asked for the ticket in the query and holds no Work Item for it.
 */
export function emptyMarkup(query, { offline = false, lookedUp = false } = {}) {
  const typed = String(query ?? '').trim();
  if (lookedUp) return emptyState({ icon: 'search', compact: true, title: `No Work Item for “${typed}”`, body: 'No agent was given this task in the Teams you can see.' });
  return emptyState({ icon: 'search', compact: true, title: `No matches for “${typed}”`, body: offline ? 'Search covers pages and commands.' : 'Search covers pages, commands and the Work Items this tab has loaded. Paste the link or id of a task to find older work.' });
}

/** The notice of `searchNotice`, with a button to read the Work Items again when that can help. */
export function noticeMarkup(notice) {
  if (!notice) return '';
  return `${statusLine({ text: notice.text, tone: notice.tone, icon: 'alert' })}${notice.retry ? button({ label: 'Retry', icon: 'refresh', size: 'sm', action: 'palette-run', data: { entry: rereadWorkItems.id } }) : ''}`;
}
