import assert from 'node:assert/strict';
import { test } from 'node:test';
import { everyText, arranged, entryFor, fileOf, languages, misfits, missing, readDictionaries, written } from '../scripts/languages/dictionary.mjs';
import { rewritePage, rewriteTexts } from '../scripts/languages/texts.mjs';

const texts = everyText();

for (const language of languages) {
  const dictionaries = readDictionaries(language);

  test(`every text of the app has its words in ${language}`, () => {
    const left = missing(texts, dictionaries).map(({ path, line, key }) => `${fileOf(path)}:${line} ${key}`);
    assert.deepEqual(left, [], 'run npm run dutch and fill in the empty words it lists');
  });

  test(`every translation in ${language} fits the sentence it stands for`, () => assert.deepEqual(misfits(dictionaries), []));

  test(`the dictionaries of ${language} hold what the app says and nothing else, in the order npm run dutch writes`, () => {
    const kept = arranged(texts, dictionaries);
    assert.deepEqual([...dictionaries.keys()].sort(), [...kept.keys()].sort(), 'run npm run dutch');
    for (const [name, entries] of kept) assert.equal(written(dictionaries.get(name)), written(entries), `languages/${language}/${name}.json: run npm run dutch`);
  });
}

const spoken = (source, words, values = {}) => new Function(...Object.keys(values), `${rewriteTexts(source, key => words[key]).code}\nreturn said;`)(...Object.values(values));
const keysOf = source => rewriteTexts(source).texts.map(({ key }) => key);

test('a sentence puts its values where the other language wants them', () => {
  const said = spoken('const said = `${agent.name} works on ${title}`;', { '{name} works on {title}': 'Aan {title} werkt {name}' }, { agent: { name: 'Ada' }, title: 'the cart' });
  assert.equal(said, 'Aan the cart werkt Ada');
});

test('a sentence that chooses between words keeps its choice, may make it twice and may leave it out', () => {
  const source = 'const said = `${plural(count, "task")} ${count === 1 ? "is" : "are"} ready`;';
  const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
  assert.deepEqual(keysOf(source), ['{tasks} {is|are} ready', 'task|tasks']);
  const inDutch = (said, count) => spoken(source, { '{tasks} {is|are} ready': said, 'task|tasks': 'taak|taken' }, { count, plural });
  assert.equal(inDutch('{tasks} {is|zijn} klaar', 1), '1 taak is klaar');
  assert.equal(inDutch('{tasks} {is|zijn} klaar en {wacht|wachten} op jou', 3), '3 taken zijn klaar en wachten op jou');
  assert.equal(inDutch('Klaar: {tasks}', 2), 'Klaar: 2 taken');
});

test('a chosen word beside a value is one text, so the other language can say it its own way', () => {
  const source = 'const said = `${first ? "Due" : "due"} ${date}`;';
  assert.deepEqual(keysOf(source), ['{Due|due} {date}']);
  assert.equal(spoken(source, { '{Due|due} {date}': '{Klaar op|klaar op} {date}' }, { first: true, date: '3 mei' }), 'Klaar op 3 mei');
});

test('markup is read as the sentences in it, with the tags inside a sentence and without the ones around it', () => {
  const source = 'const said = `<div class="note" title="Read this"><p>Open <a href="#${id}">the task</a> to go on.</p><p>${escape(name)}</p></div>`;';
  assert.deepEqual(keysOf(source).sort(), ['Open <a>the task</a> to go on.', 'Read this']);
  assert.equal(spoken(source, { 'Open <a>the task</a> to go on.': 'Ga verder in <a>de taak</a>.', 'Read this': 'Lees dit' }, { id: 7, name: 'Ada', escape: String }),
    '<div class="note" title="Lees dit"><p>Ga verder in <a href="#7">de taak</a>.</p><p>Ada</p></div>');
});

test('ids, classes, addresses and what code compares with are no texts', () => {
  assert.deepEqual(keysOf('const kind = item.state === "Ready for review" ? "is-live" : "work-item"; fetch(`/api/work/${id}`); node.classList.add("open"); button({ action: "retry", icon: "refresh", variant: "ghost" });'), []);
});

test('single words count as texts in a table that says it holds words', () => {
  assert.deepEqual(keysOf('const stateWords = { queued: "queued", idle: "idle" };'), ['queued', 'idle']);
  assert.deepEqual(keysOf('const states = { queued: "queued", idle: "idle" };'), []);
});

test('the words a module compares with are listed, because code that compares with a text breaks in another language', () => {
  const { texts: said, compared } = rewriteTexts('const label = "Not reported"; if (value === "Not reported") hide();');
  assert.deepEqual([said.map(({ key }) => key), compared.map(({ key }) => key)], [['Not reported'], ['Not reported']]);
});

test('a translation that does not fit its sentence is refused with what is wrong', () => {
  const refused = (source, key, words) => () => rewriteTexts(source, asked => asked === key ? words : undefined);
  assert.throws(refused('say(`${name} is ready now`)', '{name} is ready now', 'Nu klaar'), /leaves out \{name\}/);
  assert.throws(refused('say(`${name} is ready now`)', '{name} is ready now', '{who} is klaar'), /names \{who\}/);
  assert.throws(refused('say("<p>Read <b>this</b> first</p>")', 'Read <b>this</b> first', 'Lees dit eerst'), /leaves out <b>/);
  assert.throws(refused('plural(count, "task")', 'task|tasks', 'taak'), /needs one word for one and one for several/);
  assert.throws(refused('say(\'<a title="Open it now">x</a>\')', 'Open it now', 'Open "dit" nu'), /cannot hold/);
});

test('a brace that is part of the text stays, and is no value', () => {
  assert.equal(spoken('const said = { hint: "Unfold fills in {client} for you." }.hint;', { 'Unfold fills in {client} for you.': 'Unfold vult {client} voor je in.' }), 'Unfold vult {client} voor je in.');
});

test('the entry page is translated like a module', () => {
  assert.equal(rewritePage('<title>Unfold</title><noscript>Turn on JavaScript to go on.</noscript>', key => ({ 'Turn on JavaScript to go on.': 'Zet JavaScript aan om verder te gaan.' })[key]).html,
    '<title>Unfold</title><noscript>Zet JavaScript aan om verder te gaan.</noscript>');
});

test('a module finds its words in its own dictionary, then in that of its folder, then in the shared one', () => {
  const dictionaries = new Map([['shared', { Open: 'Openen', Run: null }], ['screens/work', { Open: 'Open' }], ['screens/work/log', { Open: 'Bekijken' }]]);
  assert.deepEqual(['screens/work/log.js', 'screens/work/run.js', 'views/now.js'].map(path => entryFor(dictionaries, path, 'Open')), ['Bekijken', 'Open', 'Openen']);
  assert.equal(entryFor(dictionaries, 'views/now.js', 'Run'), null);
  assert.equal(entryFor(dictionaries, 'views/now.js', 'Close'), undefined);
});

test('words move to the shared dictionary once two folders say them alike, and leave once nobody says them', () => {
  const uses = [{ key: 'Close', path: 'views/a.js', area: 'views' }, { key: 'Close', path: 'core/b.js', area: 'core' }, { key: 'Save', path: 'core/b.js', area: 'core' }];
  const kept = arranged(uses, new Map([['views', { Close: 'Sluiten', Gone: 'Weg' }]]));
  assert.deepEqual(Object.fromEntries(kept), { shared: { Close: 'Sluiten' }, core: { Save: '' } });
  assert.deepEqual(missing(uses, kept).map(({ key }) => key), ['Save']);
});
