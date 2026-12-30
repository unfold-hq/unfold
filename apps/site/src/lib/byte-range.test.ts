import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';

import { byteRange, contentRange } from './byte-range.ts';

describe('byteRange', () => {
  test('reads the first two bytes, which is how Safari asks whether a film can be played', () => {
    assert.deepEqual(byteRange('bytes=0-1', 100), { start: 0, end: 1 });
  });

  test('reads from a byte to the end, which is how a browser jumps', () => {
    assert.deepEqual(byteRange('bytes=40-', 100), { start: 40, end: 99 });
  });

  test('reads the last bytes', () => {
    assert.deepEqual(byteRange('bytes=-10', 100), { start: 90, end: 99 });
    assert.deepEqual(byteRange('bytes=-500', 100), { start: 0, end: 99 });
  });

  test('stops at the end of the file', () => {
    assert.deepEqual(byteRange('bytes=90-500', 100), { start: 90, end: 99 });
  });

  test('refuses a range that starts after the file', () => {
    assert.equal(byteRange('bytes=100-', 100), 'unsatisfiable');
    assert.equal(byteRange('bytes=-0', 100), 'unsatisfiable');
  });

  test('sends the whole file for anything it does not read', () => {
    for (const header of [
      null,
      undefined,
      '',
      'bytes=-',
      'bytes=0-1,5-6',
      'bytes=9-2',
      'items=0-1',
    ])
      assert.equal(byteRange(header, 100), undefined, String(header));
  });
});

describe('contentRange', () => {
  test('names the bytes and the size', () => {
    assert.equal(contentRange({ start: 40, end: 99 }, 100), 'bytes 40-99/100');
    assert.equal(contentRange('unsatisfiable', 100), 'bytes */100');
  });
});
