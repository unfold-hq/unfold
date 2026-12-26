import type { SheetStory, StoryKind, StorySheet } from '../refinement/types.ts';
import { calibrationNeeds } from './calibration.ts';
import type { Narrowing, StoryEstimate, Timeline } from './estimate.ts';

/**
 * What can go wrong, what that costs and what to do first. A `question` holds `byCents` and `byWeeks` in what the agency
 * promises until somebody answers it, and `proposal` is what gets built when the client leaves it. `unproven` work is large and of a kind the
 * agency finished little of, and can take that much more. With an `outside` system that is late or does not work, that much work stands
 * still. `firstStoryId` is a Story that already looks into it, and `lookHours` what looking into it first usually takes when there is none.
 */
export type Risk = { kind: 'question' | 'unproven' | 'outside'; what: string; storyIds: string[]; byCents: number; byWeeks: number; proposal: string; firstStoryId: string | null; lookHours: number | null };

const risksShown = 5;
const connecting: readonly StoryKind[] = ['connection', 'sync', 'external-write'];

/** The outside systems the work connects to, in the order it meets them. */
export const outsideSystems = (stories: readonly SheetStory[]): string[] => [...new Set(stories.filter(story => connecting.includes(story.kind)).flatMap(story => story.systems))];

/** The risks of an estimate, the most expensive first. It names only a measure that is in the material, and otherwise says to look into it first. */
export function risksOf(sheet: StorySheet, kept: readonly SheetStory[], { byId, narrows, timeline, researchHours }: { byId: ReadonlyMap<string, StoryEstimate>; narrows: Narrowing; timeline: Timeline | null; researchHours: number }): Risk[] {
  const weeks = (hours: number) => timeline ? Math.ceil(hours / timeline.hoursPerWeek) : 0, lookHours = Math.ceil(researchHours);
  const withAround = (story: SheetStory, hours: number) => { const own = byId.get(story.id)!; return Math.round(own.amountCents * hours / own.hours.expected); };
  const looksInto = (system: string) => kept.find(story => story.kind === 'research' && story.systems.includes(system))?.id ?? null;
  const questions = narrows.questions.map(({ ask, storyIds, byCents, byWeeks }): Risk => ({ kind: 'question', what: ask, storyIds, byCents, byWeeks, proposal: sheet.questions.find(question => question.ask === ask)?.proposal ?? '', firstStoryId: null, lookHours: null }));
  const unproven = kept.filter(story => { const own = byId.get(story.id)!; return story.size === 'large' && own.basis === 'history' && own.pieces < calibrationNeeds.perKind; }).map((story): Risk => {
    const { hours } = byId.get(story.id)!, more = hours.high - hours.expected;
    return { kind: 'unproven', what: story.title, storyIds: [story.id], byCents: withAround(story, more), byWeeks: weeks(more), proposal: '', firstStoryId: null, lookHours };
  });
  const outside = outsideSystems(kept).map((system): Risk => {
    const own = kept.filter(story => connecting.includes(story.kind) && story.systems.includes(system)), firstStoryId = looksInto(system);
    return { kind: 'outside', what: system, storyIds: own.map(story => story.id), byCents: own.reduce((total, story) => total + byId.get(story.id)!.amountCents, 0), byWeeks: weeks(own.reduce((total, story) => total + byId.get(story.id)!.hours.expected, 0)), proposal: '', firstStoryId, lookHours: firstStoryId ? null : lookHours };
  });
  return [...questions, ...unproven, ...outside].filter(risk => risk.byCents > 0).sort((left, right) => right.byCents - left.byCents).slice(0, risksShown);
}
