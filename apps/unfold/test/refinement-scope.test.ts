import test from 'node:test';
import assert from 'node:assert/strict';
import { blankStory } from '../src/refinement/refiner.ts';
import { RefinementStore } from '../src/refinement/store.ts';
import { sheetOf } from '../src/refinement/sheet.ts';
import type { Refinement, Story, StorySheet } from '../src/refinement/types.ts';
import { pairNews, readyStories } from '../public/core/refine.js';
import { changedLines } from '../public/core/refine-changes.js';
import { questionsPage } from '../public/screens/refine/questions.js';
import { wordsOn } from './words-support.mjs';
import { storiesPage } from '../public/screens/refine/stories.js';
import { alike, calledShort, gaps, pointsToDeliver, withoutCircles } from '../public/core/refine-scope.js';
import { modelStandIn, plannerAnswers } from './refiner-stand-in.ts';
import { zipOf, planner, settings, agency, written } from './refinement-support.ts';

test('questions that say the same become one, few are heavy, and a point stands in one list', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const ask = (text: string, proposal: string) => ({ ask: text, why: 'It decides the screens.', proposal, options: [proposal.toUpperCase(), 'Something else'], weight: 'high', evidence: [] });
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object,
    hidden: [{ what: 'Client portal', why: 'It was named', evidence: [] }, { what: 'Hours to the ledger', why: 'It was said', evidence: [] }], setAside: [{ what: 'The client portal', why: 'It is for later', evidence: [] }],
    questions: [ask('What happens when a technician has no photo app?', 'They add the photo later'), ask('What happens when a technician has no signature app?', 'They add the signature later'), ask('Who may change the price of a visit?', 'Only the lead'), ask('Who may change the time of a visit?', 'Every planner'), ask('Which ledger is it?', 'The one they use now'), ask('Is there an app for the road?', 'No, the browser'), ask('How long are visits kept?', 'Seven years')] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  const { questions, essence } = await rested(id);
  assert.equal(questions.length, 6);
  assert.match(questions[0].why, /no signature app\?$/, 'what was put together is still named');
  assert.deepEqual(questions.map(question => question.weight), ['high', 'high', 'high', 'high', 'normal', 'normal']);
  assert.deepEqual(questions[0].options, ['Something else']);
  assert.deepEqual(essence!.hidden.map(entry => entry.what), ['Hours to the ledger']);
  assert.deepEqual(essence!.setAside.map(entry => entry.what), ['The client portal']);
});

test('texts are alike by the words they share', () => {
  assert.equal(alike('Rights per role', 'rights, per role!'), 1);
  assert(alike('Rights per role', 'Rights per region') < 0.6);
  assert.equal(alike('', ''), 0);
});

test('what no Story delivers gets a place, and what still has none is shown', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, hidden: ['Hours to the ledger', 'Certificate as a file', 'Work without a connection', 'Surcharge at night'].map(what => ({ what, why: 'It was said', evidence: [] })) });
  model.answers.outline = () => ({ epics: [{ title: 'Planning', outcome: 'A planner runs the day', stories: [{ title: 'Visits: list of today', kind: 'crud', worth: 'must', covers: ['s-1 Visits', 'hours to the ledger'], files: [] }] }] });
  model.answers.placing = () => ({ points: [
    { point: 'h-2', story: '', epic: 'e-1', title: 'Certificate: made as a file', kind: 'logic', worth: 'must' },
    { point: 'h-3', story: 'st-1', epic: 'e-1', title: 'Visits: list of today', kind: 'crud', worth: 'must' },
    { point: 's-1', story: '', epic: 'e-1', title: 'Visits once more', kind: 'crud', worth: 'must' },
    { point: 'c-1', story: '', epic: 'e-1', title: 'Visits: give one to a technician', kind: 'crud', worth: 'must' },
  ] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const refinement = await rested(id);
  assert.deepEqual(refinement.stories.map(story => [story.id, story.covers]), [['st-1', ['s-1', 'h-1', 'h-3']], ['st-2', ['h-2']], ['st-3', ['c-1']]], 'a core point without a Story gets one');
  assert.deepEqual(gaps(refinement).map(point => point.what), ['Surcharge at night']);
  assert.deepEqual(gaps({ ...refinement, stories: refinement.stories.slice(0, 1), traced: undefined }).map(point => point.id), ['h-2', 'h-4'], 'Stories made before they named the core are not asked for it');
  const asked = model.asked.find(entry => entry.name === 'placing')!;
  assert.match(asked.text, /Points without a Story:\n- c-1 A planner gives every visit a technician\n- h-2 Certificate as a file\n- h-3 Work without a connection\n- h-4 Surcharge at night/);
  assert.match(model.asked.find(entry => entry.name === 'stories')!.text, /st-1 Visits: list of today\. It delivers: Visits; Hours to the ledger; Work without a connection/);
});

test('a point that an answer leaves out of the first version gets a place outside it, also when it is part of the core', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, core: ['A planner gives every visit a technician', 'A technician does the maintenance'], hidden: ['Maintenance: plan per year', 'Maintenance: parts in the van', 'Hours to the ledger', 'Certificate as a file', 'Surcharge at night'].map(what => ({ what, why: 'It was said', evidence: [] })) });
  model.answers.outline = () => ({ epics: [{ title: 'Planning', outcome: 'A planner runs the day', stories: [{ title: 'Visits: list of today', kind: 'crud', worth: 'must', covers: ['c-1', 's-1'], files: [] }] }] });
  const place = (point: string, title: string, leftOutBy = 'none') => ({ point, leftOutBy, story: '', epic: 'e-1', title, kind: 'crud', worth: 'must' });
  model.answers.placing = () => ({ points: [place('c-2', 'Maintenance: a year ahead', 'q-1'), place('h-1', 'Maintenance: a year ahead', 'q-1'), place('h-2', 'Maintenance: a year ahead', 'q-1'), place('h-3', 'Ledger: hours every night'), place('h-4', 'Certificate: made as a file'), place('h-5', 'Rates: surcharge at night')] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  const divided = async () => { await call('POST', `/${id}/write`, { again: true }); const refinement = await rested(id); assert.equal(refinement.failure, null); return refinement; };
  const outside = ({ stories }: Refinement) => stories.filter(({ heldBy }) => heldBy).map(({ title, covers, state, heldBy }) => [title, covers, state, heldBy]);
  await call('POST', `/${id}/questions/q-1`, { state: 'assumed' });
  assert(!outside(await divided()).some(([, covers]) => covers!.includes('c-2')), 'what we only assume never leaves the core out');
  await call('POST', `/${id}/questions/q-1`, { state: 'answered', answer: 'The first version is the planning. Maintenance comes a year later.' });
  const refinement = await divided();
  assert.deepEqual(outside(refinement), [['Maintenance: a year ahead', ['c-2', 'h-1', 'h-2'], 'left_out', 'q-1']], 'points of the same work stay together');
  assert.deepEqual(gaps({ ...refinement, traced: true }), []);
  assert.match(model.asked.findLast(({ name }) => name === 'placing')!.text, /Maintenance comes a year later/);
});

