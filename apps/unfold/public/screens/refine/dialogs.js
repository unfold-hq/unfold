import { escape } from '../../core/dom.js';
import { clarityNames, goesBy, kindNames, sizeNames, worthNames } from '../../core/refine.js';
import { corePoints, putBack, quotePlace, titled } from '../../core/refine-scope.js';
import { button, callout, choices, columns, dialogFrame, disclosure, field, fieldset, filePicture, fileText, row, rows, skeleton, stack, toggle } from '../../core/ui.js';
import { sourceLine } from './knowledge.js';
import { language as pageLanguage } from '../../core/language.js';

const failure = '<div id="refine-form-failure" role="alert"></div>';
const saveOrCancel = [button({ label: 'Cancel', action: 'close-dialog' }), button({ label: 'Save', type: 'submit', variant: 'primary' })];
const sheet = ({ body, language, ...options }) => dialogFrame({ ...options, body: `<div${language ? ` lang="${escape(language)}"` : ''}>${stack([...body, failure])}</div>`, actions: saveOrCancel });
const area = (id, name, label, value, rows_, maxlength, more = {}) => field({ id, name, label, type: 'textarea', rows: rows_, maxlength, value: value ?? '', ...more });
const pick = (id, name, label, values, value) => field({ id, name, label, type: 'select', value, options: Object.entries(values).map(([at, text]) => ({ value: at, label: text })) });
const ticks = (id, name, legend, options, value) => choices({ id, name, legend, legendHidden: true, multiple: true, look: 'lines', options, value });

/** The sheet in which a person writes or changes a Story. */
export function storyForm(refinement, numbered, epicId, covers = [], assumes = []) {
  const story = numbered && titled(refinement).stories.find(({ id }) => id === numbered.id);
  const { essence, questions } = refinement, by = story?.assumes ?? assumes, has = story?.covers ?? covers, asked = questions.filter(({ id }) => assumes.includes(id));
  const points = [...corePoints(essence), ...essence?.screens ?? [], ...essence?.hidden ?? [], ...essence?.steps ?? [], ...putBack(essence)], first = points.find(({ id }) => has.includes(id));
  return sheet({ title: story ? 'Edit story' : 'Add a story', form: 'refine-story', language: refinement.language, body: [
    field({ id: 'story-title', name: 'title', label: 'Title', maxlength: 200, required: true, value: story?.title ?? first?.name ?? first?.what ?? '' }),
    pick('story-epic', 'epicId', 'Epic', Object.fromEntries(refinement.epics.map(epic => [epic.id, epic.title])), story?.epicId ?? epicId),
    field({ id: 'story-role', name: 'role', label: 'As', maxlength: 120, value: story?.role ?? '' }),
    area('story-want', 'want', 'I want', story?.want, 2, 600), area('story-why', 'soThat', 'So that', story?.soThat, 2, 600),
    area('story-value', 'outcome', 'What the client gains', story?.value.outcome, 2, 600),
    toggle({ id: 'story-said', name: 'said', label: 'The client said so', checked: story?.value.basis === 'client' }),
    area('story-checks', 'acceptance', 'Done when, one check per line', (story?.acceptance ?? asked.map(goesBy)).join('\n'), 6, 20000),
    area('story-out', 'outOfScope', 'Not included, one per line', (story?.outOfScope ?? []).join('\n'), 2, 6000),
    field({ id: 'story-systems', name: 'systems', label: 'Other systems it touches, separated by commas', value: (story?.systems ?? []).join(', ') }),
    columns([pick('story-kind', 'kind', 'Kind of work', kindNames, story?.kind ?? 'crud'), pick('story-worth', 'worth', 'Worth', worthNames, story?.worth ?? 'must'), pick('story-size', 'size', 'Size beside the others', sizeNames, story?.size ?? 'normal'), pick('story-clarity', 'clarity', 'How clear it is', clarityNames, story?.clarity ?? 'clear')]),
    points.length ? disclosure({ id: 'story-points', summary: 'What of the prototype it delivers', open: !story && has.length > 0, body: ticks('story-covers', 'covers', 'What of the prototype it delivers', points.map(entry => ({ value: entry.id, label: entry.name ?? entry.what })), has) }) : '',
    questions.length ? disclosure({ id: 'story-answers', summary: 'The answers it goes by', open: !story && by.length > 0, body: ticks('story-assumes', 'assumes', 'The answers it goes by', questions.toSorted((one, other) => by.includes(other.id) - by.includes(one.id)).map(question => ({ value: question.id, label: goesBy(question), hint: question.ask })), by) }) : '',
    story?.state === 'approved' ? `<p class="meta" lang="${pageLanguage}">A changed story has to be approved again.</p>` : '',
  ] });
}

