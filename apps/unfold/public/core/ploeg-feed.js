import { dayKey, dayLabel } from './format.js';
import { auditEvent } from './states.js';
import { idByPlace, isNewer, newestFirst } from './ploeg-numbers.js';

/** The Activity kinds a person can filter on, as `[id, label]`. */
export const eventGroups = [['work', 'Work Items'], ['runs', 'Runs and attempts'], ['review', 'Review and delivery'], ['spend', 'Spend'], ['other', 'Other']];

export const kindNouns = Object.freeze({ work: 'Work Item', runs: 'Run and attempt', review: 'review and delivery', spend: 'spend', other: 'other' });

const groupPrefixes = { work_item: 'work', created_work_item: 'work', follow_up: 'work', run: 'runs', round: 'runs', shift: 'runs', lease: 'runs', infra_cap: 'runs', operator: 'runs', outcome: 'runs', checkpoint: 'runs', review: 'review', delivery: 'review', llm: 'spend' };

function unique(events) { const seen = new Set(); return events.filter(entry => !seen.has(entry.id) && seen.add(entry.id)).sort(newestFirst(events, entry => entry.at)); }

/**
 * Names an audit action in plain words, with its filter group, tone and glyph. The words come from the one audit
 * table in core/states.js (`auditEvent`), so Activity and the Work Item page read the same; an unknown action reads
 * as its humanized name in the `other` group.
 * @returns {{ group: string, label: string, tone: string, glyph: string }}
 */
export function eventKind(action) {
  const text = String(action ?? '');
  const { label, tone, glyph } = auditEvent({ action: text });
  return { group: groupPrefixes[text.split('.')[0]] || 'other', label, tone, glyph };
}

/**
 * Tells one audit event as a person would read it: its filter group plus `auditEvent`'s label, tone, glyph and
 * detail line (Ploeg's reason, the authorized amount, the infrastructure failures so far).
 * @returns {{ group: string, label: string, tone: string, glyph: string, detail: string }}
 */
export function eventStory(entry) {
  return { group: groupPrefixes[String(entry?.action ?? '').split('.')[0]] || 'other', ...auditEvent(entry) };
}

/**
 * Merges a page of events into the feed without duplicates. `older` appends a page read with `before`;
 * `newer` folds in a fresh first page, and replaces the feed when that page does not reach the events already shown.
 */
export function mergeFeed(feed, page, mode) {
  if (!feed?.events?.length) return { events: unique(page.events), nextCursor: page.nextCursor, added: 0 };
  if (mode === 'older') return { events: unique([...feed.events, ...page.events]), nextCursor: page.nextCursor, added: 0 };
  const known = idByPlace(feed.events.map(entry => entry.id));
  const reaches = page.events.some(entry => !isNewer(entry.id, known));
  if (!reaches && page.nextCursor) return { events: unique(page.events), nextCursor: page.nextCursor, added: page.events.length, reset: true };
  const events = unique([...page.events, ...feed.events]);
  return { events, nextCursor: feed.nextCursor, added: page.events.filter(entry => isNewer(entry.id, known)).length };
}

/**
 * The events of a fresh first page that are newer than the newest one on screen, newest first, without showing
 * them. `gap` is true when the page does not reach the events on screen, so showing them replaces the feed.
 * @returns {{ events: object[], gap: boolean }}
 */
export function newerEvents(feed, page) {
  const events = unique(page?.events || []);
  if (!feed?.events?.length) return { events, gap: false };
  const known = idByPlace(feed.events.map(entry => entry.id));
  return { events: events.filter(entry => isNewer(entry.id, known)), gap: Boolean(page.nextCursor) && events.every(entry => isNewer(entry.id, known)) };
}

/** Groups events (newest first) by local calendar day, keeping their order: `[{ key, label, events }]`. */
export function eventDays(events, now = Date.now()) {
  const days = [];
  for (const entry of events) {
    const key = dayKey(entry.at) || 'unknown';
    if (days.at(-1)?.key !== key) days.push({ key, label: key === 'unknown' ? 'Date not reported' : dayLabel(entry.at, now), events: [] });
    days.at(-1).events.push(entry);
  }
  return days;
}