test('what of the prototype is in no Story is for a person to add or to leave out, and nothing is left out without a word', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, hidden: ['Hours to the ledger', 'Hours to the payroll'].map(what => ({ what, why: 'It was said', evidence: [] })) });
  model.answers.outline = () => ({ epics: [{ title: 'Planning', outcome: 'A planner runs the day', stories: [{ title: 'Visits: list of today', kind: 'crud', worth: 'must', covers: ['s-1'], files: [] }, { title: 'Ledger: hours every night', kind: 'crud', worth: 'should', covers: ['h-1'], files: [] }] }] });
  model.answers.placing = () => ({ points: [] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  await rested(id);
  const sheet = async () => (await call('GET', `/${id}/sheet`)).body as StorySheet, missing = async () => (await sheet()).missing.map(point => point.id);
  const aside = async (entry: string, keep: boolean) => (await call('POST', `/${id}/aside/${entry}`, { keep })).body.refinement as Refinement;
  assert.deepEqual(await missing(), ['c-1', 'h-2']);
  assert.equal((await call('POST', `/${id}/aside/c-1`, { keep: false })).status, 404, 'the goal cannot do without the core');
  assert.equal((await call('POST', `/${id}/aside/s-1`, { keep: false })).status, 404, 'a Story delivers this');

  const out = await aside('h-2', false);
  assert.deepEqual(out.essence!.setAside.at(-1), { id: 'x-2', point: 'h-2', what: 'Hours to the payroll', why: '', evidence: [], keep: false, chosenBy: 'po' });
  assert.deepEqual(await missing(), ['c-1']);
  const back = await aside('x-2', true);
  assert.deepEqual([back.essence!.setAside.length, pointsToDeliver(back.essence).map(point => point.id)], [2, ['s-1', 'h-1', 'h-2']], 'it is itself again, once');
  assert.deepEqual([(await aside('h-2', false)).essence!.setAside.length, await missing()], [2, ['c-1']]);
  const page = storiesPage({ refinement: await rested(id), mayEdit: true, mayStart: true, open: new Set(), filter: 'all' });
  assert.match(page, /1 point of the prototype is in no story/);
  assert.doesNotMatch(page, /Leave it out/);

  await call('POST', `/${id}/decide`, { stories: ['st-2'], state: 'left_out' });
  assert.deepEqual([await missing(), (await sheet()).leftOut.map(({ title, epic, why }) => [title, epic.title, why])], [['c-1'], [['Ledger: hours every night', 'Planning', '']]], 'what a person left out was not forgotten');
  assert.deepEqual((await call('POST', `/${id}/decide`, { stories: ['st-2'], state: 'proposed' })).body.refinement.stories[1].leftOutBy, undefined);
  assert.deepEqual((await sheet()).leftOut, []);

  await call('POST', `/${id}/wishes`, { asideId: 'x-2' });
  await rested(id);
  const taken = (await call('POST', `/${id}/wishes/w-1`, { state: 'taken' })).body.refinement as Refinement;
  assert.deepEqual([taken.stories.at(-2)!.covers, gaps(taken).map(point => point.id)], [['h-2'], ['c-1']], 'a wish about it delivers the point itself');
});

test('a Story that was the same work twice, or about something set aside, is not named as left out', async t => {
  const { operator: { call }, id, app } = await written(t);
  await call('POST', `/${id}/decide`, { stories: ['st-2'], state: 'left_out' });
  const store = new RefinementStore(app.app.store.db), named = (change: Partial<Refinement>) => sheetOf({ ...store.get(id)!, ...change }).leftOut.map(story => story.title);
  const twice = { id: 'cl-1', kind: 'same_work', stories: [{ id: 'st-1', version: 1, words: '' }, { id: 'st-2', version: 1, words: '' }], because: '', change: 'st-2', proposal: '' } as const;
  const { essence, epics } = store.get(id)!;
  assert.deepEqual([named({}), named({ clashes: [{ ...twice, stories: [...twice.stories] }] })], [['Ledger: hours every night'], []]);
  assert.deepEqual(named({ essence: { ...essence!, setAside: [{ id: 'x-1', what: 'Ledger', why: '', evidence: [], keep: false }] }, epics }), []);
});

test('work on what was set aside is left out in sight until a person brings it back', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.essence = async asked => { const essence = await plannerAnswers.essence(asked) as { screens: object[] }; return { ...essence, screens: [...essence.screens, { name: 'Weather', does: 'Shows rain', evidence: [] }] }; };
  model.answers.outline = async asked => { const { epics } = await plannerAnswers.outline(asked) as { epics: { stories: object[] }[] }; epics[0].stories.push({ title: 'Weather: widget on the visits', kind: 'dashboard', worth: 'must', covers: ['s-2'], files: [] }); return { epics }; };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const refinement = await rested(id);
  assert.equal(refinement.failure, null);
  assert.deepEqual(refinement.stories.map(story => [story.title, story.state, story.written]), [['Visits: list of today', 'proposed', true], ['Weather: widget on the visits', 'left_out', false], ['Ledger: hours every night', 'proposed', true]]);
  assert.equal(model.asked.some(entry => entry.name === 'placing'), false, 'a screen that was set aside asks for no Story');
  const page = storiesPage({ refinement, mayEdit: true, mayStart: true, open: new Set(), filter: 'all' });
  assert.match(page, /1 story is left out, because it is about something that was set aside/);
});

test('work that an open question leaves out of the first version stays out of the Stories until a person brings it back', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.outline = async asked => {
    const { epics } = await plannerAnswers.outline(asked) as { epics: { stories: Record<string, unknown>[] }[] };
    epics[0].stories[0].leftOutBy = 'q-1';
    epics[1].stories[0].leftOutBy = 'q-1';
    return { epics };
  };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'conversation.txt', 'Anna: the hours go to the ledger every night.');
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const divided = await rested(id);
  assert.equal(divided.failure, null);
  assert.deepEqual(divided.stories.map(story => [story.title, story.state, story.written, story.heldBy]), [['Visits: list of today', 'proposed', true, undefined], ['Ledger: hours every night', 'left_out', false, 'q-1']], 'the core is never left out by a question');
  assert.equal(model.asked.some(({ name }) => name === 'placing'), false);
  assert.match(model.asked.find(({ name }) => name === 'stories')!.text, /Not in the first version, because of the answer to a question:\n- Ledger: hours every night \(q-1\)/);
  const page = (refinement: Refinement) => storiesPage({ refinement, mayEdit: true, mayStart: true, reads: true, open: new Set(), filter: 'all' });
  assert.match(page(divided), /1 story is not in the first version, and not in the amount/);
  assert.match(page(divided), /nobody confirmed it yet/);

  const answered = (await call('POST', `/${id}/questions/q-1`, { state: 'answered', answer: 'Do it at once' })).body.refinement as Refinement;
  assert.equal(answered.stories[1].state, 'left_out', 'an answer never moves a Story by itself');
  assert.match(page(answered), /This answer changed after the work was divided/);
  assert.deepEqual(((await call('GET', `/${id}/sheet`)).body as StorySheet).leftOut.map(({ title, why }) => [title, why]), [['Ledger: hours every night', 'Do it at once']]);

  const back = (await call('POST', `/${id}/decide`, { stories: ['st-2'], state: 'proposed' })).body.refinement as Refinement;
  assert.deepEqual([back.stories[1].state, back.stories[1].heldBy, back.stories[1].outdated], ['proposed', undefined, false]);
  assert.match(page(back), /1 story has only a title/);
  await call('POST', `/${id}/write`, {});
  assert.equal((await rested(id)).stories[1].written, true);
});

test('the screen the model names decides what is set aside, and what rests on it goes along', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const quote = 'All visits of today', path = 'src/pages/Visits.tsx';
  model.answers.essence = async asked => {
    const essence = await plannerAnswers.essence(asked) as { screens: object[]; hidden: object[] };
    return { ...essence, screens: [...essence.screens, { name: 'Weather', does: 'Shows rain', evidence: [] }, { name: 'Stock', does: 'Counts parts', evidence: [] }],
      hidden: [...essence.hidden, { what: 'Forecast from a weather service', why: 'It is made up', evidence: [{ path, quote }] }, { what: 'Hosting', why: 'It has to run', evidence: [{ path, quote }] }],
      setAside: [{ what: 'The weather with rain and wind for the week, and a forecast', screen: 'Weather', why: 'Nobody asked', instead: '', evidence: [{ path, quote: quote.toUpperCase() }] }, { what: 'Colours of parts', screen: '', why: 'Decoration', instead: '', evidence: [] }, { what: 'Prices seen by the office', screen: 'Stock', why: 'Later', instead: '', evidence: [] }] };
  };
  model.answers.outline = async asked => { const { epics } = await plannerAnswers.outline(asked) as { epics: { stories: object[] }[] }; epics[0].stories.push({ title: 'Outlook for the planner', kind: 'dashboard', worth: 'must', covers: ['Weather'], files: [] }); return { epics }; };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const { essence, stories } = await rested(id);
  const hidden = essence!.hidden.map(({ what }) => what);
  assert.equal(hidden.includes('Forecast from a weather service'), false);
  assert.equal(hidden.includes('Hosting'), true, 'one sentence can say two things');
  const names = pointsToDeliver(essence!).map(({ what }: { what: string }) => what);
  assert.deepEqual([names.includes('Weather'), names.includes('Stock')], [false, true], 'a part does not take a screen along, also when the model names one it is not about');
  assert.equal(stories.find(story => story.title === 'Outlook for the planner')!.state, 'left_out');
});