export const epicForm = epic => sheet({ title: epic ? 'Edit epic' : 'Add an epic', form: 'refine-epic', body: [field({ id: 'epic-title', name: 'title', label: 'Title', maxlength: 160, required: true, value: epic?.title ?? '' }), area('epic-outcome', 'outcome', 'What the client can do when it is finished', epic?.outcome, 3, 600)] });

/** What the offer to the client opens with. Stories name the lines by their place, so an empty one is taken out and the others stay where they are. */
export function summaryForm({ essence, language }) {
  const lang = { lang: language }, lines = corePoints(essence).map(({ id, what }, place) => area(`summary-${id}`, id, `Line ${place + 1}`, what, 2, 600, { labelHidden: true, attrs: lang }));
  return sheet({ title: 'Edit the summary', subtitle: 'The proposal for the client opens with it.', form: 'refine-summary', body: [area('summary-purpose', 'purpose', 'What it is for', essence.purpose, 6, 1500, { attrs: lang }), lines.length ? fieldset({ id: 'summary-lines', legend: 'What has to work first', hint: 'Empty a line to take it out.', body: stack(lines) }) : ''] });
}

const around = 1200, longest = 60_000;
function sourceText(text, quote) {
  const place = quotePlace(text, quote);
  if (!place) return escape(text.slice(0, longest));
  const [from, to] = place, start = Math.max(0, from - around);
  return `${start ? '…\n' : ''}${escape(text.slice(start, from))}<mark id="refine-mark">${escape(text.slice(from, to))}</mark>${escape(text.slice(to, to + around * 4))}`;
}
function fileBody({ path, file, quote, error }) {
  if (error) return callout({ tone: 'danger', title: 'Could not open this file', body: `<p>${escape(error)}</p>` });
  if (!file) return skeleton({ variant: 'text', rows: 6 });
  if (file.kind === 'picture') return filePicture({ alt: path, src: `data:${file.mediaType};base64,${file.content}` });
  return file.kind === 'pdf' ? '<p>Unfold does not show PDF files. Open your own copy to see it.</p>' : fileText(sourceText(file.content, quote));
}
/** One file of the material in a dialog, opened at the words a Story points to. */
export const fileSheet = shown => dialogFrame({ title: shown.path.split('/').at(-1), subtitleHtml: [escape(shown.path), sourceLine(shown.source)].filter(Boolean).join('<br>'), body: fileBody(shown) });

const save = (label, icon, form, text) => row({ icon, title: label, text, controls: button({ label: 'Download', size: 'sm', action: 'refine-download', data: { form }, ariaLabel: `Download ${label.toLowerCase()}` }) });
export function exportForm({ stories }) {
  const approved = stories.some(story => story.state === 'approved');
  return dialogFrame({ title: 'Download the stories', subtitle: approved ? 'Only the approved stories.' : 'Nothing is approved yet, so this holds every story that is not left out.', body: rows([save('A document', 'file', 'md', 'To read or share, as Markdown.'), save('A table', 'list', 'csv', 'For a spreadsheet or an import, as CSV.')], { framed: true }) });
}
