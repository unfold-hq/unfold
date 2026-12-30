import { button, columns, field, fieldset, form, iconButton, page, row, rows, section, stack, standing } from '../../core/ui.js';
import { count as number } from '../../core/format.js';
import { languageNames } from '../../core/refine.js';
import { readerFor, readerMissing, tookText } from '../../core/refine-compare.js';
import { keptUntil, knowledgeSection } from './knowledge.js';
import { materialDrop } from './list.js';
import { otherReaders, readerChoice } from './readers.js';

const sizeOf = bytes => bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const shownAtOnce = 30;
const unfolded = (open, id, short) => open.has(id) || (short && !open.has(`${id}-shut`));

const fileRow = (material, mayRemove) => row({ title: material.path, action: 'refine-file', data: { path: material.path }, icon: material.kind === 'picture' ? 'image' : 'file', meta: material.source ? keptUntil(material.source) : sizeOf(material.bytes), controls: mayRemove ? iconButton({ icon: 'x', label: `Take ${material.path} out`, size: 'xs', action: 'refine-file-remove', data: { path: material.path } }) : '' });
const fold = ({ id, title, open, lines, note }) => lines.length ? section({ id, title, count: lines.length, note, fold: true, action: '', open, body: rows(lines) }) : '';

/** Whether everything here is read, and the way to have it read: the one thing to do on this page. */
function readStanding(model) {
  const { refinement, mayEdit, reads, sending } = model;
  if (!refinement.materials.length || refinement.work) return '';
  const approved = refinement.stories.some(story => story.state === 'approved');
  const newer = refinement.readAt && refinement.materials.some(material => material.addedAt > refinement.readAt);
  const head = !refinement.readAt ? 'This material is not read yet' : newer ? 'You added files since this was last read' : 'Everything here is read';
  if (!mayEdit) return standing({ id: 'refine-read', head, icon: 'eye' });
  const again = 'Reading again replaces the questions and the stories.';
  const why = !reads ? 'An administrator has to add a model under refiner in the settings first.' : readerMissing(model) ? 'Choose which model reads it first. The material goes there.' : approved ? 'Take the approvals off before everything is read again.' : [refinement.readAt ? again : `Unfold reads every file, says what it is really for and asks what is missing. It writes in ${languageNames[refinement.language] ?? 'English'}.`, tookText('read', readerFor(model))].filter(Boolean).join(' ');
  const read = button({ label: refinement.readAt ? 'Read everything again' : 'Read everything', icon: 'spark', variant: refinement.readAt && !newer ? 'secondary' : 'primary', action: 'refine-read', disabled: !reads || approved || readerMissing(model) || Boolean(sending) });
  return standing({ id: 'refine-read', head, icon: 'eye', tone: newer ? 'attention' : undefined, sub: why, actions: read, extra: readerChoice(model) });
}

function about({ refinement, projects, mayEdit }) {
  const languages = Object.entries(languageNames).map(([value, label]) => ({ value, label }));
  const fields = [
    field({ id: 'refine-name', name: 'name', label: 'Name', value: refinement.name, required: true, maxlength: 120 }),
    field({ id: 'refine-client', name: 'client', label: 'Client', value: refinement.client, optional: true, maxlength: 120 }),
    field({ id: 'refine-language', name: 'language', label: 'Write the stories in', type: 'select', value: refinement.language, options: languages, hint: refinement.languageFrom === 'material' ? 'The material is in this language.' : undefined }),
    projects?.length ? field({ id: 'refine-project', name: 'projectId', label: 'Project', type: 'select', value: refinement.projectId, options: [{ value: '', label: 'None yet' }, ...projects.map(({ id, name }) => ({ value: id, label: name }))] }) : '',
    field({ id: 'refine-brief', name: 'brief', label: 'What should we know before reading?', type: 'textarea', value: refinement.brief, optional: true, rows: 4, maxlength: 8000, placeholder: 'For whom it is, what was agreed, what surely comes later' }),
  ];
  return section({ id: 'refine-about', title: 'About it', body: form({ name: 'refine-details', fields: fieldset({ id: 'refine-about-fields', legend: 'About it', legendHidden: true, disabled: !mayEdit || Boolean(refinement.work), body: fields }) }) });
}

const paste = open => section({ id: 'refine-paste', title: 'Paste notes or a mail', fold: true, action: '', open: open.has('refine-paste'), body: form({ name: 'refine-note', fields: [field({ id: 'refine-note-name', name: 'name', label: 'What it is', optional: true, maxlength: 100, placeholder: 'Conversation of Tuesday' }), field({ id: 'refine-note-text', name: 'text', label: 'Text', type: 'textarea', required: true, rows: 6 })], actions: button({ label: 'Add', type: 'submit' }) }) });

/** The first step: the files a prototype and its story consist of, and having them read. */
export function materialPage(model) {
  const { refinement, mayEdit, sending, open } = model;
  const locked = !mayEdit || Boolean(refinement.work);
  const files = origin => refinement.materials.filter(material => material.origin === origin).map(material => fileRow(material, !locked));
  const context = files('context'), unread = refinement.unread.map(entry => row({ title: entry.path, text: entry.why }));
  const lists = [
    fold({ id: 'refine-context', title: 'What explains it', lines: context, open: unfolded(open, 'refine-context', context.length <= shownAtOnce) }),
    fold({ id: 'refine-prototype', title: 'Prototype', lines: files('prototype'), open: open.has('refine-prototype') }),
    fold({ id: 'refine-unread', title: 'Not fully read', note: refinement.reader ? `By ${refinement.reader}` : '', lines: unread, open: unfolded(open, 'refine-unread', unread.length <= 10) }),
    fold({ id: 'refine-skipped', title: 'Not kept', lines: refinement.skipped.map(entry => row({ title: entry.path, text: entry.why })), open: open.has('refine-skipped') }),
    locked ? '' : paste(open),
    mayEdit && model.knowledge ? knowledgeSection(model) : '',
  ];
  const used = refinement.use.calls ? `<p class="meta">${number(refinement.use.inputTokens + refinement.use.outputTokens)} tokens used so far.</p>` : '';
  return page([readStanding(model), locked ? '' : materialDrop({ sending, compact: refinement.materials.length > 0 }), columns([stack(lists, { gap: 'xl' }), stack([about(model), used])], { min: 'lg' }), otherReaders(model)]);
}
