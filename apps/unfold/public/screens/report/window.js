import { escape } from '../../core/dom.js';
import { plural } from '../../core/format.js';
import { isMac, keyLabel } from '../../core/keys.js';
import { impacts, kinds, markTools } from '../../core/report-looks.js';
import { button, cluster, count, dialogFrame, field, fieldset, markStage, note, row, rows, segmented, stack, toggle } from '../../core/ui.js';
import { wordLocale } from '../../core/language.js';

const joined = list => new Intl.ListFormat(wordLocale).format(list);

function ago(iso) {
  const seconds = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  return seconds < 60 ? `${seconds} s ago` : seconds < 3600 ? `${Math.round(seconds / 60)} min ago` : `${Math.round(seconds / 3600)} h ago`;
}

/** What the person hears about the picture: how many marks it has, and what Unfold hides in it. */
export function pictureWords({ marks = 0, own = false }) {
  return `${marks ? `${plural(marks, 'mark')}. ` : ''}${own ? 'Your own picture. Unfold hides nothing in it, so blur what is private.' : 'Code, diffs and pull-request text are hidden.'}`;
}

/** Everything that goes with the report, each with a box to leave it out. `own` says that the person brought the picture. */
export function sentWithIt({ collected, workItemId, own }) {
  const { console: messages, requests, trail } = collected;
  const last = messages.filter(entry => entry.level === 'error').at(-1) ?? messages.at(-1);
  const failing = requests.filter(entry => !entry.status || entry.status >= 400), request = failing.at(-1) ?? requests.at(-1);
  const part = (value, label, hint) => toggle({ id: `report-attach-${value}`, name: 'attach', value, label, hint, checked: true });
  const always = [...own ? [] : ['this page'], ...workItemId === undefined ? [] : [`Work Item ${workItemId}`], ...trail.length > 1 ? [`the last ${trail.length} pages you opened`] : [], 'Unfold version', 'browser', 'window size'];
  return fieldset({ id: 'report-sent', legend: 'Sent with it', body: stack([
    part('screenshot', 'Screenshot', pictureWords({ own })),
    messages.length ? part('console', plural(messages.length, 'console message'), last?.message ?? '') : '',
    requests.length ? part('requests', `${plural(requests.length, 'recent request')}${failing.length ? `, ${failing.length} failed` : ''}`, request ? `${request.method} ${request.path} → ${request.status ?? 'no answer'} · ${ago(request.at)}` : '') : '',
    note({ text: `Also ${joined(always)}. Never headers, request bodies or text outside the screenshot.` }),
  ], { gap: 'sm' }) });
}

/** The buttons under a report. `choices` is a `reportChoices` result; `joins` says that it goes with a report of somebody else. */
export function windowActions({ choices: { workFirst, fileLabel }, mayStartWork, joins = false }) {
  const main = { variant: 'primary', type: 'submit', id: 'report-submit', kbd: [keyLabel('Mod', isMac()), '↵'] };
  return [
    button({ label: 'Cancel', variant: 'ghost', action: 'close-dialog' }), button({ label: 'Next', variant: 'primary', action: 'report-next' }),
    ...joins ? [button({ label: 'Add to report', ...main })] : workFirst
      ? [button({ label: fileLabel, action: 'report-file' }), button({ label: 'Start work on this', ...main })]
      : [mayStartWork ? button({ label: 'Start work on this', action: 'report-work' }) : '', button({ label: fileLabel, ...main })],
  ];
}

/** What the marks point at, under the words. With several marks it offers a numbered line for each. */
export function pointedWords(elements, { several = false, written = false } = {}) {
  if (!several) return elements.length ? note({ icon: 'square', text: `Marked: ${elements.join('; ')}` }) : '';
  return stack([
    note({ icon: 'square', text: 'Your marks have numbers, so you can say what you mean at each.' }),
    elements.length ? note({ html: elements.map(escape).join('<br>') }) : '',
    written ? '' : button({ label: 'Write a line for each number', icon: 'plus', size: 'sm', action: 'report-mark-lines' }),
  ], { gap: 'sm' });
}

/** Reports of others that say the same, or '' when there are none. */
export function sameReports(found) {
  if (!found.length) return '';
  return stack([
    note({ icon: 'search', text: 'Is it one of these? Joining one tells you when it is fixed, too.' }),
    rows(found.map(entry => row({ title: entry.title, meta: [escape(entry.words), entry.mine ? 'yours' : plural(entry.people, 'person', 'people')], controls: button({ label: 'Same problem', size: 'sm', action: 'report-same', data: { id: entry.id, title: entry.title, people: String(entry.people) } }) })), { framed: true, label: 'Reports that look the same' }),
  ], { gap: 'sm' });
}

