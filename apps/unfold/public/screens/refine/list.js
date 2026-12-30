import { escape } from '../../core/dom.js';
import { badge, button, callout, dropZone, emptyState, filePick, page, row, rows, section, skeleton, timeAgo } from '../../core/ui.js';
import { plural } from '../../core/format.js';

/** The box that takes a prototype and everything around it, dropped or chosen. */
export const materialDrop = ({ sending = '', compact = false } = {}) => dropZone({
  title: sending || (compact ? 'Drop more files anywhere on this page' : 'Drop the prototype here, with everything that explains it'),
  text: compact ? '' : 'A zip, a folder or a single HTML file. Add the notes of your conversations, the design, mails, spreadsheets and screenshots at the same time. Installed packages and keys are left out.',
  picks: [filePick({ id: 'refine-files', label: 'Choose files', multiple: true, variant: compact ? 'secondary' : 'primary' }), filePick({ id: 'refine-folder', label: 'Choose a folder', folder: true })],
  compact, busy: Boolean(sending), data: { refineDrop: true },
});

function progressOf(entry) {
  if (entry.working) return { live: true, tone: 'live', text: 'Reading or writing now' };
  if (entry.failed) return { badge: badge({ tone: 'attention', label: 'Stopped' }) };
  if (entry.stage === 'material') return { text: 'Not read yet' };
  if (entry.stage === 'questions') return entry.openQuestions ? { badge: badge({ tone: 'attention', label: plural(entry.openQuestions, 'open question') }) } : { text: 'Every question is settled' };
  return { text: entry.approved && entry.approved === entry.stories ? `All ${plural(entry.stories, 'story', 'stories')} approved` : `${entry.approved} of ${plural(entry.stories, 'story', 'stories')} approved` };
}

const prototypeRow = entry => row({ title: entry.name, href: `#refine/${entry.id}`, icon: 'spark', ...progressOf(entry), meta: [escape(entry.client), entry.example ? 'Example' : '', entry.reader ? `Read by ${escape(entry.reader)}` : ''], time: timeAgo(entry.updatedAt) });

/** The Refinements a person reaches, under the box that starts a new one. */
export function refineList({ refinements, reads, error, sending, mayStart }) {
  if (error) return page(callout({ tone: 'danger', title: 'Could not load this page', body: `<p>${escape(error)}</p>`, actions: button({ label: 'Try again', action: 'refine-reload' }) }));
  if (!refinements) return page(skeleton({ rows: 3 }));
  const unread = mayStart && !reads ? callout({ tone: 'attention', title: 'No model is set to read a prototype', body: '<p>You can collect the material now. An administrator adds a model under <code>refiner</code> in the settings of Unfold before it can be read.</p>' }) : '';
  const list = refinements.length ? section({ id: 'refine-earlier', title: 'Prototypes', body: rows(refinements.map(prototypeRow), { framed: true }) }) : mayStart ? '' : emptyState({ icon: 'spark', title: 'No prototypes yet', body: '<p>Someone who may edit can start one here.</p>' });
  return page([unread, mayStart ? materialDrop({ sending }) : '', list], { id: 'refine' });
}
