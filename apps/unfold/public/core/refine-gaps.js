import { escape } from './dom.js';
import { button } from './ui.js';

const needed = id => id.startsWith('c-');

/** What of the prototype is in no Story, each with what a person can do about it. What the goal cannot do without is not theirs to leave out here. */
export const gapList = (points, { language }, mayEdit) => `<ul class="refine-gaps">${points.map(({ id, what }) => `<li><span lang="${escape(language)}">${escape(what)}</span>${mayEdit ? ` ${button({ label: 'Add a story', size: 'xs', variant: 'ghost', action: 'refine-add', data: { covers: id } })}${needed(id) ? '' : button({ label: 'Leave it out', size: 'xs', variant: 'ghost', action: 'refine-keep', data: { id, keep: '' } })}` : ''}</li>`).join('')}</ul>`;
