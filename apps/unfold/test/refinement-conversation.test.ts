import test from 'node:test';
import assert from 'node:assert/strict';
import { isGrounded, blankStory, byNumber, isRewrite, numberedSentences, putRight, withoutIds } from '../src/refinement/refiner.ts';
import { isWrongAddress } from '../src/refinement/pages.ts';
import { StructuredModel } from '../src/refinement/model.ts';
import type { Refinement } from '../src/refinement/types.ts';
import { corrected } from '../public/core/refine-changes.js';
import { storiesPage } from '../public/screens/refine/stories.js';
import { refinerSettings } from '../src/config.ts';
import { wrongDutch } from '../src/refinement/dutch.ts';
import { partsOfSentence, partsText, placesIn, storiesText, storySentence } from '../src/refinement/prompts.ts';
import { wrongWords } from '../src/refinement/words.ts';
import { titled } from '../public/core/refine-scope.js';
import { modelStandIn, plannerAnswers, sentencesSaying, versionsIn, writtenAgain } from './refiner-stand-in.ts';
import { zipOf, planner, settings, agency } from './refinement-support.ts';

const talkAsks = (model: { asked: { name: string; text: string }[] }) => model.asked.filter(({ name }) => name === 'lines');

test('every sentence of a conversation gets an answer, and one that was passed over is asked for once more', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  const says: Record<string, string> = { quarters: 'Work is written down in quarters', draft: 'The invoice starts as a draft' };
  const pointsFor = ({ sentence }: { sentence: string }) => Object.keys(says).filter(word => sentence.includes(word)).map(word => ({ point: says[word], kind: 'decided' }));
  model.answers.lines = ({ text }) => {
    const answer = sentencesSaying(text, pointsFor) as { sentences: { number: number }[] };
    return text.includes('no entry yet') ? answer : { sentences: [...answer.sentences.filter(({ number }) => number !== 2), { number: 99, points: [{ point: 'They sell flowers', kind: 'fact' }] }] };
  };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'talk.txt', 'Anna: we write our work down in quarters. The invoice always starts as a draft. That is fine with me.\nBen: See you on Monday then, Anna.');
  await drop(id, 'prices.csv', 'zone,price\nThe whole north of the country,25\n');
  await call('POST', `/${id}/read`);
  const { facts, unread } = await rested(id);
  assert.deepEqual(facts.map(({ says, evidence }) => [says, evidence[0].quote]), [['Work is written down in quarters', 'Anna: we write our work down in quarters.'], ['The invoice starts as a draft', 'The invoice always starts as a draft.']]);
  assert.deepEqual(unread, []);
  const asked = talkAsks(model);
  assert.equal(asked.length, 2, 'a table has no sentences');
  assert.match(asked[0].text, /\n1\. Anna: we write our work down in quarters\. \n2\. The invoice/);
  assert.match(asked[1].text, /no entry yet: 2\. .*\n\nThe points so far:\n- Work is written down in quarters$/);
});

test('sentences the model never answers about are named, and what it did say stays', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.lines = asked => asked.text.includes('no entry yet') ? 'no idea' : { sentences: (sentencesSaying(asked.text, ({ sentence }) => sentence.includes('ledger') ? [{ point: 'Hours go to the ledger', kind: 'decided' }] : []) as { sentences: object[] }).sentences.slice(0, 1) };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'talk.txt', 'Anna: hours go to the ledger every night. The invoice always starts as a draft.');
  await call('POST', `/${id}/read`);
  const { facts, unread, failure } = await rested(id);
  assert.equal(failure, null);
  assert.deepEqual(facts.map(({ says }) => says), ['Hours go to the ledger']);
  assert.deepEqual(unread, [{ path: 'talk.txt', why: 'The model gave no answer about these sentences, so look at them yourself: The invoice always starts as a draft.' }]);
});

test('a long conversation is read forty sentences at a time, and one stretch that fails does not lose the others', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.lines = ({ text }) => text.includes('The numbers: 41 to 80') ? 'no idea' : sentencesSaying(text, ({ number }) => [{ point: `Rule ${number}`, kind: 'decided' }]);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'talk.txt', Array.from({ length: 90 }, (_, index) => `This is what rule number ${index + 1} says.`).join('\n'));
  await call('POST', `/${id}/read`);
  const { facts, unread } = await rested(id);
  assert.deepEqual(facts.map(({ says }) => says), Array.from({ length: 90 }, (_, index) => `Rule ${index + 1}`));
  assert.deepEqual(unread, []);
  assert.deepEqual(talkAsks(model).map(({ text }) => text.match(/The numbers: \d+ to \d+|no entry yet: \d+/)![0]), ['The numbers: 1 to 40', 'The numbers: 41 to 80', 'The numbers: 41 to 80', 'The numbers: 81 to 90', 'no entry yet: 41']);
});

test('sentences are numbered in their place, and a short one joins its neighbour on the line', () => {
  const { places, shown } = numberedSentences('Travel costs € 25 per zone. "Is that so?" Yes, that is how it is.\nOK.\n\n- a minimum of one hour');
  assert.equal(shown, '1. Travel costs € 25 per zone. "Is that so?" \n2. Yes, that is how it is.\n3. OK.\n\n4. - a minimum of one hour');
  assert.equal(places.length, 4);
});

