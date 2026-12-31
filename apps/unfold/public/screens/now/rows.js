import { escape } from '../../core/dom.js';
import { cluster, note, row, stack } from '../../components/index.js';

/** How many rows of each list stand open before a person asks for the rest. */
export const firstRows = 5;

/** The first rows of a list; one row more is shown instead of a button that hides it. */
export const first = rows => rows.length > firstRows + 1 ? rows.slice(0, firstRows) : rows;

/** One sentence in an open row, '' without text. */
export const sentence = text => text ? `<p>${escape(text)}</p>` : '';

const dotted = facts => facts.length ? note({ html: facts.join(' · ') }) : '';

/**
 * What a row shows once it is open: sentences, facts, the buttons that are not the first choice, and the menu that puts
 * it off. Everything is HTML; '' when there is nothing.
 * @param {{ lines?: string[], facts?: string[], buttons?: string[] }} parts
 */
export function openedRow({ lines = [], facts = [], buttons = [] }) {
  const actions = buttons.filter(Boolean);
  const parts = [...lines, dotted(facts.filter(Boolean)), actions.length ? `<div data-insight="now.row.link">${cluster(actions)}</div>` : ''].filter(Boolean);
  return parts.length ? stack(parts) : '';
}

/**
 * One thing on Now, as a shared `row`. `key` names it among the open rows, `id` is on its title, which the keys j and k
 * go to, and `target` is what the key o opens. `action` is its one button, and `more` stands behind its arrow.
 * @param {{ key: string, id: string, title: string, action?: string, more?: string, target?: { href: string, label: string } | null, insight?: string } & Record<string, unknown>} thing
 * @param {{ openRow?: string | null }} context
 */
export function thingRow({ key, id, action = '', more = '', target = null, insight = '', ...shown }, { openRow = null }) {
  const opens = target ? { openUrl: target.href, openLabel: target.label } : {};
  return row({
    ...shown, id: `${id}-row`, titleId: id, titleData: { nowRow: true, ...opens, ...(insight ? { insight } : {}) },
    controls: action ? `<span data-insight="now.row.primary">${action}</span>` : '',
    ...(more ? { more, open: openRow === key, expand: { action: 'now-open-row', data: { key }, label: `More about “${shown.title}”` } } : {}),
  });
}
