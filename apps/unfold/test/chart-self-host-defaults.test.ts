import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const chart = fileURLToPath(new URL('../ops/helm/unfold', import.meta.url));
const live = ['-f', `${chart}/values.live.example.yaml`];
const helm = (args: string[], directory = chart) => spawnSync('helm', ['template', 'unfold', directory, '--namespace', 'unfold', ...args], { encoding: 'utf8' });
const skip = spawnSync('helm', ['version'], { stdio: 'ignore' }).status !== 0 && 'helm is unavailable';
const documents = (rendered: string) => rendered.split(/^---$/m).filter(document => /^kind:/m.test(document));
const named = (rendered: string, kind: string) => documents(rendered).filter(document => new RegExp(`^kind: ${kind}$`, 'm').test(document)).map(document => /^metadata:\n(?: {2}.*\n)*? {2}name: (\S+)$/m.exec(document)?.[1]);
const ingressFrom = ['--set-json', 'ploeg.networkPolicy.ploegd.ingressFrom=[{"podSelector":{"matchLabels":{"app.kubernetes.io/name":"litellm"}}}]'];

test('the chart names Ploeg ploeg, so a release called unfold installs without two objects of one name', { skip }, () => {
  const rendered = helm(live);
  assert.equal(rendered.status, 0, rendered.stderr);
  for (const kind of ['Deployment', 'Service', 'ServiceAccount']) {
    const names = named(rendered.stdout, kind);
    assert.deepEqual(names.filter(name => name === 'unfold' || name === 'ploeg').sort(), ['ploeg', 'unfold'], `${kind}: ${names.join(', ')}`);
    assert.equal(new Set(names).size, names.length, `${kind} names repeat: ${names.join(', ')}`);
  }
});

test('the chart refuses a Ploeg named after the release, which collides with Unfold', { skip }, () => {
  const refused = helm([...live, '--set', 'ploeg.fullnameOverride=']);
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /Unfold and its Ploeg would both name their Deployment, Service and ServiceAccount "unfold": set ploeg\.fullnameOverride/);
  const otherRelease = spawnSync('helm', ['template', 'ploeg', chart, '--namespace', 'unfold', ...live], { encoding: 'utf8' });
  assert.notEqual(otherRelease.status, 0, 'a release called ploeg meets the default override');
  assert.equal(helm([...live, '--set', 'ploeg.enabled=false', '--set', 'ploeg.fullnameOverride=']).status, 0, 'a Ploeg this chart does not install names nothing');
});

test('the chart admits the workbench to ploegd once ploegd names its callers', { skip }, () => {
  const open = helm(live);
  assert.equal(open.status, 0, open.stderr);
  assert.deepEqual(named(open.stdout, 'NetworkPolicy').filter(name => name === 'unfold-to-ploegd'), [], 'ploegd admits every pod while ingressFrom is empty');
  const narrowed = helm([...live, ...ingressFrom, '--set', 'ploeg.instanceOverride=ploeg']);
  assert.equal(narrowed.status, 0, narrowed.stderr);
  const policy = documents(narrowed.stdout).find(document => /^ {2}name: unfold-to-ploegd$/m.test(document));
  assert.ok(policy, 'renders unfold-to-ploegd');
  assert.match(policy, /podSelector:\n {4}matchLabels:\n {6}app\.kubernetes\.io\/name: ploeg\n {6}app\.kubernetes\.io\/instance: ploeg\n {6}ploeg\.webgrip\.dev\/component: daemon\n/);
  assert.match(policy, /- from:\n {8}- podSelector:\n {12}matchLabels:\n {14}app\.kubernetes\.io\/name: unfold\n {14}app\.kubernetes\.io\/instance: unfold\n {6}ports:\n {8}- protocol: TCP\n {10}port: 8080\n/);
  const workbench = documents(narrowed.stdout).find(document => /^kind: Deployment$/m.test(document) && /^ {2}name: unfold$/m.test(document));
  assert.match(workbench ?? '', /template:\n {4}metadata:\n {6}labels:\n {8}app\.kubernetes\.io\/name: unfold\n {8}app\.kubernetes\.io\/instance: unfold\n/, 'the policy selects the labels the workbench pods carry');
  const unenforced = helm([...live, ...ingressFrom, '--set', 'ploeg.networkPolicy.enabled=false', '--set', 'ploeg.supportProfile=unsupported']);
  assert.equal(unenforced.status, 0, unenforced.stderr);
  assert.deepEqual(named(unenforced.stdout, 'NetworkPolicy').filter(name => name === 'unfold-to-ploegd'), []);
});

