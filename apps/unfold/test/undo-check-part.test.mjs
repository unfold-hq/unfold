import assert from 'node:assert/strict';
import test from 'node:test';
import { undoneNumber, undoStart } from '../public/core/undo.js';
import { notOpposite, notOppositeNote, shownFiles, undoPart } from '../public/core/undo-check.js';

const file = (path, kind, lists = {}) => ({ path, kind, keeps: [], takes: [], misses: [], adds: [], url: null, ...lists });
const entry = undo => ({ data: { state: 'read', undo: undo && { number: 12, url: '', files: [], hidden: 0, ...undo } }, error: null });
const part = (undo, options = {}) => undoPart(entry(undo), { id: '42', ...options });
const wrong = { state: 'differs', files: [
  file('src/discounts.js', 'words', { keeps: ['VAST15', '15'], takes: ['LENTE20'], url: 'https://git.example/shop/7/diffs#a' }),
  file('src/<total>.js', 'signs'), file('test/discounts.test.mjs', 'untouched'), file('CHANGELOG.md', 'extra'),
] };
const words = html => html.replace(/<span class="sr-only">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '');

test('the pull request a task undoes is read from the words the Undo button writes', () => {
  const detail = forge => ({ item: { title: 'Discount code', state: 'done', team: 'web', target: { forge, owner: 'acme', repo: 'shop', baseBranch: 'main' }, pullRequest: { number: 12, url: 'https://git.example/shop/12', mergedAt: '2026-12-25T09:00:00Z' } } });
  for (const forge of ['gitlab', 'github']) assert.equal(undoneNumber(undoStart(detail(forge)).brief), 12, forge);
  for (const text of [null, '', 'See #12', 'Undo pull request #12', 'This reverts merge request other/shop!12', 'Reverts #0']) assert.equal(undoneNumber(text), null, String(text));
});

test('an exact undo says so, and nothing is said about other work', () => {
  assert.match(words(part({ state: 'opposite' })), /^Does it undo pull request #12\?Yes\. It takes out what that pull request put in/);
  assert.equal(part(null), '');
  assert.equal(undoPart(null, { id: '42' }), '');
  assert.equal(notOpposite(entry({ state: 'opposite' })), null);
  assert.match(words(part({ state: 'unread' })), /could not read both changes completely/);
});

test('every place where an undo is not the opposite is named in words a person can check', () => {
  const html = part(wrong);
  const said = words(html);
  assert.match(said, /discounts\.js does not lose VAST15 and 15 and also loses LENTE20\./);
  assert.match(said, /&lt;total&gt;\.js gets the right words back, but with other signs \(such as \+ for -\)/);
  assert.match(said, /discounts\.test\.mjs stays as it is, and pull request #12 changed it\./);
  assert.match(said, /CHANGELOG\.md changes too, and pull request #12 did not touch it\./);
  assert.match(html, /<a href="https:\/\/git\.example\/shop\/7\/diffs#a"/);
  assert.doesNotMatch(html, /work-send-back-undo/, 'a reader cannot send work back');
  assert.match(part(wrong, { canSendBack: true }), /data-action="work-send-back-undo"/);
  assert.match(words(part({ state: 'differs', files: [file('a.js', 'words', { misses: ['1495'], adds: ['a', 'b', 'c', 'd', 'e', 'f'] })] })), /a\.js does not get 1495 back and also gets a, b, c, d, e and more\./);
  const many = Array.from({ length: shownFiles + 2 }, (_, at) => file(`src/${at}.js`, 'extra'));
  assert.match(words(part({ state: 'differs', files: many, hidden: 3 })), /And 5 more files\./);
});

test('sending an undo back names every difference as plain text', () => {
  assert.equal(notOppositeNote(notOpposite(entry({ ...wrong, hidden: 1 }))), [
    'This is not the exact opposite of pull request #12:',
    '- src/discounts.js does not lose "VAST15" and "15" and also loses "LENTE20".',
    '- src/<total>.js gets the right words back, but with other signs (such as + for -) or in another order.',
    '- test/discounts.test.mjs stays as it is, and pull request #12 changed it.',
    '- CHANGELOG.md changes too, and pull request #12 did not touch it.',
    '- And 1 more file.',
    'Take out what that pull request put in, put back what it took away, and change nothing else. Where later work needs a part of it, keep that part and name it in your report.',
  ].join('\n'));
});
