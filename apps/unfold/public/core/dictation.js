import { api } from './api.js';
import { escape } from './dom.js';
import { icon } from './icons.js';
import { button } from './ui.js';

const kinds = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'];
const speechBitsPerSecond = 32_000;

/** Whether this browser can record here: it needs a microphone interface, a recorder and an address over HTTPS or on this computer. */
export const canRecord = (target = globalThis) => Boolean(target.isSecureContext && target.navigator?.mediaDevices?.getUserMedia && target.MediaRecorder);

/** The first kind of recording this browser can make of those Unfold takes, or '' to leave the choice to the browser. */
export const recordingKind = (Recorder = globalThis.MediaRecorder) => kinds.find(kind => Recorder?.isTypeSupported?.(kind)) ?? '';

/** Seconds as a clock reads them, such as 1:05. */
export const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** The text of a field after a person said something: their words on a line of their own under what already stood there. */
export function joinSpoken(before, said) {
  const kept = String(before ?? '').trimEnd();
  return kept ? `${kept}\n${said}` : said;
}

/** What to do with the words that were just written down, for a field that holds at most `limit` characters. */
export function afterSpeaking(length, limit) {
  return limit > 0 && length > limit ? `This is ${length - limit} characters too long. Shorten it before you send it.` : 'Read it before you send it. Speak again to add to it.';
}

/** Why the browser gave no microphone, and what the person can do. */
export function microphoneRefusal(error) {
  if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') return 'Your browser does not let Unfold use the microphone. Allow it for this site in the browser, or type it.';
  if (error?.name === 'NotFoundError' || error?.name === 'OverconstrainedError') return 'Your browser found no microphone. Connect one, or type it.';
  if (error?.name === 'NotReadableError') return 'Another program is using the microphone. Close it and try again, or type it.';
  return 'Recording did not work in this browser. Type it instead.';
}

const speakLabel = 'Speak';
const buttons = {
  idle: () => button({ label: speakLabel, icon: 'microphone', size: 'sm', action: 'dictate' }),
  asking: () => button({ label: speakLabel, size: 'sm', action: 'dictate', busy: true }),
  recording: () => button({ label: 'Stop', icon: 'stop', size: 'sm', action: 'dictate' }),
  writing: () => button({ label: speakLabel, size: 'sm', action: 'dictate', busy: true }),
};

/**
 * The microphone under a text field: the button and one line that says what happens. Empty when this installation has no
 * model that writes down speech or this browser cannot record.
 * @param {string} field The id of the text area the words go into.
 * @param {{ maxSeconds: number, goesTo: string | null } | null | undefined} offer `dictation` of the bootstrap.
 * @param {boolean} [able]
 */
export function dictationMarkup(field, offer, able = canRecord()) {
  if (!offer || !able) return '';
  const place = offer.goesTo ? ` Your voice goes to: ${offer.goesTo}` : '';
  return `<div class="dictation" data-dictation data-state="idle" data-field="${escape(field)}" data-max-seconds="${escape(offer.maxSeconds)}"><span class="dictation-button">${buttons.idle()}</span><p class="field-hint" data-dictation-says role="status">${escape(`Say it, and it appears here as text to check.${place}`)}</p></div>`;
}

const gone = box => !box.isConnected || box.closest('dialog')?.open === false;
const sendButton = box => box.closest('form')?.querySelector('[type="submit"]');

function show(box, state, words) {
  const focused = box.contains(document.activeElement);
  box.dataset.state = state;
  box.querySelector('.dictation-button').innerHTML = buttons[state]();
  box.querySelector('[data-dictation-says]').innerHTML = words;
  const send = sendButton(box);
  if (send) send.disabled = state !== 'idle';
  if (focused) box.querySelector('[data-action="dictate"]:not(:disabled)')?.focus({ preventScroll: true });
}

const listening = (seconds, most) => `<span class="live-dot" aria-hidden="true"></span> Listening. <span class="dictation-clock" aria-hidden="true">${clock(seconds)} of ${clock(most)}</span>`;
const failure = message => `<span class="field-error">${icon('alert')} ${escape(message)}</span>`;

const transcribe = async recording => (await api('/api/dictation', { method: 'POST', headers: { 'Content-Type': recording.type }, body: recording })).text;

let recording = null;

function letGo(current) {
  clearInterval(current.timer);
  for (const track of current.stream.getTracks()) track.stop();
  if (recording === current) recording = null;
}

async function writeDown(box, blob) {
  const field = document.getElementById(box.dataset.field);
  if (gone(box) || !field) return;
  show(box, 'writing', 'Writing down what you said…');
  let words;
  let said = '';
  try { said = await transcribe(blob); }
  catch (error) { words = failure(error.message); }
  if (gone(box) || !field.isConnected) return;
  if (said) {
    field.value = joinSpoken(field.value, said);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    words = escape(afterSpeaking(field.value.length, field.maxLength));
  }
  show(box, 'idle', words);
  if (!said) return;
  field.focus({ preventScroll: true });
  field.setSelectionRange(field.value.length, field.value.length);
  field.scrollTop = field.scrollHeight;
}

/**
 * What a press on the microphone does: the first one starts recording, the next one stops it, after which the words
 * appear in the field. Closing the dialog throws the recording away. The person sends the text themselves, and cannot
 * while a recording runs or is written down.
 * @param {HTMLElement} control The pressed button.
 */
export async function dictate(control) {
  const box = control.closest('[data-dictation]');
  if (!box) return;
  if (box.dataset.state === 'recording') { recording?.recorder.stop(); return; }
  if (box.dataset.state !== 'idle' || recording) return;
  show(box, 'asking', 'Allow the microphone when your browser asks.');
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch (error) { if (!gone(box)) show(box, 'idle', failure(microphoneRefusal(error))); return; }
  if (gone(box)) { for (const track of stream.getTracks()) track.stop(); return; }
  start(box, stream);
}

function start(box, stream) {
  const mimeType = recordingKind();
  let recorder;
  try { recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: speechBitsPerSecond }); }
  catch (error) { for (const track of stream.getTracks()) track.stop(); show(box, 'idle', failure(microphoneRefusal(error))); return; }
  const most = Number(box.dataset.maxSeconds);
  const dialog = box.closest('dialog');
  const parts = [];
  const started = Date.now();
  let dropped = false;
  const current = { recorder, stream, timer: 0 };
  recording = current;
  const drop = () => { dropped = true; if (recorder.state !== 'inactive') recorder.stop(); };
  recorder.addEventListener('dataavailable', event => { if (event.data.size) parts.push(event.data); });
  recorder.addEventListener('stop', () => {
    dialog?.removeEventListener('close', drop);
    letGo(current);
    if (!dropped) void writeDown(box, new Blob(parts, { type: recorder.mimeType || mimeType }));
  });
  dialog?.addEventListener('close', drop, { once: true });
  current.timer = setInterval(() => {
    if (gone(box)) return drop();
    const seconds = (Date.now() - started) / 1000;
    if (seconds >= most) return recorder.state !== 'inactive' && recorder.stop();
    box.querySelector('.dictation-clock').textContent = `${clock(seconds)} of ${clock(most)}`;
  }, 500);
  recorder.start();
  show(box, 'recording', listening(0, most));
}
