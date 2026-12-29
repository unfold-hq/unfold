import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { application, login } from './api-support.ts';
import { dictationSettings } from '../src/config.ts';
import { Dictation, DictationError, dictationLimits, recordingType } from '../src/dictation.ts';
import { hashPassword } from '../src/auth.ts';
import { knownSecrets } from '../src/redaction.ts';
import type { AppConfig } from '../src/types.ts';

const settings = { baseUrl: 'https://speech.example/v1', model: 'whisper-large-v3', timeoutMs: 1_000 };
type Sent = { url: string; authorization: string | null; form: FormData };

function speechModel(answer: () => Response | Promise<Response>): { fetch: typeof fetch; sent: Sent[] } {
  const sent: Sent[] = [];
  return {
    sent,
    fetch: (async (url: string, init: RequestInit) => {
      sent.push({ url: String(url), authorization: new Headers(init.headers).get('authorization'), form: init.body as FormData });
      return answer();
    }) as typeof fetch,
  };
}

const words = (text: unknown) => () => Response.json({ text });
const refusal = async (work: Promise<unknown>) => {
  const error = await work.then(() => undefined, (failure: unknown) => failure);
  assert.ok(error instanceof DictationError);
  return error;
};

function withEnv(values: Record<string, string>, run: () => void): void {
  const before = Object.fromEntries(Object.keys(values).map(name => [name, process.env[name]]));
  Object.assign(process.env, values);
  try { run(); } finally { for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value; }
}

test('a recording goes to the configured model with Unfold’s own key and comes back as clean text', async t => {
  process.env.UNFOLD_TEST_SPEECH_KEY = 'speech-key-1';
  t.after(() => { delete process.env.UNFOLD_TEST_SPEECH_KEY; });
  const model = speechModel(words(' Maak de titel korter.\u0007 \n'));
  const dictation = new Dictation({ ...settings, keyEnv: 'UNFOLD_TEST_SPEECH_KEY', language: 'nl', goesTo: 'Our own server' }, { fetch: model.fetch });
  assert.equal(await dictation.write(Buffer.from('opus'), 'audio/webm'), 'Maak de titel korter.');
  const [{ url, authorization, form }] = model.sent;
  assert.equal(url, 'https://speech.example/v1/audio/transcriptions');
  assert.equal(authorization, 'Bearer speech-key-1');
  assert.deepEqual([form.get('model'), form.get('response_format'), form.get('language')], ['whisper-large-v3', 'json', 'nl']);
  const file = form.get('file') as File;
  assert.deepEqual([file.name, file.type, await file.text()], ['speech.webm', 'audio/webm', 'opus']);
  assert.deepEqual(dictation.offer, { maxSeconds: dictationLimits.seconds, goesTo: 'Our own server' });
});

test('a model without a key and a language gets neither', async () => {
  const model = speechModel(words('Yes.'));
  await new Dictation(settings, { fetch: model.fetch }).write(Buffer.from('x'), 'audio/mp4');
  assert.equal(model.sent[0].authorization, null);
  assert.equal(model.sent[0].form.has('language'), false);
  assert.equal((model.sent[0].form.get('file') as File).name, 'speech.mp4');
});

test('a secret a person or the model says is not repeated', async () => {
  const model = speechModel(words('The key is hunter2-very-secret now.'));
  assert.doesNotMatch(await new Dictation(settings, { fetch: model.fetch, secrets: ['hunter2-very-secret'] }).write(Buffer.from('x'), 'audio/webm'), /hunter2/);
});

test('silence, a refusal, a strange answer and a model that is down each say what the person can do', async t => {
  t.mock.method(console, 'error', () => {});
  const ask = (answer: () => Response | Promise<Response>, recording = Buffer.from('x')) => refusal(new Dictation(settings, { fetch: speechModel(answer).fetch }).write(recording, 'audio/webm'));
  assert.deepEqual([(await ask(words('  '))).status, (await ask(words('  '))).code], [422, 'dictation_silent']);
  assert.equal((await ask(words('never asked'), Buffer.alloc(0))).code, 'dictation_silent');
  const key = await ask(() => Response.json({ error: { message: 'Invalid proxy server token passed', type: 'token_not_found_in_db', code: '401' } }, { status: 401 }));
  assert.deepEqual([key.status, key.code], [502, 'dictation_failed']);
  assert.match(key.message, /refused Unfold’s key/);
  assert.match((await ask(() => new Response('oops', { status: 500 }))).message, /could not read this recording/);
  for (const answer of [() => new Response('<html>'), words(7), () => Response.json(null)]) assert.match((await ask(answer)).message, /cannot read/);
  assert.match((await ask(() => Promise.reject(new TypeError('fetch failed')))).message, /did not answer/);
  const slow = await ask(() => Promise.reject(new DOMException('late', 'TimeoutError')));
  assert.deepEqual([slow.status, slow.code], [504, 'dictation_timeout']);
});

