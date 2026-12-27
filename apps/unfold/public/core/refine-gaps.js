import { escape } from './dom.js';
import { plural } from './format.js';
import { goesBy } from './refine-question.js';
import { button } from './ui.js';

const needed = id => id.startsWith('c-');

/** What of the prototype is in no Story, each with what a person can do about it. What the goal cannot do without is not theirs to leave out here. */
export const gapList = (points, { language }, mayEdit) => `<ul class="refine-gaps">${points.map(({ id, what }) => `<li><span lang="${escape(language)}">${escape(what)}</span>${mayEdit ? ` ${button({ label: 'Add a story', size: 'xs', variant: 'ghost', action: 'refine-add', data: { covers: id } })}${needed(id) ? '' : button({ label: 'Leave it out', size: 'xs', variant: 'ghost', action: 'refine-keep', data: { id, keep: '' } })}` : ''}</li>`).join('')}</ul>`;

/** Answers with their questions, each with what a person can do about it. */
export const answerCards = (questions, { language }, actions = () => '') => `<ul class="refine-questions">${questions.map(question => `<li class="refine-question settled"><div lang="${escape(language)}"><p class="refine-ask">${escape(question.ask)}</p><p class="refine-answer">${escape(goesBy(question))}</p></div><div class="refine-question-end">${actions(question)}</div></li>`).join('')}</ul>`;

export const answersInNoStory = count => `${plural(count, 'answer is', 'answers are')} named in no story`;
/** The answers no Story goes by. The client reads them as agreed, so the work has to hold what they ask for. */
export const looseAnswers = (questions, refinement, mayEdit) => `<div class="refine-loose"><p>The client reads ${questions.length === 1 ? 'it' : 'them'} as agreed. Add a story if something still has to be made for ${questions.length === 1 ? 'it' : 'one of them'}.</p>${answerCards(questions, refinement, ({ id }) => mayEdit ? `${button({ label: 'Add a story', size: 'sm', action: 'refine-add', data: { answer: id } })}${button({ label: 'Nothing to add', size: 'sm', variant: 'ghost', action: 'refine-checked', data: { id } })}` : '')}</div>`;
