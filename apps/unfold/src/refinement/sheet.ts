import { asideOf, buildOrdered, gaps, leftOutOnPurpose, titled, unplaced } from '../../public/core/refine-scope.js';
import type { LeftOut, Question, Refinement, SheetStory, Story, StorySheet } from './types.ts';

/** Puts Stories in the order they can be built in. */
export const buildOrder = (stories: Story[]): Story[] => buildOrdered(stories);

/** Whether a question has no answer the work can go by yet. */
export const unsettled = (question: Question): boolean => question.state === 'open' || question.state === 'for_client';

/** The Stories that a person or an answer left out, with their Epic. One about something that was set aside is named there already, and one that was the same work twice is still done. */
function leftOut({ essence, epics, stories, questions, clashes }: Refinement): LeftOut[] {
  const done = new Set(stories.filter(story => story.state !== 'left_out').map(({ id }) => id));
  const twice = ({ id }: Story) => (clashes ?? []).some(clash => clash.kind === 'same_work' && clash.stories.some(one => one.id === id) && clash.stories.some(one => done.has(one.id)));
  const says = (story: Story) => { const question = questions.find(({ id }) => id === story.heldBy); return question?.state === 'answered' ? question.answer : question?.state === 'assumed' ? question.proposal : ''; };
  return stories.flatMap(story => {
    const epic = epics.find(({ id }) => id === story.epicId);
    return epic && leftOutOnPurpose(story) && story.covers.length && !twice(story) && !asideOf(essence, story, epic) ? [{ id: story.id, title: story.title, kind: story.kind, worth: story.worth, covers: story.covers, assumes: story.assumes, epic, why: says(story) }] : [];
  });
}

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
  return { refinement: { id, name, client, language, projectId, updatedAt }, essence, epics: refinement.epics.filter(epic => stories.some(story => story.epicId === epic.id)), stories, questions, heard: refinement.heard ?? [], waiting: refinement.stories.filter(story => story.state === 'proposed' && !counts(story)).length, wishes, leftOut: leftOut(refinement), missing: gaps(refinement), unplaced: unplaced(refinement).map((question: Question) => question.id) };
}
