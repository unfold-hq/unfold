import assert from 'node:assert/strict';
import { test } from 'node:test';
import { trackerDisplay } from '../src/tracker-display.ts';
import { setTrackers } from '../public/core/trackers.js';
import { answerInParts, answerTakenNotice } from '../public/screens/work/answer.js';

const paragraph = letter => letter.repeat(400);

test('a short answer stays whole, and so does one that is only a little too long', () => {
  assert.deepEqual(answerInParts('Yes.'), ['Yes.', '']);
  const little = [paragraph('a'), paragraph('b'), paragraph('c'), 'd'].join('\n\n');
  assert.deepEqual(answerInParts(little), [little, '']);
});

test('a long answer is cut between two paragraphs, and nothing of it is lost', () => {
  const parts = ['a', 'b', 'c', 'd', 'e'].map(paragraph);
  assert.deepEqual(answerInParts(parts.join('\n\n')), [parts.slice(0, 3).join('\n\n'), parts.slice(3).join('\n\n')]);
  const [first, rest] = answerInParts(`${'x'.repeat(5000)}\n\nThe end.`);
  assert.deepEqual([first.length, rest], [5000, 'The end.'], 'one paragraph is never cut');
});

test('a block of code is never cut in two', () => {
  const code = `\`\`\`js\none();\n\n${paragraph('b')}\n\n${paragraph('c')}\n\`\`\``;
  assert.deepEqual(answerInParts(`${paragraph('x')}\n\n${paragraph('y')}\n\n${code}\n\nThe end.`), [`${paragraph('x')}\n\n${paragraph('y')}\n\n${code}`, 'The end.']);
});

test('after a press a person reads whether the task in the tracker still waits for them', () => {
  setTrackers(trackerDisplay());
  const held = { provider: 'vikunja' }, own = { provider: 'manual' };
  assert.equal(answerTakenNotice(held, { taskDone: true, replayed: false }), 'Finished, and so is the task in Vikunja.');
  assert.equal(answerTakenNotice(held, { taskDone: false, replayed: false }), 'Finished. Ploeg left the task in Vikunja open, so finish it there.');
  assert.equal(answerTakenNotice(held, { taskDone: false, replayed: true }), 'Finished.', 'nobody knows what the first press did with the task');
  assert.equal(answerTakenNotice(own, { taskDone: false, replayed: false }), 'Finished.');
});
