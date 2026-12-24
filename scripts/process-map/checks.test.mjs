import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findProblems } from './checks.mjs';
import { readEntries } from './entries.mjs';
import { readFlags } from './flags.mjs';
import { readActors, readProcesses, readTalks } from './model.mjs';

const element = (id, kind, title, description, metadata) => [id, { id, kind, title, description: { md: description }, metadata }];
const relation = (kind, source, target, title) => ({ kind, title, source: { model: source }, target: { model: target } });

function validModel() {
  return {
    elements: Object.fromEntries([
      element('api', 'application', 'API', 'Takes requests.', { source: 'app:src/api.go' }),
      element('worker', 'application', 'Worker', 'Runs the work.', { source: 'app:src/worker.go' }),
      element('unknown', 'open', 'Unknown', 'Nobody knows.'),
      element('p', 'process', 'Process', 'What it does.', { begins: 'a', ends: 'b', flow: 'in sequence', checked: '2026-01-31', guide: 'app:docs/guide.md' }),
      element('p.one', 'part', 'Part', 'What it covers.'),
      element('p.one.first', 'step', 'Take the request', 'The API takes it.', {
        certainty: 'observed',
        source: 'app:src/api.go#Take',
        test: 'app:src/api_test.go#"takes the request"',
        behind: 'requests.take',
      }),
      element('p.one.second', 'step', 'Run it', 'Runs.\n\n**Watch out:** slow.\n\n**Question:** how slow?', { certainty: 'assumed' }),
    ]),
    relations: {
      a: relation('does', 'api', 'p.one.first'),
      b: relation('does', 'worker', 'p.one.second'),
      c: relation('uses', 'p.one.second', 'api'),
      d: relation('talks', 'worker', 'api', 'asks for work'),
    },
    views: {
      p_one: {
        edges: [
          { source: 'api', target: 'worker', notes: { txt: '[[p.one.first]]' } },
          { source: 'worker', target: 'api', notes: { txt: '[[p.one.second]]' } },
        ],
      },
    },
  };
}

const validConfig = () => ({
  groups: [{ title: 'Main', processes: ['p'] }],
  flags: { registry: 'app:flags.json' },
  standsOut: [{ text: 'It is slow.', step: 'p.one.second' }],
});

const validEntries = () => [
  {
    title: 'Calls',
    intro: 'What the API takes.',
    from: [{ reader: 'matches', repository: 'app', path: 'src', only: '^api\\.go$', find: 'Handle\\("([^"]+)"' }],
    rules: [
      { entries: 'POST /work', step: 'p.one.first' },
      { entries: 'GET /health', outside: 'Says that the API is alive' },
    ],
  },
];

const validContent = () => ({
  'app:src/api.go': 'func Take() {}\nfunc TakeLater() {}\nHandle("POST /work", Take)\nHandle("GET /health", alive)',
  'app:src/api_test.go': 't.Run("takes the request", func() {})',
  'app:src/worker.go': 'package worker',
  'app:docs/guide.md': '# Guide',
  'app:flags.json': JSON.stringify({ flags: { 'requests.take': { defaultVariant: 'off', variants: { on: true, off: false }, metadata: { title: 'Take requests' } } } }),
});

const inMemory = (content) => ({
  file: ({ repository, path }) => content[`${repository}:${path}`],
  names: ({ repository, path }) =>
    Object.keys(content)
      .filter((name) => name.startsWith(`${repository}:${path}/`))
      .map((name) => name.slice(`${repository}:${path}/`.length)),
});

function problemsAfter(change = () => {}) {
  const exported = validModel();
  const config = validConfig();
  const kinds = validEntries();
  const content = validContent();
  change({ exported, config, kinds, content, step: (name) => exported.elements[`p.one.${name}`] });
  const files = inMemory(content);
  return findProblems({
    processes: readProcesses(exported),
    actors: readActors(exported),
    talks: readTalks(exported),
    entries: readEntries(kinds, files),
    flags: readFlags(config.flags, files),
    config,
    repositories: { app: { ref: 'v1' } },
    files,
  });
}

