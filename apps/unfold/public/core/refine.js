import { answerChoices, goesBy } from './refine-question.js';
import { readerChoice, readerFor, readerMissing, tookText } from './refine-compare.js';
import { ticketButton, ticketFlag } from './refine-tickets.js';
import { ownIdea, spoken, storyMarkdown, wordsOf } from './refine-text.js';
import { alike, askedByAnswer, asideOf, calledShort, corePoints, gaps, putBack, quotePlace, shortName, shownByPrototype, standingClashes, titled, unplaced, withoutWork } from './refine-scope.js';
import { escape } from './dom.js';
import { icon } from './icons.js';
import { count as number, dateTime, listed, plural } from './format.js';
import { badge, button, callout, card, disclosure, emptyState, iconButton, listRow, section, segmented, skeleton, timeAgo } from './ui.js';
import { wishAbout, wishSection } from './refine-wishes.js';
import { keptUntil, knowledgeSection, sourceLine } from './refine-knowledge.js';
import { answersInNoStory, answersWithoutWork, gapList, looseAnswers } from './refine-gaps.js';
import { elapsedTag } from './elapsed.js';

export const kindNames = { foundation: 'Foundation', connection: 'Connection', sync: 'Data sync', crud: 'Screens', logic: 'Rules', dashboard: 'Dashboard', 'external-write': 'Writes elsewhere', infrastructure: 'Infrastructure', research: 'Find out first', engine: 'Engine' };
export const worthNames = { must: 'Must', should: 'Should', could: 'Could' };
export const sizeNames = { small: 'Small', normal: 'Normal', large: 'Large' };
export const clarityNames = { clear: 'Ready to build', partly: 'A detail is missing', unclear: 'Not known yet' };
export const languageNames = { nl: 'Dutch', en: 'English', de: 'German', fr: 'French', es: 'Spanish' };
export const steps = [['material', 'Material'], ['questions', 'Essence and questions'], ['stories', 'Stories'], ['estimate', 'Estimate'], ['tickets', 'Tickets'], ['compare', 'Compare']];
const worthTones = { must: 'neutral', should: 'neutral', could: 'neutral' };
const factNames = { decided: 'Decided', wish: 'Wished for', later: 'For later', fact: 'So it is' };

const wasteFolder = /^(node_modules|bower_components|vendor|dist|build|coverage|\.git|\.next|\.nuxt|\.output|\.svelte-kit|\.turbo|\.cache|\.idea|\.vscode|__MACOSX)$/;
/** Whether a folder of a dropped project holds nothing people wrote, so the browser need not send it. */
export const isWasteFolder = name => wasteFolder.test(name);

/** Packs files as an uncompressed zip, so that a whole folder is one upload. */
export function packFiles(files) {
  const encoder = new TextEncoder();
  const parts = [];
  const directory = [];
  let offset = 0;
  const header = (size, fields) => { const view = new DataView(new ArrayBuffer(size)); for (const [at, bytes, value] of fields) if (bytes === 4) view.setUint32(at, value, true); else view.setUint16(at, value, true); return new Uint8Array(view.buffer); };
  for (const { path, content } of files) {
    const name = encoder.encode(path);
    const shared = at => [[at, 2, 20], [at + 2, 2, 0x0800], [at + 4, 2, 0], [at + 6, 2, 0], [at + 8, 2, 0], [at + 10, 4, crc32(content)], [at + 14, 4, content.length], [at + 18, 4, content.length], [at + 22, 2, name.length]];
    parts.push(header(30, [[0, 4, 0x04034b50], ...shared(4)]), name, content);
    directory.push(header(46, [[0, 4, 0x02014b50], [4, 2, 20], ...shared(6), [42, 4, offset]]), name);
    offset += 30 + name.length + content.length;
  }
  const directorySize = directory.reduce((sum, part) => sum + part.length, 0);
  return [...parts, ...directory, header(22, [[0, 4, 0x06054b50], [8, 2, files.length], [10, 2, files.length], [12, 4, directorySize], [16, 4, offset]])];
}

const crcTable = Uint32Array.from({ length: 256 }, (_, start) => { let value = start; for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1; return value; });
function crc32(bytes) { let value = 0xffffffff; for (const byte of bytes) value = crcTable[(value ^ byte) & 255] ^ (value >>> 8); return (value ^ 0xffffffff) >>> 0; }

const inScope = refinement => refinement.stories.filter(story => story.state !== 'left_out');
const openQuestions = refinement => refinement.questions.filter(question => question.state === 'open');
const settledQuestion = question => question.state !== 'open';
const ready = story => story.state === 'proposed' && story.written && !story.outdated && story.acceptance.length > 0;

/** The pairs that do not go together and whose change the model was not asked for yet. */
const untried = refinement => standingClashes(refinement).filter(({ tried }) => !tried);
/** Whether the model changes this Story now, so that what it says is about to be something else. */
const inHand = (story, refinement) => refinement.work?.storyId === story.id || (refinement.work?.step === 'pairs' && untried(refinement).some(({ change }) => change === story.id)) || (refinement.work?.step === 'refresh' && story.outdated && story.state !== 'left_out');
/** The Stories a person can approve now. */
export const readyStories = refinement => refinement.stories.filter(story => ready(story) && !inHand(story, refinement));
/** Whether the model works on a Story or a wish while everything else on the page still holds. */
export const worksBeside = work => ['revise', 'wish'].includes(work?.kind);
/** The box that takes a prototype and everything around it, dropped or chosen. */
export function dropBox({ sending = '', compact = false } = {}) {
  return `<div class="refine-drop${compact ? ' compact' : ''}" data-refine-drop>${icon('download')}<p class="refine-drop-title">${sending ? escape(sending) : compact ? 'Drop more files anywhere on this page' : 'Drop the prototype here, with everything that explains it'}</p>${compact ? '' : '<p class="refine-drop-hint">A zip, a folder or a single HTML file. Add the notes of your conversations, the design, mails, spreadsheets and screenshots at the same time. Installed packages and keys are left out.</p>'}<div class="refine-drop-actions"${sending ? ' hidden' : ''}><label class="button ${compact ? '' : 'primary'} refine-pick">Choose files<input class="sr-only" id="refine-files" type="file" multiple></label><label class="button refine-pick">Choose a folder<input class="sr-only" id="refine-folder" type="file" webkitdirectory></label></div></div>`;
}

const progressOf = entry => entry.working ? badge({ tone: 'live', label: 'Reading or writing now' }) : entry.failed ? badge({ tone: 'attention', label: 'Stopped' }) : entry.stage === 'material' ? badge({ label: 'Not read yet' }) : entry.stage === 'questions' ? badge({ tone: entry.openQuestions ? 'attention' : 'neutral', label: entry.openQuestions ? plural(entry.openQuestions, 'open question') : 'Questions settled' }) : badge({ tone: entry.stories && entry.approved === entry.stories ? 'success' : 'neutral', label: `${entry.approved} of ${plural(entry.stories, 'story', 'stories')} approved` });

/** The Refinements a person reaches, under the box that starts a new one. */
export function refineList({ refinements, reads, error, sending, mayStart }) {
  if (error) return callout({ tone: 'danger', title: 'Could not load this page', body: `<p>${escape(error)}</p>`, actions: button({ label: 'Try again', action: 'refine-reload' }) });
  if (!refinements) return skeleton({ rows: 3 });
  const start = mayStart ? dropBox({ sending }) : '';
  const unread = mayStart && !reads ? callout({ tone: 'attention', title: 'No model is set to read a prototype', body: '<p>You can collect the material now. An administrator adds a model under <code>refiner</code> in the settings of Unfold before it can be read.</p>' }) : '';
  const list = refinements.length ? section({ id: 'refine-earlier', title: 'Prototypes', body: `<ul class="refine-list">${refinements.map(entry => `<li>${listRow({ href: `#refine/${entry.id}`, title: entry.name, meta: `${entry.client ? `<span>${escape(entry.client)}</span>` : ''}${entry.example ? '<span>Example</span>' : ''}${entry.reader ? `<span>Read by ${escape(entry.reader)}</span>` : ''}${timeAgo(entry.updatedAt)}`, trail: progressOf(entry) })}</li>`).join('')}</ul>` }) : mayStart ? '' : emptyState({ icon: 'spark', title: 'No prototypes yet', body: '<p>Someone who may edit can start one here.</p>' });
  return `${unread}${start}${list}`;
}

/** The steps, with the one a person looks at marked. Comparing is one only when several models read the material. */
export const stepLinks = (refinement, current, runs = []) => segmented({ label: 'Steps', items: steps.filter(([id]) => id !== 'compare' || runs.length > 1).map(([id, label], index) => ({ id, label: id === 'compare' ? label : `${index + 1}. ${label}`, href: `#refine/${refinement.id}/${id}`, selected: id === current, count: id === 'material' ? refinement.materials.length || null : id === 'questions' ? openQuestions(refinement).length || null : id === 'stories' ? inScope(refinement).length || null : null })) });

const stepTexts = { context: 'Reading what was said', parts: 'Reading the prototype in parts', prototype: 'Reading the prototype', pages: 'Checking that no page is missed', checking: 'Reading over the language', divide: 'Dividing the work into epics and stories', merge: 'Joining what was cut too small', write: 'Writing the stories', join: 'Checking that everything the stories use is filled in somewhere', check: 'Checking the stories against what was said and against each other', answers: 'Looking up which story does what each answer asks', comb: 'Checking that every button and step of the prototype is in a story', size: 'Checking that no story is too large', order: 'Putting the stories in the order they can be built in', compare: 'Checking that no two stories contradict each other', revise: 'Changing the story', pair: 'Changing the story', pairs: 'Changing the stories that do not go together', refresh: 'Bringing the stories up to date', wish: 'Working out what the wish takes' };
const unitOf = { context: 'pieces read', parts: 'pieces read', comb: 'pieces compared', write: 'epics written', refresh: 'stories done', pairs: 'pairs done' };

