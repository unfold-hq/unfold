import { escape, safeUrl } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import * as format from '../../core/format.js';
import { snoozeKey } from '../../core/snoozes.js';
import { refusalRow } from './refused.js';

export const domKey = key => key.replace(/[^A-Za-z0-9_-]/g, '-');

export function snoozeSlot(entry, kind, title, context) {
  if (!context.snoozable) return { toggle: '', options: '' };
  const key = snoozeKey(entry, kind);
  const id = domKey(key);
  const open = context.snoozeOpen === key;
  const data = `data-key="${escape(key)}" data-target="${kind}"`;
  const toggle = `<button type="button" class="button ghost sm now-snooze-toggle" id="now-snooze-${id}" data-action="now-snooze-menu" ${data} aria-expanded="${open}"${open ? ` aria-controls="now-snooze-options-${id}"` : ''} aria-label="${kind === 'task' ? 'Snooze or dismiss' : 'Snooze'} “${escape(title)}”">${icon('clock')}<span class="button-label">Snooze</span></button>`;
  if (!open) return { toggle, options: '' };
  const choice = (until, label) => `<button type="button" class="button secondary sm" id="now-snooze-${until}-${id}" data-action="now-snooze" ${data} data-until="${until}">${escape(label)}</button>`;
  const dismiss = kind === 'task' ? `<button type="button" class="button secondary sm" id="now-dismiss-${id}" data-action="now-dismiss" ${data}>${icon('eye-off')}<span class="button-label">Dismiss</span></button>` : '';
  const options = `<div class="now-snooze-options" id="now-snooze-options-${id}" role="group" aria-label="Snooze “${escape(title)}” on your Now"><span class="now-snooze-hint">Hide from your Now. It comes back sooner if it changes.</span>${choice('1d', '1 day')}${choice('1w', '1 week')}${choice('change', 'Until it changes')}${dismiss}</div>`;
  return { toggle, options };
}

function snoozedLine(entry, kind, snooze, context) {
  const title = kind === 'task' ? entry.title || `Task ${entry.externalId}` : entry.title || `Work Item ${entry.id}`;
  const href = kind === 'task' ? safeUrl(entry.url) : `#work/${encodeURIComponent(entry.id)}`;
  const name = href ? `<a class="now-snoozed-title" href="${escape(href)}"${kind === 'task' ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escape(title)}</a>` : `<span class="now-snoozed-title">${escape(title)}</span>`;
  const until = snooze.untilAt ? `Snoozed until ${format.timeHtml(snooze.untilAt, { display: 'absolute', now: context.now })}` : snooze.kind === 'dismiss' ? 'Dismissed until it changes' : 'Snoozed until it changes';
  const key = snoozeKey(entry, kind);
  return `<li class="now-snoozed-item">${name}<span class="now-snoozed-until">${until}</span><button type="button" class="button ghost sm" id="now-unsnooze-${domKey(key)}" data-action="now-unsnooze" data-key="${escape(key)}" aria-label="Unsnooze “${escape(title)}”">${icon('undo')}<span class="button-label">Unsnooze</span></button></li>`;
}

export function quietMarkup(quiet, context) {
  if (!quiet) return '';
  const lines = [];
  if (quiet.snoozed.length) {
    const dismissed = quiet.snoozed.some(item => item.snooze.kind === 'dismiss');
    const text = `${format.count(quiet.snoozed.length)} ${dismissed ? 'snoozed or dismissed' : 'snoozed'} · ${context.showSnoozed ? 'Hide' : 'Show'}`;
    const list = context.showSnoozed ? `<ul class="now-snoozed-list" id="now-snoozed-list">${quiet.snoozed.map(item => snoozedLine(item.entry, item.kind, item.snooze, context)).join('')}</ul>` : '';
    lines.push(`<button type="button" class="now-quiet" id="now-snoozed-toggle" data-action="now-snoozed-toggle" aria-expanded="${Boolean(context.showSnoozed)}"${context.showSnoozed ? ' aria-controls="now-snoozed-list"' : ''}>${icon('clock')}<span>${escape(text)}</span></button>${list}`);
  }
  if (quiet.older.length) {
    const text = `${format.plural(quiet.older.length, 'older refusal')} · ${context.showOlder ? 'Hide' : 'Show'}`;
    const list = context.showOlder ? `<ul class="list now-list now-older-list" id="now-older-list" aria-label="Refusals older than a week">${quiet.older.map(entry => refusalRow(entry, context)).join('')}</ul>` : '';
    lines.push(`<button type="button" class="now-quiet now-quiet-fold" id="now-older-toggle" data-action="now-older-toggle" aria-expanded="${Boolean(context.showOlder)}"${context.showOlder ? ' aria-controls="now-older-list"' : ''}>${icon('chevron-down')}<span>${escape(text)}</span></button>${list}`);
  }
  return lines.length ? `<div class="now-quiet-lines">${lines.join('')}</div>` : '';
}
