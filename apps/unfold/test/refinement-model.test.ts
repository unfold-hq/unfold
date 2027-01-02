import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { hashPassword } from '../src/auth.ts';
import { unpackMaterial } from '../src/refinement/files.ts';
import { excerpt, Refiner, type RefinerSettings } from '../src/refinement/refiner.ts';
import { foreignTo, spotsIn } from '../src/refinement/letters.ts';
import { goesRound, StructuredModel, type StructuredAnswer, repeatsItself } from '../src/refinement/model.ts';
import { RefinementDesk } from '../src/refinement/desk.ts';
import { RefinementStore } from '../src/refinement/store.ts';
import type { Refinement, Story, StorySheet } from '../src/refinement/types.ts';
import type { AppConfig, User } from '../src/types.ts';
import { differences } from '../public/core/refine.js';
import { onlyIn } from '../public/core/refine-compare.js';
import { comparePage } from '../public/screens/refine/compare.js';
import { storyForm } from '../public/screens/refine/dialogs.js';
import { materialPage } from '../public/screens/refine/material.js';
import { questionsPage } from '../public/screens/refine/questions.js';
import { workNote } from '../public/screens/refine/steps.js';
import { wordsOn } from './words-support.mjs';
import { storiesPage } from '../public/screens/refine/stories.js';
import { refinerSettings } from '../src/config.ts';
import { knownSecrets } from '../src/redaction.ts';
import { application, login, request } from './api-support.ts';
import { modelStandIn, plannerAnswers } from './refiner-stand-in.ts';
import { zipOf, planner, settings, agency, written } from './refinement-support.ts';

test('the model is told to take rules that no screen shows from the code, and to read the files that hold them', async t => {
  const { model } = await written(t);
  const system = (name: string) => model.asked.find(asked => asked.name === name)!.system;
  assert.match(system('stories'), /rules that no screen shows[^]*with the number and the unit as the code has them/);
  assert.match(system('outline'), /Name the files that hold its rules too/);
});

test('work on all Stories together that failed goes on without writing them again', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  model.answers.ordering = () => { model.status = 401; return {}; };
  model.answers.joining = () => { model.status = 401; return { missing: [] }; };
  await call('POST', `/${id}/write`, {});
  const stopped = await rested(id);
  assert.deepEqual([stopped.failure?.kind, stopped.joined, stopped.compared], ['write', true, false]);
  model.status = 200;
  model.answers.ordering = () => ({ stories: [{ id: 'st-2', uses: [{ data: 'The visits', madeBy: 'st-1' }] }] });
  const before = model.asked.length;
  assert.equal((await call('POST', `/${id}/write`, {})).status, 202);
  assert.deepEqual((await rested(id)).stories[1].dependsOn, ['st-1']);
  assert.deepEqual(model.asked.slice(before).map(({ name }) => name), ['ordering']);
});