/** What happens to a report that joins another one. */
export function joinedReport({ id, title, people }) {
  return stack([
    note({ icon: 'check', text: `You join “${title}”. ${plural(people, 'person has', 'people have')} hit it; your text, screenshot and details go on it as a comment, and you hear when it is fixed.` }),
    button({ label: 'Not the same', variant: 'ghost', size: 'sm', action: 'report-not-same', data: { id } }),
  ], { gap: 'sm' });
}

/** The way to the person's own reports, or '' when they have none. */
export function mineButton({ reports, news }) {
  return reports ? button({ label: 'Your reports', icon: 'inbox', variant: 'ghost', size: 'sm', action: 'report-mine', trail: news ? count(news, { tone: 'attention', label: `${news} with news` }) : '' }) : '';
}

function saying({ kind, impact, draft, back, sent }) {
  const { question, example } = kinds[kind], broken = kind === 'broken', expected = draft?.expected;
  const choose = ({ label, action, options, chosen }) => segmented({ label, action, items: Object.entries(options).map(([id, entry]) => ({ id, label: entry.label ?? entry, selected: id === chosen })) });
  return stack([
    back ? `<div role="status" data-report-draft>${cluster([note({ icon: 'clock', text: 'Your unsent report is back.' }), button({ label: 'Start over', variant: 'ghost', size: 'sm', action: 'report-discard-draft' })], { align: 'between' })}</div>` : '',
    choose({ label: 'What kind of report', action: 'report-kind', options: kinds, chosen: kind }),
    stack([
      field({ id: 'report-happened', name: 'happened', type: 'textarea', rows: 5, maxlength: 4000, required: true, label: question, placeholder: `For example: ${example}` }),
      '<div data-report-pointed hidden></div>', '<div data-report-similar aria-live="polite" hidden></div>',
      `<div data-report-expected${broken ? '' : ' hidden'}>${expected ? '' : button({ label: 'Add what you expected instead', icon: 'plus', variant: 'ghost', size: 'sm', action: 'report-add-expected' })}<div data-report-expected-field${expected ? '' : ' hidden'}>${field({ id: 'report-expected', name: 'expected', type: 'textarea', rows: 3, maxlength: 4000, label: 'What did you expect instead?' })}</div></div>`,
    ], { gap: 'sm' }),
    `<div data-report-impact${broken ? '' : ' hidden'}>${fieldset({ id: 'report-impact', legend: 'How much is it in your way?', body: choose({ label: 'How much is it in your way?', action: 'report-impact', options: impacts, chosen: impact }) })}</div>`,
    field({ id: 'report-title-input', name: 'title', label: 'Title', maxlength: 200, autocomplete: 'off', hint: 'Unfold writes it from your words. Change it if you like.' }),
    `<div data-report-sent>${sent}</div>`,
    '<p class="field-error" data-report-error role="alert" hidden></p>',
  ], { gap: 'lg' });
}

const more = () => [
  button({ label: 'Other picture', icon: 'image', variant: 'ghost', size: 'sm', action: 'report-picture', ariaLabel: 'Other picture', title: 'Paste, drop or choose a picture of any other app' }),
  '<input type="file" id="report-picture" accept="image/png,image/jpeg,image/webp" tabindex="-1" aria-hidden="true" hidden>',
  button({ label: 'Undo', icon: 'undo', variant: 'ghost', size: 'sm', action: 'report-undo', disabled: true, ariaLabel: 'Undo', title: `Undo the last mark (${keyLabel('Mod', isMac())} Z)` }),
];

/**
 * Report a problem: the page behind it to draw on, and beside it what the person says about it. On a narrow screen it
 * asks one thing at a time, first the marks and then the words (`data-step`).
 * @param {{ kind: string, impact: string|null, tool: string, target: string, draft?: object|null, back?: boolean, collected: object, workItemId?: string, mine: { reports: number, news: number }, choices: object, mayStartWork: boolean }} view
 * `back` says that `draft` is an unsent report of this person.
 */
export function reportWindow({ kind, impact, tool, target, draft = null, back = false, collected, workItemId, mine, choices, mayStartWork }) {
  return dialogFrame({
    title: 'Report a problem', titleId: 'report-title', form: 'report', data: { step: 'mark' }, tools: mineButton(mine),
    body: `<div class="report-window">${markStage({ label: 'Screenshot', toolsLabel: 'Mark up the screenshot', tools: markTools, tool, action: 'report-tool', more: more(), waiting: 'Taking a screenshot of the page…', again: { label: 'Draw on it', action: 'report-mark-again' } })}<section class="report-words" aria-label="Your report">${saying({ kind, impact, draft, back, sent: sentWithIt({ collected, workItemId, own: false }) })}</section></div>`,
    note: target, actions: windowActions({ choices, mayStartWork }),
  });
}
