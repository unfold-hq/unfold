import assert from 'node:assert/strict';
import { test } from 'node:test';
import { afterSpeaking, canRecord, clock, dictationMarkup, joinSpoken, microphoneRefusal, recordingKind } from '../public/core/dictation.js';
import { sendBackMarkup } from '../public/screens/now/again.js';
import { correctDialogMarkup } from '../public/screens/work/dialogs.js';

const offer = { maxSeconds: 300, goesTo: 'Our own <server>.' };
const browser = { isSecureContext: true, navigator: { mediaDevices: { getUserMedia() {} } }, MediaRecorder: class {} };

test('the microphone is there only with a model that writes speech down and a browser that can record', () => {
  assert.match(dictationMarkup('note', offer, true), /data-field="note"[^>]*data-max-seconds="300"/);
  assert.match(dictationMarkup('note', offer, true), /data-action="dictate"[^]*Speak/);
  assert.equal(dictationMarkup('note', null, true), '');
  assert.equal(dictationMarkup('note', undefined, true), '');
  assert.equal(dictationMarkup('note', offer, false), '');
  assert.equal(canRecord(browser), true);
  for (const lacking of [{ ...browser, isSecureContext: false }, { ...browser, navigator: {} }, { ...browser, MediaRecorder: undefined }]) assert.equal(canRecord(lacking), false);
});

test('the person reads where their voice goes, as text', () => {
  assert.match(dictationMarkup('note', offer, true), /it appears here as text to check\. Your voice goes to: Our own &lt;server&gt;\./);
  assert.doesNotMatch(dictationMarkup('note', { ...offer, goesTo: null }, true), /goes to/);
});

test('Send back and Correct it have the microphone for their own field, and not while the text is on its way', t => {
  Object.assign(globalThis, { isSecureContext: true, MediaRecorder: browser.MediaRecorder });
  Object.defineProperty(globalThis, 'navigator', { value: browser.navigator, configurable: true });
  t.after(() => { delete globalThis.isSecureContext; delete globalThis.MediaRecorder; delete globalThis.navigator; });
  const item = { id: '42', team: 'delivery', title: 'Fix the total' };
  assert.match(sendBackMarkup(item, { dictation: offer }), /data-field="work-send-back-note"/);
  assert.doesNotMatch(sendBackMarkup(item, { dictation: offer, busy: true }), /data-dictation/);
  assert.doesNotMatch(sendBackMarkup(item), /data-dictation/);
  const detail = { item, shifts: [], runs: [], correction: null };
  assert.match(correctDialogMarkup(detail, { dictation: offer }), /data-field="work-correct-note"/);
  assert.doesNotMatch(correctDialogMarkup(detail), /data-dictation/);
});

test('spoken words come under what already stood in the field, and a text that got too long says by how much', () => {
  assert.equal(joinSpoken('', 'Shorten the title.'), 'Shorten the title.');
  assert.equal(joinSpoken('Only the total.\n\n', 'Shorten the title.'), 'Only the total.\nShorten the title.');
  assert.match(afterSpeaking(3800, 3800), /^Read it before you send it\./);
  assert.equal(afterSpeaking(3920, 3800), 'This is 120 characters too long. Shorten it before you send it.');
  assert.match(afterSpeaking(3920, -1), /^Read it/);
});

test('a refused, missing or busy microphone each say what to do', () => {
  assert.match(microphoneRefusal({ name: 'NotAllowedError' }), /Allow it for this site/);
  assert.match(microphoneRefusal({ name: 'NotFoundError' }), /found no microphone/);
  assert.match(microphoneRefusal({ name: 'NotReadableError' }), /Another program/);
  assert.match(microphoneRefusal(new Error('?')), /Type it instead/);
});

test('the browser records in a kind Unfold takes', () => {
  assert.equal(recordingKind({ isTypeSupported: kind => kind === 'audio/mp4' }), 'audio/mp4');
  assert.equal(recordingKind({ isTypeSupported: () => true }), 'audio/webm;codecs=opus');
  assert.equal(recordingKind({ isTypeSupported: () => false }), '');
  assert.deepEqual([clock(5.9), clock(65), clock(300)], ['0:05', '1:05', '5:00']);
});
