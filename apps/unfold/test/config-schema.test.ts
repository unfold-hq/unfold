import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { assertConfigFile, closestKey, configSchema, deprecatedSettings, schemaProblems, supportedKeywords, type Schema } from '../src/config-schema.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const environment = JSON.parse(read('docs/contracts/config.v1.environment.json')) as { variables: { name: string; type: string; description: string }[]; workspaceVariables: { names: string[] } };

function sourceFiles(directory: string): string[] {
  return readdirSync(new URL(`../${directory}`, import.meta.url), { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? sourceFiles(`${directory}/${entry.name}`) : /\.(ts|mjs|js)$/.test(entry.name) ? [`${directory}/${entry.name}`] : []);
}

const valid = [
  {},
  JSON.parse(read('config/live.example.json')),
  JSON.parse(read('config/unified.example.json')),
  { mode: 'live', port: 4080, auth: { localLogin: false, oidc: { issuer: 'https://id.example/application/o/unfold/', clientId: 'unfold' } } },
];

const invalid = [
  { auths: {} },
  { port: 'eighty' },
  { port: 70000 },
  { mode: 'staging' },
  { runtime: { backends: ['cloud'] } },
  { auth: { agentHostOriginMode: 'strict' } },
  { hsts: { subdomains: true } },
  { repositories: [{ id: 'Orders', name: 'Orders', url: 'https://forge.example/o.git', baseBranch: 'main', verify: ['npm', 'test'] }] },
  { kubernetes: { memoryRequest: 'a lot' } },
];

test('the configuration schema uses only the keywords the startup validator applies', () => {
  const allowed = new Set(supportedKeywords);
  const unknown = new Set<string>();
  const visit = (node: unknown, mapOfSchemas = false) => {
    if (Array.isArray(node)) return node.forEach(item => visit(item));
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) {
      if (mapOfSchemas) { visit(value); continue; }
      if (!allowed.has(key)) unknown.add(key);
      if (key === 'properties' || key === '$defs') visit(value, true);
      else if (['items', 'additionalProperties', 'propertyNames', 'not', 'anyOf'].includes(key)) visit(value);
    }
  };
  visit(configSchema());
  assert.deepEqual([...unknown], []);
});

test('the configuration schema is a valid JSON Schema 2020-12, and ajv and the startup validator agree on every fixture', () => {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  const validate = ajv.compile(configSchema());
  for (const fixture of valid) {
    assert.equal(validate(fixture), true, `${JSON.stringify(fixture).slice(0, 80)}: ${JSON.stringify(validate.errors)}`);
    assert.deepEqual(schemaProblems(configSchema(), fixture), []);
  }
  for (const fixture of invalid) {
    assert.equal(validate(fixture), false, `ajv accepts ${JSON.stringify(fixture)}`);
    assert.notDeepEqual(schemaProblems(configSchema(), fixture), [], `the startup validator accepts ${JSON.stringify(fixture)}`);
  }
});

test('a configuration file with several problems stops startup with one error listing each with its JSON Pointer', () => {
  assert.throws(() => assertConfigFile({ auths: {}, port: 'eighty', hsts: { subdomains: true } }, 'config.json'), (error: Error) => {
    assert.match(error.message, /^config\.json: 3 problems:\n/);
    assert.match(error.message, /\n {2}\/auths: unknown key \(did you mean auth\?\)/);
    assert.match(error.message, /\n {2}\/port: must be/);
    assert.match(error.message, /\n {2}\/hsts\/subdomains: unknown key/);
    return true;
  });
  assert.doesNotThrow(() => assertConfigFile({}, 'config.json'));
  assert.equal(closestKey('reposotories', ['repositories', 'teams']), 'repositories');
  assert.equal(closestKey('zzz', ['repositories', 'teams']), undefined);
});

test('a setting of a part that left Unfold stops startup and says what happened to it', () => {
  assert.throws(() => assertConfigFile({ intake: {}, notifications: { teams: {} }, identity: { sharedSignals: {} }, cardThemes: {}, ploeg: { forgeLogins: {} }, cards: { teams: {}, backfillPeriods: 1, publishPullRequestComment: false, rules: { rarity: true, repositories: { 'acme/shop': { style: { skin: 'forge' }, rarity: { sizeExclude: [] } } }, teams: { silver: { referees: [], hotfixLabels: [], pullRequestComment: true } } } }, flags: { providers: [{ kind: 'flagd' }], strategy: 'first-match', console: true } }, 'config.json'), (error: Error) => {
    assert.match(error.message, /\/intake: must not be set: Removed in/);
    assert.match(error.message, /\/notifications\/teams: must not be set: Removed in/);
    assert.match(error.message, /\/identity\/sharedSignals: must not be set: Removed in/);
    for (const path of ['/cardThemes', '/ploeg/forgeLogins', '/cards/teams', '/cards/backfillPeriods', '/cards/publishPullRequestComment', '/cards/rules/rarity', '/cards/rules/repositories/acme~1shop/style', '/cards/rules/repositories/acme~1shop/rarity/sizeExclude', '/cards/rules/teams/silver/referees', '/cards/rules/teams/silver/hotfixLabels', '/cards/rules/teams/silver/pullRequestComment']) assert.ok(error.message.includes(`${path}: must not be set: Removed in`), path);
    for (const key of ['providers', 'strategy', 'console']) assert.match(error.message, new RegExp(`/flags/${key}: must not be set: Removed in`));
    return true;
  });
});

