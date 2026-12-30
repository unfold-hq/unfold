import { badge, button, cluster, disclosure, note, row, rows, section, stack } from '../../components/index.js';
import { escape, safeUrl } from '../../core/dom.js';
import { plural } from '../../core/format.js';
import { icon } from '../../core/icons.js';
import { linkData, nameOf } from '../../core/own-account.js';
import { differs, kindOf, shownWords, subject, unlikeTheTask, valueOf, wordDifference } from '../../core/wording.js';
import { outLink } from './parts.js';

const gone = text => text ? `<del><span class="sr-only">Old: </span>${escape(text)}</del>` : '';
const added = text => text ? `<ins><span class="sr-only">New: </span>${escape(text)}</ins>` : '';

function difference(change) {
  const [before, after] = [change.before, change.after].map(value => value === null ? '' : valueOf(change, value));
  const between = change.kind === 'text' && before && after ? wordDifference(before, after) : null;
  if (between) return [escape(between.start), gone(between.gone), added(between.added), escape(between.end)].filter(Boolean).join(' ');
  const about = change.kind === 'text' ? '' : subject(change);
  return [about ? `<span class="work-word-about">${escape(about)}</span>` : '', gone(before), before && after ? `<span class="work-word-to" aria-hidden="true">${icon('arrow')}</span>` : '', added(after)].filter(Boolean).join(' ');
}

function place({ path, url, places }) {
  const name = `<code>${escape(path.split('/').at(-1))}</code>`;
  const href = safeUrl(url);
  const file = href ? outLink(href, name) : name;
  return places > 1 ? `${file} and ${plural(places - 1, 'other place')}` : file;
}

function unlike({ kind, task }) {
  if (kind !== 'text') return `Not in the task, which names ${task?.says}.`;
  return `The task says “${task?.says}”${/[.!?]$/.test(task?.says ?? '') ? '' : '.'}`;
}

function wordRow(change) {
  const other = differs(change);
  return row({
    titleHtml: `<span class="work-word" data-kind="${kindOf(change)}" data-private>${difference(change)}</span>`, icon: other ? 'alert' : undefined, tone: other ? 'attention' : undefined,
    text: other ? unlike(change) : '', badge: change.task?.state === 'same' ? badge({ tone: 'success', glyph: 'check', label: 'In the task', size: 'sm' }) : '',
    meta: [kindOf(change) === 'gone' ? 'Taken away' : '', place(change)],
  });
}

function footnote({ provider, unread, hidden, otherLines, complete, changes, demo }) {
  return [
    demo ? 'An example, not a real change.' : `Read from the change itself, as your ${nameOf(provider)} account sees it.`,
    otherLines ? `${plural(otherLines, changes.length ? 'other line' : 'line')} changed without a word or an amount in ${otherLines === 1 ? 'it' : 'them'}, such as how something is calculated.` : '',
    hidden ? `${plural(hidden, 'more change')} of words ${hidden === 1 ? 'is' : 'are'} not listed.` : '',
    unread ? `${plural(unread, 'file')} ${unread === 1 ? 'is' : 'are'} too large to read here.` : '',
    complete ? '' : 'It has more files than Unfold reads.',
  ].filter(Boolean).join(' ');
}

const framed = body => `<div data-insight="work.wording">${section({ id: 'work-words', title: 'Words and amounts that change', level: 3, body: stack(body) })}</div>`;
const linkAccount = (answer, label) => cluster([button({ id: 'work-own-account', label, icon: 'link', size: 'sm', action: 'work-own-account', data: linkData(answer) })]);

function withoutChanges(answer) {
  const name = nameOf(answer.provider);
  if (answer.state === 'unlinked') return [`<p>${escape(`Link your ${name} account to read here which texts, prices and dates this changes, without opening the code.`)}</p>`, linkAccount(answer, `Link ${name}`)];
  if (answer.state === 'relink') return [`<p>${escape(`${name} no longer lets Unfold read this with your account.`)}</p>`, linkAccount(answer, `Link ${name} again`)];
  if (answer.state === 'unseen') return [note({ text: `Your ${name} account may not see this pull request, so Unfold cannot say which words change.` })];
  if (answer.state === 'unread') return [note({ text: `${name} did not answer, so Unfold cannot say yet which words change.` })];
  return null;
}

/**
 * The words, amounts and days a pull request changes, for a Work Item that waits for a review or a merge (Unfold ADR
 * 0084). Empty while it loads and where nobody can link an account at the forge.
 * @param {{ data: object|null, error: object|null }|null|undefined} entry What `GET …/wording` answered.
 * @param {{ id: string, canSendBack?: boolean }} options `id` is the Work Item's, for the fold's element id, and
 *   `canSendBack` offers to send the work back with what differs from the task.
 * @returns {string}
 */
export function wordingPart(entry, { id, canSendBack = false }) {
  const answer = entry?.data;
  if (!answer || answer.state === 'none') return '';
  const unread = withoutChanges(answer);
  if (unread) return framed(unread);
  const drawn = answer.changes.map(wordRow);
  const rest = drawn.slice(shownWords);
  const other = canSendBack ? unlikeTheTask(entry).length : 0;
  return framed([
    drawn.length ? rows(drawn.slice(0, shownWords), { label: 'What changes', framed: true }) : '<p>No text, amount or date changes for the people who use this.</p>',
    rest.length ? disclosure({ summary: `${plural(rest.length, 'more change')} of words and amounts`, id: `work-words-more-${id}`, body: rows(rest) }) : '',
    other ? cluster([button({ label: `Send back and name ${other === 1 ? 'it' : 'them'}`, icon: 'undo', size: 'sm', action: 'work-send-back-unlike', data: { id } })]) : '',
    note({ text: footnote(answer) }),
  ]);
}
