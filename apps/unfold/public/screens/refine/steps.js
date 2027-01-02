import { escape } from '../../core/dom.js';
import { button, callout, latestLines, pageTabs, shareBar, stack, standing, statusLine } from '../../core/ui.js';
import { plural } from '../../core/format.js';
import { elapsedTag } from '../../core/elapsed.js';
import { busyNames, inScope, openQuestions, steps } from '../../core/refine.js';
import { readerFor, tookText } from '../../core/refine-compare.js';

const countOf = { material: ({ materials }) => materials.length, questions: refinement => openQuestions(refinement).length, stories: refinement => inScope(refinement).length };

/** The steps in their order. Comparing is one only when several models read the material. */
export const stepLinks = (refinement, current, runs = []) => pageTabs({ label: 'Steps', pages: steps.filter(([id]) => id !== 'compare' || runs.length > 1).map(([id, label]) => ({ label, href: `#refine/${refinement.id}/${id}`, current: id === current, count: countOf[id]?.(refinement) || null })) });

const stepTexts = { context: 'Reading what was said', parts: 'Reading the prototype in parts', prototype: 'Reading the prototype', pages: 'Checking that no page is missed', checking: 'Reading over the language', divide: 'Dividing the work into epics and stories', merge: 'Joining what was cut too small', write: 'Writing the stories', join: 'Checking that everything the stories use is filled in somewhere', check: 'Checking the stories against what was said and against each other', answers: 'Looking up which story does what each answer asks', comb: 'Checking that every button and step of the prototype is in a story', size: 'Checking that no story is too large', order: 'Putting the stories in the order they can be built in', compare: 'Checking that no two stories contradict each other', revise: 'Changing the story', pair: 'Changing the story', pairs: 'Changing the stories that do not go together', refresh: 'Bringing the stories up to date', wish: 'Working out what the wish takes' };
const unitOf = { context: 'pieces read', parts: 'pieces read', comb: 'pieces compared', write: 'epics written', refresh: 'stories done', pairs: 'pairs done' };
const waitTexts = { provider_error: 'is not answering right now', unreachable: 'cannot be reached right now', timeout: 'took too long to answer', rate_limited: 'is busy right now', budget_exceeded: 'has no room left in its budget right now', spend_limit_reached: 'has no room left in its budget right now' };

function waitText({ reader, model, work }, now) {
  if (!work.waiting) return '';
  const seconds = Math.ceil((Date.parse(work.waiting.until) - now) / 1000);
  return `<strong>${escape(reader || model || 'The model')} ${waitTexts[work.waiting.code] ?? waitTexts.provider_error}.</strong> Unfold tries again by itself<span aria-hidden="true">${seconds > 0 ? ` in ${plural(seconds, 'second')}` : ' now'}</span>. What is done stays.`;
}

const goesOn = 'You need not wait here: the model goes on when you close this page.';
const chooseHow = button({ label: 'Choose how to be told', icon: 'bell', action: 'refine-tell-settings', id: 'refine-tell-settings' });
const tellMe = busy => button({ label: 'Tell me when it is done', icon: 'bell', action: 'refine-tell', id: 'refine-tell', busy });
const tellings = {
  told: { words: 'You need not wait here: you get a message when it is done.', control: '' },
  push: { words: goesOn, control: tellMe(false) },
  asking: { words: goesOn, control: tellMe(true) },
  settings: { words: goesOn, control: chooseHow },
  silent: { words: `${goesOn} Messages to you do not arrive now.`, control: chooseHow },
  refused: { words: 'This browser cannot get messages now. Another browser, your phone or a chat app may.', control: chooseHow },
};

/** What the model does now, how far it is, how long that took before and the last things it wrote down, and why nothing happens when it waits. A single Story or wish is done too soon to say how to hear of it. */
export function workNote(model, now = Date.now()) {
  const { refinement, mayEdit } = model, { work } = refinement;
  if (!work) return '';
  const telling = busyNames[work.kind] ? tellings[model.telling] ?? { words: goesOn, control: '' } : { words: '', control: '' };
  const restarted = work.restarts ? `Unfold restarted in between. The model goes on with what it had not ${work.kind === 'read' ? 'read' : 'written'} yet.` : '';
  const said = [waitText(refinement, now), restarted, telling.words && tookText(work.kind, readerFor(model)), telling.words].filter(Boolean).map(text => `<p>${text}</p>`).join('');
  const written = [...work.latest ? [work.latest] : [], ...[...work.trail ?? []].reverse()];
  const extra = stack([work.of > 1 ? shareBar({ label: 'Done', value: work.done, max: work.of, text: `${work.done} of ${work.of}${unitOf[work.step] ? ` ${unitOf[work.step]}` : ''}`, tone: 'live' }) : '', latestLines(written, { lang: refinement.language, label: 'What the model wrote down last' })]);
  return `<div role="status">${standing({ live: true, tone: 'live', head: stepTexts[work.step] ?? 'Working', subHtml: `<p aria-hidden="true">${elapsedTag(work.startedAt)}</p>${said}`, actions: [telling.control, mayEdit ? button({ label: 'Stop', action: 'refine-stop', id: 'refine-stop' }) : ''], extra })}</div>`;
}

/** What the model is doing, at the place on the page that it is about. */
export const nowLine = ({ startedAt }, text) => statusLine({ live: true, tone: 'live', text, time: `<span aria-hidden="true">${elapsedTag(startedAt)}</span>` });

const failureTitles = { read: 'Reading stopped', write: 'Writing stopped', revise: 'Not every story was changed', wish: 'The wish is not worked out' };
/** Why the model stopped, with the way to go on. */
export function failureNote(refinement, mayEdit) {
  const { failure } = refinement;
  if (!failure || refinement.work) return '';
  const again = failure.kind === 'read' ? button({ label: failure.kept ? 'Go on reading' : 'Read again', action: 'refine-read' }) : failure.kind === 'write' ? button({ label: refinement.stories.length ? 'Go on' : 'Try again', action: 'refine-write' }) : '';
  return callout({ tone: 'attention', title: failureTitles[failure.kind], body: `<p>${escape(failure.message)}</p>`, actions: mayEdit ? again : '' });
}
