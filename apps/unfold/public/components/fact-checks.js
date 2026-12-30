import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';

const glyphOf = ok => ok === true ? 'check' : ok === false ? 'x-circle' : 'help-circle';

/**
 * What is known about something before a person goes on with it, a line each: right, wrong or not known yet.
 * @param {{ ok: boolean|null, text: string }[]} facts
 * @param {{ label?: string }} [options] Accessible name of the list.
 * @returns {string}
 */
export function factChecks(facts, { label } = {}) {
  return `<ul class="fact-checks"${label ? ` aria-label="${escape(label)}"` : ''}>${facts.map(({ ok, text }) => `<li data-ok="${ok === true || ok === false ? ok : 'unknown'}">${icon(glyphOf(ok))}<span>${escape(text)}</span></li>`).join('')}</ul>`;
}
