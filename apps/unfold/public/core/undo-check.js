import { escape, safeUrl } from './dom.js';
import { listed, plural } from './format.js';
import { icon } from './icons.js';
import { button } from './ui.js';

/** The files an undo part lists at once, and the words it names of each. */
export const shownFiles = 6;
const shownWords = 5;

const named = (words, mark) => listed([...words.slice(0, shownWords).map(mark), ...(words.length > shownWords ? ['more'] : [])]);

/** What is not the opposite in one file, as the second half of a sentence that starts with the file's name. */
function saying({ kind, keeps, takes, misses, adds }, number, mark) {
  if (kind === 'untouched') return `stays as it is, and pull request #${number} changed it`;
  if (kind === 'extra') return `changes too, and pull request #${number} did not touch it`;
  if (kind === 'signs') return 'gets the right words back, but with other signs (such as + for -) or in another order';
  return listed([
    keeps.length ? `does not lose ${named(keeps, mark)}` : '', misses.length ? `does not get ${named(misses, mark)} back` : '',
    takes.length ? `also loses ${named(takes, mark)}` : '', adds.length ? `also gets ${named(adds, mark)}` : '',
  ].filter(Boolean));
}

function fileName({ path, url }) {
  const name = `<code>${escape(path.split('/').at(-1))}</code>`;
  const href = safeUrl(url);
  return href ? `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer" data-link-out="pr">${name}<span class="sr-only"> (opens in the pull request, in a new tab)</span></a>` : name;
}

/** Where the open pull request is not the opposite of the one it undoes, or null when it is, or undoes nothing. */
export const notOpposite = entry => entry?.data?.undo?.state === 'differs' ? entry.data.undo : null;

/** What a person sends an undo back with when it is not the exact opposite: every place where it differs, for the agents to read. */
export function notOppositeNote({ number, files, hidden }) {
  const lines = files.map(file => `- ${file.path} ${saying(file, number, value => `"${value}"`)}.`);
  if (hidden) lines.push(`- And ${plural(hidden, 'more file')}.`);
  return `This is not the exact opposite of pull request #${number}:\n${lines.join('\n')}\nTake out what that pull request put in, put back what it took away, and change nothing else. Where later work needs a part of it, keep that part and name it in your report.`;
}

const part = (number, body) => `<div class="work-decision-part work-undo-check" data-insight="work.undo-check"><h4 class="overline">${escape(`Does it undo pull request #${number}?`)}</h4>${body}</div>`;
const check = (tone, glyph, sentence) => `<li class="work-check" data-tone="${tone}"><span class="work-check-icon" aria-hidden="true">${icon(glyph)}</span><div class="work-check-main"><p data-private>${sentence}</p></div></li>`;
const row = (file, number) => check('attention', 'alert', `${fileName(file)} ${saying(file, number, value => `<code>${escape(value)}</code>`)}.`);

/**
 * Whether a pull request that has to undo another one is its exact opposite, for the decision box of a Work Item that
 * waits for a review or a merge. Unfold counts it in the two changes, so no agent's word is taken for it. Empty when
 * the task does not ask to undo a pull request, and while the change cannot be read.
 * @param {{ data: object|null, error: object|null }|null|undefined} entry What `GET …/wording` answered.
 * @param {{ id: string, canSendBack?: boolean }} options
 * @returns {string}
 */
export function undoPart(entry, { id, canSendBack = false }) {
  const undo = entry?.data?.undo;
  if (!undo || entry.data.state !== 'read') return '';
  const { number, state, files, hidden } = undo;
  if (state === 'unread') return part(number, '<p class="meta">Unfold could not read both changes completely, so it cannot say. Compare them yourself.</p>');
  if (state === 'opposite') return part(number, `<ul class="work-checklist">${check('success', 'check-circle', 'Yes. It takes out what that pull request put in, puts back what it took away, and changes nothing else.')}</ul>`);
  const rest = files.length - shownFiles + hidden;
  const more = rest > 0 ? `<p class="meta">And ${escape(plural(rest, 'more file'))}.</p>` : '';
  const sendBack = canSendBack ? `<div class="work-decision-actions">${button({ label: 'Send back and name this', icon: 'undo', variant: 'secondary', size: 'sm', action: 'work-send-back-undo', data: { id } })}</div>` : '';
  return part(number, `<p>Not exactly. This is where it is not the opposite:</p><ul class="work-checklist">${files.slice(0, shownFiles).map(file => row(file, number)).join('')}</ul>${more}<p class="meta">That is right when later work needs that part, and the agents’ account should then say so.</p>${sendBack}`);
}
