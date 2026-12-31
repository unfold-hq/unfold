import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { parse, parseAllDocuments, stringify } from 'yaml';
import { groupsAction, helmValues, roles, signInSettings, toYaml } from '../ops/zitadel/configure.mjs';
import { containerSettings, exampleValues } from '../ops/zitadel/example.mjs';
import { readInstallation } from '../src/installation.ts';
import { installationValues } from '../src/installation-values.ts';

const chart = fileURLToPath(new URL('../ops/helm/unfold', import.meta.url));
const page = readFileSync(new URL('../../../docs/how-to/set-up-sign-in-with-zitadel.md', import.meta.url), 'utf8');
const skip = spawnSync('helm', ['version'], { stdio: 'ignore' }).status !== 0 && 'helm is unavailable';
const madeInZitadel = { zitadel: 'https://auth.example.com', unfold: 'https://unfold.example.com', clientId: '405387701412495364', ploegProject: '405387701211103236', team: 'delivery' };
const settings = signInSettings(madeInZitadel);
const values = helmValues(madeInZitadel);
const settingsFile = readFileSync(new URL('../examples/installation.yaml', import.meta.url), 'utf8');
const installed = installationValues(readInstallation(stringify({ ...parse(settingsFile), ...settings })));

test('the files the script writes read back unchanged, with Zitadel\'s numeric ids still text', () => {
  assert.deepEqual(parse(toYaml(settings)), settings);
  assert.deepEqual(parse(toYaml(values), { version: '1.1' }), values);
});

test('the settings file and the hand-written values sign people in the same way', () => {
  assert.partialDeepStrictEqual(installed, values);
});

test('the how-to page shows the settings the script writes and names every role it makes', () => {
  assert.ok(page.includes(`\`\`\`yaml\n${toYaml(settings)}\`\`\``), `docs/how-to/set-up-sign-in-with-zitadel.md must show:\n${toYaml(settings)}`);
  for (const role of Object.keys(roles)) assert.ok(page.includes(`\`${role}\``), role);
});

test('the chart gives Unfold and Ploeg the settings the example\'s containers run', { skip }, () => {
  const written = exampleValues(settingsFile, { url: madeInZitadel.unfold, ...settings });
  const rendered = spawnSync('helm', ['template', 'unfold', chart, '--namespace', 'unfold', '-f', '-'], { encoding: 'utf8', input: JSON.stringify(written) });
  assert.equal(rendered.status, 0, rendered.stderr);
  const objects = parseAllDocuments(rendered.stdout).map(document => document.toJS()).filter(Boolean);
  const configured = (file: string) => objects.filter(object => object.kind === 'ConfigMap').map(object => object.data?.[file]).find(Boolean);
  const environment = objects.filter(object => object.kind === 'Deployment').flatMap(object => object.spec.template.spec.containers).flatMap(container => container.env ?? []);
  const variable = (name: string) => environment.find(entry => entry.name === name)?.value;
  const containers = containerSettings({ values: written, clientSecret: 'unused' });

  const unfold = JSON.parse(configured('config.json'));
  assert.deepEqual([unfold.auth, unfold.ploeg], [containers.unfold.auth, containers.unfold.ploeg]);
  assert.deepEqual(parse(configured('ploeg.yaml')), containers.ploeg);
  const { PLOEG_OPERATOR_CONSUMERS, PLOEG_OPERATOR_UNFOLD_TOKEN: _token, ...plain } = containers.ploegEnvironment;
  for (const [name, value] of Object.entries(plain)) assert.equal(variable(name), value, name);
  const [{ tokenEnv: _named, ...consumer }] = JSON.parse(PLOEG_OPERATOR_CONSUMERS);
  assert.partialDeepStrictEqual(JSON.parse(variable('PLOEG_OPERATOR_CONSUMERS'))[0], consumer);
});

test('a person\'s groups are their roles in the Unfold project, and in no other project', () => {
  const claims: Record<string, unknown> = {};
  const grants = [{ projectId: 'unfold', roles: ['unfold-admins', 'unfold/default/admin'] }, { projectId: 'payroll', roles: ['unfold-operators', 'approver'] }, { projectId: 'unfold', roles: ['unfold-admins'] }];
  const groupsFor = (held: unknown) => { runInNewContext(`${groupsAction('unfold')}\nunfoldGroups(ctx, api)`, { ctx: { v1: { user: { grants: held } } }, api: { v1: { claims: { setClaim: (name: string, value: unknown) => { claims[name] = JSON.parse(JSON.stringify(value)); } } } } }); return claims.groups; };
  assert.deepEqual(groupsFor({ grants }), ['unfold-admins', 'unfold/default/admin']);
  assert.deepEqual(groupsFor(null), []);
});
