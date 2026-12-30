import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';

import { mayCount } from './count-client.ts';

describe('who is counted', () => {
  test('a browser that says nothing about it is', () => {
    assert.equal(mayCount({ doNotTrack: null, webdriver: false }), true);
    assert.equal(mayCount({ doNotTrack: 'unspecified', globalPrivacyControl: false }), true);
  });

  test('a browser that asks not to be followed is not', () => {
    assert.equal(mayCount({ doNotTrack: '1' }), false);
    assert.equal(mayCount({ doNotTrack: null, globalPrivacyControl: true }), false);
  });

  test('a browser that a program drives is not', () => {
    assert.equal(mayCount({ doNotTrack: null, webdriver: true }), false);
  });
});
