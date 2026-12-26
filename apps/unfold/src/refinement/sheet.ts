import { titled } from '../../public/core/refine-scope.js';
import type { Question, Refinement, SheetStory, Story, StorySheet } from './types.ts';

/** Puts Stories in the order they can be built in: each after the Stories it depends on, otherwise in the order they stand. A circle is broken at the Story that stands first. */
export function buildOrder(stories: Story[]): Story[] {
  const waiting = [...stories];
  const inside = new Set(stories.map(story => story.id));
  const ready = new Set<string>();
  const ordered: Story[] = [];
  while (waiting.length) {
    const next = Math.max(0, waiting.findIndex(story => story.dependsOn.every(id => ready.has(id) || !inside.has(id))));
    const [story] = waiting.splice(next, 1);
    ready.add(story.id);
    ordered.push(story);
  }
  return ordered;
}

/** Whether a question has no answer the work can go by yet. */
export const unsettled = (question: Question): boolean => question.state === 'open' || question.state === 'for_client';

/** The approved Stories of a Refinement as an estimate and an export read them. */
export function sheetOf(numbered: Refinement): StorySheet {
  const refinement: Refinement = titled(numbered);
  const { id, name, client, language, projectId, updatedAt, essence, questions } = refinement;
  const approved = buildOrder(refinement.epics.flatMap(epic => refinement.stories.filter(story => story.epicId === epic.id && story.state === 'approved')));
  const stories: SheetStory[] = approved.map(story => {
    const open = questions.filter(question => story.assumes.includes(question.id) && unsettled(question));
    return { ...story, tentative: story.clarity === 'unclear' || open.some(question => question.weight === 'high'), openQuestions: open.map(question => question.ask) };
  });
  return { refinement: { id, name, client, language, projectId, updatedAt }, essence, epics: refinement.epics.filter(epic => stories.some(story => story.epicId === epic.id)), stories, questions, heard: refinement.heard ?? [], waiting: refinement.stories.filter(story => story.state === 'proposed').length };
}
