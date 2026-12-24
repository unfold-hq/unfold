import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Finding, PreflightValues } from '../src/preflight.ts';
import { checkSecrets, secretFact, type SecretReference } from '../src/preflight-secrets.ts';

const token = 'c'.repeat(64);
const reference = (value: string, name: string, key?: string, more: Partial<SecretReference> = {}): SecretReference => ({ value, namespace: 'unfold', name, ...(key ? { key } : {}), ...more });
const storeKey = reference('storeKey.existingSecret', 'unfold-store-key', 'key');
const sent = reference('config.ploeg.tokenEnv', 'unfold-credentials', 'PLOEG_OPERATOR_UNFOLD_TOKEN', { env: 'PLOEG_OPERATOR_UNFOLD_TOKEN' });
const known = reference('ploeg.operator.consumers[0].tokenSecret', 'ploeg-operator-unfold', 'token');
const administrator = reference('auth.localLogin', 'unfold-credentials', 'UNFOLD_ADMIN_PASSWORD', { env: 'UNFOLD_ADMIN_PASSWORD', optional: true });
const git = ['username', 'password'].map(key => reference('workspaceGitSecretName', 'repository-readonly', key, { namespace: 'unfold-workspaces' }));

const check = (secrets: SecretReference[], held: Record<string, Record<string, string> | 'refused'>, overrides: Partial<PreflightValues> = {}, workspaces = true) => {
  const values = { mode: 'live', operatorTokenEnv: 'PLOEG_OPERATOR_UNFOLD_TOKEN', passwordSignIn: false, ploeg: { enabled: true, namesConsumers: true }, secrets, ...overrides } as PreflightValues;
  const facts = Object.fromEntries(secrets.map(({ namespace, name }) => {
    const data = held[name];
    if (data === 'refused') return [`${namespace}/${name}`, null];
    return [`${namespace}/${name}`, secretFact(data ? { data: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, Buffer.from(value).toString('base64')])) } : null)];
  }));
  return checkSecrets(values, facts, { 'unfold-workspaces': { exists: workspaces } });
};
const only = (findings: Finding[], subject: string) => {
  const found = findings.filter(finding => finding.subject === subject);
  assert.equal(found.length, 1, `${subject} has ${found.length} findings in ${JSON.stringify(findings)}`);
  return found[0];
};
const says = (finding: Finding, status: Finding['status'], found: RegExp, fix?: RegExp) => {
  assert.equal(finding.status, status, JSON.stringify(finding));
  assert.match(finding.found, found);
  if (fix) assert.match(finding.fix ?? '', fix);
};

test('a Secret that holds every key the values name passes in one line', () => {
  const findings = check([reference('credentialsSecret', 'unfold-credentials'), sent, known, storeKey, ...git], { 'unfold-credentials': { PLOEG_OPERATOR_UNFOLD_TOKEN: token }, 'ploeg-operator-unfold': { token }, 'unfold-store-key': { key: Buffer.alloc(32, 7).toString('base64') }, 'repository-readonly': { username: 'reader', password: 'secret' } });
  assert.deepEqual(findings.map(({ status, subject }) => `${status} ${subject}`), ['PASS Secret unfold-credentials in unfold', 'PASS Secret ploeg-operator-unfold in unfold', 'PASS Secret unfold-store-key in unfold', 'PASS Secret repository-readonly in unfold-workspaces', 'PASS ploeg.operator.consumers']);
  says(findings[3], 'PASS', /^Has username \(workspaceGitSecretName\), password \(workspaceGitSecretName\)\.$/);
});

test('a missing Secret says which keys to create and how', () => {
  says(only(check([storeKey], {}), 'Secret unfold-store-key in unfold'), 'FAIL', /does not exist\. Needed for key \(storeKey\.existingSecret\)/, /^Create it with key: 32 random bytes \(openssl rand -base64 32\)\./);
  says(only(check([reference('imagePullSecrets[0]', 'registry-pull')], {}), 'Secret registry-pull in unfold'), 'WARN', /does not exist/);
  says(only(check([reference('ingress.tlsSecret', 'unfold-tls', 'tls.crt', { optional: true })], {}), 'Secret unfold-tls in unfold'), 'WARN', /tls\.crt \(ingress\.tlsSecret\)/);
});

test('a missing or empty key names the keys the Secret does have', () => {
  const database = reference('ploeg.database.existingSecret', 'ploeg-app', 'uri');
  says(only(check([database], { 'ploeg-app': { url: 'x', uri: '' } }), 'Secret ploeg-app in unfold'), 'FAIL', /no value for uri \(ploeg\.database\.existingSecret\)\. It has: url\./, /PostgreSQL connection URI.*correct the key in the values/);
});

