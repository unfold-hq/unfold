import { escape } from '../core/dom.js';
import { icon } from '../core/icons.js';

const glyphOf = ok => ok === true ? 'check' : ok === false ? 'x-circle' : 'help-circle';

/**
 * What is known about something before a person goes on with it, a line each: right, wrong or not known yet.
 * @param {{ ok: boolean|null, text: string }[]} facts
 * @param {{ label?: string, words?: { right: string, wrong: string } }} [options] `label` names the list; `words` say to a screen reader what the picture shows, where the text alone does not.
 * @returns {string}
 */
export function factChecks(facts, { label, words } = {}) {
  const said = ok => words && typeof ok === 'boolean' ? `<span class="sr-only">${escape(ok ? words.right : words.wrong)}: </span>` : '';
  return `<ul class="fact-checks"${label ? ` aria-label="${escape(label)}"` : ''}>${facts.map(({ ok, text }) => `<li data-ok="${ok === true || ok === false ? ok : 'unknown'}">${icon(glyphOf(ok))}<span>${said(ok)}${escape(text)}</span></li>`).join('')}</ul>`;
}
