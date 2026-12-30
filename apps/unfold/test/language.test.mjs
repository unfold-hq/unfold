import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.document = { documentElement: { lang: 'nl', dataset: { languages: 'en nl' } } };
const { language, offeredLanguages, openIn, wordLocale } = await import('../public/core/language.js');
const { formPanel } = await import('../public/views/login.js');
const { state } = await import('../public/core/state.js');

test('a page knows the language it is written in and the languages it can open in, each by its own name', () => {
  assert.deepEqual([language, wordLocale], ['nl', 'nl']);
  assert.deepEqual(offeredLanguages, [{ code: 'en', name: 'English' }, { code: 'nl', name: 'Nederlands' }]);
});

test('choosing a language keeps it for this browser and opens the page again', () => {
  const page = protocol => { const document = {}; let opened = 0; openIn('en', { document, location: { protocol, reload: () => { opened += 1; } } }); return [document.cookie, opened]; };
  assert.deepEqual(page('http:'), ['unfold_language=en; Path=/; Max-Age=31536000; SameSite=Lax', 1]);
  assert.deepEqual(page('https:'), ['unfold_language=en; Path=/; Max-Age=31536000; SameSite=Lax; Secure', 1]);
});

test('the sign-in page offers the other languages, in their own words', () => {
  state.authMethods = { local: true, oidc: null };
  const panel = formPanel('');
  assert.match(panel, /<button[^>]*data-action="sign-in-language"[^>]*data-language="en"[^>]*>[\s\S]*?English/);
  assert.doesNotMatch(panel, /data-language="nl"/);
});
