import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { minimalLive, setValues } from './chart-support.ts';

const chart = fileURLToPath(new URL('../ops/helm/unfold', import.meta.url));
const skip = spawnSync('helm', ['version'], { stdio: 'ignore' }).status !== 0 && 'helm is unavailable';
const ingress = (...args: string[]) => {
  const { status, stdout, stderr } = spawnSync('helm', ['template', 'unfold', chart, '--show-only', 'templates/ingress.yaml', ...minimalLive, ...setValues(['ingress.enabled=true', 'ingress.host=unfold.example']), ...args], { encoding: 'utf8' });
  assert.equal(status, 0, stderr);
  return parse(stdout);
};

test('the Ingress carries the annotations the values give', { skip }, () => {
  const size = 'nginx.ingress.kubernetes.io/proxy-body-size';
  assert.deepEqual(ingress('--set-json', `ingress.annotations={"${size}":"20m"}`).metadata.annotations, { [size]: '20m' });
});

test('the Ingress carries no annotations by default', { skip }, () => {
  assert.equal(ingress().metadata.annotations, undefined);
});