const waitTexts = { provider_error: 'is not answering right now', unreachable: 'cannot be reached right now', timeout: 'took too long to answer', rate_limited: 'is busy right now', budget_exceeded: 'has no room left in its budget right now', spend_limit_reached: 'has no room left in its budget right now' };

function waitNote({ reader, model, work }, now) {
  if (!work.waiting) return '';
  const seconds = Math.ceil((Date.parse(work.waiting.until) - now) / 1000);
  return `<p class="refine-wait">${escape(reader || model || 'The model')} ${waitTexts[work.waiting.code] ?? waitTexts.provider_error}. Unfold tries again by itself<span aria-hidden="true">${seconds > 0 ? ` in ${plural(seconds, 'second')}` : ' now'}</span>. What is done stays.</p>`;
}

const busyNames = { read: 'Reading', write: 'Writing' };
/** What the browser tab says: what the model does now, or `ended` for how that ended while the person looked at something else, and the name. */
export const tabName = ({ name, work }, ended = '') => [work ? busyNames[work.kind] ?? 'Working' : ended, name].filter(Boolean).join(' · ');

const goesOn = 'You need not wait here: the model goes on when you close this page.';
const chooseHow = button({ label: 'Choose how to be told', icon: 'bell', size: 'sm', action: 'refine-tell-settings', id: 'refine-tell-settings' });
const tellings = {
  told: { words: 'You need not wait here: you get a message when it is done.', control: '' },
  push: { words: goesOn, control: button({ label: 'Tell me when it is done', icon: 'bell', size: 'sm', action: 'refine-tell', id: 'refine-tell' }) },
  asking: { words: goesOn, control: button({ label: 'Tell me when it is done', icon: 'bell', size: 'sm', action: 'refine-tell', id: 'refine-tell', busy: true }) },
  settings: { words: goesOn, control: chooseHow },
  silent: { words: `${goesOn} Messages to you do not arrive now.`, control: chooseHow },
  refused: { words: 'This browser cannot get messages now. Another browser, your phone or a chat app may.', control: chooseHow },
};

/** How long a person can expect to wait, that they need not do it here, and how they hear that it is done. A single Story or wish is done too soon for that. */
function awayNote(model) {
  const { kind } = model.refinement.work, { words, control } = tellings[model.telling] ?? { words: goesOn, control: '' };
  return busyNames[kind] ? `<p class="meta">${escape([tookText(kind, readerFor(model)), words].filter(Boolean).join(' '))}</p>${control && `<div>${control}</div>`}` : '';
}

/** What the model does now, how far it is, how long that took before and the last thing it wrote down, and why nothing happens when it waits. */
export function workNote(model, now = Date.now()) {
  const { refinement, mayEdit } = model, { work } = refinement;
  if (!work) return '';
  const far = work.of > 1 && unitOf[work.step] ? ` · ${work.done} of ${work.of} ${unitOf[work.step]}` : '';
  const went = work.restarts ? `<p class="meta">Unfold restarted in between. ${work.kind === 'read' ? 'The model goes on with what it had not read yet.' : 'The model goes on with what it had not written yet.'}</p>` : '';
  return `<div class="refine-work" role="status"><span class="refine-pulse" aria-hidden="true"></span><div class="refine-work-text"><p class="refine-work-title">${stepTexts[work.step] ?? 'Working'}${far} <span class="meta" aria-hidden="true">${elapsedTag(work.startedAt)}</span></p>${awayNote(model)}${waitNote(refinement, now)}${went}${work.latest || work.trail?.length ? `<ol class="refine-trail" lang="${escape(refinement.language)}" data-private>${[...work.latest ? [work.latest] : [], ...[...work.trail ?? []].reverse()].map(entry => `<li>${escape(entry)}</li>`).join('')}</ol>` : ''}${work.of > 1 ? `<progress max="${work.of}" value="${work.done}">${work.done} of ${work.of}</progress>` : ''}</div>${mayEdit ? button({ label: 'Stop', size: 'sm', action: 'refine-stop', id: 'refine-stop' }) : ''}</div>`;
}

/** What a page about `refinement` shows apart from how far the model is, as text to compare. While this stays the same, only `workNote` needs drawing again. */
export const apartFromProgress = refinement => JSON.stringify(refinement && { ...refinement, work: refinement.work && { kind: refinement.work.kind, storyId: refinement.work.storyId }, updatedAt: '', use: null });

const failureTitles = { read: 'Reading stopped', write: 'Writing stopped', revise: 'Not every story was changed', wish: 'The wish is not worked out' };
export function failureNote(refinement, mayEdit) {
  const { failure } = refinement;
  if (!failure || refinement.work) return '';
  const again = failure.kind === 'read' ? button({ label: failure.kept ? 'Go on reading' : 'Read again', action: 'refine-read', size: 'sm' }) : failure.kind === 'write' ? button({ label: refinement.stories.length ? 'Go on' : 'Try again', action: 'refine-write', size: 'sm' }) : '';
  return callout({ tone: 'attention', title: failureTitles[failure.kind], body: `<p>${escape(failure.message)}</p>`, actions: mayEdit ? again : '' });
}

const sizeOf = bytes => bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const options = (values, selected) => Object.entries(values).map(([value, label]) => `<option value="${escape(value)}"${value === selected ? ' selected' : ''}>${escape(label)}</option>`).join('');
const fileRow = (material, mayEdit) => `<li><button type="button" class="refine-file" data-action="refine-file" data-path="${escape(material.path)}">${icon(material.kind === 'picture' ? 'image' : 'file')}<span>${escape(material.path)}</span></button><span class="meta">${material.source ? keptUntil(material.source) : sizeOf(material.bytes)}</span>${mayEdit ? iconButton({ icon: 'x', label: `Take ${material.path} out`, size: 'xs', action: 'refine-file-remove', data: { path: material.path } }) : ''}</li>`;
const fileGroup = (id, title, materials, mayEdit, open) => materials.length ? disclosure({ id, open: open.has(id) || (id === 'refine-context' && !open.has(`${id}-shut`) && materials.length <= 30), summary: `${title} · ${plural(materials.length, 'file')}`, body: `<ul class="refine-files">${materials.map(material => fileRow(material, mayEdit)).join('')}</ul>` }) : '';
const skippedList = (id, title, entries, open) => entries.length ? disclosure({ id, open: open.has(id) || (id === 'refine-unread' && !open.has(`${id}-shut`) && entries.length <= 10), summary: `${title} · ${entries.length}`, plain: true, body: `<ul class="refine-skipped">${entries.map(entry => `<li><strong>${escape(entry.path)}</strong> ${escape(entry.why)}</li>`).join('')}</ul>` }) : '';

export function materialPage(model) {
  const { refinement, mayEdit, reads, readers = [], sending, projects, open } = model;
  const locked = !mayEdit || Boolean(refinement.work);
  const of = origin => refinement.materials.filter(material => material.origin === origin);
  const approved = refinement.stories.some(story => story.state === 'approved');
  const newer = refinement.readAt && refinement.materials.some(material => material.addedAt > refinement.readAt);
  const readButton = locked ? '' : button({ label: refinement.readAt ? 'Read everything again' : 'Read everything', icon: 'spark', variant: refinement.readAt && !newer ? 'secondary' : 'primary', action: 'refine-read', disabled: !reads || !refinement.materials.length || approved || readerMissing(model) || Boolean(sending) });
  const took = readers.length > 1 && !refinement.readAt ? '' : tookText('read', readerFor(model));
  const why = !refinement.materials.length ? 'Drop the prototype in first.' : !reads ? 'An administrator has to add a model under refiner in the settings first.' : readerMissing(model) ? 'Choose which model reads it first. The material goes there.' : approved ? 'Take the approvals off before everything is read again.' : [refinement.readAt ? newer ? 'You added files since it was last read. Reading again replaces the questions and the stories.' : 'Reading again replaces the questions and the stories.' : `Unfold reads every file, says what it is really for and asks what is missing. It writes in ${languageNames[refinement.language] ?? 'English'}.`, took].filter(Boolean).join(' ');
  const details = `<form data-form="refine-details" class="refine-details"><fieldset${locked ? ' disabled' : ''}>
    <div class="field"><label class="field-label" for="refine-name">Name</label><input id="refine-name" name="name" maxlength="120" required value="${escape(refinement.name)}"></div>
    <div class="field"><label class="field-label" for="refine-client">Client</label><input id="refine-client" name="client" maxlength="120" value="${escape(refinement.client)}"></div>
    <div class="field"><label class="field-label" for="refine-language">Write the stories in</label><select id="refine-language" name="language">${options(languageNames, refinement.language)}</select>${refinement.languageFrom === 'material' ? '<p class="meta">The material is in this language.</p>' : ''}</div>
    ${projects?.length ? `<div class="field"><label class="field-label" for="refine-project">Project</label><select id="refine-project" name="projectId">${options(Object.fromEntries([['', 'None yet'], ...projects.map(project => [project.id, project.name])]), refinement.projectId)}</select></div>` : ''}
    <div class="field refine-wide"><label class="field-label" for="refine-brief">What should we know before reading?</label><textarea id="refine-brief" name="brief" rows="3" maxlength="8000" placeholder="For whom it is, what was agreed, what surely comes later">${escape(refinement.brief)}</textarea></div></fieldset></form>`;
  const paste = locked ? '' : disclosure({ id: 'refine-paste', open: open.has('refine-paste'), summary: 'Paste notes or a mail', body: `<form data-form="refine-note" class="refine-note"><div class="field"><label class="field-label" for="refine-note-name">What it is</label><input id="refine-note-name" name="name" maxlength="100" placeholder="Conversation of Tuesday"></div><div class="field"><label class="field-label" for="refine-note-text">Text</label><textarea id="refine-note-text" name="text" rows="6" required></textarea></div>${button({ label: 'Add', type: 'submit' })}</form>` });
  return `<div class="refine-columns"><div class="refine-main">${mayEdit && !refinement.work ? dropBox({ sending, compact: refinement.materials.length > 0 }) : ''}${paste}${mayEdit && model.knowledge ? knowledgeSection(model) : ''}${fileGroup('refine-context', 'What explains it', of('context'), !locked, open)}${fileGroup('refine-prototype', 'Prototype', of('prototype'), !locked, open)}${skippedList('refine-unread', `Not fully read${refinement.reader ? ` by ${refinement.reader}` : ''}`, refinement.unread, open)}${skippedList('refine-skipped', 'Not kept', refinement.skipped, open)}</div><div class="refine-side">${card({ title: 'About it', body: details })}${refinement.readAt ? '' : readerChoice(model)}${locked ? '' : `<div class="refine-next">${readButton}<p class="meta">${escape(why)}</p></div>`}${usedText(refinement) ? `<p class="meta">${usedText(refinement)}</p>` : ''}</div></div>${refinement.readAt ? readerChoice(model) : ''}`;
}