function installNotes(args: string[]): string {
  const copy = mkdtempSync(join(tmpdir(), 'unfold-chart-notes-'));
  try {
    cpSync(chart, copy, { recursive: true });
    writeFileSync(join(copy, 'templates/_notes-preview.tpl'), `{{- define "notes-preview" -}}\n${readFileSync(join(chart, 'templates/NOTES.txt'), 'utf8')}{{- end -}}\n`);
    writeFileSync(join(copy, 'templates/notes-preview.yaml'), 'notes: |\n{{ include "notes-preview" . | indent 2 }}\n');
    const rendered = helm([...args, '--show-only', 'templates/notes-preview.yaml'], copy);
    assert.equal(rendered.status, 0, rendered.stderr);
    return rendered.stdout.replace(/^ {2}/gm, '');
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

test('a live installation asks for no rights on the cluster, because Ploeg starts the agents', { skip }, () => {
  const unfold = helm(['--set', 'ploeg.enabled=false', ...live]);
  assert.equal(unfold.status, 0, unfold.stderr);
  const kinds = [...unfold.stdout.matchAll(/^kind: (\S+)$/gm)].map(match => match[1]);
  assert(kinds.includes('Deployment'));
  assert.deepEqual(kinds.filter(kind => /Role|^Namespace$/.test(kind!)), []);
});

test('values of the agent engine Unfold no longer has change nothing it installs, and the notes name them', { skip }, () => {
  const old = [
    '--set', 'workspaceNamespace=agents', '--set', 'createWorkspaceNamespace=false', '--set', 'workspaceProvisioner=pod', '--set', 'workspacePodRuntimeClassName=', '--set', 'workspaceStorageClass=fast',
    '--set-json', 'workspaceEgress=[{"to":[{"ipBlock":{"cidr":"203.0.113.7/32"}}]}]', '--set', 'delivery.enabled=true',
  ];
  const upgraded = helm([...live, ...old]);
  assert.equal(upgraded.status, 0, upgraded.stderr);
  assert.equal(upgraded.stdout, helm(live).stdout);
  assert.match(installNotes([...live, ...old]), /These values have no effect: createWorkspaceNamespace, delivery, workspaceEgress, workspaceNamespace, workspacePodRuntimeClassName, workspaceProvisioner, workspaceStorageClass\.\n/);
  assert.equal(helm([...live, '--set-json', 'config.execution={"team":"delivery"}', '--set-json', 'config.runtime={"kind":"opencode"}']).status, 0, 'settings of the engine are accepted too');
  const plain = installNotes(live);
  assert.match(plain, /Ploeg runs beside it as ploeg\./);
  assert.doesNotMatch(plain, /WARNING|no effect/);
  assert.match(installNotes(['--set', 'ploeg.enabled=false']), /This is the deterministic demo: it makes no model calls and spends nothing\./);
});

test('the install notes say how to see that Unfold is ready, where it is and what to do first', { skip }, () => {
  const address = ['--set', 'baseUrl=https://unfold.example.com/'];
  const installed = installNotes([...live, ...address]);
  assert.match(installed, /Follow it until it is ready:\n {2}kubectl rollout status deployment\/unfold --namespace unfold\n/);
  assert.match(installed, /connect your repositories and boards:\n {2}https:\/\/unfold\.example\.com\/#settings\/connections\n/);
  assert.doesNotMatch(installed, /port-forward/);
  const upgraded = installNotes([...live, ...address, '--is-upgrade']);
  assert.match(upgraded, /answers again at the same address, and a page that is open goes on by itself:\n {2}https:\/\/unfold\.example\.com\n/);
  assert.doesNotMatch(upgraded, /connect your repositories/);
  const demo = installNotes(['--set', 'ploeg.enabled=false']);
  assert.match(demo, /kubectl port-forward service\/unfold 4080 --namespace unfold\nThen open:\n {2}http:\/\/127\.0\.0\.1:4080\n/);
  assert.match(installNotes(['--set', 'ploeg.enabled=false', '--set', 'ingress.enabled=true', '--set', 'ingress.host=demo.example.com']), /Then open:\n {2}https:\/\/demo\.example\.com\n/);
});
