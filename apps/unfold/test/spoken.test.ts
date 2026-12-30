import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stopReason, tellsWhyItStopped } from '../public/core/progress.js';
import { spokenCatalogue } from '../scripts/languages/spoken.mjs';
import { Spoken, type SpokenCatalogue } from '../src/spoken.ts';

const catalogue = spokenCatalogue('nl') as SpokenCatalogue;
const dutch = new Spoken(catalogue, 'nl');
const heard = (answer: unknown) => JSON.parse(dutch.json(answer)!);

const small = (patterns: SpokenCatalogue['patterns'], sentences: Record<string, string> = {}, counted: Record<string, string> = {}) => new Spoken({ sentences, patterns, counted }, 'nl');

test('a sentence of the server is said again in the language of the browser, with its values', () => {
  const spoken = small([
    { names: ['repository', 'team'], parts: [0, ' is not one of the repositories of Team ', 1, '.'], said: ['Bij Team ', 1, ' hoort geen ', 0, '.'] },
    { names: ['tasks', ''], parts: [0, ' ', ['is', 'are'], ' waiting for a person'], said: [0, ' ', [1, 'wacht', 'wachten'], ' op een mens'] },
  ], {}, { task: 'taak', tasks: 'taken' });
  assert.equal(spoken.text('example/shop is not one of the repositories of Team delivery.'), 'Bij Team delivery hoort geen example/shop.');
  assert.equal(spoken.text('1 task is waiting for a person'), '1 taak wacht op een mens');
  assert.equal(spoken.text('3 tasks are waiting for a person'), '3 taken wachten op een mens');
});

test('several sentences in one text are said one by one, and what nobody has words for stays', () => {
  const spoken = small([], { 'The key was refused.': 'De sleutel werd geweigerd.', 'Paste a new one.': 'Plak een nieuwe.' });
  assert.equal(spoken.text('The key was refused. Upstream said 401. Paste a new one.'), 'De sleutel werd geweigerd. Upstream said 401. Plak een nieuwe.');
  assert.equal(spoken.text('- The key was refused.\n- Look at the log.'), '- De sleutel werd geweigerd.\n- Look at the log.');
});

test('few words around a value also fit what somebody else wrote, so they need a value this language knows', () => {
  const spoken = small([{ names: ['what', 'whom'], parts: [0, ' for ', 1], said: [0, ' voor ', 1] }, { names: ['done', 'all'], parts: [0, ' of ', 1], said: [0, ' van ', 1] }]);
  assert.equal(spoken.text('Free delivery for members'), 'Free delivery for members');
  assert.equal(spoken.text('3 of 4'), '3 van 4');
});

test('a long value without words of its own shows that a text is another sentence, unless it is quoted', () => {
  const spoken = small([
    { names: ['name'], parts: [0, ' signs in with single sign-on'], said: [0, ' logt in via single sign-on'] },
    { names: ['words'], parts: ['Ploeg refused it: “', 0, '”'], said: ['Ploeg weigerde het: “', 0, '”'] },
  ]);
  assert.equal(spoken.text('Ada signs in with single sign-on'), 'Ada logt in via single sign-on');
  const release = 'The page no longer asks for a password when somebody signs in with single sign-on';
  assert.equal(spoken.text(release), release);
  assert.equal(spoken.text('Ploeg refused it: “the branch was moved by somebody else in the meantime”'), 'Ploeg weigerde het: “the branch was moved by somebody else in the meantime”');
});

test('what people and agents wrote stays as they wrote it, also when it is a sentence of the server', () => {
  const sentence = 'Nothing runs or costs money until you choose what to do.';
  assert.notEqual(dutch.text(sentence), sentence);
  const story = { title: sentence, brief: sentence, want: sentence, acceptance: [sentence], comments: [{ comment: sentence }] };
  assert.deepEqual(heard(story), story);
});

test('a message of an agent is not translated in part, and the answer Unfold itself gives from the record is', () => {
  const [first, second] = ['This is a demo, so no model ran and nothing was spent.', 'The record shows no pull request yet.'];
  const both = `${first} ${second}`;
  assert.deepEqual(heard({ role: 'assistant', text: both }), { role: 'assistant', text: both });
  assert.deepEqual(heard({ kind: 'said', text: both }), { kind: 'said', text: both });
  assert.deepEqual(heard({ source: 'model', answer: both }), { source: 'model', answer: both });
  assert.equal(heard({ source: 'record', answer: both }).answer, `${dutch.text(first)} ${dutch.text(second)}`);
});

