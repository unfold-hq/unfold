import type { Refinement } from '../refinement/types.ts';
import type { Source } from './answerer.ts';

/** What people settled while they refined a prototype: the Stories they approved and the questions they answered. */
export function approvedSources(refinements: readonly Refinement[]): Source[] {
  return refinements.flatMap(({ name, stories, questions }) => [
    ...questions.filter(question => question.state === 'answered' && question.answer).map(({ ask, answer }) => ({ name: `An answered question of ${name}`, text: `${ask} Answer: ${answer}` })),
    ...stories.filter(story => story.state === 'approved').map(({ title, want, acceptance, outOfScope }) => ({ name: `The approved story ${title}`, text: [want, ...acceptance, ...outOfScope.map(left => `Not in this story: ${left}`)].join('\n') })),
  ]);
}
