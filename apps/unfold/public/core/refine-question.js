import { escape } from './dom.js';
import { button } from './ui.js';

/** The answer the work goes by: the one a person gave, and otherwise the proposal. */
export const goesBy = question => question.state === 'answered' ? question.answer : question.proposal;

/** The ways to settle an open question: our proposal, the other answers, one of your own, or asking the client. */
export function answerChoices(question) {
  const others = question.options.filter(option => option !== question.proposal);
  return `<div class="refine-options"><button type="button" class="refine-option proposal" data-action="refine-settle" data-id="${question.id}" data-state="assumed"><span class="meta">Our proposal</span>${escape(question.proposal)}</button>${others.map(option => `<button type="button" class="refine-option" data-action="refine-settle" data-id="${question.id}" data-state="answered" data-answer="${escape(option)}">${escape(option)}</button>`).join('')}</div><form data-form="refine-answer" class="refine-own" data-id="${question.id}"><input type="hidden" name="id" value="${question.id}"><label class="sr-only" for="own-${question.id}">Your own answer</label><textarea id="own-${question.id}" name="answer" rows="1" maxlength="2000" placeholder="Or write your own answer"></textarea>${button({ label: 'Answer', size: 'sm', type: 'submit' })}${button({ label: 'Ask the client', size: 'sm', variant: 'ghost', action: 'refine-settle', data: { id: question.id, state: 'for_client' } })}</form>`;
}