const evidenceButtons = evidence => evidence.map(({ path, quote }) => `<li><button type="button" class="refine-quote" data-action="refine-file" data-path="${escape(path)}" data-quote="${escape(quote)}">${quote ? `<q>${escape(quote)}</q>` : ''}<span class="meta">${escape(path)}</span></button></li>`).join('');
const evidenceList = evidence => evidence.length ? `<ul class="refine-evidence" data-private>${evidenceButtons(evidence)}</ul>` : '';
const sources = (id, evidence, open) => evidence.length ? disclosure({ id, open: open.has(id), plain: true, summary: evidence.length === 1 ? 'Where this comes from' : `Where this comes from · ${evidence.length}`, body: evidenceList(evidence) }) : '';

const stateNames = { assumed: 'Goes by the proposal', answered: 'Answered', for_client: 'For the client' };

function questionCard(question, { mayEdit, open, apart }) {
  const difference = apart.find(entry => sharesQuote(entry, question));
  const settled = question.state !== 'open';
  const changing = open.has(`change-${question.id}`);
  if (settled && !changing) return `<li class="refine-question settled" id="${question.id}"><div><p class="refine-ask">${escape(question.ask)}</p><p class="refine-answer">${escape(goesBy(question))}</p></div><div class="refine-question-end">${badge({ tone: question.state === 'for_client' ? 'attention' : question.state === 'answered' ? 'success' : 'neutral', label: stateNames[question.state] })}${mayEdit ? button({ label: 'Change', size: 'sm', variant: 'ghost', action: 'refine-change-answer', data: { id: question.id } }) : ''}</div></li>`;
  if (!changing && question.weight !== 'high') return `<li class="refine-question settled" id="${question.id}"><div><p class="refine-ask">${escape(question.ask)}</p><p class="refine-answer">${escape(question.proposal)}</p></div><div class="refine-question-end"><span class="meta">Our proposal</span>${mayEdit ? `${button({ label: 'Agree', size: 'sm', action: 'refine-settle', data: { id: question.id, state: 'assumed' } })}${button({ label: 'Change', size: 'sm', variant: 'ghost', action: 'refine-change-answer', data: { id: question.id } })}` : ''}</div></li>`;
  return `<li class="refine-question" id="${question.id}"><div class="refine-question-head"><p class="refine-ask">${escape(question.ask)}</p>${question.weight === 'high' ? badge({ tone: 'attention', label: 'Moves the amount of work' }) : ''}</div><p class="refine-why">${escape(question.why)}</p>${mayEdit ? answerChoices(question) : `<p class="refine-answer">${escape(question.proposal)}</p>`}${difference ? `<div>${goTo('See the prototype next to what was said', difference.id)}</div>` : ''}${sources(`source-${question.id}`, question.evidence, open)}</li>`;
}

/** The hidden work of which both the prototype and what was said have words, each with one quote of both. */
export function differences({ essence, materials }) {
  const origins = new Map(materials.map(({ path, origin }) => [path, origin]));
  return (essence?.hidden ?? []).flatMap(entry => {
    const quoted = origin => entry.evidence.find(({ path, quote }) => quote && origins.get(path) === origin);
    const [shown, said] = [quoted('prototype'), quoted('context')];
    return shown && said ? [{ ...entry, shown, said }] : [];
  });
}
const placeOf = question => settledQuestion(question) ? 2 : question.weight === 'high' ? 0 : 1;
const sharesQuote = (one, other) => one.evidence.some(({ path, quote }) => quote && other.evidence.some(place => place.path === path && place.quote === quote));
const quoteSide = (label, { path, quote }) => `<button type="button" class="refine-side-quote" data-action="refine-file" data-path="${escape(path)}" data-quote="${escape(quote)}"><span class="refine-side-label" lang="en">${label}</span><q>${escape(quote)}</q><span class="meta">${escape(path)}</span></button>`;
const goTo = (label, id) => button({ label, size: 'sm', variant: 'ghost', action: 'refine-go', data: { id } });
const differenceList = (entries, questions) => `<ul class="refine-differences">${entries.map(entry => { const question = questions.find(asked => sharesQuote(asked, entry)); return `<li id="${entry.id}"><p><strong>${escape(entry.what)}</strong></p><div class="refine-sides" data-private>${quoteSide('The prototype', entry.shown)}${quoteSide('What was said', entry.said)}</div><p>${escape(entry.why)}</p>${question ? `<div>${goTo('Go to the question about this', question.id)}</div>` : ''}</li>`; }).join('')}</ul>`;

const pointList = (entries, open) => `<ul class="refine-points">${entries.map(entry => `<li id="${entry.id}"><p><strong>${escape(entry.name ?? entry.what)}</strong> ${escape(entry.does ?? entry.why)}</p>${sources(`source-${entry.id}`, entry.evidence, open)}</li>`).join('')}</ul>`;

const heardNames = { deadline: 'When', budget: 'Budget', worth: 'What it is worth' };

function priceOf(entry, { refinement, mayEdit, reads }) {
  const wish = wishAbout(refinement, entry.id);
  if (wish) return button({ label: 'See what it takes', size: 'sm', variant: 'ghost', action: 'refine-wish-open', data: { id: wish.id } });
  return mayEdit && reads && !entry.keep && refinement.stories.length ? button({ label: 'What would it take?', size: 'sm', variant: 'ghost', action: 'refine-wish-aside', data: { id: entry.id }, disabled: Boolean(refinement.work) }) : '';
}

const askedFor = ({ keptBy }, questions) => { const question = questions.find(({ id }) => id === keptBy); return question ? ` <span class="meta"><span lang="en">An answer asks for it:</span> ${escape(question.ask)} ${escape(goesBy(question))}</span>` : ''; };

