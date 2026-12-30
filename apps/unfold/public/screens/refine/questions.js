import { escape } from '../../core/dom.js';
import { badge, button, dl, emptyState, field, form, page, pickList, quotes, row, rows, section, stack, standing } from '../../core/ui.js';
import { plural } from '../../core/format.js';
import { differences, goesBy, openQuestions, settledQuestion } from '../../core/refine.js';
import { corePoints } from '../../core/refine-scope.js';
import { wishAbout } from '../../core/refine-wishes.js';
import { readerFor, tookText } from '../../core/refine-compare.js';
import { goTo, placed, placesOf, sources, wordsOf } from './evidence.js';

const settledBy = { assumed: 'Goes by our proposal', answered: 'Answered' };
const heardNames = { deadline: 'When', budget: 'Budget', worth: 'What it is worth' };
const factNames = { decided: 'Decided', wish: 'Wished for', later: 'For later', fact: 'So it is' };
const heavy = question => question.weight === 'high';
const sharesQuote = (one, other) => one.evidence.some(({ path, quote }) => quote && other.evidence.some(place => place.path === path && place.quote === quote));
const placeOf = question => settledQuestion(question) ? 2 : heavy(question) ? 0 : 1;

/** The ways to settle an open question: our proposal, the other answers, one of your own, or asking the client. */
export function answers({ id, proposal, options }) {
  const own = `own-${id}`;
  const items = [{ title: proposal, note: 'Our proposal', action: 'refine-settle', data: { id, state: 'assumed' } }, ...options.filter(option => option !== proposal).map(option => ({ title: option, action: 'refine-settle', data: { id, state: 'answered', answer: option } }))];
  return stack([pickList({ label: 'Answers to choose from', items }), form({ name: 'refine-answer', data: { id }, compact: true, fields: [`<input type="hidden" name="id" value="${escape(id)}">`, field({ id: own, name: 'answer', label: 'Your own answer', labelHidden: true, type: 'textarea', rows: 1, maxlength: 2000, placeholder: 'Or write your own answer' })], actions: [button({ label: 'Answer', type: 'submit' }), button({ label: 'Ask the client', variant: 'ghost', action: 'refine-settle', data: { id, state: 'for_client' } })] })]);
}

function questionRow(question, { refinement, mayEdit, open, apart }) {
  const { id, ask, why, proposal, evidence } = question, words = wordsOf(refinement);
  const change = button({ label: 'Change', size: 'sm', variant: 'ghost', action: 'refine-change-answer', data: { id } });
  const line = { id, title: ask, titleHtml: words(ask) };
  if (!open.has(`change-${id}`)) {
    if (settledQuestion(question)) return row({ ...line, textHtml: words(goesBy(question)), badge: question.state === 'for_client' ? badge({ tone: 'attention', label: 'For the client' }) : '', meta: settledBy[question.state], controls: mayEdit ? change : '' });
    if (!heavy(question)) return row({ ...line, textHtml: words(proposal), meta: 'Our proposal', controls: mayEdit ? [button({ label: 'Agree', size: 'sm', action: 'refine-settle', data: { id, state: 'assumed' } }), change] : '' });
  }
  const difference = apart.find(entry => sharesQuote(entry, question));
  return row({ ...line, textHtml: words(why), badge: heavy(question) ? badge({ tone: 'attention', label: 'Moves the amount of work' }) : '', extra: [mayEdit ? answers(question) : `<p><strong>Our proposal</strong> ${words(proposal)}</p>`, difference ? goTo('See the prototype next to what was said', difference.id) : '', sources(`source-${id}`, evidence, open)] });
}

function questionList(model, apart) {
  const { refinement, mayEdit } = model, { questions } = refinement;
  if (!questions.length) return '';
  const left = openQuestions(refinement), light = left.filter(question => !heavy(question)).length, onlyLight = light > 0 && light < left.length;
  const forClient = questions.some(({ state }) => state === 'for_client') ? button({ label: 'Copy the questions for the client', size: 'sm', icon: 'copy', action: 'refine-copy-questions' }) : '';
  const agree = mayEdit && left.length > 1 ? button({ label: onlyLight ? `Agree with the ${light === 1 ? 'smaller one' : `${light} smaller ones`}` : `Agree with all ${left.length} proposals`, size: 'sm', icon: 'check', action: 'refine-assume', data: { light: onlyLight ? '1' : '' } }) : '';
  const description = onlyLight ? `${plural(left.length - light, 'question moves', 'questions move')} the amount of work. The rest changes little, so our proposals will do.` : undefined;
  return section({ id: 'refine-questions', title: 'What we do not know yet', count: left.length || null, description, actions: [forClient, agree], body: rows([...questions].sort((a, b) => placeOf(a) - placeOf(b)).map(question => questionRow(question, { ...model, apart })), { framed: true }) });
}

function differenceList(apart, { refinement }) {
  const words = wordsOf(refinement);
  const one = entry => { const question = refinement.questions.find(asked => sharesQuote(asked, entry)); return row({ id: entry.id, title: entry.what, titleHtml: words(entry.what), textHtml: words(entry.why), extra: [quotes([placed(entry.shown, 'The prototype'), placed(entry.said, 'What was said')], { beside: true }), question ? goTo('Go to the question about this', question.id) : ''] }); };
  return apart.length ? section({ id: 'refine-apart', title: 'The prototype next to what was said', count: apart.length, description: 'The prototype alone does not tell this. The stories take it in.', body: rows(apart.map(one), { framed: true }) }) : '';
}