test('what nobody said becomes one question that both Stories go by', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.stories = async asked => {
    const { stories } = await plannerAnswers.stories(asked) as { stories: object[] };
    return { stories: stories.map(entry => ({ ...entry, clarity: 'unclear', assumes: [], unsettled: { ask: 'Who may change the hours afterwards?', why: 'It decides who sees the button', proposal: 'Only the office may change the hours', options: ['Only the office may change the hours', 'The technician too'] } })) };
  };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'conversation.txt', 'Anna: the hours go to the ledger every night.');
  await call('POST', `/${id}/read`);
  const before = (await rested(id)).questions.length;
  await call('POST', `/${id}/write`, {});
  const { questions, stories } = await rested(id);
  assert.equal(questions.length, before + 1);
  const added = questions.at(-1)!;
  assert.deepEqual([added.id, added.weight, added.state, added.options], [`q-${before + 1}`, 'normal', 'open', ['The technician too']]);
  assert.deepEqual(stories.map(story => [story.assumes, story.clarity, story.outdated]), stories.map(() => [[added.id], 'partly', false]));
});

test('a Story is only left out by a question when the answer plainly says so, and never most of the work', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const part = (title: string, more = {}) => ({ title, kind: 'crud', worth: 'must', covers: [], files: [], leftOutBy: 'q-1', ...more });
  model.answers.outline = () => ({ epics: [{ title: 'Planning', outcome: 'It runs', stories: [part('Project setup', { kind: 'foundation' }), part('Visits: list', { covers: ['c-1', 's-1'] }), part('Hours: import'), part('Hours: ledger', { covers: ['h-1'] }), part('Rates per zone'), part('Start page'), part('Reports', { leftOutBy: 'none' })] }] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  const out = async () => { await call('POST', `/${id}/write`, { again: true }); const { stories, failure } = await rested(id); assert.equal(failure, null); return stories.filter(story => story.heldBy).map(({ title }) => title); };
  model.answers.holding = () => ({ stories: [{ id: 'st-3', because: 'It is done', first: 'yes' }, { id: 'st-4', because: 'It comes later', first: 'no' }, { id: 'st-6', because: 'Another ledger comes later', first: 'no' }] });
  assert.deepEqual(await out(), ['Hours: ledger'], 'without an answer a Story stays in, and so does one that neither the question nor the answer is about');
  assert.match(model.asked.find(({ name }) => name === 'holding')!.text, /^The Stories:\nst-3 Hours: import\n  .+ We go by: .+\nst-4 Hours: ledger/);
  model.answers.holding = () => 'no idea';
  assert.deepEqual(await out(), []);
  model.answers.outline = () => ({ epics: [{ title: 'Planning', outcome: 'It runs', stories: [part('Visits: list', { covers: ['c-1', 's-1'] }), part('Ledger: import'), part('Hours: ledger', { covers: ['h-1'] })] }] });
  model.answers.holding = plannerAnswers.holding;
  assert.deepEqual(await out(), [], 'when most of the work would go, all of it stays');
});

test('a Story that delivers three points is split when no point gets lost', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, hidden: ['Work without a connection', 'Certificate as a file', 'Mail to the client'].map(what => ({ what, why: 'It was said', evidence: [] })) });
  model.answers.outline = () => ({ epics: [{ title: 'Technician', outcome: 'Work on site', stories: [{ title: 'Visits: everything on site', kind: 'crud', worth: 'must', covers: ['c-1', 's-1', 'h-1', 'h-2'], files: ['src/pages/Visits.tsx'] }, { title: 'Mail', kind: 'logic', worth: 'should', covers: ['h-3'], files: [] }] }] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  const divided = async () => { await call('POST', `/${id}/write`, { again: true }); const { stories, failure } = await rested(id); assert.equal(failure, null); return stories.map(story => [story.id, story.covers]); };
  const parts = (...covers: string[][]) => () => ({ stories: [{ id: 'st-1', parts: covers.map((these, index) => ({ title: `Visits: piece ${index}`, kind: 'crud', worth: 'must', covers: these })) }] });
  model.answers.splitting = parts(['s-1', 'h-2'], ['h-1', 'h-3']);
  assert.deepEqual(await divided(), [['st-1', ['s-1', 'h-2']], ['st-3', ['h-1', 'c-1']], ['st-2', ['h-3']]]);
  model.answers.splitting = parts(['s-1'], ['h-1']);
  assert.deepEqual(await divided(), [['st-1', ['c-1', 's-1', 'h-1', 'h-2']], ['st-2', ['h-3']]], 'a split that loses a point is not taken');
  model.answers.splitting = parts(['s-1'], ['h-1'], ['h-2']);
  assert.equal((await divided()).length, 4);
  const outline = model.answers.outline;
  model.answers.outline = async asked => { const { epics } = await outline(asked) as { epics: { stories: { covers: string[] }[] }[] }; epics[0].stories[1].covers.push('h-2'); return { epics }; };
  assert.deepEqual(await divided(), [['st-1', ['s-1', 'h-2']], ['st-3', ['h-1', 'c-1']], ['st-2', ['h-3', 'h-2']]], 'what another Story delivers gets no part of its own');
  assert.equal(model.asked.some(({ name }) => name === 'merging'), false, 'fewer Stories than points have nothing to join');
});

const withFileExport: typeof plannerAnswers.essence = async asked => ({
  ...await plannerAnswers.essence(asked) as object,
  setAside: ['Weather widget', 'Visits as a PDF', 'Dark colours'].map(what => ({ what, why: 'It works without', evidence: [] })),
  questions: [{ ask: 'How does the office get the visits of a week?', why: 'It decides the export', proposal: 'Every visit can be saved as a PDF', options: ['Only on the screen'], weight: 'high', evidence: [] }],
});
const asksForPdf = (first = 'yes') => () => ({ entries: [{ id: 'x-1', question: 'q-1', because: 'The answer is about the visits', first: 'yes' }, { id: 'x-2', question: 'q-1', because: 'It is saved as a PDF', first }, { id: 'x-3', question: 'none', because: 'No answer is about it', first: 'no' }] });
const withPdfStory: typeof plannerAnswers.outline = async asked => {
  const { epics } = await plannerAnswers.outline(asked) as { epics: { stories: object[] }[] };
  if (/x-2 Visits as a PDF/.test(asked.text)) epics[0].stories.push({ title: 'Visits: saved as a PDF', kind: 'logic', worth: 'should', covers: ['x-2'], files: [] });
  return { epics };
};
const asideIn = ({ essence }: Refinement) => essence!.setAside.map(({ keep, keptBy, chosenBy }) => [keep, keptBy, chosenBy]);