export function questionsPage(model) {
  const { refinement, mayEdit, open } = model;
  const { essence, questions, facts } = refinement;
  if (!essence) return refinement.work ? '' : emptyState({ icon: 'eye', title: refinement.failure?.kept ? 'Not everything is read yet' : 'Nothing is read yet', body: refinement.failure?.kept ? '<p>What the model read is kept. The essence and the questions come when it has read the rest.</p>' : '<p>Add the prototype and what explains it, then have everything read.</p>', actions: button({ label: 'Go to the material', href: `#refine/${refinement.id}/material` }) });
  const core = corePoints(essence);
  const left = openQuestions(refinement);
  const apart = differences(refinement);
  const { heard = [] } = refinement;
  const hidden = essence.hidden.filter(({ id }) => !apart.some(entry => entry.id === id));
  const lang = `lang="${escape(refinement.language)}"`;
  const next = mayEdit && !refinement.work ? `<div class="refine-next">${refinement.stories.length ? button({ label: 'Go to the stories', variant: 'primary', href: `#refine/${refinement.id}/stories` }) : button({ label: 'Make the stories', icon: 'spark', variant: 'primary', action: 'refine-write' })}<p class="meta">${escape([left.length ? `${plural(left.length, 'open question')} will go by our proposal until you answer.` : 'Every question is settled.', refinement.stories.length ? '' : tookText('write', readerFor(model))].filter(Boolean).join(' '))}</p></div>` : '';
  const light = left.filter(question => question.weight !== 'high').length;
  const onlyLight = light > 0 && light < left.length;
  const settling = mayEdit && left.length > 1 ? button({ label: onlyLight ? `Agree with the ${plural(light, 'smaller one')}` : `Agree with all ${left.length} proposals`, size: 'sm', icon: 'check', action: 'refine-assume', data: { light: onlyLight ? '1' : '' } }) : '';
  const forClient = questions.some(question => question.state === 'for_client') ? button({ label: 'Copy the questions for the client', size: 'sm', icon: 'copy', action: 'refine-copy-questions' }) : '';
  const aside = essence.setAside.length ? section({ id: 'refine-aside', title: 'Left out of the first version', count: essence.setAside.length, description: 'It is in the prototype, but it works without. Put back what you do want.', body: `<ul class="refine-points" ${lang}>${essence.setAside.map(entry => `<li id="${entry.id}" class="${entry.keep ? 'kept' : ''}"><p><strong>${escape(entry.what)}</strong> ${escape(entry.why)}${entry.instead && !entry.keep ? ` <span class="meta"><span lang="en">For now:</span> ${escape(entry.instead)}</span>` : ''}${askedFor(entry, questions)}</p><div class="refine-point-end">${entry.keep ? badge({ tone: 'success', label: 'Put back' }) : ''}${priceOf(entry, model)}${mayEdit && !wishAbout(refinement, entry.id) ? button({ label: entry.keep ? 'Leave out' : 'Put back', size: 'sm', action: 'refine-keep', data: { id: entry.id, keep: entry.keep ? '' : '1' } }) : ''}</div>${sources(`source-${entry.id}`, entry.evidence, open)}</li>`).join('')}</ul>` }) : '';
  return `<div class="refine-essence" ${lang}><p class="refine-purpose">${escape(essence.purpose)}</p>${core.length ? `<ol class="refine-core">${core.map(({ what }) => `<li>${escape(what)}</li>`).join('')}</ol>` : ''}${mayEdit && refinement.work?.kind !== 'read' ? `<div lang="en">${button({ label: 'Edit the summary', size: 'sm', action: 'refine-summary' })}</div>` : ''}${heard.length ? `<dl class="refine-heard">${heard.map(entry => `<div><dt lang="en">${heardNames[entry.about]}</dt><dd>${escape(entry.says)}${entry.firm ? '' : ' <span class="meta" lang="en">Not settled yet</span>'}${evidenceList(entry.evidence)}</dd></div>`).join('')}</dl>` : ''}</div>
    <div class="refine-findings">${apart.length ? `<div class="refine-apart">${section({ id: 'refine-apart', title: 'The prototype next to what was said', count: apart.length, description: 'The prototype alone does not tell this. The stories take it in.', body: `<div ${lang}>${differenceList(apart, questions)}</div>` })}</div>` : ''}<div class="refine-asking">${questions.length ? section({ id: 'refine-questions', title: 'What we do not know yet', count: left.length || null, description: onlyLight ? `${plural(left.length - light, 'question moves', 'questions move')} the amount of work. The rest changes little, so our proposals will do.` : undefined, actions: `${forClient}${settling}`, body: `<ul class="refine-questions" ${lang}>${[...questions].sort((a, b) => placeOf(a) - placeOf(b)).map(question => questionCard(question, { ...model, apart })).join('')}</ul>` }) : ''}
    ${next}</div><div class="refine-rest">${hidden.length ? section({ id: 'refine-hidden', title: 'What no screen shows', count: hidden.length, description: 'It has to be built all the same.', body: `<div ${lang}>${pointList(hidden, open)}</div>` }) : ''}${aside}
    <div class="refine-more" ${lang}>${disclosure({ id: 'refine-screens', open: open.has('refine-screens'), summary: `Screens · ${essence.screens.length}`, body: pointList(essence.screens, open) })}${essence.people.length ? disclosure({ id: 'refine-people', open: open.has('refine-people'), summary: `People · ${essence.people.length}`, body: `<ul class="refine-points">${essence.people.map(({ name, who, needs }) => `<li><p><strong>${escape(name)}</strong>${who ? ` <span class="meta">${escape(who.join(', '))}</span>` : ''} ${escape(needs)}</p></li>`).join('')}</ul>` }) : ''}${facts.length ? disclosure({ id: 'refine-facts', open: open.has('refine-facts'), summary: `What was said · ${facts.length}`, body: `<ul class="refine-points">${facts.map(fact => `<li><p>${badge({ label: factNames[fact.kind] })} ${escape(fact.says)}</p>${evidenceList(fact.evidence)}</li>`).join('')}</ul>` }) : ''}</div></div></div>`;
}

const filters = { all: () => true, todo: story => story.state === 'proposed', approved: story => story.state === 'approved', left_out: story => story.state === 'left_out' };
const sentence = story => [['As', story.role], ['I want', story.want], ['so that', story.soThat]].filter(([, text]) => text).map(([label, text]) => `<div><dt>${label}</dt><dd>${escape(text)}</dd></div>`).join('');
const bullets = (title, entries, className = '') => entries.length ? `<div class="refine-part"><h4>${title}</h4><ul class="${className}">${entries.map(entry => `<li>${escape(entry)}</li>`).join('')}</ul></div>` : '';

/** A sentence as it was and as it is, with only the words that differ struck out and put in. One or two words between two changes go along with them, so that a person reads whole phrases. */
export function corrected({ was, now }) {
  if (!was || !now) return was ? `<del>${escape(was)}</del>` : `<ins>${escape(now)}</ins>`;
  const [before, after] = [was, now].map(text => text.split(' '));
  const alike = (a, b) => before[a].replace(/[.,;:!?]+$/, '') === after[b].replace(/[.,;:!?]+$/, '');
  const shared = Array.from({ length: before.length + 1 }, () => Array(after.length + 1).fill(0));
  for (let a = before.length - 1; a >= 0; a -= 1) for (let b = after.length - 1; b >= 0; b -= 1) shared[a][b] = alike(a, b) ? shared[a + 1][b + 1] + 1 : Math.max(shared[a + 1][b], shared[a][b + 1]);
  const parts = [];
  const add = (same, gone, come) => {
    if (parts.at(-1)?.same !== same) parts.push({ same, gone: [], come: [] });
    parts.at(-1).gone.push(...gone);
    parts.at(-1).come.push(...come);
  };
  for (let a = 0, b = 0; a < before.length || b < after.length;) {
    const [more, other] = [a < before.length, b < after.length];
    if (more && other && alike(a, b)) add(true, [before[a++]], [after[b++]]);
    else if (more && (!other || shared[a + 1][b] >= shared[a][b + 1])) add(false, [before[a++]], []);
    else add(false, [], [after[b++]]);
  }
  const phrases = parts.splice(0);
  phrases.forEach(({ same, gone, come }, place) => add(same && (come.length > 2 || !place || place === phrases.length - 1), gone, come));
  const text = words => escape(words.join(' '));
  return parts.map(({ same, gone, come }) => same ? text(come) : [gone.length && `<del>${text(gone)}</del>`, come.length && `<ins>${text(come)}</ins>`].filter(Boolean).join(' ')).join(' ');
}
const correctionList = changed => `<ul class="refine-corrections">${changed.map(change => `<li><p>${corrected(change)}</p>${change.because ? `<p class="meta">${escape(change.because)}</p>` : ''}</li>`).join('')}</ul>`;

/** What the check against the words of the client did to the Stories: how much it put right, and where it did not work. */
function checkNote(scope, { open, refinement }) {
  if (refinement.work) return '';
  const lang = `lang="${escape(refinement.language)}"`;
  const mended = scope.filter(story => story.check?.changed.length), failed = scope.filter(story => story.check?.failed);
  const count = mended.reduce((sum, story) => sum + story.check.changed.length, 0);
  return `${count ? disclosure({ id: 'refine-checked', open: open.has('refine-checked'), summary: `${plural(count, 'sentence')} put right after a check against what was said`, body: `<div ${lang} data-private>${mended.map(story => `<h4>${escape(story.title)}</h4>${correctionList(story.check.changed)}`).join('')}</div>` }) : ''}${failed.length ? callout({ tone: 'attention', title: `${plural(failed.length, 'story was', 'stories were')} not checked against what was said`, body: `<p>The check did not work, so read ${failed.length === 1 ? 'it' : 'them'} next to what the client said yourself.</p><ul class="refine-gaps" ${lang}>${failed.map(story => `<li>${escape(story.title)}</li>`).join('')}</ul>` }) : ''}`;
}

/** What a change took out of a Story and put in, with the part it stands in. A line that says the same in other words stands there once. `ours` marks a part in our words, not those of the material. */
export function changedLines({ previous, ...story }, names = new Map()) {
  const named = ids => ids.map(id => names.get(id)).filter(Boolean);
  const of = ({ title, role, want, soThat, value, acceptance, outOfScope, assumes, systems, covers, dependsOn, kind, size, worth, clarity }) => [['Title', [title]], ['As', [role]], ['I want', [want]], ['So that', [soThat]], ['What the client gains', [value.outcome]], ['Done when', acceptance], ['Not included', outOfScope], ['Goes by', named(assumes)], ['Touches', systems], ['From', named(covers)], ['After', named(dependsOn)], ['Kind of work', [kindNames[kind]], true], ['Size beside the others', [sizeNames[size]], true], ['Worth', [worthNames[worth]], true], ['How clear it is', [clarityNames[clarity]], true]];
  const now = of(story);
  return of(previous).flatMap(([part, before, ours = false], at) => {
    const after = now[at][1], come = after.filter(text => text && !before.includes(text));
    const gone = before.filter(text => text && !after.includes(text)).map(was => {
      const place = come.findIndex(text => after.length === 1 && before.length === 1 || alike(was, text) >= 1 / 3);
      return { part, ours, was, now: place < 0 ? '' : come.splice(place, 1)[0] };
    });
    return [...gone, ...come.map(text => ({ part, ours, was: '', now: text }))];
  });
}
/** What people call everything a Story names by its id. */
const namesIn = ({ essence, stories, questions }) => new Map([...[...essence?.screens ?? [], ...essence?.hidden ?? [], ...essence?.steps ?? [], ...essence?.setAside ?? []].map(entry => [entry.id, entry.name ?? entry.what]), ...stories.map(({ id, title }) => [id, title]), ...questions.map(question => [question.id, goesBy(question)])]);
const changeList = (lines, language) => `<ul class="refine-corrections" data-private>${lines.map(line => `<li><p${line.ours ? '' : ` lang="${escape(language)}"`}>${corrected(line)}</p><p class="meta">${line.part}${line.was && line.now ? '' : line.was ? ', gone' : ', new'}</p></li>`).join('')}</ul>`;
const takeBack = story => button({ label: 'Put it back as it was', size: 'sm', action: 'refine-take-back', data: { id: story.id } });

