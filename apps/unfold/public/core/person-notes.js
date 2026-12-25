import { escape } from './dom.js';
import { timeHtml } from './format.js';

/** How many notes a folded task card shows, and from how many characters or lines a note folds to its first lines. */
export const personNotesFold = Object.freeze({ shown: 2, characters: 420, lines: 6 });

const isLong = note => note.text.length > personNotesFold.characters || note.text.split('\n').length > personNotesFold.lines;

/** Whether the notes of a task card say more than a folded card shows. */
export const personNotesFolded = notes => notes.length > personNotesFold.shown || notes.some(isLong);

const speaker = (note, viewer) => note.by && note.by === viewer?.id ? 'You' : note.name || 'Someone outside Unfold';

/**
 * What people asked for after the task was written, newest first, under the task on its card: notes, corrections and the
 * words work was sent back with. `waiting` marks a note no agent has read yet. Empty when nobody asked for more.
 * @param {{ at: string, by: string | null, name: string | null, text: string, waiting?: boolean }[]} notes
 * @param {{ viewer?: { id?: string } | null, open?: boolean, id: string, level?: number, now?: number }} options
 * @returns {string}
 */
export function personNotesMarkup(notes, { viewer = null, open = false, id, level = 3, now = Date.now() }) {
  if (!notes.length) return '';
  const rows = (open ? notes : notes.slice(0, personNotesFold.shown)).map(note => {
    const unread = note.waiting ? ' · <span class="work-asked-waiting">No agent has read it yet</span>' : '';
    return `<li class="work-asked-note"><blockquote data-private${!open && isLong(note) ? ' data-clamped' : ''}>${escape(note.text)}</blockquote><p class="meta">${escape(speaker(note, viewer))} · ${timeHtml(note.at, { now })}${unread}</p></li>`;
  }).join('');
  const rule = notes.length === 1 ? 'Agents get this with the task. Where the two differ, this counts.' : 'Agents get this with the task. Where they differ, the newest words count.';
  return `<section class="work-asked" id="${escape(id)}" aria-labelledby="${escape(id)}-title"><h${level} class="work-asked-title" id="${escape(id)}-title">Asked for later</h${level}><p class="meta">${rule}</p><ol class="work-asked-notes" role="list">${rows}</ol></section>`;
}
