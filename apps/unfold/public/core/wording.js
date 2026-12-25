import { escape, safeUrl } from './dom.js';
import { icon } from './icons.js';
import { amountText, decimal, namedDate, plural } from './format.js';
import { badge, button, disclosure } from './ui.js';
import { nameOf } from './own-account.js';

/** The most changes shown at once; the rest is behind a fold. */
export const shownWords = 6;
const sharedPart = 0.4;
const wordsIn = value => value.split(/\s+/).filter(Boolean);

/**
 * What two texts share at their start and their end, and what differs in between.
 * @param {string} before
 * @param {string} after
 * @returns {{ start: string, gone: string, added: string, end: string } | null} null when they share too little to read as one sentence.
 */
export function wordDifference(before, after) {
  const [old, now] = [wordsIn(before), wordsIn(after)];
  const most = Math.min(old.length, now.length);
  let start = 0;
  while (start < most && old[start] === now[start]) start += 1;
  let end = 0;
  while (end < most - start && old.at(-1 - end) === now.at(-1 - end)) end += 1;
  if ((start + end) / Math.max(old.length, now.length) < sharedPart) return null;
  const part = (list, from, to) => list.slice(from, to).join(' ');
  return { start: part(now, 0, start), gone: part(old, start, old.length - end), added: part(now, start, now.length - end), end: part(now, now.length - end, now.length) };
}

const cents = name => /(?<!per)cents?$/i.test(name);
const share = name => /(percent|pct)$/i.test(name);
const code = name => /\s/.test(name) || /^(?=.*\d)[A-Z\d]+(?:[-_][A-Z\d]+)*$/.test(name);
const spoken = name => code(name) ? name.trim() : name.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase().trim();

/** What a number in code means to a reader: cents as money with two decimals, a percentage with its sign. */
export function amountWords(value, name) {
  const number = Number(value);
  if (cents(name) && Number.isInteger(number)) return amountText(number / 100);
  return share(name) ? `${decimal(number)}%` : decimal(number, 4);
}

const day = value => namedDate(`${value}T12:00:00`);
const unit = name => spoken(name).replace(/\s*\b(cents?|percent|pct)$/, '');
const subject = ({ of, name }) => [spoken(of), unit(name)].filter(Boolean).join(', ');
const valueOf = (change, value) => change.kind === 'amount' ? amountWords(value, change.name) : change.kind === 'day' ? day(value) : value;

const gone = text => text ? `<del><span class="sr-only">Old: </span>${escape(text)}</del>` : '';
const added = text => text ? `<ins><span class="sr-only">New: </span>${escape(text)}</ins>` : '';

function sentence(change) {
  const [before, after] = [change.before, change.after].map(value => value === null ? '' : valueOf(change, value));
  const between = change.kind === 'text' && before && after ? wordDifference(before, after) : null;
  if (between) return [escape(between.start), gone(between.gone), added(between.added), escape(between.end)].filter(Boolean).join(' ');
  const about = change.kind === 'text' ? '' : subject(change);
  return [about ? `<span class="work-word-about">${escape(about)}</span>` : '', gone(before), before && after ? `<span class="work-word-to" aria-hidden="true">${icon('arrow')}</span>` : '', added(after)].filter(Boolean).join(' ');
}

const kindOf = ({ before, after }) => before === null ? 'new' : after === null ? 'gone' : 'changed';
const differs = ({ task }) => task?.state === 'other';

function fileLink({ path, url, places }) {
  const name = `<code>${escape(path.split('/').at(-1))}</code>`;
  const href = safeUrl(url);
  const file = href ? `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer" data-link-out="pr">${name}<span class="sr-only"> (opens in the pull request, in a new tab)</span></a>` : name;
  return places > 1 ? `${file} and ${plural(places - 1, 'other place')}` : file;
}

function row(change) {
  const { kind, task } = change;
  const asked = task?.state === 'same' ? badge({ tone: 'success', glyph: 'check', label: 'In the task', size: 'sm' }) : '';
  const says = kind === 'text' ? `The task says “${task?.says}”${/[.!?]$/.test(task?.says ?? '') ? '' : '.'}` : `Not in the task, which names ${task?.says}.`;
  const other = differs(change) ? `<p class="work-word-other">${icon('alert')}<span>${escape(says)}</span></p>` : '';
  return `<li class="work-word" data-kind="${kindOf(change)}"><p class="work-word-text" data-private>${sentence(change)}</p><p class="meta work-word-where">${asked}${kindOf(change) === 'gone' ? '<span>Taken away</span>' : ''}<span>${fileLink(change)}</span></p>${other}</li>`;
}

