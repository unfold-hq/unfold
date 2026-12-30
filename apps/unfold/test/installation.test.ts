import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { parse, parseAllDocuments } from 'yaml';
import { backupSettings } from '../src/backup/settings.ts';
import { schemaProblems, supportedKeywords } from '../src/config-schema.ts';
import { InstallationError, installationSchema, readInstallation } from '../src/installation.ts';
import { installationSecrets, installationValues } from '../src/installation-values.ts';

const path = (relative: string) => fileURLToPath(new URL(`../${relative}`, import.meta.url));
const command = path('scripts/install-values.ts');
const chart = path('ops/helm/unfold');
const example = readFileSync(path('examples/installation.yaml'), 'utf8');
const run = (input: string, ...args: string[]) => spawnSync(process.execPath, [command, ...args], { input, encoding: 'utf8' });
const skip = spawnSync('helm', ['version'], { stdio: 'ignore' }).status !== 0 && 'helm is unavailable';

/** The example with each `from` replaced by its `to`; fails when the example no longer holds it. */
function changed(...changes: [from: string, to: string][]): string {
  return changes.reduce((source, [from, to]) => {
    assert.ok(source.includes(from), `the example holds ${from}`);
    return source.replace(from, to);
  }, example);
}

function problemsOf(source: string): string[] {
  try { readInstallation(source); } catch (error) {
    assert.ok(error instanceof InstallationError, String(error));
    return error.problems.map(({ line, setting, message }) => `${line}: ${setting} ${message}`);
  }
  return [];
}

const gitlab: [string, string][] = [['github: true', 'gitlab: https://gitlab.com']];
const unsandboxedWithoutIngress: [string, string][] = [['runtimeClass: kata', 'runtimeClass: none'], ['ingress:\n  className: nginx\n  tlsSecret: unfold-tls\n  namespace: ingress-nginx\n', 'ingress: false\n']];
const openbaoAndDatabase: [string, string][] = [['connect:\n', 'connectionStore:\n  openbao: {address: https://openbao.example.com, role: ploeg}\ndatabase: {secret: pg-app, namespace: databases}\nconnect:\n']];
const oneIssuer: [string, string][] = [
  ['issuer: https://auth.example.com/application/o/unfold/', 'issuer: https://auth.example.com/realms/main'],
  ['url: https://auth.example.com/application/o/token/', 'url: https://auth.example.com/realms/main/protocol/openid-connect/token'],
  ['    issuer: https://auth.example.com/application/o/ploeg-for-unfold/\n', ''],
];
const threeTeams: [string, string][] = [['agents:\n', 'moreTeams:\n  - name: marketing\n    taskBudgetUsd: 8\n    dailyCapUsd: 30\n  - name: support\nagents:\n']];
const backedUp: [string, string][] = [['connect:\n', 'backup:\n  bucket: https://s3.example.com/acme-backups/\n  region: eu-central-1\nconnect:\n']];
const installations = { 'GitHub and ClickUp': [], GitLab: gitlab, 'no sandbox and no Ingress': unsandboxedWithoutIngress, 'OpenBao and a database elsewhere': openbaoAndDatabase, 'a provider with one issuer': oneIssuer, 'three Teams': threeTeams, 'a backup bucket': backedUp };

test('the example is a valid settings file, and what it leaves out has a default', () => {
  const settings = readInstallation(example);
  assert.deepEqual(settings.signIn.groups, { claim: 'groups', admin: 'unfold-admins', operator: 'unfold-operators', viewer: 'unfold-viewers' });
  assert.equal(settings.signIn.tokenExchange.clientId, 'unfold-exchange');
  assert.equal(settings.team.name, 'delivery');
  assert.deepEqual(settings.connectionStore, { kubernetesNamespace: 'unfold-connections' });
  assert.deepEqual(settings.database, { secret: 'ploeg-app' });
});