test('the short lines of states and Roles in an answer from the record are said too, down to each state', () => {
  const answered = (answer: string) => heard({ source: 'record', answer }).answer;
  assert.equal(answered('It has not stopped. Working: Builder is working · Round 2.'), 'Het is niet gestopt. Bezig: Builder is bezig · Ronde 2.');
  assert.equal(answered('No Role is working on it now. Implementer: finished; Reviewer: interrupted, approved in its transcript but not recorded.'), 'Er werkt nu geen rol aan. Implementer: klaar; Reviewer: onderbroken, keurde het goed in het verslag maar niet vastgelegd.');
  assert.equal(answered('Yes. A person accepted it. No Role is working on it now.'), 'Ja. Iemand accepteerde het. Er werkt nu geen rol aan.');
  assert.equal(answered('It is being worked on now. It waits for “Collect the details”. Running right now: Ada and builder.'), 'Het is nu in behandeling. Het wacht op “Collect the details”. Nu bezig: Ada en builder.');
});

test('a word that means two things is said as most of Unfold says it, and modules only the browser runs have no say', () => {
  const sentences: Record<string, string> = spokenCatalogue('nl').sentences;
  assert.deepEqual([sentences.Stopped, sentences.Interrupted], ['Gestopt', 'Onderbroken']);
  assert.equal(sentences['What’s new in Unfold'], undefined);
});

test('ids, codes and names stay, because the browser reads them', () => {
  const answer = { status: 'waiting for you', code: 'not_found', kind: 'Try again', name: 'Try again', sourceId: 'Try again', updatedAt: 'Try again', count: 3, held: null, on: true };
  assert.deepEqual(heard(answer), answer);
});

test('a heading is said, a lowercase label is a word the browser knows, and a short title is somebody’s own unless a slug names it', () => {
  const spoken = small([], { Installation: 'Installatie', 'not yet': 'nog niet' });
  assert.equal(spoken.field('title', 'Installation', { id: 'installation' }), 'Installatie');
  assert.equal(spoken.field('title', 'Installation', { key: 'setup.installation' }), 'Installatie');
  for (const holder of [{}, { id: 42 }, { id: 'cp-7c87' }, { key: 'SHOP-12' }]) assert.equal(spoken.field('title', 'Installation', holder), 'Installation');
  assert.equal(spoken.field('label', 'Installation'), 'Installatie');
  assert.equal(spoken.field('label', 'not yet'), 'not yet');
});

test('the browser still reads why a session stopped, because that blocker arrives in English', () => {
  const blocker = 'The server restarted. Execution has not been resumed; review the workspace and explicitly resume.';
  assert.notEqual(dutch.text(blocker), blocker);
  const session = heard({ status: 'interrupted', blocker, updatedAt: '2026-12-30T12:00:00Z' });
  assert.equal(stopReason(session, [])?.code, 'restart');
  const open = 'Nothing runs or costs money until you choose what to do.';
  assert.equal(tellsWhyItStopped(open), false);
  assert.notEqual(heard({ blocker: open }).blocker, open);
});

test('a sentence Ploeg recorded arrives as Ploeg wrote it, because the browser finds the cause in it', () => {
  const answer = { events: [{ detail: { reason: 'the reviewer approved; a person is asked to merge' } }, { detail: { reason: 'shift stopped: builder reported stuck in round 2 — no access' } }] };
  assert.deepEqual(heard(answer), answer);
});

test('a page the server writes itself is said in the language, with its markup and addresses', () => {
  const page = '<!doctype html><html lang="en"><head><title>Continue to GitHub</title></head><body><a href="/#settings/connections/github">Back to Unfold</a></body></html>';
  assert.equal(dutch.page(page), '<!doctype html><html lang="nl"><head><title>Verder naar GitHub</title></head><body><a href="/#settings/connections/github">Terug naar Unfold</a></body></html>');
});

test('the server finds every sentence it has words for, whatever stands in it', () => {
  const values = ['Ada', 'example/shop', '7', '12', 'Delta'];
  const letters = (parts: SpokenCatalogue['patterns'][number]['parts']) => parts.filter(part => typeof part === 'string').join('').match(/\p{L}/gu)?.length ?? 0;
  const lost = catalogue.patterns.filter(({ parts }) => letters(parts) >= 12)
    .map(({ parts }) => parts.map(part => typeof part === 'string' ? part : typeof part === 'number' ? values[part % values.length] : part[0]).join(''))
    .filter(sentence => dutch.text(sentence) === sentence);
  assert.deepEqual(lost, []);
});

test('an answer full of texts that fit nothing goes on in English, and the next one is said again', () => {
  const sentence = 'Nothing runs or costs money until you choose what to do.';
  const puzzle = (at: number) => `${at} is ready. `.concat('It works on Ada for example. Choose the other one. '.repeat(70));
  const puzzled = { reports: Array.from({ length: 200 }, (_, at) => ({ text: puzzle(at) })), last: '3 of the 4 tasks are waiting for a person of Team delivery.' };
  const started = performance.now();
  heard(puzzled);
  assert.ok(performance.now() - started < 10_000, 'the server answers others in the meantime');
  assert.notEqual(heard({ text: sentence }).text, sentence);
});
