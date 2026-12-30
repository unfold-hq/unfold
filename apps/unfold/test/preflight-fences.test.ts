import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkFences, type FenceValues } from '../src/preflight-fences.ts';
import type { ReachValues } from '../src/preflight-reach.ts';
import type { Finding } from '../src/preflight.ts';

type PloegFences = NonNullable<FenceValues['ploeg']>;
const addresses: Record<string, string[]> = {
  'postgres.data': ['10.96.0.4'], 'postgres.data.svc': ['10.96.0.4'], 'postgres': ['10.96.0.5'], 'db.internal.example': ['192.168.7.4'],
  'litellm.ai.svc': ['10.96.0.6'], 'postgres.ai.svc': ['10.96.0.7'], 'github.com': ['140.82.112.3', '2606:50c0::1'], 'gitlab.example.com': ['203.0.113.9'], 'gitlab.office.example': ['10.20.0.8'], 'idp.example.com': ['203.0.113.20'],
};
const resolve = async (host: string) => addresses[host] ?? [];
const ploeg = (overrides: Partial<PloegFences> = {}): PloegFences => ({ policy: {}, workerNamespace: 'unfold', workerEgress: [], forgeUrls: [], callsKubernetes: false, ...overrides });
const check = ({ uri, reach, ...fences }: Partial<FenceValues> & { uri?: string; reach?: Partial<ReachValues> }) => checkFences(
  { namespace: 'unfold', workspaceNamespace: 'unfold-workspaces', workspaceEgress: [], connectedForgeUrls: [], ...fences },
  { models: [], issuers: [], forges: [], repositories: [], gitRewrites: [], database: { namespace: 'unfold', name: 'ploeg-app', key: 'uri' }, ...reach },
  async () => uri, resolve);