test('agents run the image of the Ploeg this Unfold carries, unless the file names one', () => {
  const pinned = JSON.parse(readFileSync(path('ploeg-release.json'), 'utf8')) as { contract: string; agentImage: string };
  const [, version] = /:([^:@]+)@sha256:[a-f0-9]{64}$/.exec(pinned.contract) ?? [];
  assert.ok(version && pinned.agentImage.startsWith(`ghcr.io/ploeg-hq/agent-runner:${version}@sha256:`), pinned.agentImage);
  assert.equal(readInstallation(example).agents.image, pinned.agentImage);
  const own = `registry.example.com/agent:1.0@sha256:${'a'.repeat(64)}`;
  const { ploeg } = installationValues(readInstallation(changed(['runtimeClass: kata', `runtimeClass: kata\n  image: ${own}`]))) as { ploeg: { executor: { harness: { image: string } } } };
  assert.equal(ploeg.executor.harness.image, own);
});

test('Unfold sends people to the GitLab the file names', () => {
  const linked = (...change: [string, string][]) => (installationValues(readInstallation(changed(...change))) as { config: { links?: unknown } }).config.links;
  assert.deepEqual(linked(['github: true', 'gitlab: https://gitlab.example.org/']), { gitlab: { baseUrl: 'https://gitlab.example.org', scopes: ['read_api'] } }, 'and asks people for nothing but reading');
  assert.equal(linked(), undefined);
});

test('everyone the identity provider lets in may use every Team of the file, without a list of people', () => {
  const { config } = installationValues(readInstallation(changed(...threeTeams))) as { config: { ploeg: { teams: string[]; sharedTeams: string[]; userTeams?: unknown } } };
  assert.deepEqual(config.ploeg.sharedTeams, ['delivery', 'marketing', 'support']);
  assert.deepEqual(config.ploeg.sharedTeams, config.ploeg.teams);
  assert.equal(config.ploeg.userTeams, undefined);
});

test('Unfold offers to connect exactly what Ploeg allows', () => {
  for (const change of [[], [['github: true', 'gitlab: https://gitlab.example.org']]] as [string, string][][]) {
    const { config, ploeg } = installationValues(readInstallation(changed(...change))) as { config: { ploeg: { connects: string[] } }; ploeg: { config: { connections: { allow: { kind: string }[] } } } };
    assert.deepEqual(config.ploeg.connects, ploeg.config.connections.allow.map(entry => entry.kind));
    assert(config.ploeg.connects.includes('clickup'));
  }
});

test('with GitLab an operator may add repositories, which Unfold allows for those they maintain; with GitHub only an administrator', () => {
  const adding = (...change: [string, string][]) => (installationValues(readInstallation(changed(...change))) as { ploeg: { config: Record<'targetRegistration' | 'connections', { requireClaims: Record<string, string[]> }> } }).ploeg.config;
  assert.deepEqual(Object.values(adding().targetRegistration.requireClaims), [['unfold-admins']]);
  const { targetRegistration, connections } = adding(['github: true', 'gitlab: https://gitlab.example.org']);
  assert.deepEqual(Object.values(targetRegistration.requireClaims), [['unfold-admins', 'unfold-operators']]);
  assert.deepEqual(Object.values(connections.requireClaims), [['unfold-admins']], 'connecting an account stays with administrators');
});

test('the settings schema is a valid JSON Schema 2020-12 that ajv and the reader judge alike', () => {
  const schema = installationSchema();
  const validate = new Ajv2020({ allErrors: true, strict: false }).compile(schema);
  const keywords = new Set<string>();
  const visit = (node: unknown): void => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    for (const [key, value] of Object.entries(node)) {
      keywords.add(key);
      if (key === 'properties') Object.values(value as object).forEach(visit);
      else if (key === 'anyOf') (value as unknown[]).forEach(visit);
      else if (['items', 'not'].includes(key)) visit(value);
    }
  };
  visit(schema);
  assert.deepEqual([...keywords].filter(key => !supportedKeywords.includes(key)), []);
  for (const changes of Object.values(installations)) {
    const settings = parse(changed(...changes));
    assert.equal(validate(settings), true, JSON.stringify(validate.errors));
    assert.deepEqual(schemaProblems(schema, settings), []);
  }
  for (const change of [['url: https://unfold', 'url: http://unfold'], ['names: [coding]', 'names: []'], ['taskBudgetUsd: 5', 'taskBudgetUsd: a lot'], ['connect:', 'connects:']] as [string, string][]) {
    const settings = parse(changed(change));
    assert.equal(validate(settings), false, change[1]);
    assert.notDeepEqual(schemaProblems(schema, settings), [], change[1]);
  }
});

