import { escape, safeUrl } from '../../core/dom.js';
import * as format from '../../core/format.js';
import { button, menu, rows, section } from '../../components/index.js';
import { snoozeKey } from '../../core/snoozes.js';
import { refusedRow } from './waiting.js';
import { thingRow } from './rows.js';
import { domKey } from './words.js';

/**
 * How a person puts a row off, '' where snoozing is not on offer.
 * @param {object} entry
 * @param {'work'|'task'} kind
 * @param {{ snoozable?: boolean }} context
 */
export function snoozeMenu(entry, kind, context) {
  if (!context.snoozable) return '';
  const key = snoozeKey(entry, kind);
  const id = domKey(key);
  const data = { key, target: kind };
  const until = (value, label) => button({ id: `now-snooze-${value}-${id}`, label, variant: 'ghost', size: 'sm', action: 'now-snooze', data: { ...data, until: value } });
  return menu({ id: `now-snooze-${id}`, label: 'Snooze', align: 'start', items: [until('1d', 'For a day'), until('1w', 'For a week'), until('change', 'Until it changes')] });
}

function snoozedRow({ entry, kind, snooze }, context) {
  const title = entry.title || (kind === 'task' ? `Task ${entry.externalId}` : `Work Item ${entry.id}`);
  const key = snoozeKey(entry, kind);
  return thingRow({
    key: '', id: `now-row-z-${domKey(key)}`, title, href: kind === 'task' ? safeUrl(entry.url) : `#work/${encodeURIComponent(entry.id)}`, external: kind === 'task', icon: 'clock',
    ...(snooze.untilAt ? { textHtml: `Snoozed until ${format.timeHtml(snooze.untilAt, { display: 'absolute', now: context.now })}. It comes back sooner if it changes.` } : { text: `${snooze.kind === 'dismiss' ? 'Dismissed' : 'Snoozed'} until it changes.` }),
    action: button({ id: `now-unsnooze-${domKey(key)}`, label: 'Bring back', size: 'sm', action: 'now-unsnooze', data: { key }, ariaLabel: `Bring “${title}” back to Now` }),
  }, context);
}

const fold = (context, { id, title, items }) => section({ fold: true, id, title, note: escape(format.count(items.length)), open: context.sections.has(id), body: rows(items, { label: title, framed: true }) });

/** What the person put off and the refusals older than a week, each folded. */
export function quietFolds({ snoozed, older }, context) {
  return [
    snoozed.length ? fold(context, { id: 'now-snoozed', title: 'Put off', items: snoozed.map(item => snoozedRow(item, context)) }) : '',
    older.length ? fold(context, { id: 'now-older', title: 'Could not start, over a week ago', items: older.map(entry => refusedRow(entry, context)) }) : '',
  ];
}