const fixes = (findings: Finding[]) => findings.filter(({ status }) => status === 'FAIL').map(({ fix }) => fix);
const inNamespace = (name: string) => ({ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': name } } });
const internet = (port: number) => ({ to: [{ ipBlock: { cidr: '0.0.0.0/0', except: ['10.0.0.0/8'] } }], ports: [{ protocol: 'TCP', port }] });
const uri = (host: string) => `postgresql://ploeg:secret@${host}/ploeg`;

test('a database in another namespace needs a peer, also when its name leaves out .svc', async () => {
  const found = await check({ uri: uri('postgres.data:5432'), ploeg: ploeg() });
  assert.deepEqual(found, [{ status: 'FAIL', subject: 'NetworkPolicy rules', found: 'Ploeg may not call postgres.data (in namespace data) on port 5432: no rule of these values covers it.', fix: 'Set ploeg.networkPolicy.database.peers: [{namespaceSelector: {matchLabels: {kubernetes.io/metadata.name: data}}}].' }]);
  const pass = await check({ uri: uri('postgres.data:5432'), ploeg: ploeg({ policy: { database: { peers: [inNamespace('data')] } } }) });
  assert.deepEqual(pass, [{ status: 'PASS', subject: 'NetworkPolicy rules', found: 'They let Ploeg call postgres.data.' }]);
  assert.deepEqual(fixes(await check({ uri: uri('postgres'), ploeg: ploeg() })), [], 'the release namespace is open by default');
});

test('a rule for one Service opens no other Service in the same namespace', async () => {
  const gateway = { url: 'http://litellm.ai.svc:4000', key: { namespace: 'unfold', name: 'master', key: 'key' } };
  const [closed] = await check({ uri: uri('postgres.ai.svc'), reach: { gateway }, ploeg: ploeg() });
  assert.match(closed.found, /^Ploeg may not call postgres\.ai\.svc \(in namespace ai\) on port 5432/);
});

test('a database outside the cluster needs its address, and another port as well', async () => {
  assert.deepEqual(fixes(await check({ uri: uri('db.internal.example:6432'), ploeg: ploeg() })), ['Set ploeg.networkPolicy.database.peers: [{ipBlock: {cidr: 192.168.7.4/32}}], and ploeg.networkPolicy.database.port: 6432.']);
  const peers = [{ ipBlock: { cidr: '192.168.7.0/24' } }];
  assert.equal(fixes(await check({ uri: uri('db.internal.example:6432'), ploeg: ploeg({ policy: { database: { peers } } }) })).length, 1, 'the port stays closed');
  assert.deepEqual(fixes(await check({ uri: uri('db.internal.example:6432'), ploeg: ploeg({ policy: { database: { peers, port: 6432 } } }) })), []);
});

test('a forge connected on screen needs its URL in the values, and a private address needs a peer', async () => {
  const workspaceEgress = [{ to: [{ ipBlock: { cidr: '0.0.0.0/0' } }] }];
  const [unlisted] = await check({ connectedForgeUrls: ['https://gitlab.example.com'], workspaceEgress, ploeg: ploeg() });
  assert.equal(unlisted.found, 'Ploeg and Ploeg\'s workers may not call gitlab.example.com (203.0.113.9) on port 443: no rule of these values covers it.');
  assert.equal(unlisted.fix, 'Add https://gitlab.example.com to ploeg.networkPolicy.runtimeForgeUrls.');
  const listed = (url: string, more = {}) => check({ connectedForgeUrls: [url], workspaceEgress, ploeg: ploeg({ policy: { runtimeForgeUrls: [url], ...more }, callsKubernetes: true }) });
  assert.deepEqual(fixes(await listed('https://gitlab.example.com')), []);
  const [office] = await listed('https://gitlab.office.example');
  assert.match(office.found, /^Ploeg's workers may not call gitlab\.office\.example \(10\.20\.0\.8\)/, 'ploegd passes through its rule for the Kubernetes API, which opens port 443 everywhere');
  assert.equal(office.fix, 'Set ploeg.networkPolicy.forge.peers: [{ipBlock: {cidr: 10.20.0.8/32}}].');
  assert.deepEqual(fixes(await listed('https://gitlab.office.example', { forge: { peers: [{ ipBlock: { cidr: '10.20.0.8/32' } }] } })), []);
});

test('one list of peers serves every forge, which the fix says when there are more', async () => {
  const two = await check({ workspaceEgress: [{}], ploeg: ploeg({ forgeUrls: ['https://github.com', 'https://gitlab.office.example'] }) });
  assert.deepEqual(fixes(two), ['Set ploeg.networkPolicy.forge.peers: [{ipBlock: {cidr: 10.20.0.8/32}}]. These peers replace the rule of every forge, so name one for each.']);
});

test('the model gateway and the keys of the identity provider are checked for Ploeg', async () => {
  const gateway = { url: 'http://litellm.ai.svc:4000', key: { namespace: 'unfold', name: 'master', key: 'key' } };
  assert.deepEqual(fixes(await check({ reach: { gateway }, ploeg: ploeg() })), [], 'a Service names its namespace');
  const [keys] = fixes(await check({ ploeg: ploeg({ personKeysUrl: 'https://idp.example.com/o/unfold/' }) }));
  assert.match(keys!, /^Add to ploeg\.networkPolicy\.ploegd\.extraEgress: \{to: \[\{ipBlock: \{cidr: 0\.0\.0\.0\/0, except: \[10\.0\.0\.0\/8, .*\]\}\}\], ports: \[\{protocol: TCP, port: 443\}\]\}\.$/);
  assert.deepEqual(fixes(await check({ ploeg: ploeg({ personKeysUrl: 'https://idp.example.com/o/unfold/', policy: { ploegd: { extraEgress: [internet(443)] } } }) })), []);
});

test('an agent workspace needs the gateway and the address git clones from, after the rewrite', async () => {
  const reach = { inferenceUrl: 'http://litellm.ai.svc:4000/v1', repositories: [{ id: 'shop', url: 'https://gitlab.example.com/shop.git', baseBranch: 'main' }] };
  const closed = await check({ reach });
  assert.deepEqual(closed.map(({ found }) => found), ['Agent workspaces may not call litellm.ai.svc (in namespace ai) on port 4000: no rule of these values covers it.', 'Agent workspaces may not call gitlab.example.com (203.0.113.9) on port 443: no rule of these values covers it.']);
  const podPort = { to: [inNamespace('ai')], ports: [{ protocol: 'TCP', port: 8000 }] };
  assert.deepEqual(fixes(await check({ reach, workspaceEgress: [podPort, internet(443)] })), [], 'a policy names the port of the pod, which can differ from the port of its Service');
  const rewritten = { ...reach, gitRewrites: [{ url: 'http://litellm.ai.svc:3000/', insteadOf: 'https://gitlab.example.com/' }] };
  assert.deepEqual(fixes(await check({ reach: rewritten, workspaceEgress: [podPort] })), []);
});

test('a rule this check cannot judge and a name without an address give no finding', async () => {
  const byLabel = [{ to: [{ namespaceSelector: { matchLabels: { team: 'platform' } } }] }];
  assert.deepEqual(fixes(await check({ uri: uri('postgres.data'), ploeg: ploeg({ policy: { ploegd: { extraEgress: byLabel } } }) })), []);
  assert.deepEqual(await check({ uri: uri('gone.example.com'), ploeg: ploeg() }), [], 'the check of the address itself reports the missing name');
  assert.deepEqual(await check({ uri: 'secret' }), []);
});