function priceOf(entry, { refinement, mayEdit, reads }) {
  const wish = wishAbout(refinement, entry.id);
  if (wish) return button({ label: 'See what it takes', size: 'sm', variant: 'ghost', action: 'refine-wish-open', data: { id: wish.id } });
  return mayEdit && reads && !entry.keep && refinement.stories.length ? button({ label: 'What would it take?', size: 'sm', variant: 'ghost', action: 'refine-wish-aside', data: { id: entry.id }, disabled: Boolean(refinement.work) }) : '';
}

function asideRow(entry, model) {
  const { refinement, mayEdit, open } = model, words = wordsOf(refinement), asked = refinement.questions.find(({ id }) => id === entry.keptBy);
  const keep = mayEdit && !wishAbout(refinement, entry.id) ? button({ label: entry.keep ? 'Leave out' : 'Put back', size: 'sm', action: 'refine-keep', data: { id: entry.id, keep: entry.keep ? '' : '1' } }) : '';
  const meta = [entry.instead && !entry.keep ? `For now: ${words(entry.instead)}` : '', asked ? `An answer asks for it: ${words(`${asked.ask} ${goesBy(asked)}`)}` : '', entry.keep ? 'Put back' : ''];
  return row({ id: entry.id, title: entry.what, titleHtml: words(entry.what), textHtml: words(entry.why), meta, controls: [priceOf(entry, model), keep], extra: sources(`source-${entry.id}`, entry.evidence, open) });
}

const pointRow = (entry, { refinement, open }) => { const words = wordsOf(refinement), name = entry.name ?? entry.what; return row({ id: entry.id, title: name, titleHtml: words(name), textHtml: words(entry.does ?? entry.why), extra: sources(`source-${entry.id}`, entry.evidence, open) }); };
const fold = ({ id, title, lines, open }) => lines.length ? section({ id, title, count: lines.length, fold: true, action: '', open: open.has(id), body: rows(lines) }) : '';

function essencePart({ refinement, mayEdit }) {
  const { essence, heard = [] } = refinement, words = wordsOf(refinement), core = corePoints(essence);
  const wanted = heard.map(entry => ({ term: heardNames[entry.about], value: `${words(entry.says)}${entry.firm ? '' : ' <span class="meta">Not settled yet</span>'}${placesOf(entry.evidence)}` }));
  return section({ id: 'refine-essence', title: 'What it is for', actions: mayEdit && refinement.work?.kind !== 'read' ? button({ label: 'Edit the summary', size: 'sm', action: 'refine-summary' }) : '', body: `<div class="prose"><p>${words(essence.purpose)}</p>${core.length ? `<ol>${core.map(({ what }) => `<li>${words(what)}</li>`).join('')}</ol>` : ''}${wanted.length ? dl(wanted, { rows: true }) : ''}</div>` });
}

const nothingRead = refinement => emptyState({ icon: 'eye', title: refinement.failure?.kept ? 'Not everything is read yet' : 'Nothing is read yet', body: refinement.failure?.kept ? '<p>What the model read is kept. The essence and the questions come when it has read the rest.</p>' : '<p>Add the prototype and what explains it, then have everything read.</p>', actions: button({ label: 'Go to the material', href: `#refine/${refinement.id}/material` }) });

/** How many questions are open, and the way to the stories, which go by our proposals until somebody answers. */
function questionStanding(model) {
  const { refinement, mayEdit } = model, left = openQuestions(refinement).length;
  if (refinement.work) return '';
  const next = refinement.stories.length ? button({ label: 'Go to the stories', variant: 'primary', href: `#refine/${refinement.id}/stories` }) : button({ label: 'Make the stories', icon: 'spark', variant: 'primary', action: 'refine-write' });
  return standing({ id: 'refine-open', head: left ? `${plural(left, 'question is', 'questions are')} open` : 'Every question is settled', icon: left ? 'message' : 'check', sub: [left ? `The stories go by our ${left === 1 ? 'proposal' : 'proposals'} until you answer.` : '', refinement.stories.length ? '' : tookText('write', readerFor(model))].filter(Boolean).join(' '), actions: mayEdit ? next : '' });
}

/** The second step: what the prototype is really for, what nobody said yet, and what was found beside the screens. */
export function questionsPage(model) {
  const { refinement, open } = model, { essence, facts } = refinement, words = wordsOf(refinement);
  if (!essence) return refinement.work ? '' : nothingRead(refinement);
  const apart = differences(refinement), hidden = essence.hidden.filter(({ id }) => !apart.some(entry => entry.id === id));
  return page([
    questionStanding(model),
    essencePart(model),
    questionList(model, apart),
    differenceList(apart, model),
    hidden.length ? section({ id: 'refine-hidden', title: 'What no screen shows', count: hidden.length, description: 'It has to be built all the same.', body: rows(hidden.map(entry => pointRow(entry, model)), { framed: true }) }) : '',
    essence.setAside.length ? section({ id: 'refine-aside', title: 'Left out of the first version', count: essence.setAside.length, description: 'It is in the prototype, but it works without. Put back what you do want.', body: rows(essence.setAside.map(entry => asideRow(entry, model)), { framed: true }) }) : '',
    fold({ id: 'refine-screens', title: 'Screens', open, lines: essence.screens.map(entry => pointRow(entry, model)) }),
    fold({ id: 'refine-people', title: 'People', open, lines: essence.people.map(({ name, who, needs }) => row({ title: name, titleHtml: words(name), textHtml: words(needs), meta: who ? words(who.join(', ')) : '' })) }),
    fold({ id: 'refine-facts', title: 'What was said', open, lines: facts.map(fact => row({ title: fact.says, titleHtml: words(fact.says), meta: factNames[fact.kind], extra: placesOf(fact.evidence) })) }),
  ]);
}