const mistakes: { mistake: string; change: [string, string][]; says: RegExp[] }[] = [
  { mistake: 'plain HTTP', change: [['url: https://unfold.example.com', 'url: http://unfold.example.com']], says: [/^2: url must be an https:\/\/ address without a path, such as/] },
  { mistake: 'an address on the workstation', change: [['gateway: http://litellm.ai.svc.cluster.local:4000', 'gateway: http://localhost:4000']], says: [/^14: models\.gateway must not be localhost: inside the cluster that is the pod itself/] },
  { mistake: 'webhooks nobody outside can deliver', change: [['webhookUrl: https://ploeg.example.com', 'webhookUrl: https://ploeg.internal']], says: [/^3: webhookUrl must be reachable from the internet, because GitHub and ClickUp deliver/] },
  { mistake: 'webhooks on the host of Unfold', change: [['webhookUrl: https://ploeg.example.com', 'webhookUrl: https://unfold.example.com']], says: [/^3: webhookUrl must be another host than url: the Ingress for url sends every path/] },
  { mistake: 'the discovery document for the issuer', change: [['issuer: https://auth.example.com/application/o/unfold/', 'issuer: https://auth.example.com/application/o/unfold/.well-known/openid-configuration']], says: [/^9: signIn\.issuer must be the issuer itself, without/] },
  { mistake: 'one issuer for two authentik providers', change: [['    issuer: https://auth.example.com/application/o/ploeg-for-unfold/\n', '']], says: [/^10: signIn\.tokenExchange\.issuer is required with authentik, .*name https:\/\/auth\.example\.com\/ when/] },
  { mistake: 'no token exchange', change: [['  tokenExchange:\n    url: https://auth.example.com/application/o/token/\n    issuer: https://auth.example.com/application/o/ploeg-for-unfold/\n', '']], says: [/^8: signIn\.tokenExchange is required/] },
  { mistake: 'an image without its digest', change: [['runtimeClass: kata', 'runtimeClass: kata\n  image: ghcr.io/example/agent:1.0']], says: [/^21: agents\.image must be an image with its digest/] },
  { mistake: 'a budget above the cap', change: [['taskBudgetUsd: 5', 'taskBudgetUsd: 50']], says: [/^17: team\.taskBudgetUsd must not be above team\.dailyCapUsd \(20\), or Ploeg would never start a task/] },
  { mistake: 'a budget above the cap of another Team', change: [['agents:\n', 'moreTeams:\n  - {name: marketing, taskBudgetUsd: 30}\nagents:\n']], says: [/^20: moreTeams\[0\]\.taskBudgetUsd must not be above moreTeams\[0\]\.dailyCapUsd \(20\), or Ploeg would never start a task/] },
  { mistake: 'two Teams with one name', change: [['agents:\n', 'moreTeams:\n  - name: marketing\n  - name: delivery\nagents:\n']], says: [/^21: moreTeams\[1\]\.name must be another name than delivery, which an earlier Team has/] },
  { mistake: 'a budget as text', change: [['taskBudgetUsd: 5', 'taskBudgetUsd: "5"']], says: [/^17: team\.taskBudgetUsd must be a number/] },
  { mistake: 'an id written as a number', change: [['  tokenExchange:\n', '  clientId: 318294756102938471\n  tokenExchange:\n']], says: [/^10: signIn\.clientId must be text, so write it in quotes$/] },
  { mistake: 'a GitLab only the own network knows', change: [['github: true', 'gitlab: https://gitlab.acme.internal']], says: [/^22: connect\.gitlab must be on a public host name, because Unfold adds repositories from no other GitLab/] },
  { mistake: 'a GitLab on a port of its own', change: [['github: true', 'gitlab: https://gitlab.example.com:8443']], says: [/^22: connect\.gitlab must be on the standard HTTPS port/] },
  { mistake: 'no forge', change: [['  github: true\n', '']], says: [/^21: connect must allow a forge/] },
  { mistake: 'Forgejo', change: [['github: true', 'forgejo: https://forge.example.com']], says: [/^21: connect must allow a forge/, /^22: connect\.forgejo .*under ploeg\.executor\.forgejo/] },
  { mistake: 'two connection stores', change: [['connect:\n', 'connectionStore: {kubernetesNamespace: a, openbao: {address: https://bao.example.com, role: ploeg}}\nconnect:\n']], says: [/^21: connectionStore must name one store/] },
  { mistake: 'credentials beside agent code', change: [['connect:\n', 'connectionStore: {kubernetesNamespace: unfold-workspaces}\nconnect:\n']], says: [/^21: connectionStore\.kubernetesNamespace must not be unfold-workspaces: agent code runs there/] },
  { mistake: 'a secret in the file', change: [['names: [coding]', 'names: [coding]\n  masterKey: something']], says: [/^16: models\.masterKey .*agent-litellm-master under LITELLM_MASTER_KEY/] },
  { mistake: 'a misspelt setting', change: [['webhookUrl:', 'webhookURL:']], says: [/^2: webhookUrl is required|^\d+: webhookUrl is required/, /^3: webhookURL unknown key \(did you mean webhookUrl\?\)/] },
];

