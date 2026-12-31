import { daysNamed } from '../refinement/days.ts';
import type { SheetStory, StorySheet } from '../refinement/types.ts';

/** A text the client reads that names an earlier day than the promised one. `where` is the Epic or Story it stands with, or empty for the summary. */
export type EarlierDate = { on: string; where: string };

/** Where the client's side names a day before the one the agency promises. */
export function earlierDates(sheet: StorySheet, kept: readonly SheetStory[], { startOn, endsOn }: { startOn: string; endsOn: string }): EarlierDate[] {
  const { essence, epics } = sheet, covered = new Set(kept.flatMap(story => story.covers));
  const read = [
    { where: '', text: [essence?.purpose ?? '', ...essence?.core ?? [], ...(essence?.hidden ?? []).filter(work => covered.has(work.id)).map(work => work.what)].join('\n') },
    ...epics.map(epic => ({ epic, own: kept.filter(story => story.epicId === epic.id) })).filter(({ own }) => own.length).map(({ epic, own }) => ({ where: epic.title, text: [epic.title, epic.outcome, ...own.map(story => story.value.outcome)].join('\n') })),
  ];
  return read.flatMap(({ where, text }) => {
    const [first] = daysNamed(text, sheet.refinement.language, startOn).filter(day => day >= startOn && day < endsOn).sort();
    return first ? [{ on: first, where }] : [];
  });
}
