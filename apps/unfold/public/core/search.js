import { typedNumber } from './ploeg-numbers.js';
import { matchEntry, text } from './search-match.js';

const shortQuery = 2;
const groupLabels = { recent: 'Recent', items: 'Work Items', go: 'Go to', commands: 'Commands', guides: 'How do I…', next: 'Next step' };
const emptyGroups = ['recent', 'commands', 'go'];
const commandGroups = ['go', 'commands'];
const limits = { recent: 5, items: 8, go: 6, commands: 7, guides: 4 };
const listNames = { waiting: 'Waiting Work Items', running: 'Running Runs', recent: 'Finished Runs' };

function missingLists(data) {
  const names = Object.entries(data?.errors || {}).filter(([, failed]) => failed).map(([group]) => listNames[group] || 'Some lists');
  if (!names.length) return '';
  const unique = [...new Set(names)];
  return unique.length === 1 ? unique[0] : `${unique.slice(0, -1).join(', ')} and ${unique[unique.length - 1]}`;
}

/**
 * Picks the newest Now response for the Work Item search: the Now page's (`page`, first seen at `pageAt`) or the
 * palette's own read (`cache`: `{ data, error, at }`). Returns it as `newest` with the other as `older`, the
 * failure of the palette's own read only while that read is the newest (the message, or true), and `missing`:
 * the lists the newest response could not read, named for people ("Running Runs").
 * @returns {{ newest: object|null, older: object|null, error: string|boolean, missing: string }}
 */
export function newestNow({ page = null, pageAt = 0, cache = null } = {}) {
  const own = cache && (cache.data || cache.error) && cache.at > pageAt ? cache : null;
  const newest = own ? own.data || null : page;
  const older = own ? page : cache?.data || null;
  const error = own?.error ? own.error.message || true : false;
  return { newest, older, error, missing: missingLists(newest) };
}

const noMatch = { score: 0, base: 0, label: [], meta: [], parent: [] };

/** What the button runs that reads the Work Items again. */
export const rereadWorkItems = { id: 'retry-work-items', run: 'retry' };
const nextStep = { id: 'next-work', group: 'next', label: 'Open Work', meta: 'Every lane of every Team', quiet: true, icon: 'work', hash: 'work', run: 'go', enter: true };

const branchReference = /^[a-z]{2,10}-([a-z0-9]+)$/i;

function addressOf(value) {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) ? url : null;
  } catch { return null; }
}

const placeOf = url => `${url.host}${url.pathname.replace(/\/+$/, '')}`.toLowerCase();

function namesTask(url, entry) {
  const external = text(entry.externalId).toLowerCase();
  if (!external || /^[0-9]+$/.test(external)) return false;
  return url.pathname.toLowerCase().split('/').includes(external);
}

/**
 * The loaded Work Items a pasted reference names: the link of the tracker task or of the pull request, whatever query
 * or fragment it was copied with, or the reference agents put in a branch and a commit (`CU-86abc`). Empty for
 * ordinary words. A numeric task id counts only through the task's own link, because any address can hold a number.
 */
function pastedReference(typed, entries) {
  const items = entries.filter(entry => entry.group === 'items' && entry.itemId);
  const url = addressOf(typed);
  if (url) return items.filter(entry => (entry.links ?? []).some(link => { const known = addressOf(link); return known && placeOf(known) === placeOf(url); }) || namesTask(url, entry));
  const reference = branchReference.exec(typed)?.[1].toLowerCase();
  return reference ? items.filter(entry => text(entry.externalId).toLowerCase() === reference) : [];
}

