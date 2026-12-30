import { text } from './search-match.js';
import { parseHash } from './route.js';

/** The localStorage key of the recently opened Work Items and sessions, newest first, stored per user. */
export const recentKey = 'unfold.recent';

const recentLimit = 8;

/** What an id of a Work Item looks like. */
export const workItemId = /^[1-9][0-9]{0,19}$/;

/** What an id of a session looks like. */
export const sessionId = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;

/** The Work Item (`work/<id>`) or session (`session/<id>`) a hash opens, or null for any other page. */
export function recentFromHash(hash) {
  const { path } = parseHash(hash);
  const item = /^work\/([1-9][0-9]{0,19})$/.exec(path);
  if (item) return { kind: 'work', id: item[1] };
  const session = /^session\/(.+)$/.exec(path);
  return session && sessionId.test(session[1]) ? { kind: 'session', id: session[1] } : null;
}

const validRecent = entry => entry && (entry.kind === 'work' ? workItemId.test(entry.id) : entry.kind === 'session' && sessionId.test(entry.id)) && typeof entry.title === 'string' && entry.title.length <= 300 && !Number.isNaN(Date.parse(entry.at));

/**
 * Reads the stored recent list of `user`. A list stored for someone else, a list without an owner and anything
 * malformed read as empty.
 */
export function parseRecent(raw, user) {
  if (!user) return [];
  try {
    const stored = JSON.parse(raw || 'null');
    if (!stored || typeof stored !== 'object' || Array.isArray(stored) || stored.user !== user || !Array.isArray(stored.entries)) return [];
    return stored.entries.filter(validRecent).slice(0, recentLimit);
  } catch { return []; }
}

/** The stored form of `user`'s recent list; writing it replaces the list of whoever used this browser before. */
export function serializeRecent(user, entries) { return JSON.stringify({ user, entries }); }

/**
 * Moves `entry` (`{ kind, id, title? }`) to the front of the recent `list`, keeping its known title, and keeps at
 * most eight entries.
 */
export function rememberRecent(list, entry, at = new Date().toISOString()) {
  if (!entry) return list;
  const same = item => item.kind === entry.kind && item.id === entry.id;
  const before = list.find(same);
  return [{ kind: entry.kind, id: entry.id, title: text(entry.title) || before?.title || '', at }, ...list.filter(item => !same(item))].slice(0, recentLimit);
}

/**
 * Tracks who is signed in, so data one person loaded never reaches the next person's search in the same tab.
 * `observe(source)` takes the app state: it returns true when the signed-in user changed (the caller then drops
 * what it keeps per user), and it marks every cached list present when someone signs out, or when a different
 * user appears without a sign-out in between, as stale. `leave(source)` marks them at once, for a sign-out.
 * `trusted(value)` returns a cached list only when it is not stale.
 */
export function createScope() {
  let user = null;
  let away = true;
  const stale = new WeakSet();
  const mark = source => {
    for (const value of [source?.now?.data, source?.ploegDetail, source?.ploeg, source?.ploegProposed, source?.ploegRuns, source?.ploegFeed, source?.sessions]) {
      if (value && typeof value === 'object') stale.add(value);
    }
  };
  return {
    observe(source) {
      const id = String(source?.bootstrap?.user?.id ?? '') || null;
      if (!id) { mark(source); away = true; return false; }
      if (id === user && !away) return false;
      if (user !== null && id !== user && !away) mark(source);
      user = id;
      away = false;
      return true;
    },
    leave(source) { mark(source); away = true; },
    trusted(value) { return value && typeof value === 'object' && !stale.has(value) ? value : null; },
    get user() { return away ? null : user; },
  };
}
