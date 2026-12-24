import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, placements } from '../src/config.ts';

const base = {
  mode: 'live', dataDir: '.unfold-test',
  models: [{ id: 'coding', name: 'Coding', providerId: 'gateway', modelId: 'coding' }],
  repositories: [{ id: 'app', name: 'App', description: '', url: 'https://forge.example/app.git', baseBranch: 'main', verify: ['npm', 'test'] }],
};

async function load(t: test.TestContext, value: Record<string, unknown>) {
  const directory = await mkdtemp(join(tmpdir(), 'unfold-config-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'config.json');
  await writeFile(file, JSON.stringify({ ...base, dataDir: join(directory, 'data'), ...value }));
  return loadConfig(['--config', file]);
}

test('live configuration rejects an external OpenCode endpoint that could never receive a session credential', async t => {
  await assert.rejects(load(t, { runtime: { kind: 'opencode', backend: 'external', endpoint: 'https://opencode.example', timeoutMs: 60000 } }), /external OpenCode endpoint, which cannot run a live session/);
  const previous = process.env.OPENCODE_URL;
  process.env.OPENCODE_URL = 'https://opencode.example';
  t.after(() => { if (previous === undefined) delete process.env.OPENCODE_URL; else process.env.OPENCODE_URL = previous; });
  await assert.rejects(load(t, { runtime: { kind: 'opencode', backend: 'local', timeoutMs: 60000 } }), /^Error: OPENCODE_URL selects an external OpenCode endpoint/);
});

test('a single backend keeps its previous shape and becomes the only placement', async t => {
  const config = await load(t, { runtime: { kind: 'opencode', backend: 'local', binary: 'opencode', timeoutMs: 60000 } });
  assert.deepEqual(config.runtime.backends, ['local']);
  assert.equal(config.docker, undefined);
  assert.deepEqual(placements(config).map(item => item.id), ['local']);
});

test('docker and kubernetes placements require their configuration blocks and the first listed backend becomes the default', async t => {
  const config = await load(t, { runtime: { kind: 'opencode', backends: ['docker', 'local'], timeoutMs: 60000, agentEnvironment: ['FORGE_READ_TOKEN'] }, docker: { image: 'unfold-agent:1.18.30', memoryMb: 1024 } });
  assert.equal(config.runtime.backend, 'docker');
  assert.deepEqual(config.runtime.backends, ['docker', 'local']);
  assert.equal(config.docker?.image, 'unfold-agent:1.18.30');
  assert.equal(config.docker?.memoryMb, 1024);
  assert.equal(config.docker?.cpus, 2);
  assert.deepEqual(config.runtime.agentEnvironment, ['FORGE_READ_TOKEN']);
  assert.deepEqual(placements(config).map(item => [item.id, item.default]), [['docker', true], ['local', false]]);
  await assert.rejects(load(t, { runtime: { kind: 'opencode', backends: ['docker'], timeoutMs: 60000 } }), /docker\.image/);
  await assert.rejects(load(t, { runtime: { kind: 'opencode', backends: ['kubernetes'], timeoutMs: 60000 } }), /kubernetes configuration block/);
  await assert.rejects(load(t, { runtime: { kind: 'opencode', backends: ['cloud'], timeoutMs: 60000 } }), /\/runtime\/backends\/0: must be one of docker, kubernetes, local/);
  await assert.rejects(load(t, { runtime: { kind: 'opencode', backends: ['local'], timeoutMs: 60000, agentEnvironment: ['LITELLM_MASTER_KEY'] } }), /must not pass LITELLM_MASTER_KEY/);
  await assert.rejects(load(t, { runtime: { kind: 'opencode', backends: ['local'], timeoutMs: 60000, agentEnvironment: ['lower'] } }), /\/runtime\/agentEnvironment\/0: must match/);
  await assert.rejects(load(t, { runtime: { kind: 'opencode', backends: ['docker'], timeoutMs: 60000 }, docker: { image: 'unfold-agent:1.18.30', user: 'root' } }), /\/docker\/user: must match/);
});

test('gatewayPolicy lists providers and regions as lowercase names', async () => {
  const { loadConfig } = await import('../src/config.ts');
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'unfold-policy-'));
  try {
    const base = { mode: 'demo', dataDir: dir, publicDir: new URL('../public', import.meta.url).pathname };
    await writeFile(join(dir, 'ok.json'), JSON.stringify({ ...base, gatewayPolicy: { providers: ['anthropic', 'fireworks_ai'], regions: ['eu'] } }));
    process.env.UNFOLD_CONFIG = join(dir, 'ok.json');
    assert.deepEqual(loadConfig([]).gatewayPolicy, { providers: ['anthropic', 'fireworks_ai'], regions: ['eu'] });
    await writeFile(join(dir, 'bad.json'), JSON.stringify({ ...base, gatewayPolicy: { providers: ['Anthropic Inc'] } }));
    process.env.UNFOLD_CONFIG = join(dir, 'bad.json');
    assert.throws(() => loadConfig([]), /gatewayPolicy.providers/);
  } finally { delete process.env.UNFOLD_CONFIG; await rm(dir, { recursive: true, force: true }); }
});