const pullRequestAddress = /\/(?:pulls?|merge_requests)\/[0-9]+/;
const ticketShapes = [/^#?(?=[0-9a-z]*[a-z])(?=[0-9a-z]*[0-9])[0-9a-z]{6,12}$/i, /^[a-z][a-z0-9_]{1,9}-(?=[a-z]*[0-9])[0-9a-z]{1,12}$/i, /^[\w.-]+\/[\w.-]+#[0-9]{1,10}$/];

/**
 * The reference to a tracker task in `query` that Unfold's server can look up, or an empty string: a task's link, key
 * or native id. The link of a pull request or of a page of Unfold is none.
 */
export function ticketReference(query) {
  const typed = String(query ?? '').trim();
  if (!typed || typed.length > 500 || /\s/.test(typed) || numberQuery(typed)) return '';
  const url = addressOf(typed);
  if (url) return pullRequestAddress.test(url.pathname) || url.pathname.length < 2 ? '' : typed;
  return ticketShapes.some(shape => shape.test(typed)) ? typed : '';
}

function numberQuery(typed) { const short = typedNumber(typed); return short ? [typed, short] : (/^#?([1-9][0-9]{0,19})$/.exec(typed.replace(/\s+/g, ''))) || /^https?:\/\/[^\s#]+#work\/([1-9][0-9]{0,19})(?:\?\S*)?$/.exec(typed); }

/**
 * Filters and orders `entries` for `query`. Without a query: the primary entries under Recent, Commands and Go
 * to. With one: every match, best first within each group (a recent item's boost counts there), a few per group,
 * groups ordered by their best match without that boost; for one or two letters Go to and Commands come first. A
 * Work Item number (`105`, `#105` or a link to its page) always offers that Work Item first, by title when it is
 * loaded. A pasted link of a tracker task or a pull request finds the loaded Work Item it belongs to. Without
 * any match there is one `next` group that offers the Work page. `status` holds the state of the Work Item
 * search: `loading` shows a loading Work Items group when the query matched no page or command, `found` lists the ids
 * of the Work Items the typed ticket was looked up to, and `offline` (no Ploeg for this account) drops the number jump
 * and the Work page.
 * @returns {{ id: string, label: string, note?: string, loading?: boolean, results: { entry: object, match: object }[] }[]}
 */
export function searchPalette(query, entries, status = {}) {
  const typed = String(query ?? '').trim();
  if (!typed) {
    return emptyGroups.map(id => ({ id, label: groupLabels[id], results: entries.filter(entry => entry.group === id && entry.primary).slice(0, limits[id]).map(entry => ({ entry, match: noMatch })) })).filter(group => group.results.length);
  }
  const scored = [];
  entries.forEach((entry, order) => {
    if (entry.group === 'recent') return;
    const match = matchEntry(typed, entry);
    if (match) scored.push({ entry, match, order });
  });
  for (const entry of [...pastedReference(typed, entries), ...entries.filter(entry => entry.itemId && status.found?.includes(entry.itemId) && entry.group === 'items')]) if (!scored.some(result => result.entry === entry)) scored.push({ entry, match: noMatch, order: 0 });
  const jump = status.offline ? null : numberQuery(typed);
  if (jump) {
    const known = scored.find(result => result.entry.itemId === jump[1]);
    if (known) known.match = { ...known.match, score: Infinity, base: Infinity };
    else scored.push({ entry: { id: `jump-${jump[1]}`, group: 'items', label: `Open Work Item #${jump[1]}`, meta: 'Go straight to its page', quiet: true, icon: 'hash', hash: `work/${jump[1]}`, run: 'go' }, match: { ...noMatch, score: Infinity, base: Infinity }, order: -1 });
  }
  const groups = new Map();
  for (const result of scored) {
    if (!groups.has(result.entry.group)) groups.set(result.entry.group, []);
    groups.get(result.entry.group).push(result);
  }
  const wantsItems = Boolean(jump) || ![...groups.keys()].some(id => commandGroups.includes(id));
  if (status.loading && wantsItems && !groups.has('items')) groups.set('items', []);
  const short = !jump && typed.replace(/\s+/g, '').length <= shortQuery;
  const rank = id => (jump && id === 'items' ? 2 : short && commandGroups.includes(id) ? 1 : 0);
  const ordered = [...groups.entries()].map(([id, results]) => {
    results.sort((a, b) => Number(Boolean(a.entry.disabled)) - Number(Boolean(b.entry.disabled)) || b.match.score - a.match.score || a.order - b.order);
    const best = Math.max(0, ...results.filter(result => !result.entry.disabled).map(result => result.match.base));
    const group = { id, label: groupLabels[id], best, results: results.slice(0, limits[id]).map(({ entry, match }) => ({ entry, match })) };
    if (id === 'items' && status.loading) { group.loading = true; group.note = 'Loading…'; }
    return group;
  }).sort((a, b) => rank(b.id) - rank(a.id) || b.best - a.best);
  if (!ordered.length) return status.offline ? [] : [{ id: 'next', label: groupLabels.next, results: [{ entry: nextStep, match: noMatch }] }];
  return ordered.map(({ best, ...group }) => group);
}

/**
 * What the palette says about the Work Item search above its results, or null: that the Work Items could not be
 * loaded (with a retry), or which lists are missing from them. It speaks only while the query may be after a
 * Work Item: a number, a query that matched Work Items, or one that matched no page or command.
 * @returns {{ tone: string, text: string, retry: boolean } | null}
 */
export function searchNotice(query, groups, status = {}) {
  const typed = String(query ?? '').trim();
  if (!typed || status.offline || status.loading) return null;
  const others = groups.some(group => commandGroups.includes(group.id) && group.results.length);
  const items = groups.some(group => group.id === 'items' && group.results.some(result => result.entry.itemId));
  const wanted = Boolean(numberQuery(typed)) || !others;
  if (status.error && wanted) return { tone: 'danger', text: ['Work Items could not be loaded.', typeof status.error === 'string' ? status.error : ''].filter(Boolean).join(' '), retry: true };
  if (status.partial && (wanted || items)) return { tone: 'attention', text: `${status.partial} could not be read · results may be incomplete`, retry: true };
  return null;
}
