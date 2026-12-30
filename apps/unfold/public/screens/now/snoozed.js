import { safeUrl } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import * as format from '../../core/format.js';
import { button, cluster, note, rows, section, stack } from '../../components/index.js';
import { snoozeKey } from '../../core/snoozes.js';
import { refusedRow } from './waiting.js';
import { thingRow } from './rows.js';
import { domKey } from './words.js';

/**
 * How a person puts a row off: `toggle` is the button and `options` the choices while they stand open, both '' where
 * snoozing is not on offer. A task Ploeg could not start can also be dismissed.
 * @returns {{ toggle: string, options: string }}
 */
export function snoozeSlot(entry, kind, title, context) {
  if (!context.snoozable) return { toggle: '', options: '' };
  const key = snoozeKey(entry, kind);
  const id = domKey(key);
  const data = { key, target: kind };
  const toggle = button({ id: `now-snooze-${id}`, label: 'Snooze', icon: 'clock', size: 'sm', action: 'now-snooze-menu', data, expanded: context.snoozeOpen === key, controls: `now-snooze-options-${id}`, ariaLabel: `${kind === 'task' ? 'Snooze or dismiss' : 'Snooze'} “${title}”` });
  if (context.snoozeOpen !== key) return { toggle, options: '' };
  const until = (value, label) => button({ id: `now-snooze-${value}-${id}`, label, size: 'sm', action: 'now-snooze', data: { ...data, until: value } });
  const choices = [until('1d', '1 day'), until('1w', '1 week'), until('change', 'Until it changes'), kind === 'task' ? button({ id: `now-dismiss-${id}`, label: 'Dismiss', size: 'sm', action: 'now-dismiss', data }) : ''].filter(Boolean);
  return { toggle, options: `<div id="now-snooze-options-${id}">${stack([note({ text: 'Hide it from your Now. It comes back sooner if it changes.' }), cluster(choices, { gap: 'sm', label: `Snooze “${title}” on your Now` })], { gap: 'sm' })}</div>` };
}

function snoozedRow({ entry, kind, snooze }, context) {
  const title = entry.title || (kind === 'task' ? `Task ${entry.externalId}` : `Work Item ${entry.id}`);
  const key = snoozeKey(entry, kind);
  return thingRow({
    key: '', id: `now-row-z-${domKey(key)}`, title, href: kind === 'task' ? safeUrl(entry.url) : `#work/${encodeURIComponent(entry.id)}`, external: kind === 'task', lead: icon('clock'),
    ...(snooze.untilAt ? { textHtml: `Snoozed until ${format.timeHtml(snooze.untilAt, { display: 'absolute', now: context.now })}` } : { text: snooze.kind === 'dismiss' ? 'Dismissed until it changes' : 'Snoozed until it changes' }),
    action: button({ id: `now-unsnooze-${domKey(key)}`, label: 'Bring back', size: 'sm', action: 'now-unsnooze', data: { key }, ariaLabel: `Bring “${title}” back to Now` }),
  }, context);
}

const fold = (context, { id, title, items, label }) => section({ fold: true, id, title, note: format.count(items.length), open: context.sections.has(id), action: 'fold', data: { id }, body: rows(items, { label }) });

/** What the person put off and the refusals older than a week, each folded. */
export function quietFolds({ snoozed, older }, context) {
  return [
    snoozed.length ? fold(context, { id: 'now-snoozed', title: snoozed.some(({ snooze }) => snooze.kind === 'dismiss') ? 'Snoozed or dismissed' : 'Snoozed', items: snoozed.map(item => snoozedRow(item, context)), label: 'Snoozed' }) : '',
    older.length ? fold(context, { id: 'now-older', title: 'Older tasks Ploeg could not start', items: older.map(entry => refusedRow(entry, context)), label: 'Could not start, longer than a week ago' }) : '',
  ];
}