test('answers to numbered texts are taken in their order when a model writes nonsense for the number', () => {
  const places = (numbers: unknown[], count: number) => byNumber(numbers.map(number => ({ number })), count).map(([place, { number }]) => [place, number]);
  assert.deepEqual(places([2, 1], 2), [[1, 2], [0, 1]]);
  assert.deepEqual(places(['quote', ',', 3], 3), [[0, 'quote'], [1, ','], [2, 3]]);
  assert.deepEqual(places([1, 1], 2), [[0, 1], [1, 1]]);
  assert.deepEqual(places(['[1]', 2], 3), [[1, 2]], 'with one missing nobody knows which');
});

test('quotation marks that a model puts around a text it wrote again are taken off', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, purpose: 'Every visit in one 목록' });
  model.answers.spelling = () => ({ texts: [{ number: ';', text: '"Every visit in one list"' }] });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  assert.equal((await rested(id)).essence!.purpose, 'Every visit in one list');
});

test('a reader sees words where a text names a question or point by its number', () => {
  const story = { id: 'st-1', title: 'Visits', role: '', want: '', soThat: '', value: { outcome: '' }, acceptance: ['Rounds up to a quarter (q-1)', 'After st-2, see q-1 (st-2)', 'Fits a bus (q-9) and s-1', 'Two sources (q-1, h-1)'], outOfScope: [] };
  const refinement = { epics: [], stories: [story, { ...story, id: 'st-2', title: 'Hours', acceptance: [] }], questions: [{ id: 'q-1', ask: 'How to round?' }], facts: [], essence: { core: [], screens: [{ id: 's-1', name: 'Stock' }], hidden: [{ id: 'h-1', what: 'Mail' }], setAside: [] } };
  assert.deepEqual(titled(refinement).stories[0].acceptance, ['Rounds up to a quarter', 'After “Hours”, see “How to round?” (“Hours”)', 'Fits a bus (q-9) and “Stock”', 'Two sources']);
});

test('Dutch words that do not exist are found, and those of the client and compounds are not', async () => {
  const material = ['De monteur opent de werkbon. Monteur, monteur, monteur en monteur. We zeggen Flexbus tegen de wagen.'];
  const texts = ['De montuur zoekt het bonummer', 'De monteur ziet de werkbonregels in de Flexbus', 'Een klant ziet de factuur van € 25', 'Telefoonootjes inplasssen'];
  assert.deepEqual(await wrongWords(material, texts), [['montuur', 'bonummer'], [], [], ['Telefoonootjes', 'inplasssen']]);
  const joined = ['Een voorbrie voor diensthebben, een perklant en de materiaaallijst', 'Een hoofdletterongevoelig zoekveld met klantenlijsten, responstijden en een wachtwoordherstel, en doorschuiven naar de monteursagenda'];
  assert.deepEqual(await wrongWords(material, joined), [['voorbrie', 'diensthebben', 'perklant', 'materiaaallijst'], []], 'two known words written as one are not a compound by that alone');
  assert.deepEqual(await wrongWords(material, ['Een webapp met een service worker, een apikoppeling en een webhook in de sidebar']), [[]], 'words that people who make software use as they are');
  const dictionary = (...words: string[]) => { const holds = (word: string) => words.includes(word); return { correct: holds, isNoun: holds, isVerb: () => false }; };
  const plain = wrongDutch(dictionary('de', 'werk', 'bon', 'klant', 'lijst'), []);
  assert.deepEqual(plain('De klantenlijst, werklijst en KVK'), []);
  assert.deepEqual(plain('De werkbonn'), ['werkbonn']);
  const often = ['Ter controle ter plekke, ter info, ter hoogte van de bon en ter inzage. De bon, een bon, elke bon en die bon.'];
  assert.deepEqual(wrongDutch(dictionary('het', 'werk', 'ros', 'ter', 'bon'), often)('Het werkbon, het roster'), ['roster'], 'a small word ends no compound, however often the client says it');
});