for (const { mistake, change, says } of mistakes) test(`the settings reader names ${mistake} with its line`, () => {
  const problems = problemsOf(changed(...change));
  assert.equal(problems.length, says.length, problems.join('\n'));
  for (const expected of says) assert.ok(problems.some(problem => expected.test(problem)), `${expected} in:\n${problems.join('\n')}`);
});

test('a file that is not settings at all says so', () => {
  assert.match(problemsOf('')[0], /^1: {2}must hold settings; print an example to start from with --example$/);
  assert.match(problemsOf('- url\n')[0], /^1: {2}must hold settings/);
  assert.match(problemsOf('url: "https://unfold.example.com\n')[0], /is not valid YAML/);
});

test('the command writes values only for a complete file, and names every problem of any other at once', () => {
  const shown = run('', '--example');
  assert.equal(shown.status, 0, shown.stderr);
  assert.equal(shown.stdout, example);
  const written = run(example);
  assert.equal(written.status, 0, written.stderr);
  assert.deepEqual(parse(written.stdout, { version: '1.1' }), JSON.parse(JSON.stringify(installationValues(readInstallation(example)))));
  const refused = run(changed(['url: https://unfold.example.com', 'url: unfold.example.com'], ['taskBudgetUsd: 5', 'taskBudgetUsd: 50']));
  assert.equal(refused.status, 1);
  assert.equal(refused.stdout, '');
  assert.match(refused.stderr, /^The settings file has 2 problems:\n {2}line 2: url must be .*\n {2}line 17: team\.taskBudgetUsd must not be/);
  assert.equal(run('', '--help').status, 0);
  const misused = run('', 'installation.yaml');
  assert.equal(misused.status, 2);
  assert.match(misused.stderr, /install-values\.ts < installation\.yaml > values\.yaml/);
});