const words = (count) => Array.from({ length: count }, () => 'word').join(' ');

test('a correct model has no problems', () => {
  assert.deepEqual(problemsAfter(), []);
});

test('an unknown actor is allowed and needs no arrow', () => {
  assert.deepEqual(
    problemsAfter(({ exported }) => {
      exported.relations.a.source.model = 'unknown';
    }),
    [],
  );
});

test('a connection between programs that no step mentions is allowed', () => {
  assert.deepEqual(
    problemsAfter(({ exported }) => {
      exported.elements.store = element('store', 'database', 'Store', 'Keeps the work.', { source: 'app:src/api.go' })[1];
      exported.relations.e = relation('talks', 'api', 'store', 'keeps the work');
    }),
    [],
  );
});

test('steps follow the order of the drawing', () => {
  const exported = validModel();
  exported.views.p_one.edges.reverse();
  assert.deepEqual(
    readProcesses(exported)[0].parts[0].steps.map((found) => found.anchor),
    ['second', 'first'],
  );
});

test('warnings and questions are read apart from the text', () => {
  const second = readProcesses(validModel())[0].parts[0].steps[1];
  assert.deepEqual([second.text, second.watchOuts, second.questions], [['Runs.'], ['slow.'], ['how slow?']]);
});

test('the first rule that fits decides about a way in', () => {
  const [{ rules }] = readEntries(
    [{ ...validEntries()[0], rules: [{ entries: 'POST *', step: 'p.one.first' }, { entries: '*', outside: 'The rest' }] }],
    inMemory(validContent()),
  );
  assert.deepEqual(rules.map((rule) => rule.entries), [['POST /work'], ['GET /health']]);
});

