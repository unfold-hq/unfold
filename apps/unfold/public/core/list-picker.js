import { button, cluster, field, form, note, pickList, pickTrail, skeleton, stack } from '../components/index.js';

const nameOf = scope => scope.untrusted?.name || scope.id;

/** The List picker before anything is read: at the top of the tracker, through the connection `account`. */
export const freshPicker = (account = '') => ({ account, level: null, trail: [], error: '', typing: false, typed: '', refused: false });

/** The id of the ClickUp List that a pasted link or id names, or an empty string when it names none. */
export function listIdFrom(text) {
  const value = String(text ?? '').trim();
  if (/^\d{3,20}$/.test(value)) return value;
  return (/\/li\/(\d{3,20})(?:[/?#]|$)/.exec(value) ?? /\/6-(\d{3,20})-\d+(?:[/?#]|$)/.exec(value))?.[1] ?? '';
}

/** The only place to go on a level that offers nothing to choose and one container to open, so the picker opens it itself. */
export function onlyWayDown(level) {
  const [scope, ...others] = level?.scopes ?? [];
  return scope && !others.length && !level.nextCursor && scope.browsable && !scope.bindable ? scope : null;
}

function trail(picker, top) {
  const steps = [{ name: top, skipped: picker.trail[0]?.skipped }, ...picker.trail];
  if (steps.length === 1) return '';
  return pickTrail({ label: `Where in ${top}`, steps: steps.map(({ name }, depth) => ({ title: name, ...(steps[depth + 1]?.skipped ? {} : { action: 'list-level', data: { depth } }) })) });
}

function listItem(scope, taken) {
  const title = nameOf(scope);
  if (!scope.bindable) return { icon: 'folder', title, action: 'list-open', data: { ref: scope.ref, name: title }, disabled: !scope.browsable, opens: true };
  const where = taken.get(scope.id);
  if (where !== undefined) return { icon: 'list', title, note: where ? `In ${where}` : 'Added already' };
  return { icon: 'list', title, action: 'list-pick', data: { id: scope.id, name: title } };
}

function byName(picker, { top, taken }) {
  const { level } = picker;
  const head = trail(picker, top);
  if (!level) return pickList({ head, reading: skeleton({ rows: 3 }) });
  return pickList({
    id: 'list-picker', label: `Lists in ${top}`, head, items: level.scopes.map(scope => listItem(scope, taken)),
    empty: 'There is nothing here that the Unfold member can see. Share the List with it, then look again.',
    foot: level.nextCursor ? button({ id: 'list-more', label: 'Show more', size: 'sm', variant: 'ghost', action: 'list-more' }) : '',
  });
}

function byLink(picker, top) {
  const back = picker.error ? button({ label: 'Try again', icon: 'refresh', variant: 'ghost', action: 'list-browse' }) : button({ label: `Choose from ${top} instead`, variant: 'ghost', action: 'list-browse' });
  const link = field({
    id: 'list-link', name: 'link', label: 'Link to the List', value: picker.typed, autocomplete: 'off', spellcheck: false, data: { listLink: '' },
    hint: `In ${top}, open the ⋯ menu next to the List and choose Copy link.`, error: picker.refused ? 'That link does not lead to a List.' : '',
  });
  const byHand = form({ name: 'list-link', fields: [link], actions: [button({ label: 'Use this List', type: 'submit', variant: 'primary' }), back] });
  return stack([picker.error ? note({ icon: 'alert', text: picker.error }) : '', byHand], { gap: 'sm' });
}

/**
 * Chooses a List by walking down the tracker, or by its link when the tracker cannot be read.
 * @param {ReturnType<typeof freshPicker>} picker
 * @param {{ top: string, taken?: Map<string, string> }} options `top` names the tracker; `taken` holds the Lists that cannot be chosen, each with the project it belongs to or an empty string.
 * @returns {string}
 */
export function listPicker(picker, { top, taken = new Map() }) {
  if (picker.typing || picker.error) return byLink(picker, top);
  return stack([byName(picker, { top, taken }), cluster([button({ label: 'Paste a link instead', size: 'sm', variant: 'ghost', action: 'list-type' })])], { gap: 'sm' });
}
