import assert from 'node:assert/strict';
import { test } from 'node:test';
import { uploadRefusal } from '../public/core/api.js';

const htmlPage = {};
const fallback = 'Ploeg did not store the file.';

test('a refusal Unfold explains keeps Unfold’s own words', () => {
  assert.equal(uploadRefusal(413, { error: { message: 'The file is larger than the 20 MiB upload limit.' } }, fallback), 'The file is larger than the 20 MiB upload limit.');
});

test('a 413 without Unfold’s words names the proxy and who can change it', () => {
  const words = uploadRefusal(413, htmlPage, fallback);
  assert.match(words, /proxy in front of Unfold refused this as too large/);
  assert.match(words, /administrator/);
});

test('a gateway answer names the proxy, and anything else keeps the fallback', () => {
  assert.match(uploadRefusal(502, htmlPage, fallback), /proxy in front of it answered instead/);
  assert.equal(uploadRefusal(500, htmlPage, fallback), fallback);
});