/** What the model changed after a remark, until a person decides on the Story. */
function changeNote(scope, { open, refinement, mayEdit }) {
  const changed = scope.filter(story => story.previous);
  if (refinement.work || !changed.length) return '';
  const { language } = refinement, names = namesIn(refinement);
  return disclosure({ id: 'refine-changed', open: open.has('refine-changed'), summary: `${plural(changed.length, 'story', 'stories')} changed after a remark`, body: changed.map(story => `<h4 lang="${escape(language)}" data-private>${escape(story.title)}</h4>${changeList(changedLines(story, names), language)}${mayEdit ? takeBack(story) : ''}`).join('') });
}

/** What the model is doing, at the place on the page that it is about. */
const nowLine = ({ startedAt }, text) => `<p class="refine-now"><span class="refine-pulse" aria-hidden="true"></span><span>${text} <span class="meta" aria-hidden="true">${elapsedTag(startedAt)}</span></span></p>`;
const clashTitles = { same_work: 'The same work twice', contradiction: 'They contradict each other' };
/** The pairs of Stories that do not go together, with a way to change one of them, or every one at once, or to leave it. While the model changes them they stay where they are. */
function clashNote({ refinement, mayEdit, reads }) {
  const { work, stories, language } = refinement;
  if (work && !worksBeside(work)) return '';
  if (refinement.clashes === null) return callout({ tone: 'attention', title: 'Nobody checked whether the stories contradict each other', body: '<p>The check did not work, so look at this yourself while you read them.</p>' });
  const clashes = standingClashes(refinement);
  if (!clashes.length) return '';
  const lang = `lang="${escape(language)}"`, all = work?.step === 'pairs', fresh = untried(refinement).length;
  const titleOf = id => stories.find(story => story.id === id).title;
  const choices = ({ id, change }) => work?.storyId === change ? nowLine(work, 'The model is changing this story') : `<div class="refine-story-actions">${reads ? button({ label: 'Change it like this', size: 'sm', icon: 'spark', action: 'refine-clash-change', data: { id }, disabled: Boolean(work) }) : ''}${button({ label: 'Leave both as they are', size: 'sm', variant: 'ghost', action: 'refine-clash-leave', data: { id }, disabled: all })}</div>`;
  const shown = clash => `<li id="clash-${clash.id}"><h4>${clashTitles[clash.kind]}</h4><dl ${lang} data-private>${clash.stories.map(({ id, words }) => `<div><dt><a href="#refine/${refinement.id}/stories/${id}">${escape(titleOf(id))}</a></dt>${words === titleOf(id) ? '' : `<dd>${escape(words)}</dd>`}</div>`).join('')}</dl><p ${lang} data-private>${escape(calledShort(clash.because, stories))}</p><p><strong>Proposal for <span ${lang} data-private>“${escape(shortName(titleOf(clash.change), stories))}”</span></strong> <span ${lang} data-private>${escape(calledShort(clash.proposal, stories))}</span></p>${clash.tried ? '<p><strong>The model tried this,</strong> and the two still do not go together. Open the story to say it in your own words, or change it yourself.</p>' : ''}${mayEdit ? choices(clash) : ''}</li>`;
  const together = !mayEdit || !reads ? '' : all ? nowLine(work, `The model is changing these stories · ${work.done} of ${work.of} done`) : fresh > 1 ? `<div class="refine-story-actions">${button({ label: fresh === clashes.length ? `Change all ${fresh} as proposed` : `Change the other ${fresh} as proposed`, icon: 'spark', size: 'sm', action: 'refine-clashes-change', disabled: Boolean(work) })}</div>` : '';
  return callout({ tone: 'attention', title: `${plural(clashes.length, 'pair')} of stories ${clashes.length === 1 ? 'does' : 'do'} not go together`, body: `${together}<ul class="refine-clashes">${clashes.map(shown).join('')}</ul>` });
}
/** How the pairs of Stories stand once the model changed one or more of them. */
export function pairNews(refinement) {
  const { length } = standingClashes(refinement);
  return length ? `${plural(length, 'pair')} of stories still ${length === 1 ? 'does' : 'do'} not go together.` : 'The stories go together now.';
}

function storyFlags(story, refinement) {
  const open = refinement.questions.filter(question => story.assumes.includes(question.id) && (question.state === 'open' || question.state === 'for_client'));
  return `${story.state === 'approved' ? badge({ tone: 'success', label: 'Approved' }) : ''}${story.state === 'left_out' ? badge({ label: story.heldBy ? 'Not in the first version' : 'Left out' }) : ''}${story.workItemId ? badge({ tone: 'live', label: 'Started' }) : ''}${ticketFlag(refinement, story)}${!story.written && !story.heldBy ? badge(refinement.work?.kind === 'write' ? { tone: 'live', label: 'Being written' } : { label: 'Not written yet' }) : ''}${story.outdated && !story.heldBy ? badge({ tone: 'attention', label: 'An answer changed' }) : ''}${open.some(question => question.weight === 'high') ? badge({ tone: 'attention', label: 'Waits for an answer' }) : ''}${story.clarity === 'unclear' ? badge({ tone: 'attention', label: 'Not known yet' }) : ''}${ownIdea(story) ? badge({ tone: 'attention', label: 'No source' }) : ''}${badge({ tone: worthTones[story.worth], label: worthNames[story.worth] })}`;
}

function storyBody(story, { refinement, mayEdit, mayStart, open }) {
  const names = namesIn(refinement), changes = story.previous ? changedLines(story, names) : [];
  const assumes = refinement.questions.filter(question => story.assumes.includes(question.id));
  const before = refinement.stories.filter(other => story.dependsOn.includes(other.id) && other.state !== 'left_out');
  const idle = mayEdit && !refinement.work;
  const decide = state => ({ id: story.id, state });
  const actions = mayEdit ? `<div class="refine-story-actions">${story.state === 'approved' ? button({ label: 'Take approval off', size: 'sm', action: 'refine-decide', data: decide('proposed') }) : story.state === 'left_out' ? button({ label: 'Bring back', size: 'sm', action: 'refine-decide', data: decide('proposed') }) : button({ label: 'Approve', size: 'sm', variant: 'primary', icon: 'check', action: 'refine-decide', data: decide('approved'), disabled: !ready(story) || inHand(story, refinement) })}${story.state === 'approved' && mayStart && !story.workItemId ? button({ label: 'Start work', size: 'sm', icon: 'play', action: 'refine-start', data: { id: story.id } }) : ''}${story.workItemId ? button({ label: 'Open the work', size: 'sm', href: `#work/${story.workItemId}` }) : ''}${ticketButton(refinement, story)}${button({ label: 'Edit', size: 'sm', action: 'refine-edit', data: { id: story.id } })}${story.state !== 'left_out' ? button({ label: 'Leave out', size: 'sm', variant: 'ghost', action: 'refine-decide', data: decide('left_out') }) : ''}${idle && (story.outdated || !story.written) ? button({ label: story.outdated ? 'Bring up to date' : 'Write it out', size: 'sm', icon: 'spark', action: 'refine-update', data: { id: story.id } }) : ''}</div>` : '';
  const remark = idle && story.written ? `<form data-form="refine-remark" class="refine-own"><input type="hidden" name="id" value="${story.id}"><label class="sr-only" for="remark-${story.id}">What should be different?</label><textarea id="remark-${story.id}" name="remark" rows="1" maxlength="2000" placeholder="Say what should be different, or ask to split it"></textarea>${button({ label: 'Change it', size: 'sm', type: 'submit', icon: 'spark' })}</form>` : '';
  return `${sentence(story) ? `<dl class="refine-sentence">${sentence(story)}</dl>` : ''}${ownIdea(story) ? '<p class="meta">Nothing in the material says this. The model added it.</p>' : ''}${story.value.outcome ? `<p class="refine-value">${escape(story.value.outcome)} <span class="meta">${story.value.basis === 'client' ? 'The client said so' : 'Our assumption'}</span></p>` : ''}${bullets('Done when', story.acceptance, 'refine-checks')}${bullets('Not included', story.outOfScope)}${assumes.length ? `<div class="refine-part"><h4>Goes by</h4>${assumes.map(question => disclosure({ id: `goes-${story.id}-${question.id}`, open: open.has(`goes-${story.id}-${question.id}`), plain: true, summary: goesBy(question), body: `<p>${escape(question.ask)}</p>${settledQuestion(question) ? '' : `<p class="meta">Still open, so this goes by our proposal. <a href="#refine/${refinement.id}/questions">Go to the questions</a></p>`}` })).join('')}</div>` : ''}<p class="refine-facts">${[kindNames[story.kind], `${sizeNames[story.size]} beside the others`, clarityNames[story.clarity], story.systems.length ? `Touches ${escape(listed(story.systems))}` : '', story.covers.length ? `From ${escape(listed(story.covers.map(id => names.get(id)).filter(Boolean)))}` : '', before.length ? `After ${escape(listed(before.map(other => other.title)))}` : ''].filter(Boolean).map(fact => `<span>${fact}</span>`).join('')}</p>${story.previous ? disclosure({ id: `changed-${story.id}`, open: open.has(`changed-${story.id}`), plain: true, summary: `Changed after a remark · ${changes.length}`, body: `${changeList(changes, refinement.language)}${idle ? takeBack(story) : ''}` }) : ''}${story.check?.changed.length ? disclosure({ id: `checked-${story.id}`, open: open.has(`checked-${story.id}`), plain: true, summary: `Put right by the check · ${story.check.changed.length}`, body: `<div data-private>${correctionList(story.check.changed)}</div>` }) : ''}${sources(`source-${story.id}`, story.evidence, open)}${actions}${remark}${story.changedBy ? `<p class="meta">Last changed by ${escape(story.changedBy)}${story.approvedBy ? `, approved by ${escape(story.approvedBy)}` : ''}</p>` : story.approvedBy ? `<p class="meta">Approved by ${escape(story.approvedBy)}</p>` : ''}`;
}


