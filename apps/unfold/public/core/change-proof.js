const plain = text => String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const sentence = text => /[.!?…]$/.test(text) ? text : `${text}.`;

/** The proof of the change in the answer of `GET …/change-proof`, or null while it loads and where the pull request names none. */
export const proofOf = entry => entry?.data?.proof ?? null;

/** Whether the film of the change is still being made, so that nobody is asked to review yet. */
export const filmBeingMade = entry => proofOf(entry)?.state === 'making';

/** The criteria a browser did not see working, or an empty list. */
export const notSeenWorking = entry => (proofOf(entry)?.criteria ?? []).filter(({ result }) => result === 'not_shown');

/** What a person sends back with when the film did not show a criterion: each with what the browser found, for the agents to read. */
export function notSeenWorkingNote(criteria) {
  const lines = criteria.map(({ doneWhen, note, where }) => `- ${sentence(doneWhen)}${note ? ` What the browser found: ${sentence(note)}` : ''}${where ? ` The steps were: ${sentence(where)}` : ''}`);
  return `A browser followed your steps and did not see this working:\n${lines.join('\n')}\nMake it work, or correct the steps in the pull request when they are wrong.`;
}

/**
 * The conditions of the task that the pull request does not name in the same words, so nobody said how they are proven.
 * All of them while there is no proof.
 * @param {string[]} conditions
 * @param {{ data: object|null }|null|undefined} entry
 * @returns {string[]}
 */
export function notNamed(conditions, entry) {
  const named = new Set((proofOf(entry)?.criteria ?? []).map(({ doneWhen }) => plain(doneWhen)));
  return conditions.filter(condition => !named.has(plain(condition)));
}

const filmOn = page => page.querySelector('[data-film]');

/** Whether the film fills the screen, so that redrawing the page would throw the person out of it. */
export const filmFillsScreen = (page = document) => Boolean(filmOn(page)) && page.fullscreenElement === filmOn(page);

/** Shows the film from `seconds` on. */
export function playFilmAt(seconds, page = document) {
  const film = filmOn(page);
  if (!film) return;
  film.currentTime = seconds;
  film.scrollIntoView?.({ block: 'nearest' });
  film.play()?.catch(() => undefined);
}

/**
 * Takes the film a person started out of the way of a redraw: call it before the page is drawn again, and call what it
 * returns after that, so the film goes on where it was.
 * @returns {() => void}
 */
export function holdFilm(page = document) {
  const film = filmOn(page);
  if (!film || (film.paused && !film.currentTime)) return () => {};
  const playing = !film.paused;
  return () => {
    const drawn = page.getElementById(film.id);
    if (!drawn || drawn === film || drawn.getAttribute('src') !== film.getAttribute('src')) return;
    drawn.replaceWith(film);
    if (playing) film.play()?.catch(() => undefined);
  };
}
