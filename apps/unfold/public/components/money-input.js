import * as format from '../core/format.js';
import { escape } from '../core/dom.js';

/**
 * The one money field for a budget: a `US$` prefix, the amount written in the number format in use (`5,00` in nl-NL),
 * `inputmode="decimal"`, and both a comma and a full stop accepted (read it back with `format.parseAmount`). `value`
 * is a number or the text a person already typed; `attrs` is extra, already escaped attribute markup (for example
 * `aria-describedby`); `required: false` is for an amount a person may leave empty.
 * @param {{ id: string, name: string, value?: number|string, attrs?: string, required?: boolean }} options
 * @returns {string}
 */
export function budgetInput({ id, name, value, attrs = '', required = true } = {}) {
  const text = typeof value === 'number' ? format.amountText(value) : String(value ?? '');
  return `<span class="money-input"><span class="money-input-prefix" aria-hidden="true">US$</span><input id="${escape(id)}" name="${escape(name)}" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${escape(text)}"${required ? ' required' : ''}${attrs ? ` ${attrs}` : ''}></span>`;
}
