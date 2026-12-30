import { button, callout, cluster, film, note, pictures, row, rows, section, stack } from '../../components/index.js';
import { notSeenWorking, proofOf, verdictOf } from '../../core/change-proof.js';
import { escape, safeUrl } from '../../core/dom.js';
import { outLink } from './parts.js';

const verdicts = Object.freeze({
  shown: { glyph: 'check-circle', word: 'Seen working', tone: 'success' },
  not_shown: { glyph: 'alert', word: 'Not seen working', tone: 'attention' },
  not_tried: { glyph: 'circle-dashed', word: 'Not tried' },
  test_passed: { glyph: 'check-circle', word: 'Its test passed', tone: 'success' },
  test_failed: { glyph: 'alert', word: 'Its test failed', tone: 'attention' },
  test_not_run: { glyph: 'circle-dashed', word: 'Its test did not run' },
});
const claimed = Object.freeze({ glyph: 'circle-half', word: 'Said by the agent, not shown' });
const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const sentence = text => /[.!?…]$/.test(text) ? text : `${text}.`;
const inline = text => escape(text).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>');
const own = html => `<span data-private>${html}</span>`;
const fileUrl = (id, proof, name) => `/api/ploeg/work-items/${encodeURIComponent(id)}/change-proof/${encodeURIComponent(proof.commit)}/${encodeURIComponent(name)}`;

const filmOf = (id, proof) => proof.film ? film({
  id: `work-proof-film-${id}`, src: fileUrl(id, proof, proof.film), poster: proof.after ? fileUrl(id, proof, proof.after) : '',
  label: 'Film of the change. It has no sound; the list below says what it shows.',
}) : '';

function criterionRow(id, proof, criterion) {
  const { glyph, word, tone } = verdicts[verdictOf(criterion)] ?? claimed;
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

const browserWent = ({ film: filmed, criteria }) => Boolean(filmed) || criteria.some(({ result }) => result === 'shown' || result === 'not_shown') || !criteria.some(({ test }) => test);

function tally(proof) {
  const { criteria } = proof, all = criteria.length;
  if (!all) return 'A browser went through the change.';
  const counted = verdict => criteria.filter(criterion => verdictOf(criterion) === verdict).length;
  const seen = counted('shown'), tested = counted('test_passed'), proven = seen + tested;
  if (!browserWent(proof)) return tested === all ? 'No browser went through this change. Every point has a test that passed.' : `No browser went through this change. ${tested} of ${all} points ${tested === 1 ? 'has' : 'have'} a test that passed.`;
  if (!tested) return seen === all ? 'Every point was seen working in a browser.' : `${seen} of ${all} points ${seen === 1 ? 'was' : 'were'} seen working in a browser.`;
  return proven === all ? `Every point was proven: ${seen} seen working in a browser, ${tested} by a test that passed.` : `${proven} of ${all} points ${proven === 1 ? 'was' : 'were'} proven: ${seen} seen working in a browser, ${tested} by a test that passed.`;
}

function introduction(proof) {
  if (proof.state === 'missing') {
    const job = safeUrl(proof.jobUrl);
    return `<p>There is no film of this change: ${own(escape(sentence(proof.reason || 'the CI job left nothing')))}${job ? ` ${outLink(job, 'Open the CI job')}` : ''}</p>`;
  }
  if (proof.state === 'described') return '<p>Nothing filmed this change. The agent wrote how you can check each point yourself.</p>';
  return `<p>${escape(tally(proof))}${proof.note ? ` ${own(escape(sentence(proof.note)))}` : ''}</p>`;
}

function sendBack(entry, id) {
  const unseen = notSeenWorking(entry).length;
  return unseen ? cluster([button({ label: `Send back and name ${unseen === 1 ? 'it' : 'them'}`, icon: 'undo', size: 'sm', action: 'work-send-back-unseen', data: { id } })]) : '';
}

function titleOf(proof) {
  if (proof.state === 'described') return 'How to check it';
  return browserWent(proof) ? 'See it working' : 'What the tests say';
}

const framed = (title, body) => `<div data-insight="work.change-proof">${section({ id: 'work-shown', title, level: 3, body: stack(body) })}</div>`;

/**
 * What shows a change to a person who does not read the code: a film with a jump to each acceptance criterion, a
 * picture before and after, and per criterion whether a browser saw it work or its test passed (Unfold ADR 0094). Empty
 * while it loads, and where the pull request names no proof.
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
  return framed(titleOf(proof), [
    introduction(proof),
    entry.data.current ? '' : callout({ tone: 'attention', body: `<p>This is about an earlier commit, <code>${escape(proof.commit.slice(0, 8))}</code>. The pull request changed after it.</p>` }),
    filmOf(id, proof),
    rows(proof.criteria.map(criterion => criterionRow(id, proof, criterion)), { label: 'What was tried', framed: true }),
    canSendBack ? sendBack(entry, id) : '',
    beforeAndAfter(id, proof),
    ...said.map(([label, text]) => note({ html: `${label}: ${own(inline(text))}` })),
  ]);
}
