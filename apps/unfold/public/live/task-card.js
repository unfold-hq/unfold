import { button } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { askedPicture } from '../core/asked-picture.js';
import { personNotesFolded, personNotesMarkup } from '../core/person-notes.js';
import { cx, escape } from './parts.js';
import { originStamp } from './work-parts.js';

const shownCharacters = 420;
const shownLines = 6;
const shownConditions = 3;

const isLong = ({ text, conditions }) => text.length > shownCharacters || text.split('\n').filter(line => line.trim()).length > shownLines || conditions.length > shownConditions;

function doneWhen(conditions) {
  if (!conditions.length) return '';
  const rows = conditions.map(condition => `<li class="${cx('lv-task-condition', `is-${condition.state}`)}" data-private>${escape(condition.text)}</li>`).join('');
  return `<div class="lv-task-done"><h3 class="lv-overline">Done when</h3><ul class="lv-task-conditions">${rows}</ul></div>`;
}

/**
 * The task itself, at the top of the Work Item page: where it came from, a link that opens it in its tracker, what it
 * asks for and when it is done, what people asked for later, and the marked-up screenshot it started from. Long text folds to its first lines behind "Show the whole task".
 * @param {object} view A `workView` result.
 * @param {{ open?: boolean, viewer?: { id?: string } | null, now?: number }} [options] Whether a long task shows in full, and who reads it.
 * @param {(text: string) => string} [render] The Markdown renderer.
 * @returns {string}
 */
export function taskCard(view, { open = false, viewer = null, now = view.live?.now } = {}, render = text => `<p>${escape(text)}</p>`) {
  const { text, conditions } = view.brief;
  const id = `lv-task-${view.id}`;
  const notes = view.task.notes ?? [];
  const long = isLong(view.brief);
  const link = view.task.url ? button({ label: view.task.openLabel, size: 'sm', href: view.task.url, external: true, data: { linkOut: 'tracker' } }) : '';
  const asks = text ? render(text) : `<p class="lv-task-empty">${conditions.length ? 'The task says only when it is done.' : 'The task has no description, so the agents have only its title to go by.'}</p>`;
  const toggle = long || personNotesFolded(notes) ? `<button type="button" class="button ghost sm lv-task-toggle" data-action="work-brief" aria-expanded="${open}" aria-controls="${escape(id)}-text${notes.length ? ` ${escape(id)}-asked` : ''}">${icon(open ? 'chevron-up' : 'chevron-down')}<span class="button-label">${open ? 'Show less' : 'Show the whole task'}</span></button>` : '';
  return `<section class="lv-panel lv-task" aria-labelledby="${escape(id)}-title"><header class="lv-task-head"><h2 class="lv-task-title" id="${escape(id)}-title">${icon('tasks')}The task</h2>${originStamp(view)}${link}</header><div class="${cx('lv-task-body', conditions.length ? 'is-split' : '')}" id="${escape(id)}-text"${long && !open ? ' data-clamped' : ''}><div class="lv-task-asks prose" data-private>${asks}</div>${doneWhen(conditions)}</div>${personNotesMarkup(notes, { viewer, open, id: `${id}-asked`, now })}${toggle}${askedPicture(view.id, view.task.files)}</section>`;
}
