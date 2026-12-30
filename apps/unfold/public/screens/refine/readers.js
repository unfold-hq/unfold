import { escape } from '../../core/dom.js';
import { button, choices, row, rows, section } from '../../core/ui.js';
import { readerFor, tookText } from '../../core/refine-compare.js';

const knownOf = entry => [entry.goesTo, tookText('read', entry)].filter(Boolean).join(' ');

/** The models to read with before the first reading. With several a person chooses one, because the choice decides where the material goes. */
export function readerChoice({ refinement, readers = [], reader = '', mayEdit }) {
  if (refinement.readAt || refinement.work || !mayEdit || !readers.length) return '';
  const chosen = readerFor({ refinement, readers, reader });
  if (readers.length === 1) return chosen.goesTo ? `<p><strong>${escape(chosen.name)}</strong> reads it. ${escape(chosen.goesTo)}</p>` : '';
  return choices({ name: 'refine-reader', legend: 'Which model reads it', value: chosen?.name, options: readers.map(entry => ({ value: entry.name, label: entry.name, hint: knownOf(entry) })) });
}

/** After the reading the choice stands. Another model reads the same material in a refinement of its own, next to this one. */
export function otherReaders({ refinement, readers = [], runs = [], mayEdit }) {
  if (!refinement.readAt || refinement.work || !mayEdit || !refinement.reader || !refinement.materials.length) return '';
  const others = readers.filter(({ name }) => name !== refinement.reader && !runs.some(run => run.reader === name));
  return others.length ? section({ id: 'refine-others', title: 'Compare with another model', description: 'It reads the same files again, next to what is here. Nothing here changes.', body: rows(others.map(entry => row({ title: entry.name, text: knownOf(entry), controls: button({ label: 'Read it too', ariaLabel: `Read it with ${entry.name} too`, action: 'refine-other', data: { reader: entry.name } }) })), { framed: true }) }) : '';
}
