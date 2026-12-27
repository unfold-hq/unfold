import { prefs } from './prefs.js';

/** The ids of the folds this person left open. The `fold` action writes them, and every page that draws a fold reads them. */
export const openSections = () => new Set((prefs.get('openSections') ?? '').split(' ').filter(Boolean));

/** Remembers a fold a person opens or closes, before the browser toggles it. */
export function rememberFold(summary) {
  const sections = openSections();
  if (summary.parentElement.open) sections.delete(summary.dataset.id);
  else sections.add(summary.dataset.id);
  prefs.set('openSections', [...sections].join(' ') || null);
}
