import assert from 'node:assert/strict';
import { test } from 'node:test';
import { opening, wholeTexts } from '../public/core/agent-text.js';

const at = seq => new Date(Date.UTC(2026, 11, 25, 4, 30, seq)).toISOString();
const texts = (...parts) => parts.map((part, index) => typeof part === 'string' ? { seq: index + 1, at: at(index + 1), kind: 'message', text: part } : { seq: index + 1, at: at(index + 1), ...part });
const read = (...parts) => wholeTexts(texts(...parts)).map(entry => entry.text ?? entry.kind);

test('the pieces of one text read as one, wherever a slow model paused', () => {
  assert.deepEqual(read('It charges €4.95 for orders below €2', '5 and free delivery above it.'), ['It charges €4.95 for orders below €25 and free delivery above it.']);
  assert.deepEqual(read('Let me run the', ' tests:'), ['Let me run the tests:']);
  assert.deepEqual(read('All tests pass.', '\n\nLet me create the branch'), ['All tests pass.\n\nLet me create the branch']);
  assert.deepEqual(read('Now', ' that I', ' know the code'), ['Now that I know the code']);
});

test('a text keeps the place of its first piece and says where its last one is', () => {
  const [whole] = wholeTexts(texts('Let me run the', ' tests:'));
  assert.deepEqual([whole.seq, whole.at, whole.upTo, whole.lastAt], [1, at(1), 2, at(2)]);
});

test('two whole texts, another kind in between, a lost entry and a clipped text stay apart', () => {
  assert.deepEqual(read('I read the cart first.', 'Now I change the invoice.'), ['I read the cart first.', 'Now I change the invoice.']);
  assert.deepEqual(read('I read the cart first', 'Now I change the invoice'), ['I read the cart first', 'Now I change the invoice']);
  assert.deepEqual(read('Done.', '3 files changed.'), ['Done.', '3 files changed.']);
  assert.deepEqual(read('Let me run', { kind: 'tool_call' }, ' the tests'), ['Let me run', 'tool_call', ' the tests']);
  assert.deepEqual(read('Let me run', { kind: 'thought', text: ' the tests' }), ['Let me run', ' the tests']);
  assert.equal(wholeTexts([{ seq: 1, at: at(1), kind: 'message', text: 'Let me' }, { seq: 3, at: at(3), kind: 'message', text: ' run' }]).length, 2);
  assert.equal(wholeTexts(texts({ kind: 'thought', text: 'A long text…', clipped: true }, { kind: 'thought', text: ' and more' })).length, 2);
  assert.deepEqual(read({ kind: 'tool_output', text: 'ok 1' }, { kind: 'tool_output', text: ' ok 2' }), ['ok 1', ' ok 2']);
});

test('a move is named by the start of what the agent wrote, never cut inside a word or a number', () => {
  const text = 'All tests pass! The delivery logic in `delivery.js:1-2` correctly charges €4.95 for orders below €25.\n\nLet me create the branch.';
  assert.equal(opening(text, 140), 'All tests pass! The delivery logic in delivery.js:1-2 correctly charges €4.95 for orders below €25.');
  assert.equal(opening(text, 90), 'All tests pass! The delivery logic in delivery.js:1-2 correctly charges €4.95 for orders…');
  assert.equal(opening('**Done.** I read the invoice. Then I went on to the cart', 40), 'Done. I read the invoice.');
  assert.equal(opening('', 140), '');
});