const mistakes = {
  'a process outside the overview': [({ config }) => (config.groups[0].processes = []), /exactly one group/],
  'a process twice in the overview': [({ config }) => config.groups[0].processes.push('p'), /exactly one group/],
  'an overview entry without a process': [({ config }) => config.groups[0].processes.push('gone'), /not in the model/],
  'a finding about a step that is gone': [({ config }) => (config.standsOut[0].step = 'p.one.gone'), /p\.one\.gone, which is not a step/],
  'no beginning': [({ exported }) => delete exported.elements.p.metadata.begins, /begins with/],
  'no end': [({ exported }) => delete exported.elements.p.metadata.ends, /ends with/],
  'an unclear flow': [({ exported }) => (exported.elements.p.metadata.flow = 'mostly'), /flow is one of/],
  'no date': [({ exported }) => delete exported.elements.p.metadata.checked, /date it was checked/],
  'a guide that is gone': [({ content }) => delete content['app:docs/guide.md'], /p: docs\/guide\.md does not exist/],
  'no parts': [({ exported }) => delete exported.elements['p.one'], /has 0 parts/],
  'one step in a part': [
    ({ exported }) => {
      delete exported.elements['p.one.second'];
      exported.views.p_one.edges.pop();
    },
    /has 1 steps/,
  ],
  'no drawing': [({ exported }) => delete exported.views.p_one, /has no drawing/],
  'a drawing that links elsewhere': [({ exported }) => (exported.views.p_one.edges[1].notes.txt = '[[p.one.gone]]'), /not a step of this part/],
  'a step outside the drawing': [({ exported }) => delete exported.views.p_one.edges[0].notes, /is not linked/],
  'an arrow without the actor': [
    ({ exported }) => (exported.views.p_one.edges[0] = { source: 'worker', target: 'unknown', notes: { txt: '[[p.one.first]]' } }),
    /no arrow in p_one touches api/,
  ],
  'no actor': [({ exported }) => delete exported.relations.a, /has 0 actors/],
  'two actors': [({ exported }) => (exported.relations.e = relation('does', 'worker', 'p.one.first')), /has 2 actors/],
  'two systems': [({ exported }) => (exported.relations.e = relation('uses', 'p.one.second', 'worker')), /has 2 systems/],
  'a system that is a part': [({ exported }) => (exported.relations.c.target.model = 'p.one'), /not a person or system/],
  'a system without a description': [({ exported }) => (exported.elements.api.description.md = ''), /api: say what it is/],
  'a system with a long description': [({ exported }) => (exported.elements.api.description.md = words(11)), /api: description is longer/],
  'an own program without a file': [({ exported }) => delete exported.elements.api.metadata, /api: give the file it starts from/],
  'an own program whose file is gone': [({ content }) => delete content['app:src/worker.go'], /worker: src\/worker\.go does not exist/],
  'a step without its connection': [({ exported }) => delete exported.relations.d, /connections\.c4 has no worker -> api/],
  'a connection no step uses': [({ exported }) => (exported.relations.e = relation('talks', 'api', 'worker', 'calls back')), /no step uses api -> worker/],
  'no certainty': [({ step }) => delete step('first').metadata.certainty, /certainty is one of/],
  'no source': [({ step }) => delete step('first').metadata.source, /give a source/],
  'a test that is missing': [({ step }) => delete step('first').metadata.test, /name the test that shows it/],
  'a test that was renamed': [({ content }) => (content['app:src/api_test.go'] = ''), /does not contain takes the request/],
  'an assumption without a question': [({ step }) => (step('second').description.md = 'Runs.'), /add a question/],
  'a loose source': [({ step }) => (step('first').metadata.source = 'the API code'), /repository:path#symbol/],
  'an unknown repository': [({ step }) => (step('first').metadata.source = 'other:src/api.go'), /not in process-map\.json/],
  'a file that is gone': [({ step }) => (step('first').metadata.source = 'app:src/old.go#Take'), /does not exist in app at v1/],
  'a symbol that is gone': [({ step }) => (step('first').metadata.source = 'app:src/api.go#TakeL'), /does not contain TakeL/],
  'no text': [({ step }) => (step('first').description.md = ''), /say what happens/],
  'a long title': [({ step }) => (step('first').title = words(8)), /title is longer/],
  'a long first paragraph': [({ step }) => (step('first').description.md = words(41)), /first paragraph is longer/],
  'the same step name twice': [
    ({ exported, step }) => {
      exported.elements['p.two'] = { ...exported.elements['p.one'], id: 'p.two' };
      exported.elements['p.two.first'] = { ...step('first'), id: 'p.two.first' };
    },
    /step name first is used twice/,
  ],
  'a new call that belongs to no step': [({ content }) => (content['app:src/api.go'] += '\nHandle("DELETE /work", Drop)'), /Calls: DELETE \/work belongs to no step/],
  'a rule for a call that is gone': [({ content }) => (content['app:src/api.go'] = 'func Take() {}\nHandle("POST /work", Take)'), /the rule GET \/health matches nothing/],
  'a rule that points at no step': [({ kinds }) => (kinds[0].rules[0].step = 'p.one.gone'), /points at p\.one\.gone/],
  'a reader that finds nothing': [({ kinds }) => (kinds[0].from[0].find = 'Route\\("([^"]+)"'), /nothing was found/],
  'a flag that is gone': [({ step }) => (step('first').metadata.behind = 'requests.old'), /p\.one\.first: there is no flag requests\.old/],
  'a flag no step mentions': [({ step }) => delete step('first').metadata.behind, /flag requests\.take: no step says/],
};

for (const [name, [change, message]] of Object.entries(mistakes)) {
  test(`reports ${name}`, () => {
    const problems = problemsAfter(change);
    assert.ok(
      problems.some((problem) => message.test(problem)),
      `expected ${message}, got ${JSON.stringify(problems)}`,
    );
  });
}