test('what an answer asks for after all is in the first version, with that answer beside it, until a person leaves it out', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  Object.assign(model.answers, { essence: withFileExport, keeping: asksForPdf(), outline: withPdfStory });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  assert.deepEqual(asideIn(await rested(id)), [[false, undefined, undefined], [false, undefined, undefined], [false, undefined, undefined]]);
  await call('POST', `/${id}/write`, {});
  const divided = await rested(id);
  assert.equal(divided.failure, null);
  assert.deepEqual(asideIn(divided), [[false, undefined, undefined], [true, 'q-1', undefined], [false, undefined, undefined]], 'a thing the answer does not name stays out, whatever the model says');
  assert.deepEqual([divided.stories.map(story => story.covers), gaps(divided)], [[['c-1', 's-1'], ['x-2'], ['h-1']], []]);
  assert.match(model.asked.find(({ name }) => name === 'keeping')!.text, /^What was set aside:\nx-1 Weather widget \(It works without\)\nx-2 Visits as a PDF .+\nx-3 .+\n\nThe answers we go by:\nq-1 How does the office get the visits of a week\? We go by: Every visit can be saved as a PDF$/);
  const page = questionsPage({ refinement: divided, mayEdit: true, mayStart: true, reads: true, open: new Set() });
  assert.match(wordsOn(page), /An answer asks for it: How does the office get the visits of a week\? Every visit can be saved as a PDF /);
  assert.equal(page.match(/An answer asks for it/g)!.length, 1);

  const out = (await call('POST', `/${id}/aside/x-2`, { keep: false })).body.refinement as Refinement;
  assert.deepEqual(asideIn(out)[1], [false, undefined, 'po']);
  await call('POST', `/${id}/write`, { again: true });
  assert.deepEqual(asideIn(await rested(id))[1], [false, undefined, 'po'], 'what a person chose stays');
  assert.doesNotMatch(model.asked.findLast(({ name }) => name === 'keeping')!.text, /x-2/);
});

test('when the answer that asked for it changes, a thing goes aside again until the new answer asks for it too', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  Object.assign(model.answers, { essence: withFileExport, keeping: asksForPdf(), outline: withPdfStory });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  await rested(id);
  const answered = async (answer: string) => (await call('POST', `/${id}/questions/q-1`, { state: 'answered', answer })).body.refinement as Refinement;
  model.answers.revision = async asked => { const { stories: [story] } = await plannerAnswers.revision(asked) as { stories: object[] }; return { stories: [{ ...story, covers: /"covers": \[\s*"x-2"/.test(asked.text) ? ['x-2'] : ['s-1'] }] }; };
  const refreshed = async () => { await call('POST', `/${id}/refresh`); const refinement = await rested(id); assert.equal(refinement.failure, null); return refinement; };

  const again = await answered('As a PDF with our logo');
  assert.deepEqual([asideIn(again)[1], again.stories[1].outdated], [[false, undefined, undefined], true]);
  const both = await refreshed();
  assert.deepEqual([asideIn(both)[1], both.stories[1].state, both.stories[1].outdated], [[true, 'q-1', undefined], 'proposed', false]);

  await answered('Only on the screen, the PDF comes later');
  model.answers.keeping = asksForPdf('no');
  const later = await refreshed();
  assert.deepEqual([asideIn(later)[1], later.stories[1].state, later.stories[1].outdated], [[false, undefined, undefined], 'left_out', false]);
  assert(later.stories.every(story => story.outdated === false));
});

test('Stories that the model cannot write in one answer are asked for one by one', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.outline = () => ({ epics: [{ title: 'Planning', outcome: 'A planner runs the day', stories: [{ title: 'Visits: list of today', kind: 'crud', worth: 'must', covers: ['c-1', 's-1'], files: [] }, { title: 'Ledger: hours every night', kind: 'external-write', worth: 'should', covers: ['h-1'], files: [] }] }] });
  const wanted = (text: string) => [...text.slice(text.indexOf('Write out these Stories')).matchAll(/^- (st-\d+)/gm)].map(([, id]) => id);
  model.answers.stories = asked => wanted(asked.text).length > 1 ? 'no answer at all' : plannerAnswers.stories({ ...asked, text: wanted(asked.text)[0] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const { stories, failure } = await rested(id);
  assert.equal(failure, null);
  assert.deepEqual(stories.map(({ written }) => written), [true, true]);
  assert.deepEqual(model.asked.filter(({ name }) => name === 'stories').map(({ text }) => wanted(text)), [['st-1', 'st-2'], ['st-1', 'st-2'], ['st-1'], ['st-2']]);
});

test('a Story the model skips is asked for again, and ids stay out of titles', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const part = (title: string, covers: string[]) => ({ title, kind: 'crud', worth: 'must', covers, files: [] });
  model.answers.outline = () => ({ epics: [{ title: 'e-1: Planning', outcome: 'It runs', stories: [part('st-1 Visits: list', ['c-1', 's-1']), part('Hours: ledger', ['h-1'])] }, { title: 'Wrong address', outcome: 'Nobody gets lost', stories: [part('Pagina niet gevonden', [])] }] });
  const asked: string[][] = [];
  model.answers.stories = async said => {
    const { stories } = await plannerAnswers.stories(said) as { stories: { id: string }[] };
    asked.push([...said.text.split('Write out these Stories of')[1].matchAll(/^- (st-\d+)/gm)].map(([, id]) => id));
    return { stories: stories.filter(({ id }) => id === (asked.length < 3 ? 'st-1' : 'st-2')).map(entry => ({ ...entry, title: entry.id })) };
  };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'conversation.txt', 'Anna: the hours go to the ledger every night.');
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const { epics, stories, failure } = await rested(id);
  assert.equal(failure, null);
  assert.deepEqual(asked, [['st-1', 'st-2'], ['st-2'], ['st-2']]);
  assert.deepEqual([epics.map(({ title }) => title), stories.map(({ title, written }) => [title, written])], [['Planning'], [['Visits: list', true], ['Hours: ledger', true]]]);
});

test('Stories never wait on each other in a circle', () => {
  const waits = (stories: [string, string[]][]) => withoutCircles(stories.map(([id, dependsOn]) => ({ ...blankStory(id, 'e-1'), dependsOn }))).map(({ id, dependsOn }: Story) => [id, dependsOn]);
  assert.deepEqual(waits([['a', ['b', 'c']], ['b', ['a']], ['c', []]]), [['a', ['c']], ['b', ['a']], ['c', []]], 'a wait on a later Story stays when it closes no circle');
  assert.deepEqual(waits([['a', ['c']], ['b', ['a']], ['c', ['b']]]), [['a', []], ['b', ['a']], ['c', ['b']]]);
  assert.deepEqual(waits([['a', ['a', 'gone']]]), [['a', ['gone']]]);
});

test('a Story waits on the one that makes what it uses, also when that stands in another Epic', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  const waits = ({ stories }: Refinement) => stories.map(story => [story.id, story.dependsOn]);
  const uses = (...madeBy: string[]) => madeBy.map(from => ({ data: 'The hours', madeBy: from }));
  model.answers.ordering = () => ({ stories: [{ id: 'st-1', uses: uses('st-2', 'st-1', 'none', 'st-9') }, { id: 'st-9', uses: uses('st-1') }] });
  await call('POST', `/${id}/write`, {});
  const ordered = await rested(id);
  assert.deepEqual(waits(ordered), [['st-1', ['st-2']], ['st-2', []]], 'only on Stories that are there, and never on itself');
  assert.deepEqual([ordered.compared, ordered.stories[0].version], [true, 1]);
  assert.match(model.asked.find(({ name }) => name === 'ordering')!.text, /st-1 \(e-1\) Visits[^]*A visit without a technician[^]*st-2 \(e-2\) Ledger/);
  assert.equal((await call('POST', `/${id}/write`, {})).status, 409);

  model.answers.ordering = () => ({ stories: [{ id: 'st-1', uses: uses('st-2') }, { id: 'st-2', uses: uses('st-1') }] });
  await call('POST', `/${id}/write`, { again: true });
  assert.deepEqual(waits(await rested(id)), [['st-1', []], ['st-2', ['st-1']]], 'and never in a circle');

  model.answers.ordering = () => 'no answer at all';
  await call('POST', `/${id}/write`, { again: true });
  const kept = await rested(id);
  assert.deepEqual([kept.failure, waits(kept)], [null, [['st-1', []], ['st-2', []]]], 'an answer nobody can use costs no Stories');
});

