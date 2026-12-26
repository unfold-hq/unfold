import { buildOrdered, titled } from '../../public/core/refine-scope.js';
import type { Question, Refinement, SheetStory, Story, StorySheet } from './types.ts';

/** Puts Stories in the order they can be built in. */
export const buildOrder = (stories: Story[]): Story[] => buildOrdered(stories);

/** Whether a question has no answer the work can go by yet. */
export const unsettled = (question: Question): boolean => question.state === 'open' || question.state === 'for_client';

/** The approved Stories of a Refinement as an export reads them, or the ones `counts` picks. A Story that goes by an answer that changed is as uncertain as one that waits for an answer. */
export function sheetOf(numbered: Refinement, counts: (story: Story) => boolean = story => story.state === 'approved'): StorySheet {
  const refinement: Refinement = titled(numbered);
  const { id, name, client, language, projectId, updatedAt, essence, questions } = refinement;
  const approved = buildOrder(refinement.epics.flatMap(epic => refinement.stories.filter(story => story.epicId === epic.id && counts(story))));
  const asSheet = (story: Story): SheetStory => {
    const open = questions.filter(question => story.assumes.includes(question.id) && unsettled(question));
    return { ...story, tentative: story.outdated || story.clarity === 'unclear' || open.some(question => question.weight === 'high'), openQuestions: open.map(question => question.ask) };
  };
  const stories = approved.map(asSheet);
  const wishes = (refinement.wishes ?? []).flatMap(({ id, title, state, epic, changes, asideId, stories: own }) => state !== 'taken' && epic && own.length ? [{ id, title, state, asideId, why: essence?.setAside.find(entry => entry.id === asideId)?.why ?? '', epic, changes, stories: own.map(asSheet) }] : []);
  return { refinement: { id, name, client, language, projectId, updatedAt }, essence, epics: refinement.epics.filter(epic => stories.some(story => story.epicId === epic.id)), stories, questions, heard: refinement.heard ?? [], waiting: refinement.stories.filter(story => story.state === 'proposed' && !counts(story)).length, wishes };
}
