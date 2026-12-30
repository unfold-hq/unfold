import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { inward, outward, outwardPath, ownId, placeOf } from '../src/ploeg-ids.ts';

test('the first Ploeg keeps its ids, and another one gets its place in front of them', () => {
  const answer = { item: { id: '42', versionOf: '7', team: 'web' }, runs: [{ id: '9', shiftId: null, questions: [{ id: 'q9-1' }], findings: [{ id: 'f9-2' }] }] };
  assert.deepEqual(inward(answer, 0), answer);
  const second = inward(answer, 1);
  assert.deepEqual(second, { item: { id: '1000000000042', versionOf: '1000000000007', team: 'web' }, runs: [{ id: '1000000000009', shiftId: null, questions: [{ id: 'q1000000000009-1' }], findings: [{ id: 'f1000000000009-2' }] }] });
  assert.deepEqual(outward(second, 1), answer);
  assert.deepEqual([placeOf('42'), placeOf('1000000000042'), placeOf('app')], [0, 1, undefined]);
  assert.deepEqual([ownId('42'), ownId('1000000000042'), ownId('app')], ['42', '42', 'app']);
});

test('what only looks like an id stays as it is', () => {
  const answer = { teams: [{ id: '12', roles: [{ id: '3' }] }], item: { externalId: '86c1', revision: '4' }, lastCursor: '0', pod: { spec: { containers: [{ id: '5' }] } } };
  assert.deepEqual(inward(answer, 2), answer);
  assert.deepEqual(inward({ item: { provider: 'ploeg', externalId: 'run-12-1' } }, 1), { item: { provider: 'ploeg', externalId: 'run-1000000000012-1' } });
});

test('a path reaches a Ploeg with its own ids', () => {
  for (const [path, sent] of [
    ['work-items/1000000000042/facts', 'work-items/42/facts'],
    ['work-items/1000000000042/questions/q1000000000009-1/answer', 'work-items/42/questions/q9-1/answer'],
    ['work-items/1000000000042/asks/7f0c', 'work-items/42/asks/7f0c'],
    ['runs/1000000000009/transcript?after=12&limit=200', 'runs/9/transcript?after=12&limit=200'],
    ['events?order=asc&limit=200&after=1000000000031', 'events?order=asc&limit=200&after=31'],
    ['events?order=asc&after=0', 'events?order=asc&after=0'],
    ['runs?limit=5&before=400', 'runs?limit=5&before=1'],
    ['work-items?team=web&before=1000000000042', 'work-items?team=web&before=42'],
    ['teams/12/chats/1', 'teams/12/chats/1'],
    ['tracker-connections/5/scopes/901', 'tracker-connections/5/scopes/901'],
  ] as const) assert.equal(outwardPath(path, 1), sent, path);
});

test('every id in an answer of the pinned Ploeg about work is one Unfold translates, and nothing else is', () => {
  const schema = JSON.parse(readFileSync(new URL('../../ploeg/docs/contracts/operator-api.v1.schema.json', import.meta.url), 'utf8')) as { $defs: Record<string, any> };
  const expectations = JSON.parse(readFileSync(new URL('../src/ploeg-expectations.json', import.meta.url), 'utf8')) as { interactions: { contract: string; path: string; response: string | null }[] };
  const at = (ref: string): any => ref.slice(2).split('/').reduce((node: any, key) => node[key], schema);
  const patterns = (node: any): string[] => node.$ref ? patterns(at(node.$ref)) : node.items ? patterns(node.items) : [...(node.anyOf ?? []), ...(node.oneOf ?? [])].length ? [...(node.anyOf ?? []), ...(node.oneOf ?? [])].flatMap(patterns) : [node.pattern ?? ''];
  const isId = (pattern: string) => /^\^(?:q|f|run-)?\[1-9\]\[0-9\]/.test(pattern) || pattern === '^[0-9]{1,19}$';
  const seen = new Set<string>();
  const wrong: string[] = [];
  const walk = (node: any, where: string, within: string): void => {
    if (Array.isArray(node)) { for (const entry of node) walk(entry, where, within); return; }
    if (!node || typeof node !== 'object') return;
    if (node.$ref) { if (!seen.has(`${node.$ref} ${within}`)) { seen.add(`${node.$ref} ${within}`); walk(at(node.$ref), node.$ref, within); } return; }
    for (const [key, held] of Object.entries<any>(node.properties ?? {})) {
      if (key === 'pod') continue;
      const id = patterns(held).some(isId);
      const translated = (inward({ [within]: { [key]: '5' } }, 1) as any)[within][key] !== '5';
      if (id && key !== 'revision' && !translated) wrong.push(`${where}.${key} is an id and stays as it is`);
      if (!id && translated && patterns(held).some(pattern => new RegExp(pattern || '[a-z]', 'u').test('5'))) wrong.push(`${where}.${key} is no id and is translated`);
      walk(held, where, key);
    }
    for (const key of ['items', 'anyOf', 'oneOf', 'allOf', 'additionalProperties']) walk(node[key], where, within);
  };
  const connecting = /^(?:tracker|forge)-connections|^connection-|^targets|^tracker-bindings|^executions|tracker-bindings/;
  for (const { contract, path, response } of expectations.interactions) {
    if (contract !== 'operator-api' || !response || connecting.test(path.replace('/api/v1/operator/', ''))) continue;
    walk({ $ref: `#/$defs/${response}` }, response, '');
  }
  assert(seen.size > 40, 'the walk found too few definitions');
  assert.deepEqual(wrong, []);
});
