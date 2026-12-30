import { button, callout, cluster, note, pictures, row, rows, section, stack } from '../../components/index.js';
import { notSeenWorking, proofOf } from '../../core/change-proof.js';
import { escape, safeUrl } from '../../core/dom.js';
import { outLink } from './parts.js';

const results = Object.freeze({
  shown: { glyph: 'check-circle', word: 'Seen working', tone: 'success' },
  not_shown: { glyph: 'alert', word: 'Not seen working', tone: 'attention' },
  not_tried: { glyph: 'circle-dashed', word: 'Not tried' },
});
const claimed = Object.freeze({ glyph: 'circle-half', word: 'Said by the agent, not shown' });
const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const sentence = text => /[.!?…]$/.test(text) ? text : `${text}.`;
const inline = text => escape(text).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>');
const own = html => `<span data-private>${html}</span>`;
const fileUrl = (id, proof, name) => `/api/ploeg/work-items/${encodeURIComponent(id)}/change-proof/${encodeURIComponent(proof.commit)}/${encodeURIComponent(name)}`;

function film(id, proof) {
  if (!proof.film) return '';
  const poster = proof.after ? ` poster="${escape(fileUrl(id, proof, proof.after))}"` : '';
  return `<video class="work-film" id="work-proof-film-${escape(id)}" data-film data-private controls muted playsinline preload="metadata" src="${escape(fileUrl(id, proof, proof.film))}"${poster} aria-label="Film of the change. It has no sound; the list below says what it shows."></video>`;
}

function criterionRow(id, proof, criterion) {
  const { glyph, word, tone } = results[criterion.result] ?? claimed;
  const at = proof.film && Number.isFinite(criterion.seconds) ? button({ label: `At ${clock(criterion.seconds)}`, icon: 'play', size: 'sm', variant: 'ghost', action: 'work-film-at', data: { id: criterion.seconds } }) : '';
  const picture = criterion.picture ? button({ label: 'Picture', size: 'sm', variant: 'ghost', href: fileUrl(id, proof, criterion.picture), external: true }) : '';
  return row({
    icon: glyph, tone, title: criterion.doneWhen, titleHtml: own(inline(criterion.doneWhen)),
    textHtml: `${escape(word)}${criterion.note ? `: ${own(escape(criterion.note))}` : ''}`,
    meta: [criterion.where ? `See it: ${own(inline(criterion.where))}` : '', criterion.proof ? `Proof: ${own(inline(criterion.proof))}` : ''],
    controls: [at, picture].filter(Boolean),
  });
}

function beforeAndAfter(id, proof) {
  return pictures([['before', 'Before'], ['after', 'After']].filter(([key]) => proof[key]).map(([key, caption]) => ({
    src: fileUrl(id, proof, proof[key]), caption, alt: `The screen ${key} the change`, opens: `Open the picture ${key} the change at full size`,
  })));
}

function introduction(proof) {
  if (proof.state === 'missing') {
    const job = safeUrl(proof.jobUrl);
    return `<p>There is no film of this change: ${own(escape(sentence(proof.reason || 'the CI job left nothing')))}${job ? ` ${outLink(job, 'Open the CI job')}` : ''}</p>`;
  }
  if (proof.state === 'described') return '<p>Nothing filmed this change. The agent wrote how you can check each point yourself.</p>';
  const { criteria } = proof;
  const seen = criteria.filter(({ result }) => result === 'shown').length;
  const tally = criteria.length ? `${seen === criteria.length ? 'Every point was' : `${seen} of ${criteria.length} points ${seen === 1 ? 'was' : 'were'}`} seen working in a browser.` : 'A browser went through the change.';
  return `<p>${escape(tally)}${proof.note ? ` ${own(escape(sentence(proof.note)))}` : ''}</p>`;
}

function sendBack(entry, id) {
  const unseen = notSeenWorking(entry).length;
  return unseen ? cluster([button({ label: `Send back and name ${unseen === 1 ? 'it' : 'them'}`, icon: 'undo', size: 'sm', action: 'work-send-back-unseen', data: { id } })]) : '';
}

const framed = (title, body) => `<div data-insight="work.change-proof">${section({ id: 'work-shown', title, level: 3, body: stack(body) })}</div>`;

/**
 * What shows a change to a person who does not read the code: a film with a jump to each acceptance criterion, a
 * picture before and after, and per criterion whether a browser saw it work (Unfold ADR 0094). Empty while it loads,
 * and where the pull request names no proof.
 * @param {{ data: { proof: object|null, current: boolean }|null }|null|undefined} entry What `GET …/change-proof` answered.
 * @param {{ id: string, canSendBack?: boolean }} options `id` is the Work Item's, and `canSendBack` offers to send the
 *   work back with the criteria that were not seen working.
 * @returns {string}
 */
export function shownPart(entry, { id, canSendBack = false }) {
  const proof = proofOf(entry);
  if (!proof) return '';
  if (proof.state === 'making') return framed('See it working', ['<p>The film of this change is being made. You are asked to review when it is ready.</p>']);
  const said = [['Not changed', proof.notChanged], ['Made up for this', proof.madeUp]].filter(([, text]) => text);
  return framed(proof.state === 'described' ? 'How to check it' : 'See it working', [
    introduction(proof),
    entry.data.current ? '' : callout({ tone: 'attention', body: `<p>This is about an earlier commit, <code>${escape(proof.commit.slice(0, 8))}</code>. The pull request changed after it.</p>` }),
    film(id, proof),
    rows(proof.criteria.map(criterion => criterionRow(id, proof, criterion)), { label: 'What was tried', framed: true }),
    canSendBack ? sendBack(entry, id) : '',
    beforeAndAfter(id, proof),
    ...said.map(([label, text]) => note({ html: `${label}: ${own(inline(text))}` })),
  ]);
}
