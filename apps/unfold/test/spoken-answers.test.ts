import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { spokenCatalogue } from '../scripts/languages/spoken.mjs';
import { application, createSession, replay, request } from './api-support.ts';
import { testTimeout } from './timeframes.ts';

const inDutch = 'unfold_language=nl';

test('the server answers a browser that chose Dutch in Dutch, and everybody else in English', { timeout: testTimeout(30_000) }, async t => {
  const browserDir = await mkdtemp(join(tmpdir(), 'unfold-spoken-'));
  await writeFile(join(browserDir, 'index.html'), '<!doctype html><html lang="en"></html>');
  await writeFile(join(browserDir, 'nl.server.json'), JSON.stringify(spokenCatalogue('nl')));
  const server = await application('demo', config => { config.browserDir = browserDir; });
  t.after(async () => { await server.close(); await rm(browserDir, { recursive: true, force: true }); });

  await t.test('an answer keeps its shape, its ids and its states, and says its sentences', async () => {
    const summaryOf = async (cookie?: string) => (await request(server.url, '/api/status', { cookie })).body.checks.map(({ id, state, title, summary }: Record<string, string>) => ({ id, state, title, summary }));
    const [english, dutch] = [await summaryOf(), await summaryOf(inDutch)];
    assert.deepEqual(dutch.map(({ id, state }: Record<string, string>) => [id, state]), english.map(({ id, state }: Record<string, string>) => [id, state]));
    assert.equal(english[0].summary, 'Ploeg shows illustrative demo data. Nothing is dispatched and no model is called.');
    assert.equal(dutch[0].summary, 'Ploeg toont voorbeeldgegevens uit de demo. Er wordt niets uitgedeeld en geen model gebruikt.');
  });

  await t.test('an error says in Dutch what went wrong and keeps the code the browser goes by', async () => {
    const refusal = async (cookie?: string) => (await request(server.url, '/api/sessions/none', { cookie })).body.error;
    const [english, dutch] = [await refusal(), await refusal(inDutch)];
    assert.equal(dutch.code, english.code);
    assert.notEqual(dutch.message, english.message);
    assert.deepEqual(await refusal('unfold_language=xx'), english);
  });

  await t.test('the live updates of a session are said too, and are kept in English for the next reader', async () => {
    const { id } = await createSession(server.url);
    const written = 'The workspace reconnected after the workbench restarted. The team continues where it was.';
    const { store } = server.app;
    store.appendEvent(id, 'runtime.reconnected', 'system', { message: written, text: 'Ada wrote this.' });
    const count = store.events(id).length;
    const [english, dutch, again] = [await replay(server.url, id, 0, count), await replay(server.url, id, 0, count, inDutch), await replay(server.url, id, 0, count)];
    assert.deepEqual(english, store.events(id));
    assert.deepEqual(again, english);
    assert.deepEqual(dutch.map(event => [event.id, event.type]), english.map(event => [event.id, event.type]));
    assert.deepEqual(dutch.at(-1)!.data, { message: 'De werkruimte maakte weer verbinding nadat de werkbank opnieuw startte. Het team gaat verder waar het was.', text: 'Ada wrote this.' });
  });

  await t.test('a page the server writes itself is in Dutch', async () => {
    const page = await request(server.url, '/api/onboarding/github/callback?state=x&code=y', { cookie: inDutch });
    assert.equal(page.status, 400);
    assert.match(page.text, /<html lang="nl">[\s\S]*<h1>GitHub opnieuw koppelen<\/h1>/);
  });
});

test('a checkout without a build answers in English, whatever the browser chose', { timeout: testTimeout(30_000) }, async t => {
  const server = await application('demo');
  t.after(() => server.close());
  const { body } = await request(server.url, '/api/status', { cookie: inDutch });
  assert.equal(body.checks[0].summary, 'Ploeg shows illustrative demo data. Nothing is dispatched and no model is called.');
});