test('the command names every Secret with its keys, the namespace, the route and what the identity provider needs', () => {
  const { stderr } = run(example);
  for (const { name, keys } of installationSecrets(readInstallation(example))) {
    assert.ok(stderr.includes(`\n  ${name}\n`), name);
    for (const { key } of keys) assert.ok(stderr.includes(`\n    ${key}: `), `${name}/${key}`);
  }
  assert.match(stderr, /Create the namespace unfold-connections\./);
  assert.match(stderr, /Send https:\/\/ploeg\.example\.com\/webhooks\/ to the Service ploeg, port 8080\./);
  assert.match(stderr, /returns people to https:\/\/unfold\.example\.com\/api\/auth\/oidc\/callback/);
  assert.match(stderr, /tokens for ploeg-for-unfold: .*live at most 5 minutes/);
  assert.doesNotMatch(stderr, /node's own kernel/);
  assert.match(run(changed(...unsandboxedWithoutIngress)).stderr, /Agent code will run on the node's own kernel\./);
});

test('a bucket turns backups on, asks for its key pair, and without one the command says what is lost', () => {
  const { config } = installationValues(readInstallation(changed(...backedUp))) as { config: { backup: unknown } };
  const { bucket } = backupSettings(config.backup, { UNFOLD_BACKUP_ACCESS_KEY_ID: 'id', UNFOLD_BACKUP_SECRET_ACCESS_KEY: 'secret', UNFOLD_STORE_KEY: 'a'.repeat(64) })!;
  assert.deepEqual(bucket, { url: 'https://s3.example.com/acme-backups', region: 'eu-central-1', prefix: 'unfold-backup', accessKeyId: 'id', secretAccessKey: 'secret' });
  const { stderr } = run(changed(...backedUp));
  assert.match(stderr, /UNFOLD_BACKUP_SECRET_ACCESS_KEY: the secret of a key that may list, read, write and delete under unfold-backup\/ in the backup bucket\n/);
  assert.doesNotMatch(stderr, /will make no backups/);
  assert.match(run(example).stderr, /\nUnfold will make no backups of its own database\. Name a bucket under backup, /);
  assert.deepEqual(problemsOf(changed(['connect:\n', 'backup:\n  bucket: s3.example.com\n  secretAccessKey: x\nconnect:\n'])).length, 2);
});

test('every Team gets workers, a cap, a token and the same rights as the first', () => {
  const settings = readInstallation(changed(...threeTeams));
  assert.deepEqual(settings.moreTeams[1], { name: 'support', taskBudgetUsd: 5, dailyCapUsd: 20 });
  const { config, ploeg } = installationValues(settings) as Record<'config' | 'ploeg', any>;
  const names = ['delivery', 'marketing', 'support'];
  assert.deepEqual([config.ploeg.teams, ploeg.operator.consumers[0].teams, Object.keys(ploeg.config.teams)], [names, names, names]);
  assert.deepEqual(ploeg.executor.teams.map(({ name, budget, spendCap }: any) => [name, budget, (spendCap ?? ploeg.executor.spendCap).usd]), [['delivery', '5', 20], ['marketing', '8', 30], ['support', '5', 20]]);
  assert.deepEqual(ploeg.executor.workerAuth.additionalLLMPolicies.map(({ team, budgetUsd }: any) => [team, budgetUsd]), [['delivery', 5], ['marketing', 8], ['support', 5]]);
  assert.deepEqual([config.maxBudgetUsd, ploeg.operator.consumers[0].maxBudgetUsd, config.execution.team], [8, 8, 'delivery']);
  const { stderr } = run(changed(...threeTeams));
  assert.match(stderr, /marketing--default: a random token, the worker token of marketing\n/);
  assert.match(stderr, /registry\.json: \[\{"token": "<the worker token of delivery>", "team": "delivery", "role": ""\}, \{"token": "<the worker token of marketing>"/);
});

test('Ploeg accepts the person whichever client the provider writes in the exchanged token', () => {
  const operatorOf = (source: string) => (installationValues(readInstallation(source)) as { ploeg: { operator: { personTokens: Record<string, string>; consumers: Record<string, unknown>[] } } }).ploeg.operator;
  const both = operatorOf(example);
  assert.deepEqual([both.consumers[0].audiences, both.consumers[0].clientIds], [['ploeg-for-unfold'], ['unfold-exchange']]);
  assert.ok(!['ploeg-for-unfold', 'unfold-exchange', undefined].includes(both.personTokens.audience), 'Ploeg refuses a shared audience that is a consumer\'s own');
  const same = operatorOf(changed(['    issuer: https://auth.example.com/application/o/ploeg-for-unfold/\n', '    issuer: https://auth.example.com/application/o/ploeg-for-unfold/\n    clientId: ploeg-for-unfold\n']));
  assert.equal(same.consumers[0].clientIds, undefined, 'Ploeg refuses a client id that is also an audience');
  assert.equal(same.personTokens.audience, undefined);
});

test('one client may sign people in and exchange their tokens, with one secret and ids that stay text', () => {
  const source = changed(...oneIssuer, ['  tokenExchange:\n', '  clientId: "318294756102938471"\n  scopes: [openid, email, profile, offline_access, "urn:zitadel:iam:org:project:id:318294756102938000:aud"]\n  tokenExchange:\n    clientId: "318294756102938471"\n    audience: "318294756102938000"\n']);
  const written = run(source);
  assert.equal(written.status, 0, written.stderr);
  const { config, ploeg } = parse(written.stdout, { version: '1.1' });
  assert.deepEqual([config.auth.oidc.clientId, config.auth.oidc.clientSecretEnv], ['318294756102938471', 'UNFOLD_EXCHANGE_CLIENT_SECRET']);
  assert.equal(config.ploeg.personTokens.clientSecretEnv, 'UNFOLD_EXCHANGE_CLIENT_SECRET');
  assert.deepEqual([ploeg.operator.consumers[0].audiences, ploeg.operator.consumers[0].clientIds], [['318294756102938000'], ['318294756102938471']]);
  assert.match(written.stderr, /318294756102938471: a confidential client that returns people to .* and may exchange tokens/);
  assert.equal((installationValues(readInstallation(example)) as typeof config).config.auth.oidc.clientSecretEnv, undefined, 'a public client has no secret');
});

/** Every Secret and key the rendered objects refer to, as `name/key`; a Secret read whole has no key. */
function secretReferences(rendered: string): string[] {
  const found = new Set<string>();
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node as Record<string, Record<string, unknown>>)) {
      if (key === 'secretKeyRef' && value.optional !== true) found.add(`${value.name}/${value.key}`);
      else if (key === 'secretRef' && value.optional !== true) found.add(`${value.name}`);
      else if (key === 'secretName' && typeof value === 'string') found.add(value);
      visit(value);
    }
  };
  for (const document of parseAllDocuments(rendered)) visit(document.toJS());
  return [...found];
}

const workerSchedules = (rendered: string): string[] => parseAllDocuments(rendered)
  .map(document => document.toJS() as { kind?: string; spec?: { schedule?: string } } | null)
  .flatMap(object => object?.kind === 'CronJob' && object.spec?.schedule ? [object.spec.schedule] : []);

for (const [name, changes] of Object.entries(installations)) test(`the chart renders the values of ${name}, and refers to exactly the Secrets the command lists`, { skip }, t => {
  const directory = mkdtempSync(join(tmpdir(), 'unfold-installation-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const source = changed(...changes);
  const written = run(source);
  assert.equal(written.status, 0, written.stderr);
  writeFileSync(join(directory, 'values.yaml'), written.stdout);
  const rendered = spawnSync('helm', ['template', 'unfold', chart, '--namespace', 'unfold', '-f', join(directory, 'values.yaml')], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  assert.equal(rendered.status, 0, rendered.stderr);
  const settings = readInstallation(source);
  assert.deepEqual(workerSchedules(rendered.stdout), [settings.team, ...settings.moreTeams].map(() => '* * * * *'), 'an agent waits at most a minute for its turn');
  const listed = installationSecrets(settings);
  const references = secretReferences(rendered.stdout);
  assert.deepEqual([...new Set(references.map(reference => reference.split('/')[0]))].sort(), listed.map(secret => secret.name).sort());
  for (const [secret, key] of references.map(reference => reference.split('/')).filter(([, key]) => key)) assert.ok(listed.find(entry => entry.name === secret)?.keys.some(entry => entry.key === key), `${secret} lists ${key}`);
});
