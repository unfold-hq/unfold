import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import type { Finding } from '../src/preflight.ts';
import { findDeliveryPublisher } from '../src/delivery-publishers/index.ts';
import { checkReach, credentialReader, type ReachValues } from '../src/preflight-reach.ts';

type Reply = { status?: number; body?: unknown; headers?: Record<string, string> };
const service = async (context: TestContext, answer: (request: IncomingMessage) => Reply | undefined) => {
  const requests: IncomingMessage[] = [];
  const server = createServer((request, response) => {
    requests.push(request);
    const { status = 200, body = {}, headers = {} } = answer(request) ?? { status: 404, body: { detail: 'Not Found' } };
    response.writeHead(status, headers).end(typeof body === 'string' ? body : JSON.stringify(body));
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  context.after(() => server.close());
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, port: (server.address() as AddressInfo).port, requests };
};
const closedPort = async () => {
  const server = createServer();
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  await new Promise(done => server.close(done));
  return port;
};
const values = (overrides: Partial<ReachValues> = {}): ReachValues => ({ models: [], issuers: [], forges: [], repositories: [], gitRewrites: [], ...overrides });
const credentials = (held: Record<string, string> = {}) => async ({ name, key }: { name: string; key: string }) => held[`${name}/${key}`];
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

const master = { namespace: 'unfold', name: 'agent-litellm-master', key: 'LITELLM_MASTER_KEY' };
const liteLlm = (state: { db?: string; version?: string; manages?: number; aliases?: string[]; info?: unknown[] } = {}) => (request: IncomingMessage): Reply | undefined => {
  const known = request.headers.authorization === 'Bearer sk-master';
  switch (request.url?.split('?')[0]) {
    case '/health/readiness': return { body: { status: 'healthy', db: state.db ?? 'connected' } };
    case '/health/readiness/details': return known ? { body: { litellm_version: state.version ?? '1.115.0' } } : { status: 401 };
    case '/key/list': return known ? { status: state.manages ?? 200, body: { keys: [] } } : { status: 401 };
    case '/model/info': return known ? state.info ? { body: { data: state.info } } : { status: 500 } : { status: 401 };
    case '/v1/models': return known ? { body: { data: (state.aliases ?? ['coding', 'review']).map(id => ({ id })) } } : { status: 401 };
  }
};
const gateway = async (context: TestContext, state: Parameters<typeof liteLlm>[0], more: Partial<ReachValues> = {}, key = 'sk-master', path = '') => {
  const { url } = await service(context, liteLlm(state));
  return checkReach(values({ gateway: { url: `${url}${path}`, key: master }, ...more }), credentials({ 'agent-litellm-master/LITELLM_MASTER_KEY': key }));
};
const admin = 'ploeg.executor.litellm.adminUrl';

test('the gateway passes when Ploeg could mint keys there, and has the models the values name', async context => {
  const findings = await gateway(context, {}, { models: [{ value: 'config.models[0].modelId', alias: 'coding' }, { value: 'ploeg.executor.teams[0].model', alias: 'coding' }] });
  says(only(findings, admin), 'PASS', /LiteLLM 1\.115\.0 answers with its database and accepts the key in Secret agent-litellm-master/);
  says(only(findings, 'Models'), 'PASS', /^The gateway has coding\.$/);
});

test('a gateway Ploeg cannot use fails with what is wrong', async context => {
  says(only(await gateway(context, { db: 'Not connected' }), admin), 'FAIL', /database is "Not connected"/, /PostgreSQL database/);
  says(only(await gateway(context, {}, {}, 'sk-other'), admin), 'FAIL', /does not let the key in Secret agent-litellm-master manage keys \(HTTP 401\)/, /master key/);
  says(only(await gateway(context, { manages: 403 }), admin), 'FAIL', /HTTP 403/);
  says(only(await gateway(context, { version: '1.102.4' }), admin), 'FAIL', /LiteLLM is 1\.102\.4; Ploeg needs 1\.103\.0/, /Upgrade/);
  says(only(await gateway(context, {}, {}, 'sk-master', '/v1'), admin), 'FAIL', /HTTP 404 to \/health\/readiness/, /without \/v1/);
});

test('a model the gateway lacks fails at the value that names it, with the models there are', async context => {
  const findings = await gateway(context, { aliases: Array.from({ length: 14 }, (_, index) => `model-${index}`) }, { models: [{ value: 'config.models[0].modelId', alias: 'codign' }, { value: 'ploeg.executor.teams[0].model', alias: 'model-1' }] });
  says(only(findings, 'config.models[0].modelId'), 'FAIL', /no model codign\. It has: model-0, .*model-11 and 2 more\./);
  assert.equal(findings.length, 2);
});

test('a model without a price is a warning, because no budget in dollars stops it', async context => {
  const priced = { input_cost_per_token: 3e-6, output_cost_per_token: 15e-6 }, unknown = { input_cost_per_token: null, output_cost_per_token: null };
  const info = [
    { model_name: 'coding', model_info: priced }, { model_name: 'coding', model_info: unknown },
    { model_name: 'review', model_info: priced }, { model_name: 'local', model_info: { input_cost_per_token: 0, output_cost_per_token: 0 } },
    { model_name: 'auto', model_info: unknown, litellm_params: { complexity_router_config: { tiers: { SIMPLE: 'local', COMPLEX: 'fresh' } } } }, { model_name: 'fresh', model_info: unknown },
    { model_name: 'unused', model_info: unknown },
  ];
  const aliases = ['coding', 'review', 'local', 'auto'];
  const named = aliases.map((alias, index) => ({ value: `config.models[${index}].modelId`, alias }));
  const findings = await gateway(context, { aliases, info }, { models: [...named, { value: 'ploeg.executor.teams[0].model', alias: 'coding' }] });
  says(only(findings, 'config.models[0].modelId'), 'WARN', /no price for coding\. .* no budget in dollars stops it/, /input_cost_per_token .* Set both to 0 if it is free/);
  says(only(findings, 'config.models[3].modelId'), 'WARN', /no price for fresh\./);
  assert.equal(findings.filter(finding => finding.status === 'WARN').length, 2, JSON.stringify(findings));
});

test('without the master key the gateway is only reached', async context => {
  const { url, requests } = await service(context, liteLlm());
  says(only(await checkReach(values({ gateway: { url, key: master }, models: [{ value: 'any', alias: 'gone' }] }), credentials()), admin), 'PASS', /answers at .*, with its database/);
  assert.equal(requests.length, 1);
});

test('an address nothing answers on says so before the installation', async () => {
  const port = await closedPort();
  const findings = await checkReach(values({ inferenceUrl: `http://127.0.0.1:${port}/v1`, database: { namespace: 'unfold', name: 'ploeg-app', key: 'uri' }, issuers: [{ value: 'config.auth.oidc.issuer', url: 'http://idp.invalid/' }], forges: [{ value: 'ploeg.executor.forgejo.url', kind: 'forgejo', url: 'forge.example' }] }), credentials({ 'ploeg-app/uri': `postgresql://ploeg:not-in-the-report@127.0.0.1:${port}/app` }));
  says(only(findings, 'config.litellm.baseUrl'), 'FAIL', /refuses the connection/);
  says(only(findings, 'ploeg.database.existingSecret'), 'FAIL', new RegExp(`^127\\.0\\.0\\.1:${port} refuses the connection`));
  says(only(findings, 'config.auth.oidc.issuer'), 'FAIL', /idp\.invalid (has no address in this cluster's DNS|did not answer)/);
  says(only(findings, 'ploeg.executor.forgejo.url'), 'FAIL', /forge\.example is not an http:\/\/ or https:\/\/ address/);
  assert.doesNotMatch(JSON.stringify(findings), /not-in-the-report/);
});

test('each reason an address does not answer gets its own advice', async context => {
  const failWith = (code: string) => context.mock.method(globalThis, 'fetch', async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code } }); });
  for (const [code, found, fix] of [
    ['DEPTH_ZERO_SELF_SIGNED_CERT', /forge\.example shows a certificate this image does not trust \(DEPTH_ZERO_SELF_SIGNED_CERT\)/, /run images of Unfold, Ploeg and Ploeg's workers that trust yours/],
    ['CERT_HAS_EXPIRED', /The certificate of forge\.example has expired/, /^Renew the certificate/],
    ['ERR_TLS_CERT_ALTNAME_INVALID', /is for another name/, /a certificate for this name/],
    ['ENOTFOUND', /has no address in this cluster's DNS/, /add the name to the DNS/],
    ['ECONNREFUSED', /refuses the connection/, /let pods in this namespace reach it/],
  ] as const) {
    const mocked = failWith(code);
    says(only(await checkReach(values({ forges: [{ value: 'ploeg.executor.gitlab.url', kind: 'gitlab', url: 'https://forge.example' }] }), credentials()), 'ploeg.executor.gitlab.url'), 'FAIL', found, fix);
    mocked.mock.restore();
  }
});

test('PostgreSQL passes when it takes connections and fails on a value that is no URI', async context => {
  const { port } = await service(context, () => undefined);
  const check = (uri: string) => checkReach(values({ database: { namespace: 'unfold', name: 'ploeg-app', key: 'uri' } }), credentials({ 'ploeg-app/uri': uri }));
  says((await check(`postgres://ploeg:x@127.0.0.1:${port}/app`))[0], 'PASS', /takes connections/);
  says((await check('host=db user=ploeg'))[0], 'FAIL', /not a postgresql:\/\/ connection URI/);
});

test('KEDA must count the waiting Runs in the database Ploeg writes them to', async context => {
  const { port } = await service(context, () => undefined);
  const check = async (host: string, uri: string, scaler: Partial<NonNullable<ReachValues['scaler']>> = {}) => (await checkReach(values({ database: { namespace: 'unfold', name: 'ploeg-app', key: 'uri' }, scaler: { host, port: String(port), dbName: 'app', ...scaler } }), credentials({ 'ploeg-app/uri': uri })))[1];
  const uri = (host: string, database = 'app') => `postgresql://ploeg:not-in-the-report@${host}:${port}/${database}`;
  says(await check('127.0.0.1', uri('127.0.0.1')), 'PASS', /the database Ploeg uses/);
  for (const host of ['ploeg-db-rw', 'ploeg-db-rw.unfold', 'ploeg-db-rw.unfold.svc', 'PLOEG-DB-RW.unfold.svc.cluster.local.']) says(await check('ploeg-db-rw.unfold.svc.cluster.local', uri(host)), 'PASS', /the database Ploeg uses/);
  const moved = await check('ploeg-db-rw.unfold.svc.cluster.local', uri('new-db-rw.unfold.svc'));
  assert.equal(moved.subject, 'ploeg.executor.scaler.host');
  says(moved, 'WARN', new RegExp(`in ploeg-db-rw\\.unfold\\.svc\\.cluster\\.local:${port}/app, and Ploeg keeps them in new-db-rw\\.unfold\\.svc:${port}/app\\. If these are two databases, no worker starts`), /connection URI/);
  says(await check('ploeg-db-rw.other.svc', uri('ploeg-db-rw.unfold.svc')), 'WARN', /two databases/);
  says(await check('127.0.0.1', uri('127.0.0.1'), { port: '6432' }), 'WARN', /127\.0\.0\.1:6432/);
  says(await check('127.0.0.1', uri('127.0.0.1', 'ploeg')), 'FAIL', new RegExp(`${port}/ploeg`), /^Set ploeg\.executor\.scaler\.dbName: ploeg$/);
  says(await check('127.0.0.1', uri('127.0.0.1', ''), { dbName: 'ploeg' }), 'PASS', /the database Ploeg uses/);
  assert.doesNotMatch(JSON.stringify(moved), /not-in-the-report/);
});

test('the identity provider must name the issuer the values name', async context => {
  let issuer = '';
  const { url } = await service(context, ({ url }) => url === '/o/unfold/.well-known/openid-configuration' ? { body: { issuer } } : undefined);
  const check = (configured: string) => checkReach(values({ issuers: [{ value: 'config.auth.oidc.issuer', url: configured }] }), credentials()).then(([finding]) => finding);
  issuer = `${url}/o/unfold/`;
  says(await check(`${url}/o/unfold`), 'PASS', /names the same issuer/);
  says(await check(url), 'FAIL', /HTTP 404/);
  issuer = 'https://idp.example/o/unfold/';
  says(await check(`${url}/o/unfold/`), 'FAIL', /calls itself https:\/\/idp\.example\/o\/unfold\//, /^Set config\.auth\.oidc\.issuer: https:/);
});

test('each forge is asked for the account behind its token', async context => {
  const { url, requests } = await service(context, ({ url, headers }) => {
    if (url === '/api/v1/user') return { status: headers.authorization === 'token good' ? 200 : 401 };
    if (url === '/api/v4/user') return { status: headers['private-token'] === 'good' ? 200 : 401 };
    if (url === '/api/v3/user') return { status: headers.authorization === 'Bearer good' ? 200 : 401 };
  });
  for (const kind of ['forgejo', 'gitlab', 'github'] as const) {
    const token = { namespace: 'unfold', name: 'agent-builder-token', key: 'TOKEN' };
    const check = (held: Record<string, string>) => checkReach(values({ forges: [{ value: `ploeg.executor.${kind}.url`, kind, url, token }] }), credentials(held)).then(([finding]) => finding);
    says(await check({ 'agent-builder-token/TOKEN': 'good' }), 'PASS', /knows the token in Secret agent-builder-token/);
    says(await check({ 'agent-builder-token/TOKEN': 'bad' }), 'FAIL', /refuses the token/, /key TOKEN of that Secret/);
    says(await check({}), 'PASS', /answers\.$/);
  }
  assert.equal(requests.length, 9);
  says((await checkReach(values({ forges: [{ value: 'ploeg.executor.gitlab.url', kind: 'gitlab', url: `${url}/other`, token: { namespace: 'unfold', name: 'agent-builder-token', key: 'TOKEN' } }] }), credentials({ 'agent-builder-token/TOKEN': 'good' })))[0], 'FAIL', /HTTP 404/, /root address/);
  says((await checkReach(values({ forges: [{ value: 'ploeg.executor.other.url', kind: 'other', url }] }), credentials({})))[0], 'FAIL', /knows no forge called other/, /forgejo, github, gitlab/);
  assert.deepEqual(['https://github.com', 'https://github.example/'].map(address => findDeliveryPublisher('github')!.accountRequest(address, 'good').url), ['https://api.github.com/user', 'https://github.example/api/v3/user']);
});

test('a repository is read the way git clones it, through the rewrite and with the read account', async context => {
  const reader = `Basic ${Buffer.from('reader:secret').toString('base64')}`;
  const { url } = await service(context, ({ url, headers }) => {
    if (!url?.startsWith('/team/')) return undefined;
    if (headers.authorization !== reader) return { status: 401 };
    return url === '/team/app.git/info/refs?service=git-upload-pack' ? { body: '001e# service=git-upload-pack\n0000003d1111111111111111111111111111111111111111 refs/heads/main\n0000' } : undefined;
  });
  const check = (repository: Partial<ReachValues['repositories'][number]>, held: Record<string, string> = { 'repository-readonly/username': 'reader', 'repository-readonly/password': 'secret' }) => checkReach(values({ repositories: [{ id: 'app', url: 'https://forge.example/team/app.git', baseBranch: 'main', ...repository }], gitRewrites: [{ insteadOf: 'https://forge.example/', url: 'http://wrong.invalid/' }, { insteadOf: 'https://forge.example/team/', url: `${url}/team/` }], repositoryCredential: { namespace: 'unfold-workspaces', name: 'repository-readonly' } }), credentials(held)).then(([finding]) => finding);
  says(await check({}), 'PASS', /^The account in Secret repository-readonly can read http:\/\/127\.0\.0\.1:\d+\/team\/app\.git and its branch main\.$/);
  says(await check({ baseBranch: 'mai' }), 'FAIL', /no branch mai\./, /baseBranch/);
  says(await check({ url: 'https://forge.example/team/gone.git' }), 'FAIL', /HTTP 404 to the account in Secret repository-readonly/, /workspaceGitSecretName/);
  says(await check({}, {}), 'FAIL', /HTTP 401 to an anonymous reader/);
});

test('a redirect is reported and never followed with the credential', async context => {
  const elsewhere = await service(context, () => ({}));
  const { url } = await service(context, () => ({ status: 302, headers: { location: `${elsewhere.url}/api/v1/user` } }));
  const token = { namespace: 'unfold', name: 'agent-builder-token', key: 'TOKEN' };
  says((await checkReach(values({ forges: [{ value: 'ploeg.executor.forgejo.url', kind: 'forgejo', url, token }] }), credentials({ 'agent-builder-token/TOKEN': 'good' })))[0], 'FAIL', /HTTP 302/);
  assert.equal(elsewhere.requests.length, 0);
});

test('what a service answers reaches the terminal as plain text', async context => {
  const { url } = await service(context, () => ({ body: { issuer: 'https://idp.example/\u001b[2J\nPASS everything' } }));
  assert.doesNotMatch((await checkReach(values({ issuers: [{ value: 'config.auth.oidc.issuer', url }] }), credentials()))[0].found, /[\u001b\n]/);
});

test('a credential is read from its Secret by name, and a refused read is no credential', async () => {
  const asked: string[] = [];
  const read = credentialReader({ request: async (path: string) => { asked.push(path); if (path.includes('refused')) throw new Error('forbidden'); return { data: { key: Buffer.from('value').toString('base64') } }; } });
  assert.deepEqual([await read({ namespace: 'unfold', name: 'held', key: 'key' }), await read({ namespace: 'unfold', name: 'held', key: 'other' }), await read({ namespace: 'unfold', name: 'refused', key: 'key' })], ['value', undefined, undefined]);
  assert.deepEqual(asked.slice(0, 1), ['/api/v1/namespaces/unfold/secrets/held']);
});