test('observability names a Grafana, dashboards by uid and datasources by uid', async () => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'unfold-observability-'));
  try {
    const base = { mode: 'demo', dataDir: dir, publicDir: new URL('../public', import.meta.url).pathname };
    await writeFile(join(dir, 'ok.json'), JSON.stringify({ ...base, observability: { grafanaUrl: 'https://grafana.example/', dashboards: { spend: 'litellm' }, tracesDatasource: 'victoriatraces' } }));
    assert.deepEqual(loadConfig(['--config', join(dir, 'ok.json')]).observability, { grafanaUrl: 'https://grafana.example', dashboards: { spend: 'litellm' }, tracesDatasource: 'victoriatraces' });
    await writeFile(join(dir, 'bad.json'), JSON.stringify({ ...base, observability: { grafanaUrl: 'https://grafana.example', dashboards: { spend: 'not a uid' } } }));
    assert.throws(() => loadConfig(['--config', join(dir, 'bad.json')]), /observability.dashboards/);
    const logsFields = { namespace: 'k8s_namespace', pod: 'k8s_pod' };
    await writeFile(join(dir, 'fields.json'), JSON.stringify({ ...base, observability: { logsFields } }));
    assert.deepEqual(loadConfig(['--config', join(dir, 'fields.json')]).observability, { logsFields });
    for (const bad of [{ pod: 'pod) or (*' }, { node: 'k8s_node' }, { pod: '' }, ['k8s_pod'], 'k8s_pod']) {
      await writeFile(join(dir, 'bad-fields.json'), JSON.stringify({ ...base, observability: { logsFields: bad } }));
      assert.throws(() => loadConfig(['--config', join(dir, 'bad-fields.json')]), /observability.logsFields/, JSON.stringify(bad));
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('an OIDC subject namespace is kept without its trailing slash, and an empty one is refused', async t => {
  const oidc = { issuer: 'https://auth.example/application/o/unfold/', clientId: 'unfold' };
  assert.equal((await load(t, { auth: { oidc } })).auth.oidc!.subjectNamespace, undefined);
  assert.equal((await load(t, { auth: { oidc: { ...oidc, subjectNamespace: 'https://auth.example/application/o/vloer/' } } })).auth.oidc!.subjectNamespace, 'https://auth.example/application/o/vloer');
  await assert.rejects(load(t, { auth: { oidc: { ...oidc, subjectNamespace: ' ' } } }), /auth.oidc.subjectNamespace must be a non-empty string/);
});

test('auth.oidc.scopes takes any OAuth scope name an identity provider defines and refuses two names in one entry', async t => {
  const scopesOf = async (...scopes: string[]) => (await load(t, { auth: { oidc: { issuer: 'https://auth.example', clientId: 'unfold', scopes } } })).auth.oidc!.scopes;
  const zitadelProjectAudience = 'urn:zitadel:iam:org:project:id:401443788855181315:aud';
  const microsoftGraphPermission = 'https://graph.microsoft.com/User.Read';
  assert.deepEqual(await scopesOf('openid', zitadelProjectAudience, microsoftGraphPermission), ['openid', zitadelProjectAudience, microsoftGraphPermission]);
  for (const malformed of ['openid admin', 'say"hi"', 'back\\slash', 'caf\u00e9', '', 'x'.repeat(201)]) await assert.rejects(scopesOf('openid', malformed), /auth.oidc.scopes|\/auth\/oidc\/scopes/, JSON.stringify(malformed));
  await assert.rejects(scopesOf(zitadelProjectAudience), /auth.oidc.scopes must list scope names including openid/);
});

test('auth.oidc.exchange.provision is off unless set, must be a boolean, and needs match subject', async t => {
  const oidc = { issuer: 'https://auth.example/application/o/unfold/', clientId: 'unfold' };
  const exchange = (value: Record<string, unknown>) => load(t, { auth: { oidc: { ...oidc, exchange: { audiences: ['machine-helper'], ...value } } } });
  assert.deepEqual((await exchange({})).auth.oidc!.exchange, { audiences: ['machine-helper'], match: 'subject', provision: false });
  assert.equal((await exchange({ provision: true })).auth.oidc!.exchange!.provision, true);
  await assert.rejects(exchange({ provision: 'yes' }), /\/auth\/oidc\/exchange\/provision: must be true or false/);
  await assert.rejects(exchange({ provision: true, match: 'email' }), /auth.oidc.exchange.provision needs match subject/);
  await assert.rejects(exchange({ provisioning: true }), /\/auth\/oidc\/exchange\/provisioning: unknown key \(did you mean provision\?\)/);
});

test('unfold-mcp over HTTP is off unless UNFOLD_MCP_RESOURCE is set, and then needs live mode and single sign-on', async t => {
  const oidc = { issuer: 'https://auth.example/application/o/unfold/', clientId: 'unfold' };
  assert.equal((await load(t, { auth: { oidc } })).mcp, undefined);
  const keys = ['UNFOLD_MCP_RESOURCE', 'UNFOLD_MCP_ISSUER', 'UNFOLD_MCP_CLIENT_IDS', 'UNFOLD_MCP_SUBJECT_NAMESPACE'] as const;
  const previous = keys.map(key => process.env[key]);
  t.after(() => keys.forEach((key, index) => { if (previous[index] === undefined) delete process.env[key]; else process.env[key] = previous[index]; }));
  Object.assign(process.env, { UNFOLD_MCP_RESOURCE: 'https://unfold.example/mcp', UNFOLD_MCP_ISSUER: 'https://auth.example/application/o/unfold-mcp/', UNFOLD_MCP_CLIENT_IDS: 'unfold-mcp' });
  assert.equal((await load(t, { auth: { oidc } })).mcp?.resource, 'https://unfold.example/mcp');
  await assert.rejects(load(t, {}), /UNFOLD_MCP_RESOURCE needs auth.oidc/);
  await assert.rejects(load(t, { mode: 'demo', auth: { oidc } }), /needs live mode/);
  process.env.UNFOLD_MCP_ISSUER = 'https://other-idp.example/application/o/unfold-mcp/';
  await assert.rejects(load(t, { auth: { oidc } }), /UNFOLD_MCP_ISSUER is on another origin than auth.oidc.issuer/);
  process.env.UNFOLD_MCP_SUBJECT_NAMESPACE = 'https://auth.example/application/o/unfold/';
  assert.equal((await load(t, { auth: { oidc } })).mcp?.subjectNamespace, 'https://auth.example/application/o/unfold', 'an explicit namespace is the operator saying the subjects match');
});

test('the insight export defaults off, needs a collector URL for faro and otlp, and takes an aggregate or events level', async t => {
  const keys = ['UNFOLD_INSIGHT_EXPORT', 'UNFOLD_INSIGHT_EXPORT_URL', 'UNFOLD_INSIGHT_EXPORT_LEVEL'] as const;
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  t.after(() => { for (const key of keys) { if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; } });
  for (const key of keys) delete process.env[key];
  assert.equal((await load(t, {})).insight, undefined, 'off with no URL leaves the sink unset');
  process.env.UNFOLD_INSIGHT_EXPORT = 'faro';
  process.env.UNFOLD_INSIGHT_EXPORT_URL = 'http://alloy-gateway.observability.svc.cluster.local:12347/collect';
  assert.deepEqual((await load(t, {})).insight, { export: 'faro', url: 'http://alloy-gateway.observability.svc.cluster.local:12347/collect', level: 'aggregate' });
  process.env.UNFOLD_INSIGHT_EXPORT_LEVEL = 'events';
  assert.equal((await load(t, {})).insight?.level, 'events');
  process.env.UNFOLD_INSIGHT_EXPORT = 'otlp';
  assert.equal((await load(t, {})).insight?.export, 'otlp');
  delete process.env.UNFOLD_INSIGHT_EXPORT_URL;
  await assert.rejects(load(t, {}), /UNFOLD_INSIGHT_EXPORT_URL is required/);
  process.env.UNFOLD_INSIGHT_EXPORT_URL = 'http://collector.example/collect';
  process.env.UNFOLD_INSIGHT_EXPORT = 'console';
  await assert.rejects(load(t, {}), /UNFOLD_INSIGHT_EXPORT must be off, faro or otlp/);
  process.env.UNFOLD_INSIGHT_EXPORT = 'faro';
  process.env.UNFOLD_INSIGHT_EXPORT_LEVEL = 'every';
  await assert.rejects(load(t, {}), /UNFOLD_INSIGHT_EXPORT_LEVEL must be aggregate or events/);
});

test('product events are recorded unless UNFOLD_INSIGHT_EVENTS is off', async t => {
  const previous = process.env.UNFOLD_INSIGHT_EVENTS;
  t.after(() => { if (previous === undefined) delete process.env.UNFOLD_INSIGHT_EVENTS; else process.env.UNFOLD_INSIGHT_EVENTS = previous; });
  delete process.env.UNFOLD_INSIGHT_EVENTS;
  assert.equal((await load(t, {})).productEvents, true);
  process.env.UNFOLD_INSIGHT_EVENTS = 'off';
  assert.equal((await load(t, {})).productEvents, false);
  process.env.UNFOLD_INSIGHT_EVENTS = 'sometimes';
  await assert.rejects(load(t, {}), /UNFOLD_INSIGHT_EVENTS must be on or off/);
});

test('a repository opts into gateway MCP tools with one LiteLLM team and its access groups, and is off by default', async t => {
  const runtime = { kind: 'opencode', backend: 'local', timeoutMs: 60000 };
  const gateway = { baseUrl: 'https://gateway.example/v1' };
  const mcp = { litellmTeamId: 'agents-orders', accessGroups: ['observability-read-orders'] };
  assert.equal((await load(t, { runtime, litellm: gateway })).repositories[0].mcp, undefined);
  const config = await load(t, { runtime, litellm: gateway, repositories: [{ ...base.repositories[0], mcp }] });
  assert.deepEqual(config.repositories[0].mcp, mcp);
  for (const invalid of [{}, { litellmTeamId: 'agents-orders' }, { ...mcp, accessGroups: [] }, { ...mcp, accessGroups: ['a', 'a'] }, { ...mcp, accessGroups: ['bad group'] }, { ...mcp, litellmTeamId: '' }, { ...mcp, tools: ['*'] }, ['agents-orders']]) {
    await assert.rejects(load(t, { runtime, litellm: gateway, repositories: [{ ...base.repositories[0], mcp: invalid }] }), /\/repositories\/0\/mcp/);
  }
  if (!process.env.LITELLM_BASE_URL) await assert.rejects(load(t, { runtime, repositories: [{ ...base.repositories[0], mcp }] }), /LiteLLM gateway base URL/);
});

test('kubernetes git rewrites are HTTP(S) URL prefixes ending in a slash, without credentials', async t => {
  const kubernetes = { namespace: 'workspaces', image: 'unfold-agent:1', storageSize: '8Gi', cpu: '1', memory: '2Gi', transport: 'publish' };
  const runtime = { kind: 'opencode', backend: 'kubernetes', timeoutMs: 60000 };
  const rewrite = { url: 'http://forge-http.forge.svc.cluster.local:3000/', insteadOf: 'https://forge.example/' };
  assert.deepEqual((await load(t, { runtime, kubernetes: { ...kubernetes, gitRewrites: [rewrite] } })).kubernetes?.gitRewrites, [rewrite]);
  assert.equal((await load(t, { runtime, kubernetes })).kubernetes?.gitRewrites, undefined);
  for (const gitRewrites of [{}, [{ ...rewrite, insteadOf: 'https://forge.example' }], [{ ...rewrite, url: 'file:///srv/git/' }], [{ ...rewrite, url: 'http://user:pass@forge/' }], [{ ...rewrite, extra: true }], [{ url: rewrite.url, insteadOf: rewrite.url }], [rewrite.url]])
    await assert.rejects(load(t, { runtime, kubernetes: { ...kubernetes, gitRewrites } }), /kubernetes[./]gitRewrites/);
});

test('a kubernetes workspace reservation is a Kubernetes quantity and is kept apart from its limits', async t => {
  const kubernetes = { namespace: 'workspaces', image: 'unfold-agent:1', storageSize: '8Gi', cpu: '1', memory: '2Gi', cpuRequest: '500m', memoryRequest: '1Gi', transport: 'publish' };
  const config = await load(t, { runtime: { kind: 'opencode', backend: 'kubernetes', timeoutMs: 60000 }, kubernetes });
  assert.deepEqual([config.kubernetes?.cpu, config.kubernetes?.cpuRequest, config.kubernetes?.memory, config.kubernetes?.memoryRequest], ['1', '500m', '2Gi', '1Gi']);
  await assert.rejects(load(t, { runtime: { kind: 'opencode', backend: 'kubernetes', timeoutMs: 60000 }, kubernetes: { ...kubernetes, memoryRequest: 'a lot' } }), /\/kubernetes\/memoryRequest: must match/);
});

test('auth.agentHostOrigins lists the page origins the agent host accepts, and refuses anything that is not an origin', async t => {
  assert.equal((await load(t, {})).auth.agentHostOrigins, undefined);
  assert.deepEqual((await load(t, { auth: { agentHostOrigins: ['vscode-file://vscode-app', 'https://vscode.dev/'] } })).auth.agentHostOrigins, ['vscode-file://vscode-app', 'https://vscode.dev']);
  await assert.rejects(load(t, { auth: { agentHostOrigins: 'https://vscode.dev' } }), /\/auth\/agentHostOrigins: must be a list/);
  await assert.rejects(load(t, { auth: { agentHostOrigins: ['https://vscode.dev/path'] } }), /\/auth\/agentHostOrigins\/0: must match/);
  assert.equal((await load(t, {})).auth.agentHostOriginMode, 'report', 'unlisted origins are reported, not refused, by default');
  assert.equal((await load(t, { auth: { agentHostOriginMode: 'enforce' } })).auth.agentHostOriginMode, 'enforce');
  await assert.rejects(load(t, { auth: { agentHostOriginMode: 'strict' } }), /\/auth\/agentHostOriginMode: must be one of report, enforce/);
});

test('local password sign-in is on by default and turned off by auth.localLogin or UNFOLD_LOCAL_LOGIN, never without single sign-on', async t => {
  const previous = process.env.UNFOLD_LOCAL_LOGIN;
  t.after(() => { if (previous === undefined) delete process.env.UNFOLD_LOCAL_LOGIN; else process.env.UNFOLD_LOCAL_LOGIN = previous; });
  delete process.env.UNFOLD_LOCAL_LOGIN;
  const oidc = { issuer: 'https://auth.example/application/o/unfold/', clientId: 'unfold' };
  assert.equal((await load(t, {})).auth.localLogin, true);
  assert.equal((await load(t, { auth: { oidc, localLogin: false } })).auth.localLogin, false);
  await assert.rejects(load(t, { auth: { localLogin: false } }), /Local password sign-in is turned off .* auth\.oidc is not configured, so nobody could sign in/);
  await assert.rejects(load(t, { auth: { oidc, localLogin: 'no' } }), /\/auth\/localLogin: must be true or false/);
  process.env.UNFOLD_LOCAL_LOGIN = 'false';
  assert.equal((await load(t, { auth: { oidc, localLogin: true } })).auth.localLogin, false);
  await assert.rejects(load(t, {}), /nobody could sign in/);
  process.env.UNFOLD_LOCAL_LOGIN = 'off';
  await assert.rejects(load(t, { auth: { oidc } }), /UNFOLD_LOCAL_LOGIN must be true or false/);
});

test('hsts defaults to two years with subdomains for an https baseUrl, is off for http, and preload is only ever opted into', async t => {
  assert.deepEqual((await load(t, { baseUrl: 'https://unfold.example' })).hsts, { maxAge: 63_072_000, includeSubDomains: true, preload: false });
  assert.equal((await load(t, { baseUrl: 'http://unfold.example' })).hsts, undefined);
  assert.equal((await load(t, {})).hsts, undefined);
  assert.equal((await load(t, { baseUrl: 'https://unfold.example', hsts: false })).hsts, undefined);
  assert.deepEqual((await load(t, { baseUrl: 'https://unfold.example', hsts: { maxAge: 300, includeSubDomains: false } })).hsts, { maxAge: 300, includeSubDomains: false, preload: false });
  assert.deepEqual((await load(t, { baseUrl: 'https://unfold.example', hsts: { preload: true } })).hsts, { maxAge: 63_072_000, includeSubDomains: true, preload: true });
  await assert.rejects(load(t, { baseUrl: 'http://unfold.example', hsts: true }), /hsts needs an https baseUrl/);
  await assert.rejects(load(t, { baseUrl: 'https://unfold.example', hsts: { preload: true, maxAge: 300 } }), /hsts.preload needs includeSubDomains/);
  await assert.rejects(load(t, { baseUrl: 'https://unfold.example', hsts: { preload: true, includeSubDomains: false } }), /hsts.preload needs includeSubDomains/);
  await assert.rejects(load(t, { baseUrl: 'https://unfold.example', hsts: { maxAge: -1 } }), /\/hsts\/maxAge: must be at least 0/);
  await assert.rejects(load(t, { baseUrl: 'https://unfold.example', hsts: { subdomains: true } }), /\/hsts\/subdomains: unknown key/);
});
