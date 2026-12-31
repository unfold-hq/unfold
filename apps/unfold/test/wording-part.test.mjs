import assert from 'node:assert/strict';
import test from 'node:test';
import { amountWords, shownWords, unlikeTheTask, unlikeTheTaskNote, wordDifference } from '../public/core/wording.js';
import { configureFormat } from '../public/core/format.js';
import { wordingPart } from '../public/screens/work/words.js';

configureFormat({ locale: 'nl' });
const change = extra => ({ kind: 'text', name: '', of: '', before: null, after: 'Baked fresh today', path: 'src/texts.js', places: 1, task: null, url: 'https://git.example/shop/7/diffs#a', ...extra });
const entry = (changes, extra = {}) => ({ data: { state: 'read', provider: 'gitlab', oauth: true, url: '', changes, hidden: 0, files: 1, unread: 0, otherLines: 0, complete: true, demo: false, ...extra }, error: null });
const part = (changes, extra, options = {}) => wordingPart(entry(changes, extra), { id: '42', ...options });

test('only the words that differ are marked when two texts share most of theirs', () => {
  assert.deepEqual(wordDifference('Open Tuesday to Friday, 8:00', 'Open Tuesday to Saturday, 8:00'), { start: 'Open Tuesday to', gone: 'Friday,', added: 'Saturday,', end: '8:00' });
  assert.deepEqual(wordDifference('Your cart', 'Your cart is empty'), { start: 'Your cart', gone: '', added: 'is empty', end: '' });
  assert.equal(wordDifference('Pay now', 'Continue to the bank'), null);
  assert.match(part([change({ before: 'Open Tuesday to Friday, 8:00', after: 'Open Tuesday to Saturday, 8:00' })]), /Open Tuesday to <del>.*Friday,<\/del> <ins>.*Saturday,<\/ins> 8:00/);
});

test('an amount reads as money or a percentage, with the thing it belongs to', () => {
  assert.deepEqual([amountWords('1595', 'priceCents'), amountWords('9', 'vatPercent'), amountWords('3.40', 'price'), amountWords('15', 'VAST15')], ['15,95', '9%', '3,4', '15']);
  const html = part([change({ kind: 'amount', name: 'priceCents', of: 'Rye loaf', before: '340', after: '355' }), change({ kind: 'day', name: 'from', after: '2027-02-01' })]);
  assert.match(html, /Rye loaf, price<\/span> <del>.*3,40<\/del>.*<ins>.*3,55<\/ins>/);
  assert.match(html, /from<\/span> <ins>.*1 Feb 2027<\/ins>/);
  assert.match(part([change({ kind: 'amount', name: 'VAST15', of: 'discountCodes', after: '15' })]), /discount codes, VAST15<\/span>/, 'a code a customer types stays as it is written');
});

test('what differs from the task says what the task has, and can go back to the agents', () => {
  const unlike = [
    change({ after: 'Fresh for you all.', task: { state: 'other', says: 'Fresh for <you>.' } }),
    change({ kind: 'amount', name: 'cents', of: 'apple-pie', after: '1559', task: { state: 'other', says: '€ 15,95' } }),
  ];
  const all = [...unlike, change({ task: { state: 'same' } })];
  const html = part(all, {}, { canSendBack: true });
  assert.match(html, /The task says “Fresh for &lt;you&gt;\.”</);
  assert.match(html, /Not in the task, which names € 15,95\./);
  assert.equal(html.match(/In the task</g).length, 1);
  assert.match(html, /data-action="work-send-back-unlike"[^]*Send back and name them/);
  assert.doesNotMatch(part(all), /work-send-back-unlike/, 'a reader cannot send work back');
  assert.doesNotMatch(part([change()], {}, { canSendBack: true }), /work-send-back-unlike/);
  assert.deepEqual(unlikeTheTask(entry(all)), unlike);
  assert.deepEqual(unlikeTheTask(null), []);
  assert.equal(unlikeTheTaskNote(unlike), [
    'This is not what the task says:',
    '- The task says “Fresh for <you>.”, and the change has “Fresh for you all.” (src/texts.js).',
    '- The change has 15,59 (apple pie, in src/texts.js), and the task names € 15,95.',
    'Make it what the task says, or explain why it has to be different.',
  ].join('\n'));
  const long = unlikeTheTaskNote(Array.from({ length: 13 }, () => change({ after: 'x '.repeat(400), task: { state: 'other', says: 'y '.repeat(400) } })));
  assert.match(long, /- And 3 more differences, listed on the page of this Work Item\./);
  assert.ok(long.length < 4096, 'the note fits what Ploeg takes');
});

test('the first changes show, the rest is behind a fold, and what is not listed is said', () => {
  const html = part(Array.from({ length: shownWords + 2 }, (_, at) => change({ after: `Loaf ${at} of today` })), { hidden: 3, otherLines: 1, unread: 2, complete: false });
  assert.match(html, /2 more changes of words and amounts/);
  assert.match(html, /as your GitLab account sees it\. 1 other line changed without a word or an amount in it, such as how something is calculated\. 3 more changes of words are not listed\. 2 files are too large to read here\. It has more files than Unfold reads\./);
  assert.match(part([], { otherLines: 4 }), /No text, amount or date changes for the people who use this\.[^]*4 lines changed without/);
  assert.match(part([change({ before: 'Old words here', after: null, places: 3 })]), /<del>.*Old words here<\/del>[^]*Taken away[^]*and 2 other places/);
  assert.match(part([change()], { demo: true }), /An example, not a real change\./);
});

test('without an account the part says what linking it gives, and other silences say why', () => {
  const at = (state, oauth = true) => part([], { state, oauth });
  assert.match(at('unlinked'), /Link your GitLab account to read here which texts, prices and dates this changes[^]*data-action="work-own-account"[^]*data-oauth="1"[^]*Link GitLab/);
  assert.doesNotMatch(at('unlinked', false), /data-oauth|data-approval/);
  assert.match(part([], { state: 'unlinked', oauth: false, approval: true }), /data-approval="1"/);
  assert.match(at('relink'), /no longer lets Unfold read this[^]*Link GitLab again/);
  assert.match(at('unseen'), /may not see this pull request/);
  assert.match(at('unread'), /did not answer/);
  assert.deepEqual([at('none'), wordingPart(null, { id: '42' }), wordingPart({ data: null, error: { message: 'No' } }, { id: '42' })], ['', '', '']);
});

test('a text from the repository is escaped', () => {
  const html = part([change({ after: 'Say <img src=x> to all', path: 'src/<b>.js', url: 'javascript:alert(1)' })]);
  assert.match(html, /Say &lt;img src=x&gt; to all/);
  assert.doesNotMatch(html, /<img|<b>\.js|javascript:/);
});
