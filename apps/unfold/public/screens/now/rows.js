import { escape } from '../../core/dom.js';
import { cluster, row, stack } from '../../components/index.js';

/** How many rows of each list stand open before a person asks for the rest. */
export const firstRows = 5;

/** The first rows of a list; one row more is shown instead of a button that hides it. */
export const first = rows => rows.length > firstRows + 1 ? rows.slice(0, firstRows) : rows;

/** The lead of a row an agent works on now. */
export const atWorkNow = '<span class="live-dot" aria-hidden="true"></span>';

/** One sentence in an open row, '' without text. */
export const sentence = text => text ? `<p>${escape(text)}</p>` : '';

/** Facts beside each other, apart by dots; '' when none is known. Each is HTML. */
export function dotted(facts) {
  const known = facts.filter(Boolean);
  return known.length ? `<p class="meta">${known.join(' · ')}</p>` : '';
}

/**
 * What a row shows once it is open: sentences, facts, the buttons that are not the first choice, and the ways to put it
 * off while the person chooses one. Everything is HTML; '' when there is nothing.
 * @param {{ lines?: string[], facts?: string[], buttons?: string[], snooze?: { toggle: string, options: string } }} parts
 */
export function openedRow({ lines = [], facts = [], buttons = [], snooze = { toggle: '', options: '' } }) {
  const actions = [...buttons, snooze.toggle].filter(Boolean);
  const parts = [...lines, dotted(facts), actions.length ? `<div data-insight="now.row.link">${cluster(actions, { gap: 'sm' })}</div>` : '', snooze.options].filter(Boolean);
  return parts.length ? stack(parts, { gap: 'sm' }) : '';
}

/**
 * One thing on Now. `key` names it among the open rows, `id` is on its title, which the keys j and k go to, and `target`
 * is what the key o opens. `more` stands behind the arrow of the row.
 * @param {{ key: string, id: string, title: string, href?: string, external?: boolean, tone?: string, lead?: string, badge?: string, text?: string, textHtml?: string, time?: string, action?: string, more?: string, target?: { href: string, label: string } | null, insight?: string }} thing
 * @param {{ openRow?: string | null }} context
 */
export function thingRow({ key, id, title, href, external, tone, lead, badge, text, textHtml, time, action, more, target, insight }, { openRow = null }) {
  return row({
    id: `${id}-row`, titleId: id, titleData: { nowRow: true, ...(target ? { openUrl: target.href, openLabel: target.label } : {}) }, data: insight ? { insight } : undefined,
    title, href, external, tone, lead, badge, text, textHtml, time, controls: action ? `<span data-insight="now.row.primary">${action}</span>` : '',
    more, open: Boolean(more) && openRow === key, expand: { action: 'now-open-row', data: { key } },
  });
}