test('an open choice about where it runs holds up only the work on that', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  const titles = ['Project: set up', 'Hosting: choose and set up', 'Mail: send in the background', 'Visits: list of today', 'Hosting: watch over it'];
  const kinds = ['foundation', 'infrastructure', 'connection', 'crud', 'infrastructure'];
  model.answers.outline = () => ({ epics: [{ title: 'Planning', outcome: 'A planner runs the day', stories: titles.map((title, index) => ({ title, kind: kinds[index], worth: 'must', covers: index === 3 ? ['c-1', 's-1', 'h-1'] : [], files: [] })) }] });
  model.answers.stories = async asked => { const { stories } = await plannerAnswers.stories(asked) as { stories: { id: string }[] }; return { stories: stories.map(entry => ({ ...entry, title: titles[Number(entry.id.slice(3)) - 1], kind: kinds[Number(entry.id.slice(3)) - 1], dependsOn: entry.id === 'st-3' ? ['st-2'] : [] })) }; };
  model.answers.ordering = () => ({ stories: Object.entries({ 'st-1': ['st-2'], 'st-4': ['st-3', 'st-2'], 'st-5': ['st-2'] }).map(([story, first]) => ({ id: story, uses: first.map(madeBy => ({ data: 'What it needs', madeBy })) })) });
  await call('POST', `/${id}/write`, {});
  const { stories, failure } = await rested(id);
  assert.equal(failure, null);
  assert.deepEqual(stories.map(story => [story.id, story.dependsOn]), [['st-1', []], ['st-2', []], ['st-3', []], ['st-4', ['st-3']], ['st-5', ['st-2']]]);
});

test('a written Story with too many checks is split, and every check stands in one part', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  const checks = Array.from({ length: 12 }, (_, index) => `Check ${index + 1} holds`);
  model.answers.stories = async asked => { const { stories } = await plannerAnswers.stories(asked) as { stories: object[] }; return { stories: stories.map((entry, index) => index || !/of e-1/.test(asked.text) ? entry : { ...entry, acceptance: checks, systems: ['Archive', 'Maps'] }) }; };
  const part = (title: string, numbers: unknown[], covers: string[] = [], want = 'to do st-2') => ({ title, As_a: 'planner', I_want: want, so_that: '', kind: 'logic', size: 'normal', checks: numbers, covers });
  model.answers.sizing = () => ({ stories: [{ id: 'st-1', parts: [part('Visits: list', [3, 1, 2], ['s-1']), part('Visits: send to Maps', [4, 5, 6, 3, 99, 'x'], ['s-1', 'h-1']), part('Visits: no sentence', [7], [], ''), part('Visits: nothing', [1])] }, { id: 'st-2', parts: [part('A', [1]), part('B', [2])] }] });
  await call('POST', `/${id}/write`, {});
  const { stories, failure } = await rested(id);
  assert.equal(failure, null);
  assert.deepEqual(stories.map(story => [story.id, story.epicId, story.title, story.dependsOn]), [['st-1', 'e-1', 'Visits: list', []], ['st-3', 'e-1', 'Visits: send to Maps', ['st-1']], ['st-2', 'e-2', 'Ledger: hours every night', []]]);
  assert.deepEqual(stories.slice(0, 2).map(({ acceptance }) => acceptance), [[1, 2, 3, 7, 8, 9, 10, 11, 12], [4, 5, 6]].map(numbers => numbers.map(number => checks[number - 1])), 'what got no part stays with the first');
  assert.deepEqual(stories.slice(0, 2).map(({ covers, systems, assumes, written, version }) => [covers, systems, assumes, written, version]), [[['s-1', 'c-1'], ['Archive', 'Maps'], ['q-1'], true, 2], [[], ['Maps'], ['q-1'], true, 1]]);
  assert.doesNotMatch(stories[1].want, /st-2/);
  assert.doesNotMatch(model.asked.find(({ name }) => name === 'sizing')!.text.split('Split these Stories:')[1], /st-2/, 'a Story of the usual size is not offered');

  model.answers.sizing = () => ({ stories: [{ id: 'st-1', parts: [part('Everything', checks.map((_, index) => index + 1))] }] });
  await call('POST', `/${id}/write`, { again: true });
  assert.deepEqual((await rested(id)).stories.map(({ acceptance }) => acceptance.length), [12, 2], 'one part is no split');
});

test('a button or step of the prototype that no Story holds is added, and one without a place is shown', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  const button = (words: string) => `<button onClick={act}>${words}</button>`;
  await drop(id, 'planner.zip', zipOf({
    ...planner, 'planner/src/pages/Hours.tsx': ['Copy last week', 'Remove these hours', 'Print the list', 'Send to the ledger', 'Try as another user', 'Undo'].map(button).join('\n'),
    'planner/src/components/ui/button.tsx': button('Bare button'), 'planner/src/mocks/visits.ts': 'export const removeVisit = () => {};',
  }));
  await call('POST', `/${id}/read`);
  await rested(id);
  const step = (quote: string, story = 'none', words = '') => ({ what: `Planner: ${quote}`, quote, story, words });
  model.answers.combing = () => ({ steps: [step('Copy last week'), step('Remove these hours', 'st-1', 'Hours can be removed'), step('Print the list', 'st-1', 'A visit without a technician stands at the top'), step('Send to the ledger'), step('Try as another user'), step('Undo'), step('Archive all'), step('Copy last week')] });
  const place = (number: number, more: object) => ({ number, story: 'none', words: '', is: 'work', step: '', addTo: 'none', epic: 'e-1', title: '', kind: 'crud', check: `Check ${number} holds`, ...more });
  model.answers.lacking = ({ text }) => /1\. Planner: Undo/.test(text) ? { steps: [] } : { steps: [
    place(1, { step: 'A planner copies the hours of last week', title: 'Hours: copy a week' }), place(2, { step: 'A planner removes hours', addTo: 'st-1' }),
    place(3, { story: 'st-2', words: 'A visit without a technician stands at the top' }), place(4, { is: 'nothing' }),
  ] };
  await call('POST', `/${id}/write`, {});
  const { stories, essence, failure, combed, unread } = await rested(id);
  assert.deepEqual([failure, combed, unread.map(({ why }) => why).filter(why => /compared/.test(why))], [null, 'all', []]);
  assert.deepEqual(essence!.steps!.map(({ id: step, what, evidence }) => [step, what, evidence[0].quote]), [['p-1', 'A planner copies the hours of last week', 'Copy last week'], ['p-2', 'A planner removes hours', 'Remove these hours'], ['p-3', 'Planner: Undo', 'Undo']]);
  assert.deepEqual(stories.map(story => [story.id, story.epicId, story.written, story.fills?.map(({ usedBy }) => usedBy)]), [['st-1', 'e-1', true, ['p-2']], ['st-3', 'e-1', true, ['p-1']], ['st-2', 'e-2', true, undefined]]);
  assert.deepEqual(stories[1].covers, ['p-1']);
  assert.ok(stories[0].covers.includes('p-2') && stories[0].acceptance.includes('Check 2 holds'));
  assert.deepEqual(gaps({ essence, stories, traced: true }).map(({ id: gap }) => gap), ['p-3'], 'a step nobody gave a place is for a person');
  const asked = model.asked.filter(({ name }) => name === 'combing');
  assert.equal(asked.length, 1);
  assert.doesNotMatch(asked[0].text, /Bare button|removeVisit/, 'a kit of components and example data hold no steps');
  assert.match(asked[0].text, /The Stories:\nst-1[^]*Copy last week/);
  assert.match(model.asked.filter(({ name }) => name === 'stories').at(-1)!.text, /The prototype shows it, and no Story did it yet: A planner copies the hours of last week/);

  const { body } = await call('POST', `/${id}/aside/p-3`, { keep: false });
  assert.deepEqual([body.refinement.essence.setAside.at(-1).point, gaps(body.refinement)], ['p-3', []]);
  model.answers.combing = () => 'no answer at all';
  await call('POST', `/${id}/write`, { again: true });
  const again = await rested(id);
  assert.deepEqual([again.failure, again.combed, again.essence!.steps, again.essence!.setAside.at(-1)!.point], [null, 'part', [], undefined]);
  assert.deepEqual(again.unread.filter(({ why }) => /compared/.test(why)).map(({ path }) => path), ['src/pages/Hours.tsx'], 'what nobody compared is named');
  model.answers.combing = plannerAnswers.combing;
  await call('POST', `/${id}/write`, { again: true });
  assert.deepEqual([(await rested(id)).combed, (await rested(id)).unread.length], ['all', 1]);
});

