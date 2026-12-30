import { button, disclosure, textChanges } from '../../core/ui.js';
import { changedLines, corrected } from '../../core/refine-changes.js';

/** The sentences a check put right, each with why. */
export const correctionList = (changed, language) => textChanges(changed.map(change => ({ html: corrected(change), note: change.because, lang: language })));
/** What a remark changed in a Story, each line with the part it stands in. */
export const changeList = (lines, language) => textChanges(lines.map(line => ({ html: corrected(line), note: `${line.part}${line.was && line.now ? '' : line.was ? ', gone' : ', new'}`, lang: line.ours ? undefined : language })));
/** Undoes what a remark changed. */
export const takeBack = story => button({ label: 'Put it back as it was', size: 'sm', action: 'refine-take-back', data: { id: story.id } });

/** What was changed in one Story since a person last decided on it, folded away. */
export function storyChanges(story, names, { refinement: { language }, open, mayUndo }) {
  const lines = story.previous ? changedLines(story, names) : [], checked = story.check?.changed ?? [];
  const fold = (id, summary, body) => disclosure({ id, open: open.has(id), plain: true, summary, body });
  return `${lines.length ? fold(`changed-${story.id}`, `Changed after a remark (${lines.length})`, `${changeList(lines, language)}${mayUndo ? takeBack(story) : ''}`) : ''}${checked.length ? fold(`checked-${story.id}`, `Put right by the check (${checked.length})`, correctionList(checked, language)) : ''}`;
}