test('a credential the program refuses at startup fails before the installation', () => {
  says(only(check([storeKey], { 'unfold-store-key': { key: 'too-short' } }), 'Secret unfold-store-key in unfold'), 'FAIL', /not 32 bytes as base64 or 64 hex/, /openssl rand -base64 32/);
  says(only(check([known], { 'ploeg-operator-unfold': { token: `${token}\n` } }), 'Secret ploeg-operator-unfold in unfold'), 'FAIL', /space or line break/, /openssl rand -hex 32/);
  const signing = reference('ploeg.executor.workerAuth.signingKeySecret', 'ploeg-worker-signing', 'key');
  says(only(check([signing], { 'ploeg-worker-signing': { key: 'short' } }), 'Secret ploeg-worker-signing in unfold'), 'FAIL', /shorter than 32 bytes/);
  const bootstrap = reference('ploeg.executor.workerAuth.bootstrapSecret', 'ploeg-worker-bootstrap', 'registry.json');
  for (const registry of ['{', '{}', '[{"token":"short"}]']) says(only(check([bootstrap], { 'ploeg-worker-bootstrap': { 'registry.json': registry } }), 'Secret ploeg-worker-bootstrap in unfold'), 'FAIL', /not a JSON list/);
  assert.equal(only(check([bootstrap], { 'ploeg-worker-bootstrap': { 'registry.json': JSON.stringify([{ token, team: 'delivery', role: '' }]) } }), 'Secret ploeg-worker-bootstrap in unfold').status, 'PASS');
});

test('a single-line credential that ends in a line break is a warning, a certificate is not', () => {
  const master = reference('ploeg.executor.litellm.masterKeySecret', 'agent-litellm-master', 'LITELLM_MASTER_KEY');
  says(only(check([master], { 'agent-litellm-master': { LITELLM_MASTER_KEY: 'sk-1\n' } }), 'Secret agent-litellm-master in unfold'), 'WARN', /LITELLM_MASTER_KEY .* ends in a line break/, /--from-literal/);
  const app = reference('ploeg.tracker.github.appPrivateKeySecret', 'ploeg-github-app', 'private-key.pem');
  assert.equal(only(check([app], { 'ploeg-github-app': { 'private-key.pem': '-----BEGIN\nabc\n-----END\n' } }), 'Secret ploeg-github-app in unfold').status, 'PASS');
});

test('Unfold and Ploeg must hold the same token', () => {
  const held = { 'unfold-credentials': { PLOEG_OPERATOR_UNFOLD_TOKEN: token }, 'ploeg-operator-unfold': { token: 'd'.repeat(64) } };
  says(only(check([sent, known], held), 'ploeg.operator.consumers'), 'FAIL', /No consumer holds the token Unfold sends/, /key PLOEG_OPERATOR_UNFOLD_TOKEN of Secret unfold-credentials and key token of Secret ploeg-operator-unfold/);
  says(only(check([sent], held, { ploeg: { enabled: true, namesConsumers: false } as PreflightValues['ploeg'] }), 'ploeg.operator.consumers'), 'FAIL', /Empty, so Ploeg refuses/);
  assert.equal(check([sent, known], { ...held, 'ploeg-operator-unfold': 'refused' }).filter(({ subject }) => subject === 'ploeg.operator.consumers').length, 0, 'an unread Secret proves nothing');
  assert.equal(check([sent], held, { ploeg: { enabled: false, namesConsumers: false } as PreflightValues['ploeg'] }).length, 1, 'a Ploeg installed elsewhere is not compared');
});

test('without single sign-on the first administrator needs a password', () => {
  const secrets = [reference('credentialsSecret', 'unfold-credentials'), administrator];
  const signIn = (held: Record<string, string>) => check(secrets, { 'unfold-credentials': held }, { passwordSignIn: true, operatorTokenEnv: undefined });
  says(only(signIn({ other: 'x' }), 'auth.localLogin'), 'WARN', /no account anyone can sign in with/, /at least 12 characters to Secret unfold-credentials/);
  says(only(signIn({ UNFOLD_ADMIN_PASSWORD: 'short' }), 'auth.localLogin'), 'FAIL', /shorter than 12/);
  assert.equal(signIn({ UNFOLD_ADMIN_PASSWORD: 'long enough to use' }).length, 1);
  assert.equal(check(secrets, { 'unfold-credentials': {} }, { operatorTokenEnv: undefined }).length, 1, 'single sign-on needs no such password');
  const own = reference('credentialRefs.UNFOLD_ADMIN_PASSWORD', 'first-admin', 'password', { env: 'UNFOLD_ADMIN_PASSWORD' });
  says(only(check([own], {}, { operatorTokenEnv: undefined }), 'Secret first-admin in unfold'), 'FAIL', /password \(credentialRefs\.UNFOLD_ADMIN_PASSWORD\)/);
});

test('a Secret in a namespace that does not exist yet, or that may not be read, is a warning', () => {
  says(only(check(git, {}, {}, false), 'Secret repository-readonly in unfold-workspaces'), 'WARN', /namespace unfold-workspaces does not exist yet/, /createWorkspaceNamespace: false/);
  says(only(check([storeKey], { 'unfold-store-key': 'refused' }), 'Secret unfold-store-key in unfold'), 'WARN', /did not let this check read it/, /helm upgrade command of this check again/);
});

test('a fact holds nothing that gives the credential away', () => {
  const fact = secretFact({ data: { password: Buffer.from('correct horse battery staple').toString('base64') } });
  assert.doesNotMatch(JSON.stringify(fact), /correct|horse|Y29ycmVjdC/);
});
