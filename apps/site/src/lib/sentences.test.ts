import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';

import { opensWithQuote, sentencesOf } from './sentences.ts';

describe('sentencesOf', () => {
  test('starts a new line after each sentence', () => {
    assert.deepEqual(sentencesOf('It is two o’clock. Your limit is gone.'), [
      'It is two o’clock.',
      'Your limit is gone.',
    ]);
    assert.deepEqual(sentencesOf('Five agents running. Which one waits on you?'), [
      'Five agents running.',
      'Which one waits on you?',
    ]);
  });

  test('keeps a closing quotation mark with its sentence and a version in one piece', () => {
    assert.deepEqual(sentencesOf('“Where does our code go?” Nobody knew.'), [
      '“Where does our code go?”',
      'Nobody knew.',
    ]);
    assert.deepEqual(sentencesOf('Unfold 0.4 is out'), ['Unfold 0.4 is out']);
  });
});

describe('opensWithQuote', () => {
  test('sees an opening quotation mark only at the start', () => {
    assert.equal(opensWithQuote('“Where does our code go?”'), true);
    assert.equal(opensWithQuote('Not “another” tab.'), false);
  });
});
