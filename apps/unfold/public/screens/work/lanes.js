import { urgentFirst } from '../../core/urgency.js';
import { byId, newestFirst } from './records.js';

/** The Work lanes in the order the lane control shows them: closest to shipping first. */
export const ploegLanes = Object.freeze([
  Object.freeze({ id: 'awaiting_review', label: 'Ready for review', tone: 'review' }),
  Object.freeze({ id: 'needs_human', label: 'Needs you', tone: 'attention' }),
  Object.freeze({ id: 'stale', label: 'Stopped retrying', tone: 'severe' }),
  Object.freeze({ id: 'leased', label: 'Running' }),
  Object.freeze({ id: 'queued', label: 'Queued' }),
  Object.freeze({ id: 'open', label: 'Open', newestFirst: true }),
  Object.freeze({ id: 'closed', label: 'Closed', newestFirst: true }),
]);

const laneIds = ploegLanes.map(lane => lane.id);

export const newestFirstLane = lane => Boolean(ploegLanes.find(entry => entry.id === lane)?.newestFirst);

const linePlace = item => item.queuePlace?.place ?? Number.MAX_SAFE_INTEGER;
const laneOrder = lane => newestFirstLane(lane) ? newestFirst : (a, b) => linePlace(a) - linePlace(b) || urgentFirst(a, b) || byId(a, b);

export const spansStates = lane => lane === 'open' || lane === 'closed';

/** The lane on screen: the chosen one, or Ready for review while it holds work, otherwise Needs you. */
export function activePloegLane(state) {
  if (state.ploegLane) return state.ploegLane;
  return state.ploeg?.lanes?.awaiting_review?.items.length ? 'awaiting_review' : 'needs_human';
}

/**
 * Merges one `GET /api/ploeg?team=` response per Team into one overview for "All teams". `results` is
 * `[{ team, data } | { team, error }]`. Lanes hold every Team's loaded items in id order, newest first in Open and Closed; `cursors` keeps each
 * Team's next page and `partial` says whether any Team has more. A Team that failed is listed in `errors`; the
 * overview is available while at least one Team answered.
 */
export function mergeOverviews(results) {
  const answered = results.filter(result => result.data?.available);
  const errors = results.filter(result => result.error || !result.data?.available).map(result => ({ team: result.team, message: result.error?.message || result.data?.message || 'Ploeg did not answer.' }));
  const first = answered[0]?.data || results.find(result => result.data)?.data;
  if (!answered.length) return { configured: first?.configured ?? true, available: false, demo: Boolean(first?.demo), teams: first?.teams || [], selectedTeam: '', allTeams: true, message: errors[0]?.message || 'Ploeg did not answer.', errors };
  const lanes = Object.fromEntries(laneIds.map(lane => {
    const cursors = {};
    const items = [];
    const seen = new Set();
    for (const { team, data } of answered) {
      const page = data.lanes?.[lane];
      if (!page) continue;
      if (page.nextCursor) cursors[team] = page.nextCursor;
      for (const item of page.items) if (!seen.has(item.id)) { seen.add(item.id); items.push(item); }
    }
    items.sort(laneOrder(lane));
    return [lane, { items, nextCursor: Object.values(cursors)[0] || null, cursors, partial: Object.keys(cursors).length > 0 }];
  }));
  const fetched = answered.map(result => Date.parse(result.data.fetchedAt)).filter(Number.isFinite);
  return { configured: true, available: true, demo: answered.some(result => result.data.demo), teams: first.teams, selectedTeam: '', allTeams: true, lanes, fetchedAt: fetched.length ? new Date(Math.min(...fetched)).toISOString() : undefined, trackerUrl: first.trackerUrl, message: first.message, errors };
}

/** Gives a single Team's overview the same lane shape as a merged one (`cursors`, `partial`). */
export function teamOverview(data) {
  if (!data?.available || !data.lanes) return { ...data, allTeams: false, errors: [] };
  const lanes = Object.fromEntries(Object.entries(data.lanes).map(([lane, page]) => [lane, { ...page, cursors: page.nextCursor ? { [data.selectedTeam]: page.nextCursor } : {}, partial: Boolean(page.nextCursor) }]));
  return { ...data, lanes, allTeams: false, errors: [] };
}

/**
 * Adds a loaded page of `team` to `lane`: new items only, in the lane's id order, with that Team's next cursor. The lane
 * remembers in `more` which items each Team added through extra pages, so a refresh can keep them.
 */
export function appendPage(lanePage, team, page, lane) {
  const seen = new Set(lanePage.items.map(item => item.id));
  const added = page.items.filter(item => !seen.has(item.id));
  const items = [...lanePage.items, ...added].sort(laneOrder(lane));
  const cursors = { ...lanePage.cursors };
  if (page.nextCursor) cursors[team] = page.nextCursor; else delete cursors[team];
  const more = { ...lanePage.more, [team]: [...(lanePage.more?.[team] || []), ...added.map(item => item.id)] };
  return { items, nextCursor: Object.values(cursors)[0] || null, cursors, partial: Object.keys(cursors).length > 0, more };
}

/**
 * Folds a fresh first-page overview into the one on screen, so a refresh never drops what Load more added. For a
 * lane that went past its first page, the fresh first page replaces the old one, the items from later pages stay,
 * and each extended Team keeps its deeper cursor (or none, when its pages ran out). Other lanes take the fresh page.
 */
export function refreshOverview(previous, fresh) {
  if (!previous?.available || !fresh?.available || !previous.lanes || !fresh.lanes) return fresh;
  const lanes = Object.fromEntries(Object.entries(fresh.lanes).map(([lane, page]) => {
    const old = previous.lanes[lane];
    const extended = Object.keys(old?.more || {}).filter(team => old.more[team].length);
    if (!extended.length) return [lane, page];
    const kept = new Set(extended.flatMap(team => old.more[team]));
    const seen = new Set(page.items.map(item => item.id));
    const items = [...page.items, ...old.items.filter(item => kept.has(item.id) && !seen.has(item.id))].sort(laneOrder(lane));
    const cursors = { ...page.cursors };
    for (const team of extended) { if (old.cursors?.[team]) cursors[team] = old.cursors[team]; else delete cursors[team]; }
    return [lane, { ...page, items, cursors, nextCursor: Object.values(cursors)[0] || null, partial: Object.keys(cursors).length > 0, more: old.more }];
  }));
  return { ...fresh, lanes };
}

/** The label of the list a Work Item page goes back to: its lane, "Open Work Items" or "Closed Work Items". */
export function laneBackLabel(lane) {
  if (spansStates(lane)) return `${ploegLanes.find(entry => entry.id === lane).label} Work Items`;
  return ploegLanes.find(entry => entry.id === lane)?.label || 'Work';
}