const storyItem = (story, model) => `<li><details class="refine-story" id="${story.id}" data-state="${story.state}"${model.open.has(story.id) ? ' open' : ''}><summary><span class="refine-story-title">${escape(story.title)}</span><span class="refine-story-flags">${inHand(story, model.refinement) ? badge({ tone: 'live', label: 'Changing now' }) : ''}${storyFlags(story, model.refinement)}</span></summary><div class="refine-story-body">${model.open.has(story.id) ? storyBody(story, model) : ''}</div></details></li>`;
const manyEpics = 3;
const epicOpen = ({ open, refinement }, id) => open.has(id) || (refinement.epics.length <= manyEpics && !open.has(`${id}-shut`));
/** Whether every Epic on the Stories page is unfolded. */
export const epicsOpen = model => model.refinement.epics.every(epic => epicOpen(model, `epic-${epic.id}`));
function epicFlags(stories, refinement) {
  const active = stories.filter(story => story.state !== 'left_out');
  const count = test => active.filter(test).length;
  const approved = count(story => story.state === 'approved');
  const heavy = new Set(refinement.questions.filter(question => question.weight === 'high' && ['open', 'for_client'].includes(question.state)).map(question => question.id));
  const waiting = count(story => story.assumes.some(id => heavy.has(id)));
  const unwritten = count(story => !story.written);
  const state = unwritten ? badge(refinement.work?.kind === 'write' ? { tone: 'live', label: 'Being written' } : { label: `${unwritten} not written yet` }) : active.length && approved === active.length ? badge({ tone: 'success', label: 'Approved' }) : `${waiting ? badge({ tone: 'attention', label: `${waiting} ${waiting === 1 ? 'waits' : 'wait'} for an answer` }) : ''}${approved ? badge({ tone: 'success', label: `${approved} approved` }) : ''}`;
  return `${state}<span class="meta">${plural(active.length, 'story', 'stories')}</span>`;
}
const toRead = model => ({ ...model, mayEdit: false, mayStart: false });
/** The open part of one Story, drawn when a person opens it. */
export const openedStory = (id, shown) => { const model = { ...shown, refinement: titled(shown.refinement) }; const own = model.refinement.stories.find(entry => entry.id === id); const story = own ?? model.refinement.wishes?.flatMap(wish => wish.stories).find(entry => entry.id === id); return story ? storyBody(story, own ? model : toRead(model)) : ''; };

/** What one answer leaves out of the first version, with the way to take it in after all. */
function heldNote(question, held, { refinement, mayEdit }) {
  if (!held.length) return '';
  const changed = held.some(story => story.outdated);
  const one = held.length === 1;
  const title = `${plural(held.length, 'story is', 'stories are')} not in the first version, and not in the amount`;
  const reason = `<p lang="${escape(refinement.language)}">${escape(question.ask)} <strong>${escape(question.state === 'answered' ? question.answer : question.proposal)}</strong></p>`;
  const doubt = changed ? `<p>This answer changed after the work was divided. Decide whether ${one ? 'it belongs' : 'they belong'} in the first version now.</p>` : settledQuestion(question) ? '' : `<p>This is our proposal, nobody confirmed it yet. <a href="#refine/${refinement.id}/questions">Go to the questions</a></p>`;
  return callout({ tone: changed ? 'attention' : 'neutral', title, body: `${reason}${doubt}<ul class="refine-gaps" lang="${escape(refinement.language)}">${held.map(story => `<li>${escape(story.title)}${mayEdit && !one ? ` ${button({ label: 'Bring back', size: 'xs', variant: 'ghost', action: 'refine-decide', data: { id: story.id, state: 'proposed' } })}` : ''}</li>`).join('')}</ul>`, actions: mayEdit ? button({ label: one ? 'Bring it back' : 'Bring them all back', size: 'sm', action: 'refine-bring', data: { id: question.id } }) : '' });
}

/** What a person has to know about the Stories as a whole, above the list of them. */
function notes(model, pairs, work) {
  const { refinement, mayEdit, reads } = model, { epics, stories } = refinement;
  const scope = inScope(refinement), missing = refinement.work ? [] : gaps(refinement);
  const gapNote = missing.length ? callout({ tone: 'attention', title: `${plural(missing.length, 'point')} of the prototype ${missing.length === 1 ? 'is' : 'are'} in no story`, body: gapList(missing, refinement, mayEdit) }) : scope.length && !refinement.work && scope.every(story => story.written) ? `<p class="refine-complete">${icon('check-circle')} ${refinement.combed === 'all' ? 'Every screen, button and step of the prototype that you kept is in a story.' : 'Every screen of the prototype that you kept is in a story.'}</p>` : '';
  const answers = refinement.work ? [] : unplaced(refinement).filter(({ state }) => ['answered', 'assumed'].includes(state));
  const answerNote = answers.length ? callout({ tone: 'attention', title: answersInNoStory(answers), body: looseAnswers(answers, refinement, mayEdit) }) : '';
  const idle = refinement.work ? [] : withoutWork(refinement);
  const idleNote = idle.length ? disclosure({ id: 'refine-idle', open: model.open.has('refine-idle'), summary: `${plural(idle.length, 'answer asks', 'answers ask')} for nothing to be built`, body: answersWithoutWork(idle, refinement, mayEdit) }) : '';
  const again = stories.filter(story => story.state === 'left_out' && !story.heldBy && asideOf(refinement.essence, story, epics.find(epic => epic.id === story.epicId)));
  const againNote = again.length ? callout({ tone: 'neutral', title: `${plural(again.length, 'story is', 'stories are')} left out, because ${again.length === 1 ? 'it is' : 'they are'} about something that was set aside`, body: `<ul class="refine-gaps">${again.map(story => `<li>${escape(story.title)}${mayEdit ? ` ${button({ label: 'Bring back', size: 'xs', variant: 'ghost', action: 'refine-decide', data: { id: story.id, state: 'proposed' } })}` : ''}</li>`).join('')}</ul>` }) : '';
  const heldNotes = refinement.questions.map(question => heldNote(question, stories.filter(story => story.heldBy === question.id), model)).join('');
  const bare = refinement.work || refinement.failure ? 0 : scope.filter(story => !story.written).length;
  const bareNote = bare ? callout({ tone: 'neutral', title: `${plural(bare, 'story has', 'stories have')} only a title`, actions: mayEdit && reads ? button({ label: bare === 1 ? 'Write it out' : 'Write them out', icon: 'spark', size: 'sm', action: 'refine-write' }) : '' }) : '';
  const old = scope.filter(story => story.outdated).length;
  const oldNote = old ? callout({ tone: 'attention', title: `${plural(old, 'story rests', 'stories rest')} on an answer that changed`, body: work?.step === 'refresh' ? nowLine(work, `The model is bringing ${old === 1 ? 'it' : 'them'} up to date · ${work.done} of ${work.of} done`) : '', actions: mayEdit && !refinement.work ? button({ label: old === 1 ? 'Bring it up to date' : 'Bring them up to date', icon: 'spark', size: 'sm', action: 'refine-refresh' }) : '' }) : '';
  const filled = scope.flatMap(story => (story.fills ?? []).map(fill => ({ ...fill, story })));
  const added = filled.filter(fill => !askedByAnswer(fill) && !shownByPrototype(fill)).map(({ what, story, usedBy }) => ({ what, story, user: stories.find(other => other.id === usedBy) })), steps = filled.filter(shownByPrototype);
  const asked = refinement.work ? [] : filled.filter(askedByAnswer).map(({ what, story, usedBy }) => ({ what, story, question: refinement.questions.find(({ id }) => id === usedBy) }));
  const askedNote = asked.length ? disclosure({ id: 'refine-asked', open: model.open.has('refine-asked'), summary: `${plural(asked.length, 'answer')} asked for work that was in no story, now added`, body: `<ul class="refine-gaps">${asked.map(({ what, story, question }) => `<li><strong>${escape(what)}</strong> <span class="meta">${question ? `asked for in the answer to “${escape(question.ask)}”, ` : ''}now in ${escape(story.title)}</span></li>`).join('')}</ul>` }) : '';
  const stepNote = steps.length && !refinement.work ? disclosure({ id: 'refine-steps', open: model.open.has('refine-steps'), summary: `${plural(steps.length, 'step')} of the prototype that no story held, now added`, body: `<ul class="refine-gaps">${steps.map(({ what, story }) => `<li><strong lang="${escape(refinement.language)}" data-private>${escape(what)}</strong> <span class="meta">added to <span lang="${escape(refinement.language)}" data-private>${escape(story.title)}</span></span></li>`).join('')}</ul>` }) : '';
  const written = scope.length > 0 && scope.every(story => story.written);
  const joinNote = refinement.work ? '' : added.length ? disclosure({ id: 'refine-joined', open: model.open.has('refine-joined'), summary: `${plural(added.length, 'value')} that a story uses and nobody filled in, now added`, body: `<ul class="refine-gaps">${added.map(({ what, story, user }) => `<li><strong>${escape(what)}</strong> <span class="meta">${user ? `used by ${escape(user.title)}, ` : ''}filled in with ${escape(story.title)}</span></li>`).join('')}</ul>` }) : written && !refinement.joined && mayEdit && reads ? callout({ tone: 'neutral', title: 'Nobody checked yet whether everything the stories use is filled in somewhere', actions: button({ label: 'Check it now', icon: 'spark', size: 'sm', action: 'refine-write' }) }) : '';
  return `${oldNote}${gapNote}${answerNote}${heldNotes}${bareNote}${againNote}${pairs}${changeNote(scope, model)}${joinNote}${askedNote}${stepNote}${idleNote}${checkNote(scope, model)}`;
}