test('a $ref resolves inside the schema and an unknown $ref is refused', () => {
  const schema: Schema = { $defs: { id: { type: 'string', pattern: '^[a-z]+$' } }, type: 'object', properties: { id: { $ref: '#/$defs/id' } }, additionalProperties: false };
  assert.deepEqual(schemaProblems(schema, { id: 'ok' }), []);
  assert.equal(schemaProblems(schema, { id: 'NO' })[0].path, '/id');
  assert.throws(() => schemaProblems({ $ref: 'https://elsewhere.example/schema' }, {}), /Unsupported or unknown \$ref/);
});

test('a deprecated setting is reported where it is used, with what to set instead, and a current one is not', () => {
  const old = { type: 'string', deprecated: true, description: 'Set name instead.' };
  const schema: Schema = {
    $defs: { entry: { type: 'object', properties: { title: old, name: { type: 'string' } } } },
    type: 'object',
    properties: {
      entry: { $ref: '#/$defs/entry' },
      entries: { type: 'array', items: { $ref: '#/$defs/entry' } },
      named: { type: 'object', additionalProperties: { $ref: '#/$defs/entry' } },
      either: { anyOf: [{ type: 'string' }, { $ref: '#/$defs/entry' }, { $ref: '#/$defs/entry' }] },
    },
  };
  const used = { title: 'x', name: 'y' };
  assert.deepEqual(deprecatedSettings(schema, { entry: used, entries: [{ name: 'y' }, used], named: { one: used }, either: used }), ['/entry/title', '/entries/1/title', '/named/one/title', '/either/title'].map(path => ({ path, message: old.description })));
  assert.deepEqual(deprecatedSettings(schema, { entry: { name: 'y' }, either: 'title' }), []);
  assert.deepEqual(deprecatedSettings(configSchema(), { crews: [], teams: [] }).map(found => found.path), ['/crews']);
});

test('every environment variable src/ reads is in the environment reference, and the reference lists no variable src/ never reads', () => {
  const read = new Set<string>();
  for (const file of sourceFiles('src')) {
    const code = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    for (const match of code.matchAll(/\b(?:process\.)?env\??\.([A-Z][A-Z0-9_]+)\b|\b(?:process\.)?env\[['"]([A-Z][A-Z0-9_]+)['"]\]/g)) read.add(match[1] ?? match[2]);
  }
  const documented = new Set([...environment.variables.map(variable => variable.name), ...environment.workspaceVariables.names]);
  assert.deepEqual([...read].filter(name => !documented.has(name)).sort(), [], 'read in src/ but missing from docs/contracts/config.v1.environment.json');
  assert.deepEqual([...documented].filter(name => !read.has(name)).sort(), [], 'listed in docs/contracts/config.v1.environment.json but never read in src/');
  for (const variable of environment.variables) assert(variable.type && variable.description, `${variable.name} needs a type and a description`);
});

test('the schema lists exactly the task source providers Unfold registers', async () => {
  const { taskProviders } = await import('../src/task-providers/index.ts');
  const schema = configSchema() as { properties: { taskSources: { items: { properties: { provider: { enum: string[] } } } } } };
  assert.deepEqual([...schema.properties.taskSources.items.properties.provider.enum].sort(), taskProviders().map(adapter => adapter.name).sort());
});

test('every top-level key loadConfig reads from the file is in the schema', () => {
  const code = readFileSync(new URL('../src/config.ts', import.meta.url), 'utf8');
  const keys = [...new Set([...code.matchAll(/\braw\??\.([A-Za-z]+)/g)].map(match => match[1]))];
  const properties = (configSchema() as { properties: Record<string, unknown> }).properties;
  assert.deepEqual(keys.filter(key => !(key in properties)), []);
});

test('the schema gives the rate limits the defaults the limiter uses', async () => {
  const { defaultRateLimits } = await import('../src/rate-limits.ts');
  const schema = configSchema() as { properties: { rateLimits: { properties: Record<string, { default: unknown }> } } };
  assert.deepEqual(Object.fromEntries(Object.entries(schema.properties.rateLimits.properties).map(([name, entry]) => [name, entry.default])), JSON.parse(JSON.stringify(defaultRateLimits)));
});