/** The changes that differ from what the task says, or an empty list. */
export const unlikeTheTask = entry => (entry?.data?.changes ?? []).filter(differs);

const namedInNote = 10;
const short = text => text.length > 160 ? `${text.slice(0, 159).trimEnd()}…` : text;

/** What a person sends back with when words or amounts differ from the task: each with what the task says, for the agents to read. */
export function unlikeTheTaskNote(changes) {
  const lines = changes.slice(0, namedInNote).map(change => {
    const [has, says] = [valueOf(change, change.after), change.task.says].map(short);
    if (change.kind === 'text') return `- The task says “${says}”, and the change has “${has}” (${change.path}).`;
    return `- The change has ${has} (${[subject(change), change.path].filter(Boolean).join(', in ')}), and the task names ${says}.`;
  });
  if (changes.length > namedInNote) lines.push(`- And ${plural(changes.length - namedInNote, 'more difference')}, listed on the page of this Work Item.`);
  return `This is not what the task says:\n${lines.join('\n')}\nMake it what the task says, or explain why it has to be different.`;
}

function footnote({ provider, unread, hidden, otherLines, complete, changes, demo }) {
  const said = [
    demo ? 'An example, not a real change.' : `Read from the change itself, as your ${nameOf(provider)} account sees it.`,
    otherLines ? `${plural(otherLines, changes.length ? 'other line' : 'line')} changed without a word or an amount in ${otherLines === 1 ? 'it' : 'them'}, such as how something is calculated.` : '',
    hidden ? `${plural(hidden, 'more change')} of words ${hidden === 1 ? 'is' : 'are'} not listed.` : '',
    unread ? `${plural(unread, 'file')} ${unread === 1 ? 'is' : 'are'} too large to read here.` : '',
    complete ? '' : 'It has more files than Unfold reads.',
  ];
  return `<p class="meta">${escape(said.filter(Boolean).join(' '))}</p>`;
}

const part = body => `<div class="work-decision-part work-words" data-insight="work.wording"><h4 class="overline">Words and amounts that change</h4>${body}</div>`;
const linkAccount = ({ provider, oauth }, label) => `<div class="work-decision-actions">${button({ id: 'work-own-account', label, icon: 'link', size: 'sm', action: 'work-own-account', data: { provider, ...(oauth ? { oauth: '1' } : {}) } })}</div>`;

/**
 * The words, amounts and days a pull request changes, for the decision box of a Work Item that waits for a review or a
 * merge (Unfold ADR 0084). Empty while it loads and where nobody can link an account at the forge.
 * @param {{ data: object|null, error: object|null }|null|undefined} entry What `GET …/wording` answered.
 * @param {{ id: string, canSendBack?: boolean }} options `id` is the Work Item's, for the fold's element id, and
 *   `canSendBack` offers to send the work back with what differs from the task.
 * @returns {string}
 */
export function wordingPart(entry, { id, canSendBack = false }) {
  const answer = entry?.data;
  if (!answer || answer.state === 'none') return '';
  const name = nameOf(answer.provider);
  if (answer.state === 'unlinked') return part(`<p>Link your ${escape(name)} account to read here which texts, prices and dates this changes${answer.undo ? `, and whether it is the exact opposite of pull request #${escape(answer.undo.number)}` : ''}, without opening the code.</p>${linkAccount(answer, `Link ${name}`)}`);
  if (answer.state === 'relink') return part(`<p>${escape(name)} no longer lets Unfold read this with your account.</p>${linkAccount(answer, `Link ${name} again`)}`);
  if (answer.state === 'unseen') return part(`<p class="meta">Your ${escape(name)} account may not see this pull request, so Unfold cannot say which words change.</p>`);
  if (answer.state === 'unread') return part(`<p class="meta">${escape(name)} did not answer, so Unfold cannot say yet which words change.</p>`);
  const { changes } = answer;
  const list = shown => `<ul class="work-word-list">${shown.map(row).join('')}</ul>`;
  const rest = changes.slice(shownWords);
  const more = rest.length ? disclosure({ summary: `${plural(rest.length, 'more change')} of words and amounts`, id: `work-words-more-${id}`, body: list(rest) }) : '';
  const nothing = changes.length ? '' : '<p>No text, amount or date changes for the people who use this.</p>';
  const unlike = unlikeTheTask(entry).length;
  const sendBack = canSendBack && unlike ? `<div class="work-decision-actions">${button({ label: `Send back and name ${unlike === 1 ? 'it' : 'them'}`, icon: 'undo', variant: 'secondary', size: 'sm', action: 'work-send-back-unlike', data: { id } })}</div>` : '';
  return part(`${changes.length ? list(changes.slice(0, shownWords)) : nothing}${more}${sendBack}${footnote(answer)}`);
}