export function storiesPage(shown) {
  const model = { ...shown, refinement: titled(shown.refinement) };
  const { refinement, mayEdit, filter } = model, { epics, stories } = refinement;
  const beside = worksBeside(refinement.work), still = beside ? { ...refinement, work: null } : refinement;
  if (!epics.length) return refinement.work ? '' : emptyState({ icon: 'layers', title: 'No stories yet', body: `<p>${refinement.essence ? 'Settle what you can in the questions, then have the stories made.' : 'Have the material read first.'}</p>`, actions: refinement.essence ? mayEdit ? button({ label: 'Make the stories', icon: 'spark', variant: 'primary', action: 'refine-write' }) : '' : button({ label: 'Go to the material', href: `#refine/${refinement.id}/material` }) });
  const scope = inScope(refinement);
  const approved = scope.filter(story => story.state === 'approved');
  const canApprove = readyStories(refinement).length;
  const checks = scope.reduce((sum, story) => sum + story.acceptance.length, 0);
  const total = state => stories.filter(filters[state]).length;
  const people = refinement.essence?.people ?? [];
  const overview = refinement.essence?.purpose ? `<div class="refine-overview" lang="${escape(refinement.language)}"><p class="refine-purpose">${escape(refinement.essence.purpose)}</p>${people.length ? `<p class="meta"><span lang="en">For</span> ${escape(listed(people.map(person => person.name)))}</p>` : ''}</div>` : '';
  const bar = `${overview}<div class="refine-bar"><p><strong>${plural(epics.length, 'epic')}, ${plural(scope.length, 'story', 'stories')}</strong> <span class="meta">${plural(checks, 'check')} · ${approved.length} approved</span></p>${still.work ? '' : `<progress max="${Math.max(1, scope.length)}" value="${approved.length}" aria-label="Approved">${approved.length}</progress>`}${approved.length && approved.length === scope.length ? `<div>${button({ label: 'See what it costs', icon: 'coins', variant: 'primary', href: `#refine/${refinement.id}/estimate` })}</div>` : ''}</div>`;
  const tools = `<div class="refine-tools">${segmented({ label: 'Show', action: 'refine-filter', items: [['all', 'All'], ['todo', 'To decide'], ['approved', 'Approved'], ['left_out', 'Left out']].map(([id, label]) => ({ id, label, count: total(id), selected: id === filter })) })}<span class="refine-tools-end">${mayEdit && canApprove ? button({ label: `Approve ${plural(canApprove, 'story', 'stories')}`, size: 'sm', icon: 'check', action: 'refine-approve-all' }) : ''}${epics.length > 1 ? button({ label: epicsOpen(model) ? 'Fold all' : 'Unfold all', size: 'sm', variant: 'ghost', action: 'refine-epics' }) : ''}${still.work ? '' : button({ label: 'Download', size: 'sm', icon: 'download', action: 'refine-export' })}</span></div>`;
  const bodies = epics.map(epic => {
    const mine = stories.filter(story => story.epicId === epic.id && filters[filter](story));
    if (!mine.length && filter !== 'all') return '';
    const own = mine.filter(story => ready(story) && !inHand(story, refinement));
    const actions = mayEdit ? `${own.length > 1 ? button({ label: 'Approve these', size: 'sm', variant: 'ghost', action: 'refine-approve-epic', data: { id: epic.id } }) : ''}${button({ label: 'Edit', size: 'sm', variant: 'ghost', action: 'refine-epic', data: { id: epic.id } })}${button({ label: 'Add a story', size: 'sm', variant: 'ghost', icon: 'plus', action: 'refine-add', data: { epic: epic.id } })}` : '';
    const id = `epic-${epic.id}`;
    return `<details class="refine-epic" id="${id}"${epicOpen(model, id) ? ' open' : ''}><summary><span class="refine-epic-name"><h2 id="${id}-title">${escape(epic.title)}</h2>${epic.outcome ? `<span>${escape(epic.outcome)}</span>` : ''}</span><span class="refine-story-flags">${epicFlags(mine, refinement)}</span>${icon('chevron-down')}</summary>${actions ? `<div class="refine-epic-actions">${actions}</div>` : ''}${mine.length ? `<ul class="refine-stories">${mine.map(story => storyItem(story, model)).join('')}</ul>` : '<p class="meta">No stories here yet.</p>'}</details>`;
  }).join('');
  return `${bar}${tools}${notes(beside ? { ...toRead(model), refinement: still } : model, clashNote(model), refinement.work)}<div lang="${escape(refinement.language)}">${bodies}</div>${scope.length && scope.every(story => story.written) ? wishSection(model, story => storyItem(story, toRead(model))) : ''}${mayEdit && !refinement.work ? `<div class="refine-end">${button({ label: 'Add an epic', size: 'sm', icon: 'plus', action: 'refine-epic' })}${approved.length ? '' : button({ label: 'Divide the work again', size: 'sm', variant: 'ghost', action: 'refine-again' })}</div>` : ''}`;
}

const formField = (id, label, control) => `<div class="field"><label class="field-label" for="${id}">${label}</label>${control}</div>`;
const area = (id, name, value, rows, most, hint = '') => `<textarea id="${id}" name="${name}" rows="${rows}" maxlength="${most}"${hint ? ` placeholder="${escape(hint)}"` : ''}>${escape(value)}</textarea>`;

/** The sheet in which a person writes or changes a Story. */
export function storyForm(refinement, numbered, epicId, covers = [], assumes = []) {
  const story = numbered && titled(refinement).stories.find(({ id }) => id === numbered.id);
  const { essence, questions } = refinement, by = new Set(story?.assumes ?? assumes), asked = questions.filter(({ id }) => assumes.includes(id));
  const points = [...corePoints(essence), ...essence?.screens ?? [], ...essence?.hidden ?? [], ...essence?.steps ?? [], ...putBack(essence)];
  const has = new Set(story?.covers ?? covers);
  const pick = (id, name, values, selected) => `<select id="${id}" name="${name}">${options(values, selected)}</select>`;
  return `<form data-form="refine-story" class="sheet" novalidate><header class="dialog-header sheet-header"><div class="sheet-heading"><h2 id="confirm-title">${story ? 'Edit story' : 'Add a story'}</h2></div>${iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body sheet-body" lang="${escape(refinement.language)}">
    ${formField('story-title', 'Title', `<input id="story-title" name="title" maxlength="200" required value="${escape(story?.title ?? points.find(entry => has.has(entry.id))?.name ?? points.find(entry => has.has(entry.id))?.what ?? '')}"><p class="field-error" id="story-title-error" data-error-for="story-title" hidden></p>`)}
    ${formField('story-epic', 'Epic', pick('story-epic', 'epicId', Object.fromEntries(refinement.epics.map(epic => [epic.id, epic.title])), story?.epicId ?? epicId))}
    ${formField('story-role', 'As', `<input id="story-role" name="role" maxlength="120" value="${escape(story?.role ?? '')}">`)}${formField('story-want', 'I want', area('story-want', 'want', story?.want ?? '', 2, 600))}${formField('story-why', 'So that', area('story-why', 'soThat', story?.soThat ?? '', 2, 600))}
    ${formField('story-value', 'What the client gains', area('story-value', 'outcome', story?.value.outcome ?? '', 2, 600))}<label class="refine-check"><input type="checkbox" name="said"${story?.value.basis === 'client' ? ' checked' : ''}> The client said so</label>
    ${formField('story-checks', 'Done when, one check per line', area('story-checks', 'acceptance', (story?.acceptance ?? asked.map(goesBy)).join('\n'), 6, 20000))}${formField('story-out', 'Not included, one per line', area('story-out', 'outOfScope', (story?.outOfScope ?? []).join('\n'), 2, 6000))}${formField('story-systems', 'Other systems it touches, separated by commas', `<input id="story-systems" name="systems" value="${escape((story?.systems ?? []).join(', '))}">`)}
    <div class="refine-picks">${formField('story-kind', 'Kind of work', pick('story-kind', 'kind', kindNames, story?.kind ?? 'crud'))}${formField('story-worth', 'Worth', pick('story-worth', 'worth', worthNames, story?.worth ?? 'must'))}${formField('story-size', 'Size beside the others', pick('story-size', 'size', sizeNames, story?.size ?? 'normal'))}${formField('story-clarity', 'How clear it is', pick('story-clarity', 'clarity', clarityNames, story?.clarity ?? 'clear'))}</div>
    ${points.length ? disclosure({ summary: 'What of the prototype it delivers', open: !story && has.size > 0, body: points.map(entry => `<label class="refine-check"><input type="checkbox" name="covers" value="${entry.id}"${has.has(entry.id) ? ' checked' : ''}> ${escape(entry.name ?? entry.what)}</label>`).join('') }) : ''}${questions.length ? disclosure({ summary: 'The answers it goes by', open: !story && by.size > 0, body: `<div class="refine-answers">${questions.toSorted((one, other) => by.has(other.id) - by.has(one.id)).map(question => `<label class="refine-check"><input type="checkbox" name="assumes" value="${question.id}"${by.has(question.id) ? ' checked' : ''}><span><span class="meta">${escape(question.ask)}</span> ${escape(goesBy(question))}</span></label>`).join('')}</div>` }) : ''}${story?.state === 'approved' ? '<p class="field-hint">A changed story has to be approved again.</p>' : ''}</div><div id="refine-form-failure" role="alert"></div><footer class="dialog-footer">${button({ label: 'Cancel', action: 'close-dialog' })}${button({ label: 'Save', type: 'submit', variant: 'primary' })}</footer></form>`;
}

