import { escape } from './dom.js';
import { icon } from './icons.js';
import { button, skeleton } from './ui.js';

const nameOf = scope => scope.untrusted?.name || scope.id;

/** The List picker before anything is read: at the top of the tracker, through the connection `account`. */
export const freshPicker = (account = '') => ({ account, level: null, trail: [], error: '', typing: false, typed: '' });

/** The id of the ClickUp List that a pasted link or id names, or an empty string when it names none. */
export function listIdFrom(text) {
  const value = String(text ?? '').trim();
  if (/^\d{3,20}$/.test(value)) return value;
  return (/\/li\/(\d{3,20})(?:[/?#]|$)/.exec(value) ?? /\/6-(\d{3,20})-\d+(?:[/?#]|$)/.exec(value))?.[1] ?? '';
}

/** Whether a person typed something that names no List. */
export const leadsNowhere = typed => Boolean(typed) && !listIdFrom(typed);

/** The only place to go on a level that offers nothing to choose and one container to open, so the picker opens it itself. */
export function onlyWayDown(level) {
  const [scope, ...others] = level?.scopes ?? [];
  return scope && !others.length && !level.nextCursor && scope.browsable && !scope.bindable ? scope : null;
}

function trail(picker, top) {
  const steps = [{ name: top, skipped: picker.trail[0]?.skipped }, ...picker.trail];
  const last = steps.length - 1;
  if (!last) return '';
  return `<nav class="scope-trail" aria-label="${escape(`Where in ${top}`)}">${steps.map((step, depth) => depth === last ? `<span aria-current="location">${escape(step.name)}</span>` : steps[depth + 1].skipped ? `<span>${escape(step.name)}</span>` : button({ label: step.name, size: 'xs', variant: 'ghost', action: 'list-level', data: { depth } })).join(icon('chevron'))}</nav>`;
}

function scopeRow(scope, taken) {
  const name = nameOf(scope);
  const where = scope.bindable ? taken.get(scope.id) : undefined;
  if (where !== undefined) return `<li><span class="scope-row" data-added>${icon('list')}<span class="scope-name">${escape(name)}</span><span class="scope-note">${escape(where ? `In ${where}` : 'Added already')}</span></span></li>`;
  if (scope.bindable) return `<li><button type="button" class="scope-row" data-action="list-pick" data-id="${escape(scope.id)}" data-name="${escape(name)}">${icon('list')}<span class="scope-name">${escape(name)}</span></button></li>`;
  return `<li><button type="button" class="scope-row" data-action="list-open" data-ref="${escape(scope.ref)}" data-name="${escape(name)}"${scope.browsable ? '' : ' disabled'}>${icon('folder')}<span class="scope-name">${escape(name)}</span>${icon('chevron')}</button></li>`;
}

function byName(picker, { top, taken }) {
  const { level } = picker;
  if (!level) return `<div class="scope-picker" aria-busy="true">${trail(picker, top)}${skeleton({ rows: 3 })}</div>`;
  const rows = level.scopes.length ? `<ul class="scope-list">${level.scopes.map(scope => scopeRow(scope, taken)).join('')}</ul>` : '<p class="scope-empty">There is nothing here that the Unfold member can see. Share the List with it, then look again.</p>';
  const more = level.nextCursor ? button({ id: 'list-more', label: 'Show more', size: 'sm', variant: 'ghost', action: 'list-more' }) : '';
  return `<div class="scope-picker" id="list-picker" tabindex="-1" role="group" aria-label="${escape(`Lists in ${top}`)}">${trail(picker, top)}${rows}${more}</div>`;
}

function byLink(picker, top) {
  const back = picker.error ? button({ label: 'Try again', icon: 'refresh', size: 'sm', variant: 'ghost', action: 'list-browse' }) : button({ label: `Choose from ${top} instead`, size: 'sm', variant: 'ghost', action: 'list-browse' });
  return `<form data-form="list-link" class="connect-form"><div class="field">${picker.error ? `<p class="field-hint">${escape(picker.error)}</p>` : ''}<label class="field-label" for="list-link">Link to the List</label><input id="list-link" name="link" data-list-link value="${escape(picker.typed)}" autocomplete="off" spellcheck="false" aria-describedby="list-link-hint list-link-error"><p class="field-error" id="list-link-error" role="alert"${leadsNowhere(picker.typed) ? '' : ' hidden'}>That link does not lead to a List.</p><p class="field-hint" id="list-link-hint">${escape(`In ${top}, open the ⋯ menu next to the List and choose Copy link.`)}</p></div><div class="connect-actions">${button({ label: 'Use this List', type: 'submit', variant: 'primary' })}${back}</div></form>`;
}

/**
 * Chooses a List by walking down the tracker, or by its link when the tracker cannot be read.
 * @param {ReturnType<typeof freshPicker>} picker
 * @param {{ top: string, taken?: Map<string, string> }} options `top` names the tracker; `taken` holds the Lists that cannot be chosen, each with the project it belongs to or an empty string.
 * @returns {string}
 */
export function listPicker(picker, { top, taken = new Map() }) {
  if (picker.typing || picker.error) return byLink(picker, top);
  return `${byName(picker, { top, taken })}${button({ label: 'Paste a link instead', size: 'sm', variant: 'ghost', action: 'list-type' })}`;
}
