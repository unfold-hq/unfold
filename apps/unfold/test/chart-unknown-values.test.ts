import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setValues } from './chart-support.ts';

type Schema = { properties?: Record<string, Schema>; items?: Schema; additionalProperties?: boolean | Schema };

const chart = fileURLToPath(new URL('../ops/helm/unfold', import.meta.url));
const skip = spawnSync('helm', ['version'], { stdio: 'ignore' }).status !== 0 && 'helm is unavailable';
const render = (values: string[]) => spawnSync('helm', ['template', 'unfold', chart, '--set', 'ploeg.enabled=false', ...setValues(values)], { encoding: 'utf8' });

const checkedByKubernetes = ['/extraEnv/items'];
const checkedByThePloegChart = ['/ploeg'];

function objectsThatIgnoreAMisspeltKey(schema: Schema, path = ''): string[] {
  const nested = [
    ...Object.entries(schema.properties ?? {}).flatMap(([name, child]) => objectsThatIgnoreAMisspeltKey(child, `${path}/${name}`)),
    ...(schema.items ? objectsThatIgnoreAMisspeltKey(schema.items, `${path}/items`) : []),
    ...(typeof schema.additionalProperties === 'object' ? objectsThatIgnoreAMisspeltKey(schema.additionalProperties, `${path}/*`) : []),
  ];
  return schema.properties && schema.additionalProperties === undefined ? [path, ...nested] : nested;
}

test('every chart value with fixed names refuses a name it does not have', () => {
  const schema = JSON.parse(readFileSync(`${chart}/values.schema.json`, 'utf8')) as Schema;
  assert.deepEqual(objectsThatIgnoreAMisspeltKey(schema).sort(), [...checkedByKubernetes, ...checkedByThePloegChart].sort());
});

for (const [value, place, name] of [
  ['ingres.enabled=true', '', 'ingres'],
  ['image.tga=1.2.3', '/image', 'tga'],
  ['ingress.classname=nginx', '/ingress', 'classname'],
  ['service.prt=80', '/service', 'prt'],
  ['storage.sise=8Gi', '/storage', 'sise'],
  ['startCheck.enable=false', '/startCheck', 'enable'],
] as const) {
  test(`${value} stops the render and names the misspelt key`, { skip }, () => {
    const { status, stderr } = render([value]);
    assert.notEqual(status, 0);
    assert.ok(stderr.includes(`at '${place}': additional properties '${name}' not allowed`), stderr);
  });
}

test('names that are not the chart\'s to know stay free', { skip }, () => {
  const { status, stderr } = render([
    'global.imageRegistry=registry.example',
    'x-anchors.shared.cpu=1',
    'nodeSelector.pool=workers',
    'podAnnotations.team=delivery',
    'resources.limits.memory=1Gi',
  ]);
  assert.equal(status, 0, stderr);
});