const perLine = text => String(text ?? '').split('\n').map(entry => entry.replace(/^\s*[-*•]\s*/, '').trim()).filter(Boolean);
/** What the Story form says, as the server takes it. */
export const storyInput = data => ({ title: data.get('title'), epicId: data.get('epicId'), role: data.get('role'), want: data.get('want'), soThat: data.get('soThat'), value: { outcome: data.get('outcome'), basis: data.get('said') ? 'client' : 'assumed' }, acceptance: perLine(data.get('acceptance')), outOfScope: perLine(data.get('outOfScope')), systems: String(data.get('systems') ?? '').split(',').map(entry => entry.trim()).filter(Boolean), kind: data.get('kind'), worth: data.get('worth'), size: data.get('size'), clarity: data.get('clarity'), covers: data.getAll('covers'), assumes: data.getAll('assumes') });

export const epicForm = epic => `<form data-form="refine-epic" class="sheet" novalidate><header class="dialog-header sheet-header"><div class="sheet-heading"><h2 id="confirm-title">${epic ? 'Edit epic' : 'Add an epic'}</h2></div>${iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body sheet-body">${formField('epic-title', 'Title', `<input id="epic-title" name="title" maxlength="160" required value="${escape(epic?.title ?? '')}">`)}${formField('epic-outcome', 'What the client can do when it is finished', area('epic-outcome', 'outcome', epic?.outcome ?? '', 3, 600))}</div><div id="refine-form-failure" role="alert"></div><footer class="dialog-footer">${button({ label: 'Cancel', action: 'close-dialog' })}${button({ label: 'Save', type: 'submit', variant: 'primary' })}</footer></form>`;

/** What the offer to the client opens with. Stories name the lines by their place, so an empty one is taken out and the others stay where they are. */
export const summaryForm = ({ essence, language }) => `<form data-form="refine-summary" class="sheet" novalidate><header class="dialog-header sheet-header"><div class="sheet-heading"><h2 id="confirm-title">Edit the summary</h2><p class="meta">The proposal for the client opens with it.</p></div>${iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body sheet-body" lang="${escape(language)}">${formField('summary-purpose', '<span lang="en">What it is for</span>', area('summary-purpose', 'purpose', essence.purpose, 6, 1500))}${corePoints(essence).length ? `<fieldset class="refine-lines" lang="en"><legend class="field-label">What has to work first</legend><p class="field-hint">Empty a line to take it out.</p>${corePoints(essence).map(({ id, what }, place) => `<textarea name="${id}" rows="2" maxlength="600" lang="${escape(language)}" aria-label="Line ${place + 1}">${escape(what)}</textarea>`).join('')}</fieldset>` : ''}</div><div id="refine-form-failure" role="alert"></div><footer class="dialog-footer">${button({ label: 'Cancel', action: 'close-dialog' })}${button({ label: 'Save', type: 'submit', variant: 'primary' })}</footer></form>`;

const around = 1200;
/** One file of the material in a dialog, opened at the words a Story points to. */
export function fileSheet({ path, file, quote, error, source }) {
  const text = file?.kind === 'text' ? file.content : '';
  const place = quotePlace(text, quote);
  const from = place ? Math.max(0, place[0] - around) : 0;
  const body = error ? callout({ tone: 'danger', title: 'Could not open this file', body: `<p>${escape(error)}</p>` }) : !file ? skeleton({ variant: 'text', rows: 6 }) : file.kind === 'picture' ? `<img data-private class="refine-picture" alt="${escape(path)}" src="data:${escape(file.mediaType)};base64,${file.content}">` : file.kind === 'pdf' ? '<p>Unfold does not show PDF files. Open your own copy to see it.</p>' : `<pre data-private class="refine-source">${from ? '…\n' : ''}${place ? `${escape(text.slice(from, place[0]))}<mark id="refine-mark">${escape(text.slice(...place))}</mark>${escape(text.slice(place[1], place[1] + around * 4))}` : escape(text.slice(0, 60_000))}</pre>`;
  return `<div class="sheet"><header class="dialog-header sheet-header"><div class="sheet-heading"><h2 id="confirm-title">${escape(path.split('/').at(-1))}</h2><p class="meta">${escape(path)}</p>${sourceLine(source)}</div>${iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body sheet-body">${body}</div></div>`;
}

export const exportForm = refinement => { const approved = refinement.stories.some(story => story.state === 'approved'); return `<div class="sheet"><header class="dialog-header"><h2 id="confirm-title">Download the stories</h2>${iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body"><p>${approved ? 'Only the approved stories.' : 'Nothing is approved yet, so this holds every story that is not left out.'}</p><div class="refine-downloads">${button({ label: 'To read or share', icon: 'file', action: 'refine-download', data: { form: 'md' } })}${button({ label: 'For a spreadsheet', icon: 'download', action: 'refine-download', data: { form: 'csv' } })}</div></div></div>`; };

const exported = refinement => { const approved = refinement.stories.filter(story => story.state === 'approved'); return approved.length ? approved : inScope(refinement); };


/** The Stories as a document, one per heading with its checks, open questions and sources. */
export function storiesMarkdown(numbered) {
  const refinement = titled(numbered);
  const say = wordsOf(refinement);
  const stories = exported(refinement);
  const story = entry => `### ${entry.title}\n${storyMarkdown(refinement, entry)}`;
  const later = refinement.essence?.setAside.filter(entry => !entry.keep) ?? [];
  return [`# ${refinement.name}`, refinement.essence?.purpose ?? '', ...refinement.epics.filter(epic => stories.some(entry => entry.epicId === epic.id)).flatMap(epic => [`## ${epic.title}`, epic.outcome, ...stories.filter(entry => entry.epicId === epic.id).map(story)]), later.length ? `## ${say.later}\n${later.map(entry => `- ${entry.what}: ${entry.why}`).join('\n')}` : ''].filter(Boolean).join('\n\n') + '\n';
}

const cell = value => { const text = String(value ?? ''); const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text; return `"${safe.replaceAll('"', '""')}"`; };
/** The Stories as rows for a spreadsheet. */
export function storiesCsv(numbered) {
  const refinement = titled(numbered);
  const epics = new Map(refinement.epics.map(epic => [epic.id, epic.title]));
  const rows = exported(refinement).map(story => [story.id, epics.get(story.epicId), story.title, story.role, story.want, story.soThat, story.value.outcome, story.acceptance.join('\n'), story.outOfScope.join('\n'), kindNames[story.kind], worthNames[story.worth], sizeNames[story.size], clarityNames[story.clarity], story.systems.join(', '), story.state === 'approved' ? 'Approved' : 'Proposed']);
  return `\uFEFF${[['Number', 'Epic', 'Story', 'As', 'I want', 'So that', 'Outcome', 'Done when', 'Not included', 'Kind', 'Worth', 'Size', 'Clarity', 'Systems', 'State'], ...rows].map(row => row.map(cell).join(',')).join('\r\n')}\r\n`;
}

/** The questions somebody marked for the client, as a text to send. */
export function clientQuestions(refinement) {
  const say = wordsOf(refinement);
  return `${say.ask}: ${refinement.name}\n\n${refinement.questions.filter(question => question.state === 'for_client').map((question, index) => `${index + 1}. ${question.ask}\n${question.why}\n${say.proposal}: ${question.proposal}`).join('\n\n')}\n`;
}

/** What an agent is told when a Story becomes work. */
export function storyBrief(refinement, numbered) {
  const story = titled(refinement).stories.find(({ id }) => id === numbered.id) ?? numbered;
  const say = wordsOf(refinement);
  return [spoken(story, say).map(entry => entry.join(' ')).join('\n'), `Done when:\n${story.acceptance.map(entry => `- ${entry}`).join('\n')}`, story.outOfScope.length ? `${say.out}:\n${story.outOfScope.map(entry => `- ${entry}`).join('\n')}` : '', story.assumes.length ? refinement.questions.filter(question => story.assumes.includes(question.id)).map(question => `${question.ask} ${goesBy(question)}`).join('\n') : ''].filter(Boolean).join('\n\n');
}

export const updatedText = refinement => `${refinement.reader ? `Read by ${refinement.reader} · ` : ''}Changed ${dateTime(refinement.updatedAt)}`;
/** What reading and writing used so far, or '' before a model was asked anything. */
const usedText = ({ use }) => use.calls ? `${number(use.inputTokens + use.outputTokens)} tokens used so far.` : '';
