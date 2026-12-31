import { escape } from '../../core/dom.js';
import { button, disclosure, quotation, quotes } from '../../core/ui.js';
import { plural } from '../../core/format.js';
import { language as pageLanguage } from '../../core/language.js';

/** The words in the material something rests on; pressing one opens the file at that place. */
export const placed = ({ path, quote }, label) => quotation({ text: quote, source: path, label, action: 'refine-file', data: { path, quote } });
export const placesOf = evidence => quotes(evidence.map(place => placed(place)));

/** Where something comes from, folded away until a person wants to check it. */
export const sources = (id, evidence, open) => evidence.length ? disclosure({ id, open: open.has(id), plain: true, summary: evidence.length === 1 ? 'Where this comes from' : `Where this comes from, ${plural(evidence.length, 'place')}`, body: placesOf(evidence) }) : '';

/** Goes to another place on the page and shows it. */
export const goTo = (label, id) => button({ label, size: 'sm', variant: 'ghost', action: 'refine-go', data: { id } });

/** Writes words of the material, or made from it, so that a screen reader says them in their own language. */
export const wordsOf = ({ language }) => text => language === pageLanguage ? escape(text) : `<span lang="${escape(language)}">${escape(text)}</span>`;
