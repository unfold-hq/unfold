/** The most points shown at once: a reviewer reads three things, not ten. */
export const shownPoints = 3;

/** The later changes the answer names, or an empty list. */
export const laterChanges = entry => (entry?.data?.points ?? []).find(point => point.kind === 'later_merges')?.changes ?? [];

/** What a person sends back with when other changes went in after the agents finished: it names them, for the agents to read. */
export function laterChangesNote(changes) {
  const named = changes.map(({ title, number }) => `“${title.replace(/\s+/g, ' ').trim().slice(0, 120)}” (pull request #${number})`).join(', ');
  return `${changes.length === 1 ? 'This change' : 'These changes'} went in after you finished: ${named}. Bring this pull request up to date with the branch it goes into, check that everything still works together the way each task asks, and repair what does not fit.`;
}

/** What a reviewer reads before the merge when Ploeg found that the change fits beside every open change, or null. */
export function fitsWords(entry) {
  const fits = entry?.data?.fits;
  if (!fits) return null;
  const changedFor = fits.changedFor ?? [];
  const changed = changedFor.length ? ` It first conflicted with ${changedFor.map(number => `#${number}`).join(', ')}, and the agent changed its own work until ${changedFor.length === 1 ? 'both' : 'all of them'} fit.` : '';
  return { title: 'Fits with the other open changes', detail: (fits.beside ? `Ploeg merged it on trial with ${fits.beside === 1 ? 'the other one' : `the ${fits.beside} others`} in the same files: they go in in any order.` : 'When it was delivered, no other open change was in the same files.') + changed };
}

/** Whether another open change has to go in before this one, because the two conflict. */
export const goesAfter = entry => (entry?.data?.points ?? []).some(point => point.kind === 'goes_after');