test('a Dutch text with a word that does not exist is written again, and only taken when it is right', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, people: [], purpose: 'De klant krijgt 25 inplasssen', core: ['Een telefoonootjes per dag', 'De wagen heeft een glimpfert', 'Het bonummer 12 staat erop'], questions: [], hidden: [], setAside: [], screens: [{ name: 'Planbord', does: 'De klant ziet de dag', evidence: [] }] });
  model.answers.mending = () => ({ texts: [
    { number: 1, text: '"De klant krijgt 25 afspraken"' }, { number: 2, text: 'Een telefoonootjes op een dag' }, { number: 3, text: 'De wagen heeft een glimpfert' }, { number: 4, text: 'Het bonnummer 13 staat erop' },
  ] });
  const { id } = (await call('POST', '', { name: 'Planner', language: 'nl' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  const { essence, failure } = await rested(id);
  assert.equal(failure, null);
  assert.equal(essence!.purpose, 'De klant krijgt 25 afspraken');
  assert.deepEqual(essence!.core, ['Een telefoonootjes per dag', 'De wagen heeft een glimpfert', 'Het bonummer 12 staat erop']);
  const asked = model.asked.filter(({ name }) => name === 'mending');
  assert.equal(asked.length, 1);
  assert.match(asked[0].text, /1\. \(inplasssen\) "De klant krijgt 25 inplasssen"/);
});

test('a word that is still wrong after the text was written again is asked for on its own', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, people: [], purpose: 'De klant krijgt 25 inplasssen', core: ['Een montuuur per dag', 'De wagen heeft een glimpfert', 'Merk Zwoefke staat erop'], questions: [], hidden: [], setAside: [], screens: [{ name: 'Planbord', does: 'De klant ziet de dag', evidence: [] }] });
  model.answers.words = ({ text }) => ({ words: Object.entries({ inplasssen: 'afspraken', montuuur: '**monteur**', glimpfert: 'glimpferd', Zwoefke: 'Zwoefke' }).map(([word, right]) => ({ number: Number(new RegExp(`^(\\d+)\\. .*\\*\\*${word}\\*\\*`, 'm').exec(text)![1]), right })) });
  const { id } = (await call('POST', '', { name: 'Planner', language: 'nl' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  const { essence } = await rested(id);
  assert.equal(essence!.purpose, 'De klant krijgt 25 afspraken');
  assert.deepEqual(essence!.core, ['Een monteur per dag', 'De wagen heeft een glimpfert', 'Merk Zwoefke staat erop'], 'a word that does not exist either is not taken');
  assert.equal(model.asked.filter(({ name }) => name === 'words').length, 1);
});

test('written Stories are checked against what the client said, and only what was wrong changes', async t => {
  const checker = await modelStandIn();
  t.after(() => checker.close());
  const { operator: { call, drop, rested }, model } = await agency(t, { checker: { ...settings(checker.url), model: 'thinks' } });
  const acceptance = ['The hours go at eight. A planner sees that they went.', 'A visit without a technician is red', 'The list shows today'];
  const right = 'The hours go every night. A planner sees that they went and when.';
  model.answers.proofreading = writtenAgain({ 'Planning by itself': 'Planning all by itself', 'The list shows today': 'The list show today', [right.replace('night', 'nights')]: right });
  model.answers.choosing = versionsIn(['Planning all by itself', 'The list shows today', right]);
  model.answers.stories = async asked => { const { stories } = await plannerAnswers.stories(asked) as { stories: object[] }; return { stories: stories.map(entry => ({ ...entry, acceptance })) }; };
  checker.answers.checking = ({ text }) => {
    if (!text.includes('The Stories:')) return { wrong: [] };
    const at = (words: string) => Number(new RegExp(`^(\\d+)\\. ${words}`, 'm').exec(text)![1]);
    return { wrong: [
      { number: at('The hours go'), by: 'client', words: 'go to the ledger every night', because: 'Anna said every night', right: 'The hours go every nights.' },
      { number: at('The hours go'), by: 'client', words: 'the hours go to the ledger', because: 'Anna wants to see when', right: 'A planner sees that they went and when.' },
      { number: at('A visit without'), by: 'client', words: 'every night', because: 'It is about something else', right: 'Nobody may change the ledger' },
      { number: at('The list shows'), by: 'client', words: 'every night', because: 'Anna misses that list', right: 'The list shows today, but it is not yet there' },
      { number: at('The list shows'), by: 'client', words: 'The one they use now', because: 'Only a proposal says so', right: 'The list shows no hours today' },
      { number: at('The list shows'), by: 'client', words: '', because: 'Nobody said this', right: 'The list shows' },
      { number: at('As a planner'), by: 'sentence', words: 'A planner sees that they went.', because: `Sentence ${at('The hours go')} and stories ${at('A visit without')} to ${at('The list shows')} are about hours, and so is sentence 98`, right: 'As a planner I want to see every visit with its hours, so that nobody waits for a technician' },
      { number: 99, because: 'There is no such number', right: 'The list shows tomorrow' },
    ] };
  };
  const wrote = async () => {
    const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
    await drop(id, 'planner.zip', zipOf(planner));
    await drop(id, 'conversation.txt', 'Anna: the hours go to the ledger every night.');
    await call('POST', `/${id}/read`);
    await rested(id);
    await call('POST', `/${id}/write`, {});
    return rested(id);
  };
  const { stories, failure } = await wrote();
  assert.equal(failure, null);
  assert.deepEqual(stories[0].acceptance, [right, ...acceptance.slice(1)], 'and the language of what changed is read over after that');
  assert.deepEqual(stories[0].outOfScope, ['Planning all by itself'], 'the language of every sentence is read over');
  assert.deepEqual(stories.map(({ version }) => version), [2, 1], 'whoever has the Story open hears that it changed');
  assert.deepEqual([stories[0].want, stories[0].soThat], ['to see every visit with its hours', 'nobody waits for a technician']);
  assert.deepEqual(stories[0].check, { failed: false, changed: [
    { was: acceptance[0], now: right, because: 'Anna said every night. Anna wants to see when' },
    { was: 'As a planner I want to see every visit of today, so that nobody waits for a technician', now: 'As a planner I want to see every visit with its hours, so that nobody waits for a technician', because: '“The hours go every nights. A planner sees that they went…” and “A visit without a technician is red” to “The list shows today” are about hours, and so is sentence 98' },
  ] });
  const asked = checker.asked.filter(({ name, text }) => name === 'checking' && text.includes('The Stories:'));
  assert.equal(asked.length, 1, 'one question for the Stories of both Epics');
  assert.match(asked[0].text, /the hours go to the ledger every night[\s\S]*nobody confirmed\.[^\n]*\n- q-1 Which ledger is it\?/);
  checker.answers.joining = () => ({ missing: [{ data: 'Used parts', takes: 'screen', usedBy: 'st-1', words: 'The list shows today', story: '', epic: 'e-1', title: 'Parts: choose what was used', kind: 'crud', check: 'The technician finds a part by its name' }] });
  assert.deepEqual((await wrote()).stories.map(({ check }) => Boolean(check)), [true, false, true], 'a Story that comes in after that is not checked');
  checker.answers.joining = plannerAnswers.joining;
  checker.answers.checking = () => 'no answer at all';
  const again = await wrote();
  assert.deepEqual([again.failure, again.stories[0].acceptance], [null, acceptance], 'a check that fails changes nothing');
  assert.deepEqual(again.stories[0].check, { failed: true, changed: [] }, 'and the page can say so');
});

test('the check runs while the Stories are read for what they need, on many Stories at once, and leaves alone what a person changes meanwhile', async t => {
  const checker = await modelStandIn(), asked: string[] = [];
  t.after(() => checker.close());
  let met = () => {};
  const both = new Promise<void>(resolve => { met = resolve; });
  const { operator: { call, drop, rested }, model } = await agency(t, { parallel: 3, checker: { ...settings(checker.url), model: 'thinks' } });
  const epics = ['Planning', 'Ledger', 'Parts'].map((title, epic) => ({ title, outcome: 'It works', stories: Array.from({ length: 8 }, (_, index) => ({ title: `${title}: part ${index + 1}`, kind: 'crud', worth: 'must', covers: epic || index ? [] : ['c-1', 's-1', 'h-1'], files: [] })) }));
  model.answers.outline = () => ({ epics });
  const things = ['bus', 'map', 'key', 'roof', 'pump', 'tank', 'door', 'wall', 'lamp', 'sink', 'fan', 'pipe', 'rack', 'desk', 'gate', 'sign', 'seat', 'step', 'tray', 'vent', 'wire', 'tool', 'tyre', 'belt'];
  model.answers.stories = async given => { const { stories } = await plannerAnswers.stories(given) as { stories: { id: string }[] }; return { stories: stories.map(({ id }) => ({ id, title: '', want: `a ${things[Number(id.slice(3)) - 1]}`, soThat: '', acceptance: ['The hours go at eight', 'The list shows today'] })) }; };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  const meets = (name: string) => { asked.push(name); if (new Set(asked).size === 2) met(); return both; };
  let step = '';
  checker.answers.joining = async () => { await meets('joining'); return { missing: [] }; };
  checker.answers.checking = async ({ text }) => {
    await meets('checking');
    step = (await call('GET', `/${id}`)).body.refinement.work.step;
    if (text.includes('## Planning: part 1\n')) assert.equal((await call('PATCH', `/${id}/stories/st-1`, { acceptance: ['The hours go at nine', 'The list shows today'] })).status, 200);
    if (text.includes('## Planning: part 2\n')) assert.equal((await call('POST', `/${id}/decide`, { stories: ['st-2'], state: 'approved' })).status, 200);
    return { wrong: [...text.matchAll(/^(\d+)\. The (hours go at eight|list shows today)$/gm)].slice(0, 6).map(([, number, what]) => ({ number: Number(number), by: 'client', words: 'the hours go to the ledger every night', because: 'Anna said so', right: what.startsWith('hours') ? 'The hours go every night' : 'The list shows tonight' })) };
  };
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'conversation.txt', 'Anna: the hours go to the ledger every night.');
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const { stories, failure } = await rested(id);
  assert.deepEqual([failure, step], [null, 'check']);
  const parts = checker.asked.filter(({ name }) => name === 'checking').map(({ text }) => [...text.matchAll(/^## (.*)$/gm)].map(([, title]) => title));
  assert.deepEqual(parts.map(titles => titles.length).sort(), [16, 8], 'an Epic is never cut in two');
  assert.deepEqual(parts.flat().sort(), stories.map(({ title }) => title).sort(), 'and every Story is in one question');
  const [one, two, three, ...others] = stories;
  assert.deepEqual([one.acceptance, one.check!.changed.map(({ was }) => was)], [['The hours go at nine', 'The list shows tonight'], ['The list shows today']]);
  assert.deepEqual([two.state, two.acceptance, two.check], ['approved', ['The hours go at eight', 'The list shows today'], undefined]);
  assert.deepEqual([three.acceptance, three.check!.changed.length, three.version], [['The hours go every night', 'The list shows tonight'], 2, 2]);
  assert(others.every(({ check }) => check && !check.failed), 'nobody has to look at one again');
});

test('a check changes a Story only with words that show it, and never takes out what the prototype holds', () => {
  const grounds = { said: 'Anna: a photo of the visit may be 20 MB.\nEvery planner may change a visit', given: 'kind;most\nindexation;4%\nphotos;32', prototype: "if (size > 25 * mb) refuse('This photo is too large')" };
  const was = 'A photo of more than 25 MB is refused with "This photo is too large"', others = ['A visit closes after 30 days'];
  const holds = (by: string, words: string, right: string, from = was) => isGrounded({ by, words, was: from, right }, grounds, others);
  assert.equal(holds('client', 'may be 20 MB', was.replace('25', '20')), true);
  assert.equal(holds('client', 'Anna says that the photo of a visit may be 20 MB', was.replace('25', '20')), true, 'also when a few words differ');
  assert.equal(holds('client', 'indexation;4%', 'Hours rise with 4% at most', 'Hours rise with 5% at most'), true, 'a table that came along counts too');
  assert.equal(holds('client', 'photos;32', was.replace('25', '32')), false, 'but not against the prototype');
  assert.equal(holds('client', 'may be 15 MB', was.replace('25', '15')), false, 'nobody said this');
  assert.equal(holds('client', '', 'A photo is refused'), false);
  assert.equal(holds('client', 'Every planner may change a visit', 'A photo is refused with "This photo is too large"'), false, 'these words say nothing about the number in the code');
  assert.equal(holds('client', 'Every planner may change a visit', 'Every planner may change a visit', 'Only 1 planner may change a visit'), true, 'a number that is in no file may go');
  assert.equal(holds('sentence', 'closes after 30 days', 'A visit closes after 30 days', 'A visit closes after 14 days'), true);
  const room = 'The report holds a photo of every room', floor = 'The report holds a photo of every floor';
  const said = (words: string, right: string, from: string) => isGrounded({ by: 'client', words, was: from, right }, { ...grounds, said: 'We want a photo of every room. The weather comes later' }, []);
  assert.deepEqual([said('a photo of every room', floor, room), said('a photo of every room', room, floor)], [false, true], 'the words of the client have to speak for the change');
  assert.equal(said('The weather comes later', 'The page shows the visits', 'The page shows the visits and the weather'), true, 'what comes later may go');
  assert.equal(holds('language', '', 'A photo is refused with "This photo is too large"'), false);
  assert.equal(holds('language', '', was.replace('is refused', 'gets refused')), true);
  assert.deepEqual([holds('sum', '', 'That makes 208.20', 'That makes 207'), holds('sum', '', 'That makes a total', 'That makes 207')], [true, false]);
});

test('the page shows what the check put right word for word, and which Stories nobody checked', () => {
  assert.equal(corrected({ was: 'More than <500> metres a day', now: 'At least <500> metres a day' }), '<del>More than</del> <ins>At least</ins> &lt;500&gt; metres a day');
  assert.equal(corrected({ was: 'The list shows today', now: 'The list also shows today' }), 'The list <ins>also</ins> shows today');
  assert.equal(corrected({ was: 'It is is red', now: 'It is red' }), 'It is <del>is</del> red');
  assert.equal(corrected({ was: 'As a planner I want can see every visit, so that nobody waits', now: 'As a planner I want to see every visit, so that nobody waits.' }), 'As a planner I want <del>can</del> <ins>to</ins> see every visit, so that nobody waits.', 'a full stop is no change');
  assert.equal(corrected({ was: 'It is red at eight and the list says so', now: 'It is green at nine and the list says so' }), 'It is <del>red at eight</del> <ins>green at nine</ins> and the list says so', 'a word between two changes goes along');
  const story = (id: string, title: string, check?: object) => ({ ...blankStory(id, 'e-1'), title, written: true, check });
  const refinement = { id: 'r-1', language: 'en', stage: 'stories', essence: { purpose: 'x', core: [], people: [], screens: [], hidden: [], setAside: [] }, questions: [], facts: [], materials: [], epics: [{ id: 'e-1', title: 'All', outcome: '' }], joined: true,
    stories: [story('st-1', 'Visits', { failed: false, changed: [{ was: 'It is red', now: 'It is green', because: 'Anna said green' }] }), story('st-2', 'Hours', { failed: true, changed: [] }), story('st-3', 'Rights')] } as unknown as Refinement;
  const page = (more = {}) => storiesPage({ refinement: { ...refinement, ...more }, mayEdit: true, filter: 'all', reads: true, open: new Set(['refine-checked', 'st-1']) });
  assert.match(page(), /1 sentence put right after a check[^]*Visits[^]*It is <del>red<\/del> <ins>green<\/ins>[^]*Anna said green/);
  assert.match(page(), /1 story was not checked against what was said[^]*<li>Hours<\/li><\/ul>/);
  assert.match(page(), /1 sentence put right after a check against what was said/);
  assert.doesNotMatch(page({ work: { kind: 'write' } }), /after a check/);
});

test('a question stands on its own, and what the model told behind it goes with why it is asked', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.essence = async asked => { const essence = await plannerAnswers.essence(asked) as { questions: Record<string, unknown>[] }; return { ...essence, questions: [{ ...essence.questions[0], ask: 'Which ledger is it? Anna does not know. She asks Tom.' }, { ...essence.questions[1], ask: 'There are two planners. Who may change a visit?' }] }; };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  const { questions } = await rested(id);
  assert.deepEqual(questions.map(({ ask, why }) => [ask, why]), [['Which ledger is it?', 'Anna does not know. She asks Tom. The link depends on it'], ['There are two planners. Who may change a visit?', 'It decides the rights']]);
});

test('the language of the essence and the questions is read over before anybody sees them, and what they say stays', async t => {
  const checker = await modelStandIn();
  t.after(() => checker.close());
  const { operator: { call, drop, rested }, model } = await agency(t, { checker: { ...settings(checker.url), model: 'thinks' } });
  const [wrong, right] = ['sees', 'see'].map(form => `Anna has two planners. They ${form} at once which visit has no technician.`);
  model.answers.essence = async asked => ({ ...await plannerAnswers.essence(asked) as object, purpose: wrong });
  model.answers.proofreading = writtenAgain({
    [wrong]: right, 'It was said and no screen shows it': '6. It was said and no screen ever shows it', 'Which ledger is it?': 'Which ledger are it?',
    'Shows the visits of today': 'Shows the 12 visits of today', 'The one they use now': 'Is it the one they use now?', 'It decides the rights': 'Anna said that every planner may change it',
  });
  model.answers.choosing = versionsIn([right, 'It was said and no screen ever shows it', 'Which ledger is it?']);
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await drop(id, 'conversation.txt', 'Anna: the hours go to the ledger every night.');
  await call('POST', `/${id}/read`);
  const { essence, questions, failure } = await rested(id);
  assert.deepEqual([failure, essence!.purpose, essence!.hidden[0].why], [null, right, 'It was said and no screen ever shows it']);
  assert.equal(questions[0].ask, 'Which ledger is it?', 'the old text is the correct one');
  assert.deepEqual([essence!.screens[0].does, questions[0].proposal, questions[1].why], ['Shows the visits of today', 'The one they use now', 'It decides the rights']);
  const picked = model.asked.filter(({ name }) => name === 'choosing').map(({ text }) => text).join('\n');
  assert.equal([...picked.matchAll(/^a: /gm)].length, 3, 'a figure, a question or other words are no matter of language');
  const asked = model.asked.filter(({ name }) => name === 'proofreading');
  assert.deepEqual(asked.flatMap(({ text }) => [...text.matchAll(/^## (.+)$/gm)].map(([, title]) => title)), ['What it is for', 'What has to work first', 'Planner', 'Screen: Visits', 'No screen shows', 'Not in the first version: Weather widget', 'Question 1', 'Question 2']);
  assert.equal(checker.asked.length, 0, 'the checker does not see the prototype');
});

test('a text written again keeps its names and most of its words', () => {
  const was = 'Anna Planners heeft 7 collega’s en 60 klanten, en houdt het bezoeklogboeek bij op papier. Niemand anders kan daar bij.';
  assert.equal(isRewrite(was.replace('bezoeklogboeek', 'bezoekenlogboek'), was, ['bezoeklogboeek'], ['Planners']), true);
  assert.equal(isRewrite(was.replace('het bezoeklogboeek', 'de bezoeken'), was, ['bezoeklogboeek'], ['Planners']), true);
  assert.equal(isRewrite(was.replace('bezoeklogboeek', 'bezoekenlogboek').replace('Anna Planners', 'Het bezoekenlogboek'), was, ['bezoeklogboeek'], ['Planners']), false);
  assert.equal(isRewrite('Anna Planners heeft 7 collega’s en 60 klanten, en houdt een bezoekenlogboek bij.', was, ['bezoeklogboeek'], ['Planners']), false);
  assert.equal(isRewrite('De lijst toont vandaag', was, ['bezoeklogboeek']), false);
});

test('a text that a check writes again takes the place of what it is about', () => {
  const rule = 'The new amount is the old one times the index, in whole euros.', example = 'Example: 200 with 4% becomes 207.', last = 'Nobody is told.';
  assert.equal(putRight(`${rule} ${example} ${last}`, `The new amount is the old one times the index, in cents. Example: 200 with 4% becomes 208.20.`), `The new amount is the old one times the index, in cents. Example: 200 with 4% becomes 208.20. ${last}`);
  assert.equal(putRight(`${last} ${rule}`, `Anna is told. ${rule}`), `Anna is told. ${rule}`, 'also what became of a sentence next to one that stayed');
  assert.equal(putRight('A visit shows its hours. The planner types them in.', 'A visit shows its hours, and the planner types them in.'), 'A visit shows its hours, and the planner types them in.');
  assert.equal(putRight(`${rule} ${example}`, 'Example: 200 with 4% becomes 208.'), `${rule} Example: 200 with 4% becomes 208.`);
  assert.equal(putRight('A visit without a technician turns green', 'A visit without a technician turns red'), 'A visit without a technician turns red');
  assert.equal(putRight(example, 'A planner opens the list'), undefined);
});

test('a Story is one sentence in the language of the client, and its parts come back out of it', () => {
  const story = { role: 'planner', want: 'de lijst van vandaag, met de monteurs, zien', soThat: 'niemand wacht' };
  assert.equal(storySentence(story, 'nl'), 'Als planner wil ik de lijst van vandaag, met de monteurs, zien, zodat niemand wacht');
  assert.deepEqual(partsOfSentence(storySentence(story, 'nl'), 'nl'), story);
  assert.deepEqual(partsOfSentence('As a planner, I want to see today so that nobody waits', 'en'), { role: 'planner', want: 'to see today', soThat: 'nobody waits' });
  assert.equal(partsOfSentence('The list shows today', 'en'), undefined);
  assert.match(storiesText([{ ...blankStory('st-1', 'e-1'), title: 'Visits', want: 'to see today', acceptance: ['Today is on top'], outOfScope: ['Making a visit'] }]), /- Today is on top\n {2}- Not here: Making a visit/);
});

test('a part of the sentence that runs on into the next one stops where that one starts', () => {
  const planner = { role: 'planner', want: 'de lijst van vandaag zien', soThat: 'niemand wacht' };
  for (const said of [
    { Als: 'planner', wil_ik: 'de lijst van vandaag zien', zodat: 'niemand wacht' },
    { Als: 'planner', wil_ik: 'de lijst van vandaag zien, zodat', zodat: 'niemand wacht' },
    { Als: 'planner', wil_ik: 'de lijst van vandaag zien, zodat ik weet wie er is.', zodat: 'niemand wacht' },
    { Als: 'planner wil ik de lijst van vandaag zien, zodat niemand wacht.', wil_ik: 'de lijst van vandaag zien, zodat niemand wacht', zodat: 'niemand wacht' },
    { Als: 'planner', wil_ik: 'de lijst van vandaag zien, zodat niemand wacht', zodat: '' },
  ]) assert.deepEqual(placesIn(said), planner, JSON.stringify(said));
  assert.deepEqual(placesIn({ As_a: 'planner', I_want: 'to sort the list so that the newest comes first', so_that: 'I see what is new' }), { role: 'planner', want: 'to sort the list so that the newest comes first', soThat: 'I see what is new' });
  assert.deepEqual(placesIn({ role: 'planner', want: 'to see today', soThat: 'nobody waits' }), { role: 'planner', want: 'to see today', soThat: 'nobody waits' });
});

test('the sentences of a Story call another one by its title, and hold no other ids', () => {
  const titles = new Map([['st-2', 'Ledger: hours every night'], ['e-1', 'Planning']]);
  assert.deepEqual(['The list (s-1) shows today', 'As in the answers (q-1, q-2) and (screen s-3)', 'That is st-2.', 'That is st-2 Ledger', 'Part of e-1', 'See st-9'].map(text => withoutIds(text, titles)),
    ['The list shows today', 'As in the answers and', 'That is “Ledger: hours every night”.', 'That is Ledger', 'Part of “Planning”', 'See st-9']);
});

test('findings of a long page share the room, lose their quotes first, and are named when they do not fit', () => {
  const finding = (index: number, kind = 'rule') => ({ path: 'index.html', kind, what: `Finding ${index} about the work`, quote: 'words from the page '.repeat(5) });
  const small = [finding(1)], large = Array.from({ length: 20 }, (_, index) => finding(index + 2, index === 19 ? 'screen' : 'rule'));
  const whole = partsText([small, large], 100_000);
  assert.deepEqual([whole.left, whole.text.split('\n').filter(line => line.includes('words from the page')).length], [[], 21]);
  const tight = partsText([small, large], 2_000);
  assert.deepEqual(tight.left, [], 'the room the small part does not need goes to the large one');
  assert.match(tight.text, /Finding 21 about the work \([^)]*words from the page/, 'a screen keeps its words longest');
  assert.doesNotMatch(tight.text, /Finding 5 about the work \([^)]*words from/);
  const short = partsText([small, large], 700);
  assert(short.left.length > 0 && short.left.length < 15);
  assert(short.text.includes('Finding 1 ') && short.text.includes('Finding 21 '));
  assert(short.text.length < 850);
});

test('a checker answers only the questions that look over what was written', async t => {
  const checker = await modelStandIn();
  t.after(() => checker.close());
  const { operator: { call, drop, rested }, model } = await agency(t, { checker: { ...settings(checker.url), model: 'thinks' } });
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  assert.equal((await rested(id)).failure, null);
  assert.deepEqual([...new Set(checker.asked.map(({ name }) => name))], ['keeping', 'joining', 'answering', 'ordering', 'comparing']);
  assert.equal(model.asked.some(({ name }) => name === 'joining'), false);
});

test('a checker shares the endpoint, key and limits of the model that writes, but not its sampling', () => {
  const name = 'UNFOLD_REFINER_CHECKER_X';
  process.env[name] = 'sk-check';
  try {
    const one = { baseUrl: 'https://litellm.example/v1', keyEnv: name, model: 'writes', effort: 'low', temperature: 0.7, topP: 0.8, timeoutSeconds: 700 };
    const { checker } = refinerSettings({ ...one, checker: { model: 'thinks', outputTokens: 64_000 } }, 'live')!;
    assert.deepEqual([checker!.model, checker!.baseUrl, checker!.keyEnv, checker!.outputTokens, checker!.timeoutSeconds, checker!.effort, checker!.temperature, checker!.topP], ['thinks', one.baseUrl, name, 64_000, 700, undefined, undefined, undefined]);
    assert.equal(refinerSettings({ ...one, others: [{ ...one, name: 'Two', checker: { model: 'three' } }] }, 'live')!.others![0].checker!.model, 'three');
    assert.throws(() => refinerSettings({ ...one, checker: { model: 'thinks', baseUrl: 'https://elsewhere.example' } }, 'live'), /refiner\.checker\.baseUrl is not a setting/);
    assert.throws(() => refinerSettings({ ...one, checker: 'thinks' }, 'live'), /refiner\.checker must be an object/);
    assert.throws(() => refinerSettings({ ...one, checker: {} }, 'live'), /refiner\.checker\.model must name/);
  } finally { delete process.env[name]; }
});

test('the page for a wrong address is no screen, and a customer who does not exist is something else', () => {
  assert.deepEqual(['Pagina niet gevonden', 'Page not found', '404', 'Not found page', 'Klant niet gevonden', 'Pagina Klanten'].map(name => isWrongAddress(name)), [true, true, true, true, false, false]);
  assert.deepEqual([isWrongAddress('Not found'), isWrongAddress('Lost', ['src/pages/not-found.tsx']), isWrongAddress('Lost', ['src/pages/not-found.tsx', 'src/App.tsx'])], [true, true, false]);
});

test('the sampling that is set goes along with every question, but not with those that list the points of a whole piece, and cooler with those about language', async () => {
  const sent: Record<string, unknown>[] = [];
  const answer = async (_: unknown, init?: RequestInit) => { sent.push(JSON.parse(String(init!.body))); return Response.json({ choices: [{ message: { content: '{}' }, finish_reason: 'stop' }] }); };
  const ask = (more: object, name: string) => new StructuredModel({ ...settings('http://127.0.0.1:1/v1'), ...more }, { fetch: answer as typeof fetch }).ask({ name, system: 'x', parts: [{ text: 'x' }], schema: {} });
  for (const name of ['facts', 'quotes', 'lines', 'heard', 'stories']) await ask({ temperature: 0.7, topP: 0.8 }, name);
  await ask({ temperature: 0.7, topP: 0.8 }, 'proofreading');
  await ask({}, 'proofreading');
  await ask({}, 'stories');
  assert.deepEqual(sent.map(({ temperature, top_p }) => [temperature, top_p]), [[undefined, undefined], [undefined, undefined], [0.7, 0.8], [0.7, 0.8], [0.7, 0.8], [0.2, 0.8], [undefined, undefined], [undefined, undefined]]);
  assert.ok(sent.slice(-2).every(body => !('temperature' in body)), 'a model that takes no temperature gets none');
});

test('a model writes the parts of a Story under the words in front of them, and they are read in any language', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.stories = async asked => { const { stories } = await plannerAnswers.stories(asked) as { stories: Record<string, unknown>[] }; return { stories: stories.map(({ role, want, soThat, ...entry }) => ({ ...entry, Als: 'planner', wil_ik: 'de lijst van vandaag zien', zodat: 'niemand wacht' })) }; };
  const { id } = (await call('POST', '', { name: 'Planner', language: 'nl' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const { stories } = await rested(id);
  assert.deepEqual([stories[0].role, stories[0].want, stories[0].soThat], ['planner', 'de lijst van vandaag zien', 'niemand wacht']);
  assert.match(model.asked.find(({ name }) => name === 'stories')!.system, /- Als, wil_ik and zodat are the three parts of one sentence, "Als \.\.\. wil ik \.\.\., zodat \.\.\."/);
});

test('a Story whose sentence the model left empty is asked for again', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  let times = 0;
  model.answers.stories = async asked => {
    const { stories } = await plannerAnswers.stories(asked) as { stories: Record<string, unknown>[] };
    times += 1;
    return times > 1 ? { stories } : { stories: stories.map((entry, index) => index ? entry : { ...entry, role: '>', want: '>', soThat: '>' }) };
  };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const { stories, failure } = await rested(id);
  assert.equal(failure, null);
  assert.deepEqual(stories.filter(({ role, want, soThat }) => [role, want, soThat].includes('>')), []);
  assert(stories.every(({ written, want }) => written && want));
});

test('a Story reads as one sentence when the model repeats its own words', async t => {
  const { operator: { call, drop, rested }, model } = await agency(t);
  model.answers.stories = async asked => { const { stories } = await plannerAnswers.stories(asked) as { stories: object[] }; return { stories: stories.map((entry, index) => ({ ...entry, role: 'Als planner', want: index ? 'wil ik graag de lijst zien' : 'ik de lijst zie', soThat: 'zodat niemand wacht' })) }; };
  const { id } = (await call('POST', '', { name: 'Planner' })).body.refinement;
  await drop(id, 'planner.zip', zipOf(planner));
  await call('POST', `/${id}/read`);
  await rested(id);
  await call('POST', `/${id}/write`, {});
  const { stories } = await rested(id);
  assert.deepEqual([stories[0].role, stories[0].want, stories[0].soThat], ['planner', 'dat ik de lijst zie', 'niemand wacht']);
  assert.equal(stories[1].want, 'de lijst zien');
});
