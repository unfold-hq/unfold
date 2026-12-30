import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { LOCALES } from '../i18n/config.ts';
import { dictionary } from '../i18n/index.ts';
import { addressError } from './signup-client.ts';

test('an address that can be sent has no error', () => {
  assert.equal(addressError({ valid: true, valueMissing: false }), '');
});

test('an empty field and a half address each get their own sentence', () => {
  const missing = addressError({ valid: false, valueMissing: true });
  const incomplete = addressError({ valid: false, valueMissing: false });
  assert.ok(missing && incomplete);
  for (const locale of LOCALES) {
    const { errors } = dictionary(locale).signup;
    assert.notEqual(errors[missing], errors[incomplete]);
  }
});