test('files of the prototype in which the model found no step are asked about once more, on their own', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  const buttons = ['Copy last week', 'Plan the route', 'Count the stock'], inCode = (text: string) => buttons.filter(words => text.includes(`>${words}<`));
  await drop(id, 'planner.zip', zipOf({ ...planner, ...Object.fromEntries(buttons.map((words, index) => [`planner/src/pages/Page${index}.tsx`, `<button onClick={act}>${words}</button>`])) }));
  await call('POST', `/${id}/read`);
  await rested(id);
  model.answers.combing = ({ text }) => ({ steps: inCode(text).slice(0, 1).map(quote => ({ what: `Planner: ${quote}`, quote, story: 'none', words: '' })) });
  model.answers.lacking = () => ({ steps: [] });
  await call('POST', `/${id}/write`, {});
  const { essence, failure, combed } = await rested(id);
  assert.deepEqual([failure, combed], [null, 'all']);
  assert.deepEqual(model.asked.filter(({ name }) => name === 'combing').map(({ text }) => inCode(text)), [buttons, buttons.slice(1)], 'once more and no third time');
  assert.deepEqual(essence!.steps!.map(({ what }) => what), ['Planner: Copy last week', 'Planner: Plan the route']);
});

test('a step counts as held when the words stand between quote marks, and small new work joins the Story its title begins with', async t => {
  const { model, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  const buttons = ['Copy last week', 'Plan the route', 'Count the stock'];
  await drop(id, 'planner.zip', zipOf({ ...planner, 'planner/src/pages/Hours.tsx': buttons.map(words => `<button onClick={act}>${words}</button>`).join('\n') }));
  await call('POST', `/${id}/read`);
  await rested(id);
  const held = '“A visit without a technician stands at the top”';
  model.answers.combing = () => ({ steps: buttons.map((quote, index) => ({ what: `Planner: ${quote}`, quote, story: index ? 'none' : 'st-1', words: index ? '' : held })) });
  const place = (number: number, title: string) => ({ number, story: 'none', words: '', is: 'work', step: '', addTo: 'none', epic: 'e-1', title, kind: 'crud', check: `Check ${number} holds` });
  model.answers.lacking = () => ({ steps: [place(1, 'Visits: list of today: plan the route'), place(2, 'Visits: count the stock')] });
  await call('POST', `/${id}/write`, {});
  const { stories, essence, failure } = await rested(id);
  assert.deepEqual([failure, essence!.steps!.map(({ what }) => what)], [null, ['Planner: Plan the route', 'Planner: Count the stock']]);
  assert.deepEqual(stories.map(({ id: story, fills }) => [story, fills?.map(({ usedBy }) => usedBy)]), [['st-1', ['p-1']], ['st-3', ['p-2']], ['st-2', undefined]]);
  assert.ok(stories[0].acceptance.includes('Check 1 holds'));
});

test('a rewritten Story keeps the points and answers it held, unless a remark took them out', async t => {
  const { model, operator: { call, rested }, id } = await written(t);
  const text = (title: string, covers: string[] = [], assumes: string[] = []) => ({ title, role: 'planner', want: 'to see every visit of today', soThat: '', value: { outcome: '', basis: 'assumed' }, kind: 'crud', worth: 'must', clarity: 'clear', size: 'normal', acceptance: ['The list shows today'], outOfScope: [], systems: [], evidence: [], covers, assumes, dependsOn: [] });
  const rewritten = async (path: string, stories: object[], body: object = {}) => {
    model.answers.revision = () => ({ stories });
    assert.equal((await call('POST', `/${id}/${path}`, body)).status, 202);
    const refinement = await rested(id);
    assert.equal(refinement.failure, null);
    return refinement;
  };
  const holds = ({ stories }: Refinement) => stories.map(({ id, covers, assumes }) => [id, covers, assumes]);
  const places = [{ path: 'src/pages/Visits.tsx', quote: 'All visits of today' }];

  const split = await rewritten('stories/st-1/revise', [text('Visits: list'), text('Visits: filter', ['s-1'])], { remark: 'Make the filter a Story of its own' });
  assert.deepEqual(holds(split), [['st-1', ['c-1'], ['q-1']], ['st-3', ['s-1'], []], ['st-2', ['h-1'], ['q-1']]], 'what no part names stays with the first');
  assert.deepEqual(split.stories.slice(0, 2).map(({ evidence }) => evidence), [places, places], 'a part without places of its own keeps those of the Story');
  assert.deepEqual(gaps(split), []);

  await call('PATCH', `/${id}/stories/st-2`, { assumes: ['q-1', 'q-2'] });
  assert.deepEqual(holds(await rewritten('stories/st-2/revise', [text('Ledger: hours at night')], { remark: 'Say when it runs' })).at(-1), ['st-2', ['h-1'], ['q-1', 'q-2']], 'a text that names nothing took nothing out');
  await call('POST', `/${id}/questions/q-2`, { state: 'answered', answer: 'Only the lead' });
  assert.deepEqual(holds(await rewritten('refresh', [text('Ledger: hours at night', ['h-1'], ['q-1'])])).at(-1), ['st-2', ['h-1'], ['q-1', 'q-2']], 'a Story goes by the answer it was brought up to date with');
  assert.deepEqual(holds(await rewritten('stories/st-2/revise', [text('Ledger: hours at night', ['h-1'], ['q-1'])], { remark: 'Everybody may do this' })).at(-1), ['st-2', ['h-1'], ['q-1']], 'a remark can take an answer out');
});

test('a person sees what the model changed in a Story and can put it back as it was', async t => {
  const { model, viewer, operator: { call, drop, rested } } = await agency(t);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const [was] = (await rested(id)).stories;
  const text = (title: string, more: object = {}) => ({ title, role: was.role, want: was.want, soThat: was.soThat, value: was.value, kind: 'crud', worth: 'must', clarity: 'clear', size: 'large', acceptance: ['A visit without a technician stands at the top of the list', 'The list has a <filter>'], outOfScope: [], systems: [], evidence: [], covers: [], assumes: [], dependsOn: [], ...more });
  const changed = async (...stories: object[]) => {
    model.answers.revision = () => ({ stories });
    assert.equal((await call('POST', `/${id}/stories/st-1/revise`, { remark: 'Add a filter' })).status, 202);
    return rested(id);
  };
  const page = (refinement: Refinement, mayEdit = true) => storiesPage({ refinement, mayEdit, filter: 'all', reads: true, open: new Set(['st-1']) });

  const after = await changed(text('Visits: list with a filter')), [story] = after.stories;
  assert.deepEqual([story.title, story.previous?.title, story.previous?.acceptance, story.previous?.clashes], ['Visits: list with a filter', was.title, was.acceptance, undefined]);
  assert.deepEqual(changedLines({ ...story, previous: story.previous! }).map(({ part, was, now }) => [part, was, now]), [
    ['Title', was.title, 'Visits: list with a filter'],
    ['Done when', 'A visit without a technician stands at the top', 'A visit without a technician stands at the top of the list'], ['Done when', 'An empty day says so', ''], ['Done when', '', 'The list has a <filter>'],
    ['Not included', 'Planning by itself', ''], ['Size beside the others', 'Normal', 'Large'],
  ]);
  assert.match(page(after), /1 story changed after a remark[^]*at the top <ins>of the list<\/ins>[^]*Done when<[^]*<del>An empty day says so<\/del>[^]*Done when, gone<[^]*<ins>The list has a &lt;filter&gt;<\/ins>[^]*Done when, new<[^]*Put it back as it was[^]*Changed after a remark \(6\)/);
  assert.doesNotMatch(page(after, false), /Put it back as it was/);

  const [twice] = (await changed(text('Visits: list with a filter', { worth: 'could', dependsOn: ['st-2'], systems: ['Calendar'] }))).stories;
  assert.deepEqual(twice.previous, story.previous, 'nobody decided yet, so the text from before the first change is the way back');
  assert.match(page({ ...after, stories: [twice, after.stories[1]] }), /<ins>Calendar<[^]*Touches, new<[^]*Ledger: hours every night<[^]*After, new<[^]*Worth</);

  assert.equal((await viewer.call('DELETE', `/${id}/stories/st-1/change`)).status, 403);
  const back = (await call('DELETE', `/${id}/stories/st-1/change`)).body.refinement.stories[0] as Refinement['stories'][number];
  assert.deepEqual(back, { ...was, version: 4, changedBy: back.changedBy });
  assert.equal((await call('DELETE', `/${id}/stories/st-1/change`)).status, 404, 'it is as it was');

  const { stories: [approved] } = (await call('POST', `/${id}/decide`, { stories: ['st-1'], state: 'approved' })).body.refinement as Refinement;
  const [again] = (await changed(text('Visits: list with a filter'))).stories;
  assert.deepEqual([again.state, again.lastApproved?.title], ['proposed', was.title]);
  assert.deepEqual((await call('DELETE', `/${id}/stories/st-1/change`)).body.refinement.stories[0], { ...approved, version: approved.version + 2 }, 'somebody had approved this very text');

  const none = async (change: Promise<{ body: { refinement: Refinement } }>) => assert.equal('previous' in (await change).body.refinement.stories[0], false);
  await changed(text('Visits: list with a filter'));
  assert.equal('previous' in (await changed({ ...was })).stories[0], false, 'a change that undid the one before left nothing to put back');
  await changed(text('Visits: list with a filter'));
  await none(call('PATCH', `/${id}/stories/st-1`, { size: 'small' }));
  await changed(text('Visits: list with two filters'));
  await none(call('POST', `/${id}/decide`, { stories: ['st-1'], state: 'approved' }));
  const split = await changed(text('Visits: list'), text('Visits: filter'));
  assert.equal(split.stories.some(({ previous }) => previous), false, 'one Story became two, so there is no way back');
});

test('every pair of Stories that does not go together can be changed with one press', async t => {
  const checker = await modelStandIn();
  t.after(() => checker.close());
  const { app, operator: { call, drop, rested }, viewer, model } = await agency(t, { checker: { ...settings(checker.url), model: 'thinks' } });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  const pair = (words: string, because: string, change: string, proposal: string) => ({ kind: 'contradiction', stories: [{ id: 'st-1', words }, { id: 'st-2', words: 'An empty day says so' }], because, change, proposal });
  checker.answers.comparing = () => ({ clashes: [pair('stands at the top', 'Nobody fills the day', 'st-2', 'Say who fills the day'), pair('An empty day says so', 'Both build the message', 'st-1', 'Leave the empty day out'), pair('Planning by itself', 'One plans and the other does not', 'st-2', 'Name the planning')] });
  await call('POST', `/${id}/write`, {});
  const before = await rested(id), [list, ledger] = before.stories, askedBefore = model.asked.length;
  const bodyOf = ({ title, role, want, soThat, value, kind, worth, clarity, size, acceptance, outOfScope, systems, covers, evidence, assumes, dependsOn }: Refinement['stories'][number]) => ({ title, role, want, soThat, value, kind, worth, clarity, size, acceptance, outOfScope, systems, covers, evidence, assumes, dependsOn });
  const waits: { go?: () => void } = {}, started = new Promise<void>(resolve => { waits.go = resolve; });
  model.answers.revision = async ({ text }) => {
    await started;
    return { stories: [text.includes('Leave the empty day out') ? bodyOf(list) : text.includes('Name the planning') ? { ...bodyOf(ledger), title: 'Ledger: hours and planning', acceptance: ['The planning is named'] } : { ...bodyOf(ledger), title: 'Ledger: hours', acceptance: [...ledger.acceptance, 'The day names who fills it'] }] };
  };
  const page = (refinement: Refinement, mayEdit = true) => storiesPage({ refinement, mayEdit, filter: 'all', reads: true, open: new Set() });
  assert.match(page(before), /3 pairs of stories do not go together[^]*Change all 3 as proposed[^]*href="#refine\/rf-[^"]*\/stories\/st-1"/);

  assert.equal((await viewer.call('POST', `/${id}/clashes`)).status, 403);
  const busy = await call('POST', `/${id}/clashes`), working = busy.body.refinement as Refinement;
  assert.deepEqual([busy.status, working.work!.kind, working.work!.step, working.work!.of], [202, 'revise', 'pairs', 3]);
  assert.match(page(working), /3 pairs of stories do not go together[^]*The model is changing these stories, 0 of 3 done/, 'the pairs stay where they are while the model works');
  assert.deepEqual([readyStories(before).length, readyStories(working).length], [2, 0], 'nobody approves a text that is about to change');
  assert.equal((await call('POST', `/${id}/clashes`)).body.error.code, 'refinement_working');
  waits.go!();
  const after = await rested(id);
  assert.deepEqual([after.failure, after.clashes!.map(({ id, tried }) => [id, tried])], [null, [['x-2', true]]]);
  assert.deepEqual(after.stories.map(({ title, version }) => [title, version]), [[list.title, 1], ['Ledger: hours and planning', 3]], 'the second change of a Story starts from the first');
  assert.match(model.asked.slice(askedBefore).find(({ text }) => text.includes('Name the planning'))!.text, /Ledger: hours[^]*The day names who fills it/);
  const { previous } = after.stories[1];
  assert.deepEqual([previous!.title, previous!.clashes!.map(({ id }) => id), previous!.clash!.id], [ledger.title, ['x-1', 'x-3'], 'x-1']);
  assert.equal((await call('POST', `/${id}/clashes`)).body.error.code, 'refinement_paired', 'what the model tried is up to a person');

  const store = new RefinementStore(app.app.store.db), { clashes: _, ...older } = previous!, kept = store.get(id)!;
  store.save({ ...kept, stories: [kept.stories[0], { ...kept.stories[1], previous: older }] });
  const one = (await call('DELETE', `/${id}/stories/st-2/change`)).body.refinement as Refinement;
  assert.deepEqual([one.clashes!.map(({ id }) => id), 'clash' in one.stories[1]], [['x-2', 'x-1'], false], 'a change from before there could be more pairs gives its one pair back');
  store.save(kept);
  const back = (await call('DELETE', `/${id}/stories/st-2/change`)).body.refinement as Refinement;
  assert.deepEqual([back.stories[1].title, back.clashes!.map(({ id }) => id)], [ledger.title, ['x-2', 'x-1', 'x-3']]);
  await call('DELETE', `/${id}/clashes/x-3`);
  const leaves: { go?: () => void } = {}, later = new Promise<void>(resolve => { leaves.go = resolve; });
  model.answers.revision = async () => { await later; return { stories: [{ ...bodyOf(ledger), title: 'Too late' }] }; };
  await call('POST', `/${id}/clashes`);
  await call('DELETE', `/${id}/clashes/x-1`);
  leaves.go!();
  const left = await rested(id);
  assert.deepEqual([left.stories[1].title, left.clashes!.map(({ id }) => id)], [ledger.title, ['x-2']], 'somebody left both as they are meanwhile');
});

test('two Stories that do not go together are shown to a person, who changes one or leaves both', async t => {
  const checker = await modelStandIn();
  t.after(() => checker.close());
  const { operator: { call, drop, rested }, viewer, model } = await agency(t, { checker: { ...settings(checker.url), model: 'thinks' } });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  const pair = (one: string, other: string, more: object = {}) => ({ kind: 'contradiction', stories: [{ id: 'st-1', words: one }, { id: 'st-2', words: other }], because: 'st-2 empties the day that st-1 shows', change: 'st-2', proposal: 'Keep the visits of the day', ...more });
  checker.answers.comparing = () => ({ clashes: [
    pair('stands at the top', 'an empty day'),
    pair('stands at the top', 'an empty day'),
    pair('words nobody wrote', 'an empty day', { because: 'Made up' }),
    pair('stands at the top', 'an empty day', { because: 'No third one', change: 'st-3' }),
    pair('An empty day', 'An empty day', { kind: 'same_work', because: 'Both build the message', change: 'st-1' }),
    { ...pair('', ''), stories: [{ id: 'st-1', words: 'An empty day' }, { id: 'st-1', words: 'at the top' }] },
    pair('- Not here: Planning by itself', 'An empty day', { because: 'Nobody makes the planning', proposal: 'Make the planning here' }),
  ] });
  await call('POST', `/${id}/write`, {});
  const { clashes, failure, ...refinement } = await rested(id);
  assert.equal(failure, null);
  assert.deepEqual(clashes!.map(({ id, kind, change }) => [id, kind, change]), [['x-1', 'contradiction', 'st-2'], ['x-2', 'same_work', 'st-1'], ['x-3', 'contradiction', 'st-2']]);
  assert.equal(clashes![2].stories[0].words, 'Planning by itself', 'a line that says what is left out, without the label the model read in front of it');
  assert.deepEqual(clashes![0].stories, [{ id: 'st-1', version: 1, words: 'A visit without a technician stands at the top' }, { id: 'st-2', version: 1, words: 'An empty day says so' }]);
  assert.match(clashes![0].because, /^“Ledger: hours every night” empties the day that “.*Visits: list of today” shows$/);
  const page = (more: object = {}, mayEdit = true) => storiesPage({ refinement: { ...refinement, clashes, ...more } as Refinement, mayEdit, filter: 'all', reads: true, open: new Set() });
  assert.match(page(), /3 pairs of stories do not go together[^]*They contradict each other[^]*Keep the visits of the day[^]*Change it like this[^]*Leave both as they are/);
  assert.match(wordsOn(page()), /“Ledger” empties the day that “[^”:]+” shows Proposal for “Ledger”/);
  assert.doesNotMatch(page({}, false), /Change it like this|Leave both/);
  assert.match(page({ clashes: null }), /Nobody checked whether the stories contradict each other/);
  assert.doesNotMatch(page({ clashes: undefined }), /go together|contradict/);

  assert.equal((await viewer.call('DELETE', `/${id}/clashes/x-2`)).status, 403);
  assert.equal((await call('POST', `/${id}/stories/st-1/revise`, { remark: clashes![1].proposal, clash: 'x-2' })).status, 202);
  const kept = await rested(id);
  assert.deepEqual(kept.clashes!.map(({ id, tried }) => [id, tried]), [['x-1', undefined], ['x-2', true], ['x-3', undefined]], 'both Stories still build the message, so that pair is not settled');
  assert.match(page(kept), /Change the other 2 as proposed[^]*Both build the message[^]*The model tried this,<\/strong> and the two still do not go together/);
  assert.equal((await call('POST', `/${id}/stories/st-1/revise`, { remark: 'Do it', clash: 'x-9' })).status, 404);
  const left = await call('DELETE', `/${id}/clashes/x-2`);
  assert.deepEqual([left.status, left.body.refinement.clashes.length], [200, 2]);
  assert.equal((await call('DELETE', `/${id}/clashes/x-2`)).status, 404);
  assert.equal((await call('POST', `/${id}/stories/st-2/revise`, { remark: clashes![0].proposal, clash: 'x-1' })).status, 202);
  const settled = await rested(id);
  assert.deepEqual([settled.stories.map(({ version }) => version), settled.clashes!.map(({ id }) => id)], [[2, 2], ['x-3']]);
  assert.match(model.asked.at(-1)!.system, /- Answer with one Story\. What the remark does not name stays in it/, 'without room for a second one');
  assert.match(page(settled), /1 pair of stories does not go together[^]*Nobody makes the planning/, 'the other pair stands, because the Story that changed still says what it said');
  assert.equal((await call('POST', `/${id}/stories/st-2/revise`, { remark: clashes![2].proposal, clash: 'x-3' })).status, 202);
  const same = await rested(id);
  assert.deepEqual([same.failure, same.stories[1].version, same.clashes!.map(({ id, tried }) => [id, tried])], [null, 2, [['x-3', true]]], 'nothing changed, so nothing is settled');
  assert.equal(pairNews(same), '1 pair of stories still does not go together.');
  const back = (await call('DELETE', `/${id}/stories/st-2/change`)).body.refinement as Refinement;
  assert.deepEqual([back.stories[1].title, back.clashes!.map(({ id }) => id)], [refinement.stories[1].title, ['x-3', 'x-1']], 'the pair that the change had settled is back too');
  const { stories } = (await call('PATCH', `/${id}/stories/st-2`, { acceptance: ['Without a visit the day says so'] })).body.refinement as Refinement;
  assert.doesNotMatch(page({ stories, clashes: settled.clashes }), /go together/, 'gone once its words are');

  checker.answers.comparing = () => 'no answer at all';
  await call('POST', `/${id}/write`, { again: true });
  const unchecked = await rested(id);
  assert.deepEqual([unchecked.failure, unchecked.clashes], [null, null]);
  assert.equal(model.asked.some(({ name }) => name === 'comparing'), false);
});

test('a sentence about Stories calls each one by its short name, and by its whole title when that name could mean another', () => {
  const stories = ['Loans: lend and take back', 'Shelves: list', 'Shelves: move a book', 'Catalogue', 'Sign in: codes (4 digits)'].map(title => ({ title }));
  const said = (text: string) => calledShort(text, stories);
  assert.equal(said('Loans: lend and take back and Shelves: move a book change the same place'), '“Loans” and “Shelves: move a book” change the same place');
  assert.equal(said('Take it out of “Loans: lend and take back”, "Sign in: codes (4 digits)" keeps it'), 'Take it out of “Loans”, “Sign in” keeps it');
  assert.equal(said('the list in St Sign in: codes (4 digits)'), 'the list in “Sign in”');
  assert.equal(said('Catalogue shows it, and so do Shelves: listed ones'), 'Catalogue shows it, and so do Shelves: listed ones');
  assert.equal(calledShort('Catalogue shows it', [{ title: 'Catalogue' }]), 'Catalogue shows it');
});

test('the order and the contradictions are looked for at the same time, and both are kept', async t => {
  const checker = await modelStandIn();
  t.after(() => checker.close());
  const { operator: { call, drop, rested } } = await agency(t, { checker: { ...settings(checker.url), model: 'thinks' } });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  let compared = () => {};
  const comparing = new Promise<void>(done => { compared = done; });
  checker.answers.ordering = async () => { await comparing; return { stories: [{ id: 'st-2', uses: [{ data: 'The visits', madeBy: 'st-1' }] }] }; };
  checker.answers.comparing = () => { compared(); return { clashes: [{ kind: 'contradiction', stories: [{ id: 'st-1', words: 'stands at the top' }, { id: 'st-2', words: 'an empty day' }], because: 'One empties the day', change: 'st-2', proposal: 'Keep the visits' }] }; };
  await call('POST', `/${id}/write`, {});
  const { failure, stories, clashes, compared: done } = await rested(id);
  assert.deepEqual([failure, done, stories.map(({ dependsOn }) => dependsOn), clashes!.map(({ change }) => change)], [null, true, [[], ['st-1']], ['st-2']]);
});