test('the answers stand right before the Stories they hold for', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/questions/q-1`, { state: 'answered', answer: 'A new ledger' });
  await call('POST', `/${id}/write`, {});
  await rested(id);
  assert.match(model.asked.find(entry => entry.name === 'stories')!.text, /These answers hold[^\n]*\n- q-1 Which ledger is it\? A new ledger\n\nOur own proposals, which nobody confirmed\.[^\n]*\n- q-2 Who may change a visit\? Every planner\n\nWrite out/, 'a proposal is no answer of the client');
});

test('a prototype in one large page is read in parts, and a Story is written from the pieces it rests on', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const filler = (count: number) => Array.from({ length: count }, (_, index) => `<div class="row">Row number ${index} of the example</div>`).join('\n');
  const page = `<html><style>${'.a{color:red}\n'.repeat(60_000)}</style><body>${filler(3500)}\n<section><h1>All visits of today</h1></section>\n${filler(3500)}\n<script>const font='${'QUJD'.repeat(300_000)}';\n${'function lib(a){return a};'.repeat(10_000)}\n</script><h1>Certificate for the client</h1>\n</body></html>`;
  assert(page.length > 2_300_000);
  model.answers.prototype = ({ text }) => ({ found: ['All visits of today', 'Certificate for the client'].filter(title => text.includes(title)).map(title => ({ what: `Screen ${title}`, kind: 'screen', quote: title })) });
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, screens: [{ name: 'Certificate', does: 'Shows the certificate', evidence: [{ path: 'index.html', quote: 'Certificate for the client' }] }] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  const dropped = await drop(id, 'index.html', page);
  assert.equal(dropped.status, 201);
  assert.match(dropped.body.refinement.skipped[0].why, /^Unfold reads [\d,]+ of the 2,\d{3},\d{3} characters of this page\. Left out: 840,0\d\d of styling; 1,199,\d{3} of pictures, fonts and other files inside it; 259,200 of very long lines, such as a library or data\.$/);
  await call('POST', `/${id}/read`);
  const refinement = await rested(id);
  assert.equal(refinement.failure, null);
  assert.deepEqual(refinement.unread, []);
  const parts = model.asked.filter(entry => entry.name === 'prototype');
  assert(parts.length >= 4 && parts.every(entry => entry.text.length < 101_000));
  assert.equal(parts.some(entry => entry.text.includes('color:red') || entry.text.includes('QUJDQUJD')), false, 'styling and embedded files are not read');
  assert.match(model.asked.find(entry => entry.name === 'essence')!.text, /- \[screen\] Screen All visits of today \(index\.html: "All visits of today"\)\n- \[screen\] Screen Certificate for the client/);
  assert.deepEqual(refinement.essence!.screens[0].evidence, [{ path: 'index.html', quote: 'Certificate for the client' }]);
  await call('POST', `/${id}/write`, {});
  await rested(id);
  const [first] = model.asked.filter(entry => entry.name === 'stories' && entry.text.includes('of e-1 Planning'));
  assert.match(first.text, /<h1>Certificate for the client<\/h1>/, 'the end of the page is there, not only its beginning');
});

test('a page that is one long line of code is the prototype itself and stays whole', () => {
  const page = `<html><script>${'const screen=1;'.repeat(20_000)}</script></html>`;
  const { files, skipped } = unpackMaterial('index.html', 'prototype', Buffer.from(page));
  assert.equal(files[0].content.toString(), page);
  assert.deepEqual(skipped, []);
  assert.match(unpackMaterial('index.html', 'prototype', Buffer.from('a b\n'.repeat(900_000))).skipped[0].why, /3 MiB/);
});

test('an excerpt keeps the text around the words that were found', () => {
  const text = `${'a '.repeat(500)}first place ${'b '.repeat(500)}second place ${'c '.repeat(500)}`;
  const shown = excerpt(text, ['First  place', 'second place', 'not there'], 300);
  assert(shown.includes('first place') && shown.includes('second place') && shown.length < 400);
  assert.match(excerpt(text, [], 100), /^a a [\s\S]*\[the rest of this file is left out\]$/);
  assert.equal(excerpt('short', [], 100), 'short');
});

test('a second model reads the same files in a refinement of its own, and both outcomes stand side by side', async t => {
  const strong = await modelStandIn();
  t.after(() => strong.close());
  const own = await modelStandIn();
  t.after(() => own.close());
  own.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, hidden: [{ what: 'Certificate as a file', why: 'It was said', evidence: [] }] });
  own.refuseFiles = true;
  const app = await application('live', config => { config.refiner = { ...settings(strong.url), name: 'Strong', goesTo: 'A cloud in Europe', others: [{ ...settings(own.url), model: 'own', name: 'Own', goesTo: 'Our own server' }] }; });
  t.after(() => app.close());
  const password = randomBytes(24).toString('hex');
  app.app.store.addUser({ id: 'po', name: 'po', role: 'operator', passwordHash: await hashPassword(password) });
  const { cookie } = await login(app.url, 'po', password);
  const call = async (method: string, path: string, body?: object) => request(app.url, `/api/refinements${path}`, { method, cookie, ...(body ? { body } : {}) });
  const rested = async (id: string) => { for (;;) { const { body } = await call('GET', `/${id}`); if (!body.refinement.work) return body; await new Promise(resolve => setTimeout(resolve, 10)); } };
  const { id } = (await call('POST', '', { name: 'Planner', client: 'Client' })).body.refinement;
  assert.deepEqual((await call('GET', `/${id}`)).body.readers, [{ name: 'Strong', goesTo: 'A cloud in Europe' }, { name: 'Own', goesTo: 'Our own server' }]);
  for (const [name, content] of [['planner.zip', zipOf(planner)], ['scan.pdf', Buffer.from('%PDF-1.4 no text')]] as const) assert.equal((await fetch(`${app.url}/api/refinements/${id}/files?${new URLSearchParams({ name, origin: name === 'scan.pdf' ? 'context' : '' })}`, { method: 'POST', headers: { cookie, 'x-unfold-request': '1', 'content-type': 'application/octet-stream' }, body: new Uint8Array(content) })).status, 201);
  assert.equal((await call('POST', `/${id}/read`, { reader: 'Nobody' })).status, 400);
  assert.equal((await call('POST', `/${id}/read`, { reader: 'Strong' })).status, 202);
  assert.deepEqual((await rested(id)).runs, [], 'one reading is nothing to compare');
  await call('POST', `/${id}/write`, {});
  await rested(id);
  const before = own.asked.length;
  const again = await call('POST', `/${id}/again`, { reader: 'Own' });
  assert.equal(again.status, 202);
  const other = again.body.refinement.id;
  assert.notEqual(other, id);
  const { refinement, runs } = await rested(other);
  assert.equal(before, 0, 'the other model saw nothing until somebody chose it');
  assert.deepEqual([refinement.reader, refinement.model, refinement.client, refinement.materials.length, refinement.stories.length], ['Own', 'own', 'Client', 3, 0]);
  assert.match(refinement.unread[0].why, /Own does not open PDF files|could not be read|PDF/);
  assert.equal(refinement.unread[0].path, 'scan.pdf');
  assert.deepEqual(runs.map((run: { reader: string; epics: object[]; hidden: string[] }) => [run.reader, run.epics.length, run.hidden]), [['Strong', 2, ['Hours to the ledger']], ['Own', 0, ['Certificate as a file']]]);
  assert.deepEqual(onlyIn(runs[1], runs), [{ label: 'Not on any screen', entries: ['Certificate as a file'] }]);
  await call('POST', `/${other}/write`, {});
  await rested(other);
  assert(own.asked.some(entry => entry.name === 'stories'), 'the Stories come from the model that read');
  const shown = await rested(id);
  assert.equal(shown.refinement.reader, 'Strong');
  assert.match(comparePage({ ...shown, open: new Set() }), /The outcomes side by side[\s\S]*What only one of them found[\s\S]*How each divides the work/);
});

test('a refinement whose model is no longer set says so, and one from before there was a choice goes on', async t => {
  const { app, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  const store = new RefinementStore(app.app.store.db);
  const { reader, ...older } = store.get(id)!;
  assert.equal(reader, undefined);
  store.save({ ...older, model: 'stand-in' } as Refinement);
  assert.equal((await call('POST', `/${id}/read`)).status, 202);
  assert.equal((await rested(id)).reader, 'stand-in');
  store.save({ ...store.get(id)!, reader: 'Gone', model: 'gone' });
  const refused = await call('POST', `/${id}/write`, {});
  assert.deepEqual([refused.status, refused.body.error.code], [409, 'refiner_gone']);
});

test('every model to choose from has a name and a key of its own that Unfold never shows', t => {
  const name = 'UNFOLD_REFINER_TEST_OTHER';
  process.env[name] = randomBytes(12).toString('hex');
  t.after(() => { delete process.env[name]; });
  const one = { baseUrl: 'https://litellm.test/v1', keyEnv: 'UNFOLD_REFINER_TEST_KEY', model: 'one' };
  const both = refinerSettings({ ...one, others: [{ ...one, keyEnv: name, model: 'two', name: 'Two', goesTo: 'Our own server', parallel: 1 }] }, 'live')!;
  assert.deepEqual([both.model, both.others?.[0].name, both.others?.[0].parallel, both.parallel], ['one', 'Two', 1, 4]);
  assert.equal('others' in refinerSettings(one, 'live')!, false);
  assert(knownSecrets({ runtime: {}, auth: {}, refiner: both } as unknown as AppConfig).includes(process.env[name]!));
  assert.throws(() => refinerSettings({ ...one, others: [one] }, 'live'), /names one twice/);
  assert.throws(() => refinerSettings({ ...one, others: [{ ...one, name: 'Two', others: [] }] }, 'live'), /others\[0\]\.others is not a setting/);
  assert.throws(() => refinerSettings({ ...one, others: [{ ...one, name: 'Two', keyEnv: 'UNFOLD_REFINER_UNSET_X' }] }, 'live'), /others\[0\]\.keyEnv names/);
});

test('a person agrees with the smaller proposals at once and the heavy question stays open', async t => {
  const { operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  const read = await rested(id);
  const model = { mayEdit: true, mayStart: true, reads: true, readers: [], open: new Set<string>(), filter: 'all' };
  assert.match(questionsPage({ ...model, refinement: read }), /1 question moves the amount of work/);
  assert.equal((await call('POST', `/${id}/assume`, { weight: 'light' })).status, 400);
  const { refinement } = (await call('POST', `/${id}/assume`, { weight: 'normal' })).body as { refinement: Refinement };
  assert.deepEqual(refinement.questions.map(({ weight, state }) => [weight, state]), [['high', 'open'], ['normal', 'assumed']]);
});

test('an answer that no Story goes by is for a person to look at, until the answer changes or the work is divided again', async t => {
  const { operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  assert.equal((await call('POST', `/${id}/questions/q-2`, { checked: true })).body.error.code, 'refinement_question_open');
  await call('POST', `/${id}/write`, {});
  await rested(id);
  const placed = async () => ((await call('GET', `/${id}/sheet`)).body as StorySheet).unplaced;
  const answer = async (body: object) => (await call('POST', `/${id}/questions/q-2`, body)).body.refinement as Refinement;
  const page = (refinement: Refinement, mayEdit = true) => storiesPage({ refinement, mayEdit, mayStart: true, reads: true, open: new Set(), filter: 'all' });
  assert.deepEqual(await placed(), ['q-2']);
  assert.doesNotMatch(page(await rested(id)), /in no story/, 'it is still open');
  const settled = await answer({ state: 'assumed' });
  assert.match(wordsOn(page(settled)), /1 answer is named in no story .* Who may change a visit\? Every planner Add a story Nothing to add/);
  assert.match(page(settled), /data-answer="q-2"[^]*data-action="refine-checked"/);
  assert.doesNotMatch(page(settled, false), /refine-checked/);
  assert.match(storyForm(settled, null, 'ep-1', [], ['q-2']), /name="acceptance"[^>]*>Every planner<\/textarea>[^]*open[^]*The answers it goes by[^]*name="assumes" value="q-2" checked>[^]*Who may change a visit\?[^]*name="assumes" value="q-1">/);

  assert.equal((await answer({ checked: true })).questions[1].checkedBy, settled.questions[1].answeredBy);
  assert.deepEqual(await placed(), []);
  assert.deepEqual([(await answer({ state: 'answered', answer: 'Every planner' })).questions[1].checkedBy, await placed()], [settled.questions[1].answeredBy, []], 'the same answer');
  assert.deepEqual([(await answer({ state: 'answered', answer: 'Only the lead' })).questions[1].checkedBy, await placed()], [undefined, ['q-2']]);

  const { version, epicId } = (await rested(id)).stories[0];
  await call('PATCH', `/${id}/stories/st-1`, { version, epicId, assumes: ['q-1', 'q-2'] });
  assert.deepEqual(await placed(), []);
  await call('PATCH', `/${id}/stories/st-1`, { assumes: ['q-1'] });
  await answer({ checked: true });
  await call('POST', `/${id}/write`, { again: true });
  await rested(id);
  assert.deepEqual(await placed(), ['q-2']);
});

test('a checker finds the Stories behind the answers that no Story names, and says of the others what is missing or why nothing is', async t => {
  const checker = await modelStandIn();
  t.after(() => checker.close());
  const { operator: { call, drop, rested }, model } = await agency(t, { checker: { ...settings(checker.url), model: 'thinks' } });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  const more = (ask: string, proposal: string) => ({ ask, why: '', proposal, options: [], weight: 'normal', evidence: [] });
  model.answers.essence = given => {
    const said = plannerAnswers.essence(given) as { questions: object[] };
    return { ...said, questions: [...said.questions, more('Does it plan by itself?', 'Yes, at night'), more('Is the list printed?', 'Yes, every morning'), more('How many planners are there?', 'Three'), more('Who gets a copy?', 'The driver')] };
  };
  await call('POST', `/${id}/read`);
  await rested(id);
  const built = (story: string, words: string) => ({ id: story, words }), found = (number: number, follows: string, stories: object[] = [], because = '') => ({ number, asks: '', stories, follows, because });
  checker.answers.answering = () => ({ answers: [
    found(1, 'story', [built('st-1', 'without a technician stands at the top'), built('st-1', 'An empty day'), built('st-2', 'words nobody wrote')]),
    found(2, 'story', [built('st-1', 'Planning by itself')]),
    found(3, 'nobody', [], 'st-1 prints nothing'),
    found(4, 'nothing', [], 'It is only how many people there are'),
    found(5, 'perhaps', [], 'Hard to say'),
  ] });
  await call('POST', `/${id}/write`, {});
  const refinement = await rested(id), { system, text } = checker.asked.find(({ name }) => name === 'answering')!;
  assert.match(text, /^The answers:\n1\. Who may change a visit\? The answer: Every planner\n2\. Does it plan by itself\?[^]*The Stories:\nst-1 [^]*Not here: Planning by itself/);
  assert.match(system, /never copy from such a line/);
  assert.deepEqual(refinement.stories.map(({ assumes, version }) => [assumes, version]), [[['q-1', 'q-2'], 1], [['q-1'], 1]]);
  assert.deepEqual(refinement.questions.map(({ finding, checkedBy }) => [finding, checkedBy]), [[undefined, undefined], [undefined, undefined], [undefined, undefined], ['“Visits: list of today” prints nothing', undefined], ['It is only how many people there are', refinement.reader], [undefined, undefined]]);

  const settled = (await call('POST', `/${id}/assume`, {})).body.refinement as Refinement;
  const page = (shown: Refinement, mayEdit = true) => storiesPage({ refinement: shown, mayEdit, mayStart: true, reads: true, open: new Set(), filter: 'all' });
  assert.match(wordsOn(page(settled)), /3 answers are named in no story .* Yes, every morning “Visits: list of today” prints nothing .* 1 answer asks for nothing to be built .* It is only how many people there are/);
  const only = { ...settled, questions: settled.questions.filter(({ id }) => ['q-1', 'q-2', 'q-4'].includes(id)) };
  assert.match(page(only), /1 answer asks for work that is in no story[^]*Add a story for it, or change the answer/);
  const looked = (await call('POST', `/${id}/questions/q-4`, { checked: true })).body.refinement as Refinement;
  assert.deepEqual([looked.questions[3].finding, looked.questions[3].checkedBy], [undefined, 'po']);
  const changed = (await call('POST', `/${id}/questions/q-5`, { state: 'answered', answer: 'Thirty, and each sees only their own' })).body.refinement as Refinement;
  assert.deepEqual([changed.questions[4].finding, changed.questions[4].checkedBy], [undefined, undefined]);

  checker.answers.answering = () => 'no answer at all';
  await call('POST', `/${id}/write`, { again: true });
  const without = await rested(id);
  assert.deepEqual([without.failure, without.stories[0].assumes, without.questions.some(({ finding, checkedBy }) => finding || checkedBy)], [null, ['q-1'], false]);
});

test('work that an answer asks for and no Story builds is added after a second look, to a Story or as one of its own', async t => {
  const checker = await modelStandIn();
  t.after(() => checker.close());
  const { operator: { call, drop, rested }, model } = await agency(t, { checker: { ...settings(checker.url), model: 'thinks' } });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'conversation.txt', 'Anna: the hours go to the ledger every night.');
  const more = (ask: string, proposal: string) => ({ ask, why: '', proposal, options: [], weight: 'normal', evidence: [] });
  model.answers.essence = given => {
    const said = plannerAnswers.essence(given) as { questions: object[] };
    return { ...said, questions: [...said.questions, more('Is the list printed?', 'Yes, every morning'), more('Who gets a copy?', 'The driver, by mail'), more('Does the driver hear of a change?', 'Yes, in the same mail'), more('Is an empty day shown?', 'Yes'), more('Who signs it off?', 'The lead')] };
  };
  await call('POST', `/${id}/read`);
  await rested(id);
  checker.answers.answering = ({ text }) => ({ answers: [...text.matchAll(/^(\d+)\. /gm)].map(([, number]) => ({ number: Number(number), asks: '', stories: [], follows: 'nobody', because: 'Nothing does this' })) });
  const place = (number: number, given: object) => ({ number, story: 'none', words: '', missing: 'Something', addTo: 'none', epic: 'e-1', title: '', kind: 'crud', check: 'It is there', ...given }), copy = { title: 'Copy: a mail for the driver', kind: 'external-write' };
  checker.answers.adding = () => ({ answers: [
    place(1, { story: 'st-1', words: 'A visit without a technician' }),
    place(2, { missing: 'A print of the list', addTo: 'st-1', check: 'The planner prints the list of st-1' }),
    place(3, { ...copy, missing: 'A mail to the driver', check: 'The driver gets the list by mail' }),
    place(4, { ...copy, missing: 'A mail when it changes', check: 'The driver gets a mail when a visit moves' }),
    place(5, { addTo: 'st-1', check: 'An empty day says so' }),
    place(6, {}),
  ] });
  await call('POST', `/${id}/write`, {});
  const refinement = await rested(id), [visits, mail, ledger] = refinement.stories;
  assert.equal(refinement.failure, null);
  assert.match(checker.asked.find(({ name }) => name === 'adding')!.text, /^The answers:\n1\. Who may change a visit\? The answer: Every planner\n[^]*The Epics:\n- e-1 Planning: [^]*The Stories:\nst-1 /);
  assert.deepEqual([visits.id, mail.id, ledger.id, refinement.stories.length, mail.written, visits.version, mail.version], ['st-1', 'st-3', 'st-2', 3, true, 2, 1]);
  assert.deepEqual([visits.assumes, mail.assumes], [['q-1', 'q-2', 'q-6', 'q-3'], ['q-4', 'q-5', 'q-1']], 'they go by the answers, also when the model that writes names none');
  assert(visits.acceptance.includes('The planner prints the list of “Visits: list of today”'), 'without the id the model gave');
  assert.deepEqual([visits.fills, mail.fills], [[{ what: 'A print of the list', usedBy: 'q-3' }], [{ what: 'A mail to the driver', usedBy: 'q-4' }, { what: 'A mail when it changes', usedBy: 'q-5' }]], 'one Story for what gets the same title');
  assert.deepEqual(refinement.questions.map(({ finding }) => finding), [undefined, undefined, undefined, undefined, undefined, undefined, 'Nothing does this']);
  assert.match(model.asked.filter(({ name }) => name === 'stories').at(-1)!.text, /The answer to q-4 and q-5 asks for it, and no Story did it yet: A mail to the driver; A mail when it changes\. It must hold that: The driver gets the list by mail The driver gets a mail when a visit moves$/m);

  const settled = (await call('POST', `/${id}/assume`, {})).body.refinement as Refinement;
  const page = storiesPage({ refinement: settled, mayEdit: true, mayStart: true, reads: true, open: new Set(), filter: 'all' });
  assert.match(wordsOn(page), /1 answer asks for work that is in no story .* Who signs it off\? .* 3 answers asked for work that was in no story, now added A print of the list Asked for in the answer to “Is the list printed\?”, now in Visits: list of today/);
  assert.equal(checker.asked.filter(({ name }) => name === 'adding').length, 1);
});

test('a second look that names a Story and still gives the missing work a place of its own adds that work', async t => {
  const checker = await modelStandIn();
  t.after(() => checker.close());
  const { operator: { call, drop, rested } } = await agency(t, { checker: { ...settings(checker.url), model: 'thinks' } });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  const second = { number: 1, story: 'st-1', words: 'A visit without a technician', missing: 'An export of the list', covers: [], epic: 'e-1', kind: 'crud', check: 'The planner gets the list as a file' };
  checker.answers.answering = () => ({ answers: [{ number: 1, asks: '', stories: [], follows: 'nobody', because: 'The list is shown and never exported' }] });
  const added = async (given: object) => { checker.answers.adding = () => ({ answers: [{ ...second, ...given }] }); await call('POST', `/${id}/write`, { again: true }); const { stories, questions } = await rested(id); return { filled: stories.flatMap(story => story.fills?.map(({ what }) => [story.id, what]) ?? []), open: questions.some(({ finding }) => finding) }; };

  assert.deepEqual(await added({ addTo: 'none', title: 'List: export to a file' }), { filled: [['st-3', 'An export of the list']], open: false });
  assert.deepEqual(await added({ addTo: 'st-1', title: '' }), { filled: [], open: false });
  assert.deepEqual(await added({ addTo: 'none', title: '' }), { filled: [], open: false });
});

test('work that is added for an answer is no longer a gap or left out, unless a person left it out', async t => {
  const checker = await modelStandIn();
  t.after(() => checker.close());
  const { operator: { call, drop, rested }, model } = await agency(t, { checker: { ...settings(checker.url), model: 'thinks' } });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  const thing = (what: string) => ({ what, why: 'It was said', evidence: [] }), asks = (ask: string, proposal: string) => ({ ask, why: '', proposal, options: [], weight: 'normal', evidence: [] });
  model.answers.essence = given => {
    const said = plannerAnswers.essence(given) as { questions: object[]; setAside: object[] };
    return { ...said, hidden: ['Hours to the ledger', 'Print of the list', 'Sign-off by the lead'].map(thing), setAside: [...said.setAside, thing('Mail to the driver')], questions: [said.questions[0], asks('Is the list printed?', 'Yes, every morning'), asks('Who gets a copy?', 'The driver, by mail'), asks('Who signs it off?', 'The lead')] };
  };
  model.answers.placing = () => ({ points: [] });
  checker.answers.answering = ({ text }) => ({ answers: [...text.matchAll(/^(\d+)\. /gm)].map(([, number]) => ({ number: Number(number), asks: '', stories: [], follows: 'nobody', because: 'Nothing does this' })) });
  const place = (number: number, given: object) => ({ number, story: 'none', words: '', addTo: 'none', epic: 'e-1', title: '', kind: 'crud', check: `Check ${number}`, ...given });
  checker.answers.adding = () => ({ answers: [
    place(1, { missing: 'The list on paper, a print', addTo: 'st-1', covers: ['h-2', 'x-1', 'h-1'] }),
    place(2, { missing: 'A copy', title: 'Copy: a mail for the driver', covers: ['x-2'] }),
    place(3, { missing: 'A button', title: 'Day: sign-off by the lead', covers: ['h-3', 'x-3'] }),
  ] });
  await call('POST', `/${id}/read`);
  await rested(id);
  const missing = async () => ((await call('GET', `/${id}/sheet`)).body as StorySheet).missing.map(point => point.id);
  const written = async (input: object) => { await call('POST', `/${id}/write`, input); const { stories, essence, questions } = await rested(id); return { covers: stories.map(story => [story.id, story.covers]), aside: essence!.setAside.map(({ what, keep, keptBy }) => [what, keep, ...keptBy ? [keptBy] : []]), open: questions.filter(({ finding }) => finding).map(({ ask }) => ask) }; };

  assert.deepEqual(await written({}), { covers: [['st-1', ['c-1', 's-1', 'h-2']], ['st-3', ['x-2']], ['st-4', ['h-3']], ['st-2', ['h-1']]], aside: [['Weather widget', false], ['Mail to the driver', true, 'q-3']], open: [] });
  assert.deepEqual(await missing(), []);
  assert.match(checker.asked.find(({ name }) => name === 'adding')!.text, /\n\nIn no Story:\n- h-2 Print of the list\n- h-3 Sign-off by the lead\n- x-1 Weather widget\n- x-2 Mail to the driver\n\nThe Epics:/);

  const added = checker.answers.adding;
  checker.answers.adding = () => ({ answers: [] });
  assert.deepEqual((await written({ again: true })).aside, [['Weather widget', false], ['Mail to the driver', false]], 'it is asked again when the work is divided again');
  assert.deepEqual(await missing(), ['h-2', 'h-3']);
  await call('POST', `/${id}/aside/h-3`, { keep: false });
  checker.answers.adding = added;
  assert.deepEqual(await written({ again: true }), { covers: [['st-1', ['c-1', 's-1', 'h-2']], ['st-3', ['x-2']], ['st-2', ['h-1']]], aside: [['Weather widget', false], ['Mail to the driver', true, 'q-3'], ['Sign-off by the lead', false]], open: ['Who signs it off?'] });
  assert.deepEqual(await missing(), []);
});

test('the Stories page opens with what is built and for whom, and many Epics start folded', () => {
  const epics = Array.from({ length: 5 }, (_, index) => ({ id: `e-${index + 1}`, title: `Epic ${index + 1}`, outcome: 'It works' }));
  const refinement = { id: 'rf-1', language: 'en', work: null, joined: true, questions: [], epics, stories: [], essence: { purpose: 'Planners see every visit', people: [{ name: 'Planner', needs: 'a list' }], core: [], screens: [], hidden: [], setAside: [] } };
  const page = (open: Set<string>, few = 5) => storiesPage({ refinement: { ...refinement, epics: epics.slice(0, few) }, mayEdit: true, mayStart: true, reads: true, open, filter: 'all' });
  const unfolded = (html: string) => html.match(/<details [^>]*id="epic-[^>]* open>/g)?.length ?? 0;
  assert.match(page(new Set()), /Planners see every visit[^]*Planner[^]*Epic 1/);
  assert.equal(unfolded(page(new Set())), 0);
  assert.equal(unfolded(page(new Set(['epic-e-2']))), 1);
  assert.equal(unfolded(page(new Set(), 3)), 3);
});

test('the last things the model wrote down stay in sight while it works, and a restart is told', () => {
  const work = { kind: 'read', step: 'context', startedAt: '2026-01-01T00:00:00Z', done: 1, of: 3, latest: 'Newest', trail: ['Oldest', 'Older'], storyId: '', restarts: 1 };
  const html = workNote({ refinement: { language: 'en', work }, mayEdit: true });
  assert.match(html, /Unfold restarted in between[^]*Newest[^]*Older[^]*Oldest/);
});

test('Stories that were cut too small become one that delivers all of it, and work on another system stays apart', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  const cut = (title: string, more = {}) => ({ title, kind: 'crud', worth: 'should', covers: [], files: [], ...more });
  model.answers.outline = () => ({ epics: [
    { title: 'Planning', outcome: 'A planner runs the day', stories: [cut('Visits: list', { covers: ['s-1'] }), cut('Visits: detail', { worth: 'must', files: ['src/pages/Visits.tsx'] }), cut('Visits: one field'), cut('Visits: form'), cut('Rights: roles'), cut('Setup: project', { kind: 'foundation' }), cut('Setup: page for a wrong address')] },
    { title: 'Ledger', outcome: 'Hours arrive by themselves', stories: [cut('Ledger: hours every night', { kind: 'external-write', covers: ['h-1'] })] },
  ] });
  model.answers.merging = () => ({ groups: [{ keep: 'st-1', join: ['st-2', 'st-3', 'st-4', 'st-8'], title: 'Visits: list, detail and form' }, { keep: 'st-6', join: ['st-7', 'st-2'], title: '' }] });
  await call('POST', `/${id}/write`, {});
  const { stories, epics, failure } = await rested(id);
  assert.equal(failure, null);
  assert.deepEqual(stories.map(story => story.id), ['st-1', 'st-5', 'st-6', 'st-8']);
  assert.deepEqual([stories[0].covers, epics.length], [['s-1'], 2]);
  assert.match(model.asked.find(({ name }) => name === 'merging')!.text, /8 Stories for 2 screens/);
});

test('a model that fails for a moment is asked again, and a refusal that stays is not', async t => {
  const model = await modelStandIn();
  t.after(() => model.close());
  const question = { name: 'joining', system: 'nobody can fill in', parts: [{ text: 'x' }], schema: { type: 'object' } };
  const patient = new StructuredModel(settings(model.url), { waits: [1, 1] });
  let left = 2;
  const flaky: typeof fetch = async (url, init) => { if (left) { left -= 1; return new Response('{"error":{"message":"overloaded"}}', { status: 503 }); } return fetch(url, init); };
  assert.deepEqual((await new StructuredModel(settings(model.url), { waits: [1, 1], fetch: flaky }).ask(question)).value, { missing: [] });
  let calls = 0;
  const count = (status: number): typeof fetch => async () => { calls += 1; return new Response('{"error":{"message":"no"}}', { status }); };
  await assert.rejects(new StructuredModel(settings(model.url), { waits: [1, 1], fetch: count(503) }).ask(question), { code: 'provider_error' });
  assert.equal(calls, 3);
  calls = 0;
  await assert.rejects(new StructuredModel(settings(model.url), { waits: [1, 1], fetch: count(401) }).ask(question), { code: 'key_rejected' });
  assert.equal(calls, 1);
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 20);
  await assert.rejects(new StructuredModel(settings(model.url), { waits: [60_000, 60_000], fetch: count(503) }).ask({ ...question, signal: stop.signal }), { code: 'stopped' });
  assert.deepEqual((await patient.ask(question)).value, { missing: [] });
});

test('an outage of minutes is waited out with longer pauses and told, and only a model that breaks on a file gives up sooner', async t => {
  const model = await modelStandIn();
  t.after(() => model.close());
  let calls = 0;
  const down: typeof fetch = async () => { calls += 1; return new Response('{"error":{"message":"overloaded"}}', { status: 503 }); };
  const waits = [1, 1, 1, 1, 1];
  const question = { name: 'joining', system: 'nobody can fill in', parts: [{ text: 'x' }], schema: { type: 'object' } };
  await assert.rejects(new StructuredModel(settings(model.url), { waits, fetch: down }).ask(question), { code: 'provider_error' });
  assert.equal(calls, 6);
  calls = 0;
  const withFile = { ...question, parts: [{ pdf: { name: 'a.pdf', content: Buffer.from('x') } }] };
  await assert.rejects(new StructuredModel(settings(model.url), { waits, fetch: down }).ask(withFile), { code: 'provider_error' });
  assert.equal(calls, 6, 'a model that is down says nothing about the file');
  calls = 0;
  const broken: typeof fetch = async () => { calls += 1; return new Response('{"error":{"message":"internal error"}}', { status: 500 }); };
  await assert.rejects(new StructuredModel(settings(model.url), { waits, fetch: broken }).ask(withFile), { code: 'file_refused' });
  assert.equal(calls, 3);
  const told: unknown[] = [];
  const back: typeof fetch = async (url, init) => calls++ < 4 ? down(url, init) : fetch(url, init);
  await new StructuredModel(settings(model.url), { waits, fetch: back }).ask({ ...question, onWait: waiting => told.push(waiting?.code ?? null) });
  assert.deepEqual(told.slice(0, 2), ['provider_error', null]);
  assert.equal(told.at(-1), null);
});

test('the page hears of a wait only when every question waits', async () => {
  const until = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();
  const asked: { onWait: NonNullable<Parameters<StructuredModel['ask']>[0]['onWait']>; answer: () => void }[] = [];
  const model = { model: 'm', ask: (question: Parameters<StructuredModel['ask']>[0]) => new Promise<StructuredAnswer>(resolve => { asked.push({ onWait: question.onWait!, answer: () => resolve({ value: {}, use: { inputTokens: 0, outputTokens: 0 } }) }); }) };
  const told: (string | undefined)[] = [];
  const refiner = new Refiner(model, { ...settings('http://model.example'), name: 'Stand-in', goesTo: '' } as RefinerSettings, () => {}, undefined, waiting => told.push(waiting?.code));
  const ask = (name: string) => (refiner as unknown as { ask(question: object): Promise<unknown> }).ask({ name, parts: [] });
  const both = [ask('one'), ask('two')];
  asked[0].onWait({ code: 'provider_error', until: until(40) });
  assert.deepEqual(told, []);
  asked[1].onWait({ code: 'provider_error', until: until(20) });
  assert.deepEqual(told, ['provider_error']);
  asked[1].onWait(null);
  assert.deepEqual(told, ['provider_error', undefined]);
  asked[1].onWait({ code: 'provider_error', until: until(2) });
  assert.equal(told.length, 2, 'a pause of two seconds is not worth a message');
  asked.forEach(({ answer }) => answer());
  await Promise.all(both);
});

test('a wait for the model says who it waits for and when it is asked again', () => {
  const now = Date.parse('2026-01-01T00:00:00Z');
  const work = { kind: 'write', step: 'divide', startedAt: '2026-01-01T00:00:00Z', done: 0, of: 1, latest: '', storyId: '', waiting: { code: 'provider_error', until: '2026-01-01T00:00:40Z' } };
  assert.match(workNote({ refinement: { language: 'en', reader: 'Opus', work }, mayEdit: true }, now), /Opus is not answering right now\.<\/strong> Unfold tries again by itself<span aria-hidden="true"> in 40 seconds<\/span>/);
  assert.match(workNote({ refinement: { language: 'en', reader: '', model: 'opus-model', work }, mayEdit: true }, now + 41_000), /opus-model [^]*<span aria-hidden="true"> now<\/span>/);
});

test('a refusal for money waits for a running answer, and is final only when nothing runs', async t => {
  const model = await modelStandIn();
  t.after(() => model.close());
  const question = { name: 'joining', system: 'nobody can fill in', parts: [{ text: 'x' }], schema: { type: 'object' } };
  const answer = '{"choices":[{"message":{"content":"{\\"missing\\":[]}"},"finish_reason":"stop"}]}';
  const spent = () => new Response('{"error":{"message":"Budget has been exceeded! Current cost: 9.9, Max budget: 10","type":"budget_exceeded"}}', { status: 400 });
  let release = () => {};
  let running = false, refused = 0;
  const reserving: typeof fetch = async () => {
    if (running) { refused += 1; return spent(); }
    running = true;
    const body = new ReadableStream({ start: stream => { release = () => { running = false; stream.enqueue(new TextEncoder().encode(answer)); stream.close(); }; } });
    return new Response(body, { headers: { 'content-type': 'application/json' } });
  };
  const shared = new StructuredModel(settings(model.url), { waits: [1, 1], fetch: reserving });
  const first = shared.ask(question);
  await new Promise(resolve => setTimeout(resolve, 5));
  const second = shared.ask(question);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(refused, 1);
  release();
  assert.deepEqual((await first).value, { missing: [] });
  await new Promise(resolve => setTimeout(resolve, 20));
  release();
  assert.deepEqual((await second).value, { missing: [] });
  let calls = 0;
  await assert.rejects(new StructuredModel(settings(model.url), { waits: [1, 1], fetch: async () => { calls += 1; return spent(); } }).ask(question), (error: Error & { code: string }) => ['budget_exceeded', 'spend_limit_reached'].includes(error.code) && /Go on later today or tomorrow/.test(error.message));
  assert.equal(calls, 2);
});

test('a used up spending limit says whose it is', async () => {
  const told = async (message: string) => {
    const refusal = async () => new Response(JSON.stringify({ error: { message, type: 'budget_exceeded', param: null, code: '429' } }), { status: 429 });
    const model = new StructuredModel(settings('http://127.0.0.1:1/v1'), { waits: [1, 1], fetch: refusal });
    return model.ask({ name: 'joining', system: 'read', parts: [{ text: 'x' }], schema: {} }).then(() => '', (error: Error) => error.message.split(' at the model gateway')[0]);
  };
  assert.equal(await told('Budget has been exceeded! Team=planning-readers Current cost: 30.04, Max budget: 30.0'), 'The spending limit of the team “planning-readers”');
  assert.equal(await told('Budget has been exceeded! Team=0f8fad5b-d9cb-469f-a165-70867728950e Current cost: 30.04, Max budget: 30.0'), 'The spending limit of the team that Unfold’s key belongs to');
  assert.equal(await told('ExceededBudget: User=anna@example.test over budget. Spend=1.0, Budget=0.01'), 'The spending limit of the person that Unfold’s key belongs to');
  assert.equal(await told('ExceededBudget: Key over 1d budget. Spend=2.0, Budget=1.0'), 'The spending limit of Unfold’s own key');
  assert.equal(await told('Budget has been exceeded'), 'A spending limit');
});

test('twelve questions at once get through a gateway that has room for two, even before the first one answers', async t => {
  const model = await modelStandIn();
  t.after(() => model.close());
  let out = 0, refused = 0;
  const narrow: typeof fetch = async () => {
    if (out >= 2) { refused += 1; return new Response('{"error":{"message":"Budget has been exceeded! Current cost: 9.9, Max budget: 10","type":"budget_exceeded"}}', { status: 400 }); }
    out += 1;
    await new Promise(resolve => setTimeout(resolve, 30));
    out -= 1;
    return Response.json({ choices: [{ message: { content: '{"missing":[]}' }, finish_reason: 'stop' }] });
  };
  const shared = new StructuredModel(settings(model.url), { waits: [1, 1], fetch: narrow });
  const answers = await Promise.all(Array.from({ length: 12 }, () => shared.ask({ name: 'joining', system: '', parts: [{ text: 'x' }], schema: {} })));
  assert.equal(answers.length, 12);
  assert(refused >= 10 && refused < 80, String(refused));
  let calls = 0;
  const empty = new StructuredModel(settings(model.url), { waits: [1, 1], fetch: async () => { calls += 1; return new Response('{"error":{"message":"Budget has been exceeded!","type":"budget_exceeded"}}', { status: 400 }); } });
  const failed = await Promise.allSettled(Array.from({ length: 12 }, () => empty.ask({ name: 'joining', system: '', parts: [{ text: 'x' }], schema: {} })));
  assert(failed.every(({ status }) => status === 'rejected'));
  assert(calls < 40, String(calls));
});

test('a model that takes two questions at once answers all twelve, and rests as long as it asks', async () => {
  let out = 0, refused = 0;
  const busy = (header?: string) => new Response('{"error":{"message":"Max parallel requests reached for key 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}}', { status: 429, headers: header ? { 'retry-after': header } : {} });
  const answer = () => Response.json({ choices: [{ message: { content: '{"missing":[]}' }, finish_reason: 'stop' }] });
  const narrow: typeof fetch = async () => {
    if (out >= 2) { refused += 1; return busy('60'); }
    out += 1;
    await new Promise(resolve => setTimeout(resolve, 20));
    out -= 1;
    return answer();
  };
  const question = { name: 'joining', system: '', parts: [{ text: 'x' }], schema: {} };
  const shared = new StructuredModel(settings('http://model.example'), { waits: [1, 1], fetch: narrow });
  assert.equal((await Promise.all(Array.from({ length: 12 }, () => shared.ask({ ...question })))).length, 12);
  assert(refused >= 10, String(refused));
  let calls = 0;
  const times: number[] = [];
  const resting = new StructuredModel(settings('http://model.example'), { waits: [1, 1], fetch: async () => { calls += 1; times.push(Date.now()); return calls === 1 ? busy('0.2') : answer(); } });
  await resting.ask({ ...question });
  assert(times[1] - times[0] >= 190, String(times[1] - times[0]));
  calls = 0;
  const never = new StructuredModel(settings('http://model.example'), { waits: [1, 1], fetch: async () => { calls += 1; return busy(); } });
  const all = await Promise.allSettled(Array.from({ length: 6 }, () => never.ask({ ...question })));
  assert(all.every(result => result.status === 'rejected' && result.reason.code === 'rate_limited'));
  assert(calls <= 36, String(calls));
});

test('a question with a PDF that a gateway refuses in its own words counts as a refused file', async () => {
  const parts = [{ text: 'x' }, { pdf: { name: 'a.pdf', content: Buffer.from('%PDF') } }];
  const answering = (status: number, message: string, count = { calls: 0 }) => ({ count, model: new StructuredModel(settings('http://model.example'), { waits: [1, 1], fetch: async () => { count.calls += 1; return Response.json({ error: { message } }, { status }); } }) });
  const ask = (model: StructuredModel, given: typeof parts | { text: string }[] = parts) => model.ask({ name: 'facts', system: '', parts: given, schema: {} });
  await assert.rejects(ask(answering(400, 'Failed to deserialize the JSON body into the target type: messages[1]: data did not match any variant of untagged enum MessageContent').model), { code: 'file_refused' });
  await assert.rejects(ask(answering(401, 'Invalid API key').model), { code: 'key_rejected' });
  const broken = answering(500, 'Internal server error');
  await assert.rejects(ask(broken.model), { code: 'file_refused' });
  assert.equal(broken.count.calls, 3, 'a failure that may pass is tried again first');
  await assert.rejects(ask(answering(400, 'Failed to deserialize').model, [{ text: 'x' }]), { code: 'refused' });
});

test('what is set aside says what comes instead only when that rests on what stays', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  const before = plannerAnswers.essence;
  model.answers.essence = asked => ({ ...before(asked) as object, setAside: [{ what: 'Route map', why: 'For later', instead: 'The planner sees every visit in a list', evidence: [] }, { what: 'Weather', why: 'Nobody asked', instead: 'Customers call us', evidence: [] }, { what: 'Dark mode', why: 'Decoration', instead: '', evidence: [] }] });
  await call('POST', `/${id}/read`);
  const { essence } = await rested(id);
  assert.deepEqual(essence!.setAside.map(entry => entry.instead), ['The planner sees every visit in a list', undefined, undefined]);
});

test('the name of a person stands apart from their part in the work, and only when the material holds it', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const people = [{ name: 'Planner (Anna)', who: ['Anna', 'Zoë'], needs: 'one list of today' }, { name: 'Bookkeeper', who: ['Ann'], needs: 'hours that are right' }, { name: 'Anna', who: ['Anna'], needs: 'less to type' }, { name: 'Technician', who: [], needs: 'a route' }];
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, people });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'conversation.txt', 'Anna: the hours go to the ledger every night.');
  await call('POST', `/${id}/read`);
  const refinement = await rested(id);
  assert.deepEqual(refinement.essence!.people, [{ name: 'Planner', who: ['Anna'], needs: 'one list of today' }, { name: 'Bookkeeper', needs: 'hours that are right' }, { name: 'Anna', needs: 'less to type' }, { name: 'Technician', needs: 'a route' }]);
  assert.match(wordsOn(questionsPage({ refinement, mayEdit: true, mayStart: true, reads: true, open: new Set() })), /People 4 Planner one list of today Anna Bookkeeper/);
  await call('POST', `/${id}/write`, {});
  await rested(id);
  assert.match(model.asked.find(({ name }) => name === 'outline')!.text, /People:\n- Planner \(Anna\): one list of today\n- Bookkeeper: hours that are right\n/);
});

test('a long text ends at a whole word, and a reading is dated when it is done', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  const before = plannerAnswers.essence;
  const long = 'surcharge rules per contract, '.repeat(40);
  model.answers.essence = asked => ({ ...before(asked) as object, hidden: [{ what: 'Surcharges per contract and the paper logbook '.repeat(8).trim(), why: long, evidence: [] }] });
  const { body } = await call('POST', `/${id}/read`);
  const { essence, readAt } = await rested(id);
  assert.equal(essence!.hidden[0].what.length, 367);
  assert.match(essence!.hidden[0].why, / (surcharge|rules|per|contract)…$/);
  assert.ok(essence!.hidden[0].why.length <= 600);
  assert.ok(readAt > body.refinement.work.startedAt);
});

test('a text with letters that the material does not use is written again, and only that text', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  const before = plannerAnswers.essence;
  model.answers.essence = asked => ({ ...before(asked) as object, purpose: 'The biggest customer组 sees every visit', core: ['A planner算 calculates nothing', 'Visits are in one list'] });
  model.answers.spelling = ({ text }) => text.includes('2. ') ? ({ texts: [{ number: '1', text: 'The biggest customer group sees every visit' }, { number: '2', text: 'Still算 wrong' }, { number: '9', text: 'Nothing asked for this' }] }) : { texts: [{ number: '1', text: 'A planner calculates nothing' }] };
  await call('POST', `/${id}/read`);
  const { essence, failure } = await rested(id);
  assert.equal(failure, null);
  assert.equal(essence!.purpose, 'The biggest customer group sees every visit');
  assert.deepEqual(essence!.core, ['A planner calculates nothing', 'Visits are in one list']);
  const asked = model.asked.filter(({ name }) => name === 'spelling');
  assert.deepEqual(asked.map(({ text }) => text), ['1. "The biggest customer组 sees every visit"\n2. "A planner算 calculates nothing"', '1. "A planner算 calculates nothing"'], 'what is still wrong is asked once more by itself');
});

test('letters that the material uses itself and quotes are left alone', () => {
  assert.equal(foreignTo(['Клиент wil een lijst'])('Клиент'), false);
  assert.equal(foreignTo(['A list'])('Клиент'), true);
  assert.equal(foreignTo(['A list'])('Café, 5 µm, € 12'), false);
  assert.deepEqual(spotsIn({ quote: '組', facts: [{ point: '組', path: '組' }] }, foreignTo([])).map(({ text }) => text), ['組']);
});

test('a question asks for the room it needs, and for all of it when the answer was cut off', async () => {
  const rooms: number[] = [];
  const short: typeof fetch = async (_url, init) => {
    rooms.push(JSON.parse(String(init?.body)).max_tokens);
    const whole = rooms.length > 1;
    return Response.json({ choices: [{ message: { content: whole ? '{"missing":[]}' : '{"missing":[' }, finish_reason: whole ? 'stop' : 'length' }] });
  };
  const roomy = { ...settings('http://model.example'), outputTokens: 64_000 };
  await new StructuredModel(roomy, { fetch: short }).ask({ name: 'joining', system: '', parts: [{ text: 'x' }], schema: {} });
  assert.deepEqual(rooms, [16_000, 64_000]);
  rooms.length = 0;
  await assert.rejects(new StructuredModel(roomy, { fetch: short }).ask({ name: 'outline', system: '', parts: [{ text: 'x' }], schema: {} }), { code: 'cut_off' });
  assert.deepEqual(rooms, [64_000]);
});

test('a question that says what it needs gets twice that once, unless the model thinks first', async () => {
  const roomy = { ...settings('http://model.example'), outputTokens: 64_000 };
  const question = { name: 'quotes', system: '', parts: [{ text: 'x' }], schema: {}, room: 500 };
  const rooms: number[] = [];
  const cut = (message: object): typeof fetch => async (_url, init) => {
    rooms.push(JSON.parse(String(init?.body)).max_tokens);
    return Response.json({ choices: [{ message: { content: `{"quotes":[{"quote":"${'long '.repeat(1000)}`, ...message }, finish_reason: 'length' }] });
  };
  await assert.rejects(new StructuredModel(roomy, { fetch: cut({}) }).ask(question), { code: 'cut_off' });
  assert.deepEqual(rooms.splice(0), [500, 1000]);
  const thinking = new StructuredModel(roomy, { fetch: cut({ reasoning_content: 'Let me see' }) });
  await assert.rejects(thinking.ask(question), { code: 'cut_off' });
  assert.deepEqual(rooms.splice(0), [500, 64_000]);
  await assert.rejects(thinking.ask(question), { code: 'cut_off' });
  assert.deepEqual(rooms.splice(0), [16_000, 64_000], 'a model that thought once keeps its room');
  await assert.rejects(new StructuredModel(roomy, { fetch: cut({ content: '' }) }).ask(question), { code: 'cut_off' });
  assert.deepEqual(rooms.splice(0), [500, 64_000], 'room that went to no text went to thinking');
  await assert.rejects(new StructuredModel({ ...roomy, effort: 'high' }, { fetch: cut({}) }).ask(question), { code: 'cut_off' });
  assert.deepEqual(rooms, [16_000, 64_000]);
});

test('an answer that keeps repeating itself is broken off and asked for once more', async () => {
  let asked = 0, closed = 0, sent = 0;
  const endless = (field: string) => new Response(new ReadableStream({
    pull(controller) { sent += 1; controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { [field]: 'the van goes out and the van comes back, ' } }] })}\n\n`)); },
    cancel() { closed += 1; },
  }), { headers: { 'content-type': 'text/event-stream' } });
  const good = () => Response.json({ choices: [{ message: { content: '{"quotes":[]}' }, finish_reason: 'stop' }] });
  const question = { name: 'quotes', system: '', parts: [{ text: 'x' }], schema: {} };
  for (const field of ['content', 'reasoning_content']) {
    asked = 0; closed = 0; sent = 0;
    const model = new StructuredModel(settings('http://model.example'), { fetch: async () => (asked += 1) === 1 ? endless(field) : good() });
    assert.deepEqual((await model.ask(question)).value, { quotes: [] });
    assert.deepEqual([asked, closed], [2, 1], 'the first answer is closed, so the model stops writing');
    assert(sent < 60);
  }
  await assert.rejects(new StructuredModel(settings('http://model.example'), { fetch: async () => endless('content') }).ask(question), { code: 'bad_reply' });
});

test('a list whose entries look alike does not count as repeating', () => {
  const list = (count: number, pretty?: number) => JSON.stringify({ points: Array.from({ length: count }, (_, index) => ({ number: String(index + 1), story: '', epic: 'new', quote: '' })) }, null, pretty);
  assert.equal(repeatsItself(list(200)), false);
  assert.equal(repeatsItself(list(200, 2)), false);
  assert.equal(repeatsItself(`${list(3)}${'\n'.repeat(1300)}`), true);
  assert.equal(repeatsItself(`${list(3)}${'and so on, '.repeat(30)}`), false);
  assert.deepEqual([goesRound(list(400)), goesRound(list(400, 2))], [false, false]);
  const checks = Array.from({ length: 80 }, (_, index) => `The list shows visit ${index} of the planner when the planner opens the list of ${['today', 'tomorrow'][index % 2]}`);
  assert.deepEqual([repeatsItself(JSON.stringify(checks)), goesRound(JSON.stringify(checks))], [false, true], 'the same sentence with another number does');
});

test('the prototype stands next to what was said where both have words, with the way to its question', () => {
  const both = [{ path: 'app.tsx', quote: 'a year later' }, { path: 'talk.txt', quote: 'every quarter' }];
  const refinement = { id: 'rf-1', language: 'en', work: null, stories: [], facts: [], materials: [{ path: 'app.tsx', origin: 'prototype' }, { path: 'talk.txt', origin: 'context' }], questions: [{ id: 'q-1', ask: 'How often?', why: 'It moves the work', proposal: 'Every quarter', options: [], weight: 'high', state: 'open', answer: '', evidence: [both[1]] }], essence: { purpose: 'Checks', people: [], core: [], screens: [], setAside: [], hidden: [{ id: 'h-1', what: 'Next check by size', why: 'Large ones go more often', evidence: both }, { id: 'h-2', what: 'Mail', why: 'It was said', evidence: [both[1]] }] } };
  assert.deepEqual(differences(refinement).map((entry: { id: string }) => entry.id), ['h-1']);
  const html = questionsPage({ refinement, mayEdit: true, open: new Set<string>() });
  assert.match(html, /id="q-1"[^]*data-id="h-1"[^]*See the prototype next to what was said[^]*The prototype<[^]*a year later[^]*What was said<[^]*every quarter[^]*data-id="q-1"[^]*Go to the question about this/);
  assert.equal(html.match(/id="h-1"/g)?.length, 2);
});

test('what the client said about time and money is kept only with their own words, and no amount is made up', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'talk.txt', 'Anna: we must be over before 1 March 2028. I had sixty to seventy thousand in mind. Some orders get lost. An order is 90 euros. The old package goes from 2,000 to 3,500 a year.');
  const heard = (about: string, says: string, quote: string, more = {}, path = 'talk.txt') => ({ about, says, firm: false, date: '', from: 0, to: 0, evidence: [{ path, quote }], ...more });
  model.answers.heard = () => ({ heard: [
    heard('deadline', 'It has to work before 1 March 2028', 'before 1 March 2028', { firm: true, date: '2028-03-01', from: 5 }),
    heard('deadline', 'A day that does not exist', 'before 1 March 2028', { date: '2028-02-31' }),
    heard('budget', 'Sixty to seventy thousand euros', 'sixty to seventy thousand', { from: 70_000, to: 60_000 }),
    heard('worth', 'Some orders get lost', 'Some orders get lost'),
    heard('worth', 'An order that gets lost is 90 euros', 'An order is 90 euros', { from: 90, to: 90 }),
    heard('worth', 'The old package gets more expensive', 'from 2,000 to 3,500 a year', { from: 2_000, to: 3_500 }),
    heard('budget', 'A hundred thousand', 'a hundred thousand', { from: 100_000, to: 100_000 }),
    heard('budget', 'Words of the prototype', 'All visits of today', { from: 1 }, 'src/pages/Visits.tsx'),
  ] });
  await call('POST', `/${id}/read`);
  const refinement = await rested(id);
  assert.deepEqual(refinement.heard!.map(({ about, firm, date, fromCents, toCents }) => [about, firm, date, fromCents, toCents]), [
    ['deadline', true, '2028-03-01', null, null], ['deadline', false, '', null, null], ['budget', false, '', 6_000_000, 7_000_000], ['worth', false, '', null, null], ['worth', false, '', null, null], ['worth', false, '', 200_000, 350_000],
  ], 'an amount that is not for a year is no worth to count with');
  assert.match(questionsPage({ refinement, mayEdit: true, open: new Set<string>() }), /When<[^]*before 1 March 2028[^]*Budget<[^]*Not settled yet[^]*sixty to seventy thousand/);
  assert.deepEqual((await call('GET', `/${id}/sheet`)).body.heard, refinement.heard);
});

test('the day of a deadline is the one the client named, and never the day of the talk', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'talk.txt', 'Friday 4 June 2027. Anna: the lease ends on 1 March. We open before 15 May 2028. It has to work before the summer. The board wants it by Christmas.');
  const deadline = (says: string, quote: string, date: string) => ({ about: 'deadline', says, firm: true, date, from: 0, to: 0, evidence: [{ path: 'talk.txt', quote }] });
  model.answers.heard = () => ({ heard: [
    deadline('They have to be out before the lease ends', 'the lease ends on 1 March', '2027-06-04'),
    deadline('It works before 15 May 2028', 'We open before 15 May 2028', '2020-06-04'),
    deadline('It has to work before the summer', 'It has to work before the summer', '2020-06-04'),
    deadline('It has to be there by Christmas', 'The board wants it by Christmas', '2099-12-25'),
  ] });
  await call('POST', `/${id}/read`);
  assert.deepEqual((await rested(id)).heard!.map(({ date }) => date), ['2028-03-01', '2028-05-15', '', '2099-12-25']);
});

test('with several models nobody is chosen for a person, and a second one is offered only after the reading', async t => {
  const { app, model, operator: { call, drop } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  const store = new RefinementStore(app.app.store.db);
  const user = { id: 'u-1', name: 'Sam', role: 'operator' } as User;
  const reader = (name: string) => ({ name, goesTo: '', readChars: 100_000, parallel: 1, model: new StructuredModel(settings(model.url)) });
  const desk = new RefinementDesk({ store, reach: { reachedTenants: () => ['default'], mayEdit: () => true, project: () => ({ tenant: 'default', name: '', text: '' }), projectText: () => '' }, readers: [reader('Strong'), reader('Own')] });
  assert.throws(() => desk.read(user, id), /Choose which model reads it/);
  assert.equal(model.asked.length, 0);
  const page = (refinement: Refinement, chosen = '') => materialPage({ refinement, readers: desk.readers, runs: [], reader: chosen, mayEdit: true, reads: true, projects: [], sending: '', open: new Set<string>() });
  const readButton = (html: string) => /<button[^>]*data-action="refine-read"[^>]*>/.exec(html)![0];
  assert.doesNotMatch(page(store.get(id)!), / checked/);
  assert.match(readButton(page(store.get(id)!)), /disabled/);
  assert.doesNotMatch(readButton(page(store.get(id)!, 'Own')), /disabled/);
  assert.doesNotMatch(page(desk.read(user, id, { reader: 'Own' })), /Read it with Strong too/);
  await desk.settled(id);
  assert.match(page(store.get(id)!), /Read it with Strong too/);
  assert.equal(desk.read(user, id).reader, 'Own');
  await desk.settled(id);
});