test('only recordings a browser makes are taken', () => {
  assert.equal(recordingType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(recordingType('Audio/MP4'), 'audio/mp4');
  for (const other of [undefined, '', 'application/json', 'audio/basic', 'constructor']) assert.equal(recordingType(other), undefined);
});

test('the setting names the model and a key of its own, and the demo has none', () => {
  assert.equal(dictationSettings(undefined, 'live'), undefined);
  assert.equal(dictationSettings({ baseUrl: settings.baseUrl, model: 'whisper' }, 'demo'), undefined);
  assert.deepEqual(dictationSettings({ baseUrl: `${settings.baseUrl}/`, model: 'whisper' }, 'live'), { baseUrl: settings.baseUrl, model: 'whisper', timeoutMs: 60_000 });
  withEnv({ UNFOLD_SPEECH_KEY: 'own-key' }, () => {
    const read = dictationSettings({ baseUrl: settings.baseUrl, model: 'whisper', keyEnv: 'UNFOLD_SPEECH_KEY', goesTo: ' Our own server ', language: 'nl', timeoutSeconds: 30 }, 'live');
    assert.deepEqual(read, { baseUrl: settings.baseUrl, model: 'whisper', keyEnv: 'UNFOLD_SPEECH_KEY', goesTo: 'Our own server', language: 'nl', timeoutMs: 30_000 });
    assert.ok(knownSecrets({ dictation: read, auth: {}, runtime: {} } as unknown as AppConfig).includes('own-key'));
    withEnv({ LITELLM_MASTER_KEY: 'own-key' }, () => assert.throws(() => dictationSettings({ baseUrl: settings.baseUrl, model: 'whisper', keyEnv: 'UNFOLD_SPEECH_KEY' }, 'live'), /never the LiteLLM master key/));
  });
  const refused: [unknown, RegExp][] = [
    ['yes', /must be an object/], [{ model: 'whisper' }, /baseUrl/], [{ baseUrl: settings.baseUrl }, /dictation\.model/], [{ ...settings, apiKey: 'x' }, /is not a setting/],
    [{ baseUrl: settings.baseUrl, model: 'whisper', keyEnv: 'LITELLM_KEY' }, /must name a UNFOLD_/], [{ baseUrl: settings.baseUrl, model: 'whisper', keyEnv: 'UNFOLD_NOT_SET_HERE' }, /not set to a valid key/],
    [{ baseUrl: settings.baseUrl, model: 'whisper', language: 'Dutch' }, /language code/], [{ baseUrl: settings.baseUrl, model: 'whisper', goesTo: 'x'.repeat(161) }, /goesTo/], [{ baseUrl: settings.baseUrl, model: 'whisper', timeoutSeconds: 1 }, /timeoutSeconds/],
  ];
  for (const [raw, problem] of refused) assert.throws(() => dictationSettings(raw, 'live'), problem);
});

test('an operator can speak, a viewer cannot, and without the setting there is no microphone', async t => {
  const said = Buffer.from('spoken');
  const model = createServer((req, res) => { req.resume().on('end', () => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ text: 'Shorten the title.' })); }); });
  await new Promise<void>(done => model.listen(0, '127.0.0.1', done));
  t.after(() => new Promise(done => model.close(done)));
  const address = model.address() as { port: number };
  const app = await application('live', config => { config.dictation = { baseUrl: `http://127.0.0.1:${address.port}/v1`, model: 'whisper', timeoutMs: 5_000 }; });
  t.after(() => app.close());
  const speak = (cookie: string, type = 'audio/webm;codecs=opus', body: Buffer = said) => fetch(`${app.url}/api/dictation`, { method: 'POST', headers: { cookie, 'content-type': type, 'x-unfold-request': '1' }, body: new Uint8Array(body) });
  const { cookie: admin } = await login(app.url);
  const answer = await speak(admin);
  assert.deepEqual([answer.status, await answer.json()], [200, { text: 'Shorten the title.' }]);
  assert.deepEqual((await (await fetch(`${app.url}/api/bootstrap`, { headers: { cookie: admin } })).json()).dictation, { maxSeconds: 300, goesTo: null });
  assert.equal((await speak(admin, 'application/json')).status, 415);
  assert.equal((await speak(admin, 'audio/webm', Buffer.alloc(dictationLimits.bytes + 1))).status, 413);
  assert.equal((await fetch(`${app.url}/api/dictation`, { headers: { cookie: admin } })).status, 405);
  assert.equal((await fetch(`${app.url}/api/dictation`, { method: 'POST', headers: { 'content-type': 'audio/webm', 'x-unfold-request': '1' }, body: 'x' })).status, 401);
  app.app.store.addUser({ id: 'vic', name: 'vic', role: 'viewer', passwordHash: hashPassword('viewer-password-314159') });
  const { cookie: viewer } = await login(app.url, 'vic', 'viewer-password-314159');
  assert.equal((await speak(viewer)).status, 403);
  assert.equal((await (await fetch(`${app.url}/api/bootstrap`, { headers: { cookie: viewer } })).json()).dictation, null);
  const without = await application('live');
  t.after(() => without.close());
  const { cookie } = await login(without.url);
  const off = await fetch(`${without.url}/api/dictation`, { method: 'POST', headers: { cookie, 'content-type': 'audio/webm', 'x-unfold-request': '1' }, body: 'x' });
  assert.deepEqual([off.status, (await off.json()).error.code], [404, 'dictation_off']);
  assert.equal((await (await fetch(`${without.url}/api/bootstrap`, { headers: { cookie } })).json()).dictation, null);
});
