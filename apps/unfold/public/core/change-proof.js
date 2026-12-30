const plain = text => String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const sentence = text => /[.!?…]$/.test(text) ? text : `${text}.`;

/** The proof of the change in the answer of `GET …/change-proof`, or null while it loads and where the pull request names none. */
export const proofOf = entry => entry?.data?.proof ?? null;

/** Whether the film of the change is still being made, so that nobody is asked to review yet. */
export const filmBeingMade = entry => proofOf(entry)?.state === 'making';

/**
 * What counts for a criterion: what a browser saw of it, and what the test it names did where no browser looked. A test
 * that failed outweighs a browser that saw it work.
 * @param {{ result?: string, test?: string }} criterion
 * @returns {'shown'|'not_shown'|'not_tried'|'test_passed'|'test_failed'|'test_not_run'|''} Empty when only the agent says so.
 */
export function verdictOf({ result = '', test }) {
  if (result === 'not_shown') return result;
  if (test === 'failed') return 'test_failed';
  if (result === 'shown' || !test) return result;
  return test === 'passed' ? 'test_passed' : 'test_not_run';
}

const isTestFailed = criterion => verdictOf(criterion) === 'test_failed';

/** The criteria a browser did not see working or whose test failed, or an empty list. */
export const notSeenWorking = entry => (proofOf(entry)?.criteria ?? []).filter(criterion => criterion.result === 'not_shown' || isTestFailed(criterion));

const unseenLine = ({ doneWhen, note, where }) => `- ${sentence(doneWhen)}${note ? ` What the browser found: ${sentence(note)}` : ''}${where ? ` The steps were: ${sentence(where)}` : ''}`;
const failedLine = ({ doneWhen, note, proof }) => `- ${sentence(doneWhen)}${proof ? ` The test is: ${sentence(proof)}` : ''}${note ? ` What the pipeline said: ${sentence(note)}` : ''}`;

/** What a person sends back with when a criterion did not work: each with what the browser or the pipeline found, for the agents to read. */
export function notSeenWorkingNote(criteria) {
  const failed = criteria.filter(isTestFailed), unseen = criteria.filter(criterion => !failed.includes(criterion));
  return [
    unseen.length ? `A browser followed your steps and did not see this working:\n${unseen.map(unseenLine).join('\n')}\nMake it work, or correct the steps in the pull request when they are wrong.` : '',
    failed.length ? `The test of this failed in the pipeline:\n${failed.map(failedLine).join('\n')}\nMake it work, and change the test only when the test is wrong.` : '',
  ].filter(Boolean).join('\n\n');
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
