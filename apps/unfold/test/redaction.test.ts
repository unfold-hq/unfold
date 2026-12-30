import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rememberSecret, withoutKnownSecrets } from '../src/redaction.ts';

test('a longer secret is replaced before a shorter one that it contains', () => {
  assert.equal(withoutKnownSecrets('key abcdefgh-longer and abcdefgh', ['abcdefgh', 'abcdefgh-longer']), 'key [redacted] and [redacted]');
  assert.equal(withoutKnownSecrets('abcdefg', ['abcdefgh']), 'abcdefg');
  assert.equal(withoutKnownSecrets('nothing to hide', []), 'nothing to hide');
});

test('a secret learned after the first answer is replaced in the next one', () => {
  const secrets = ['configured-secret'];
  assert.equal(withoutKnownSecrets('configured-secret, minted-later and added-later', secrets), '[redacted], minted-later and added-later');
  rememberSecret('minted-later');
  assert.equal(withoutKnownSecrets('configured-secret, minted-later and added-later', secrets), '[redacted], [redacted] and added-later');
  secrets.push('added-later');
  assert.equal(withoutKnownSecrets('configured-secret, minted-later and added-later', secrets), '[redacted], [redacted] and [redacted]');
});
