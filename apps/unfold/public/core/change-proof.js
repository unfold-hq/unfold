import { escape, safeUrl } from './dom.js';
import { icon } from './icons.js';
import { button } from './ui.js';

const results = Object.freeze({
  shown: { glyph: 'check-circle', word: 'Seen working' },
  not_shown: { glyph: 'alert', word: 'Not seen working' },
  not_tried: { glyph: 'circle-dashed', word: 'Not tried' },
});
const claimed = Object.freeze({ glyph: 'circle-half', word: 'Said by the agent, not shown' });
const proofOf = entry => entry?.data?.proof ?? null;
const plain = text => String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const sentence = text => /[.!?…]$/.test(text) ? text : `${text}.`;
const inline = text => escape(text).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>');
const fileUrl = (id, proof, name) => `/api/ploeg/work-items/${encodeURIComponent(id)}/change-proof/${encodeURIComponent(proof.commit)}/${encodeURIComponent(name)}`;

function pictureLink(id, proof, name, label) {
  return `<a href="${escape(fileUrl(id, proof, name))}" target="_blank" rel="noopener">${escape(label)}<span class="sr-only"> (opens in a new tab)</span></a>`;
}

function filmMarkup(id, proof) {
  if (!proof.film) return '';
  const poster = proof.after ? ` poster="${escape(fileUrl(id, proof, proof.after))}"` : '';
  return `<video class="proof-film" id="work-proof-film-${escape(id)}" data-film data-private controls muted playsinline preload="metadata" src="${escape(fileUrl(id, proof, proof.film))}"${poster} aria-label="Film of the change. It has no sound; the list below says what it shows."></video>`;
}

function criterionMarkup(id, proof, criterion) {
  const { glyph, word } = results[criterion.result] ?? claimed;
  const jump = proof.film && Number.isFinite(criterion.seconds) ? button({ label: `At ${clock(criterion.seconds)}`, icon: 'play', size: 'xs', variant: 'ghost', action: 'work-film-at', data: { id: criterion.seconds } }) : '';
  const about = [
    `<span class="proof-word">${escape(word)}${criterion.note ? `: <span data-private>${escape(criterion.note)}</span>` : ''}</span>`,
    jump,
    criterion.picture ? pictureLink(id, proof, criterion.picture, 'Picture') : '',
  ].filter(Boolean).join(' ');
  const where = criterion.where ? `<p class="meta proof-where" data-private>See it: ${inline(criterion.where)}</p>` : '';
  const test = criterion.proof ? `<p class="meta proof-where" data-private>Proof: ${inline(criterion.proof)}</p>` : '';
  return `<li class="proof-row" data-result="${escape(criterion.result ?? 'claimed')}">${icon(glyph)}<div><p class="proof-what" data-private>${inline(criterion.doneWhen)}</p><p class="meta proof-found">${about}</p>${where}${test}</div></li>`;
}

function picturesMarkup(id, proof) {
  const shown = [['before', 'Before'], ['after', 'After']].filter(([key]) => proof[key]);
  if (!shown.length) return '';
  const figure = ([key, label]) => { const url = escape(fileUrl(id, proof, proof[key])); return `<figure data-private><a href="${url}" target="_blank" rel="noopener" aria-label="Open the picture ${label.toLowerCase()} the change at full size (opens in a new tab)"><img src="${url}" loading="lazy" alt="The screen ${label.toLowerCase()} the change"></a><figcaption>${label}</figcaption></figure>`; };
  return `<div class="proof-pictures">${shown.map(figure).join('')}</div>`;
}

function jobLink(proof) {
  const href = safeUrl(proof.jobUrl);
  return href ? ` <a href="${escape(href)}" target="_blank" rel="noopener noreferrer" data-link-out="pr">Open the CI job${icon('external')}<span class="sr-only"> (opens in a new tab)</span></a>` : '';
}

function introduction(proof, criteria) {
  if (proof.state === 'missing') return `<p>There is no film of this change: <span data-private>${escape(sentence(proof.reason || 'the CI job left nothing'))}</span>${jobLink(proof)}</p>`;
  if (proof.state === 'described') return '<p>Nothing filmed this change. The agent wrote how you can check each point yourself.</p>';
  const seen = criteria.filter(({ result }) => result === 'shown').length;
  const tally = criteria.length ? `${seen === criteria.length ? 'Every point was' : `${seen} of ${criteria.length} points ${seen === 1 ? 'was' : 'were'}`} seen working in a browser.` : 'A browser went through the change.';
  return `<p>${escape(tally)}${proof.note ? ` <span data-private>${escape(sentence(proof.note))}</span>` : ''}</p>`;
}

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

/**
 * What shows a change to a person who does not read the code: a film with a jump to each acceptance criterion, a
 * picture before and after, and per criterion whether a browser saw it work (Unfold ADR 0094). Empty while it loads,
 * and where the pull request names no proof.
 * @param {{ data: { proof: object|null, current: boolean }|null }|null|undefined} entry What `GET …/change-proof` answered.
 * @param {{ id: string, canSendBack?: boolean }} options `id` is the Work Item's, and `canSendBack` offers to send the
 *   work back with the criteria that were not seen working.
 * @returns {string}
 */
export function changeProofPart(entry, { id, canSendBack = false }) {
  const proof = proofOf(entry);
  if (!proof) return '';
  const part = (title, body) => `<div class="work-decision-part work-proof-part" data-insight="work.change-proof"><h4 class="overline">${title}</h4>${body}</div>`;
  if (proof.state === 'making') return part('See it working', '<p>The film of this change is being made. You are asked to review when it is ready.</p>');
  const { criteria } = proof;
  const older = entry.data.current ? '' : `<p class="proof-older">${icon('alert')}<span>This is about an earlier commit, <code>${escape(proof.commit.slice(0, 8))}</code>. The pull request changed after it.</span></p>`;
  const list = criteria.length ? `<ol class="proof-list">${criteria.map(criterion => criterionMarkup(id, proof, criterion)).join('')}</ol>` : '';
  const said = [['Not changed', proof.notChanged], ['Made up for this', proof.madeUp]].filter(([, text]) => text).map(([label, text]) => `<p class="meta">${label}: <span data-private>${inline(text)}</span></p>`).join('');
  const unseen = canSendBack ? notSeenWorking(entry).length : 0;
  const sendBack = unseen ? `<div class="work-decision-actions">${button({ label: `Send back and name ${unseen === 1 ? 'it' : 'them'}`, icon: 'undo', size: 'sm', action: 'work-send-back-unseen', data: { id } })}</div>` : '';
  return part(proof.state === 'described' ? 'How to check it' : 'See it working', `${introduction(proof, criteria)}${older}${filmMarkup(id, proof)}${list}${sendBack}${picturesMarkup(id, proof)}${said}`);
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
