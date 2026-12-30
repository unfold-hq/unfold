import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkCluster, preflightReport, readCluster, type ClusterFacts, type Finding, type PreflightValues } from '../src/preflight.ts';

const values = (overrides: Partial<PreflightValues> = {}): PreflightValues => ({
  mode: 'live',
  releaseNamespace: 'unfold',
  clusterRights: true,
  ingress: { enabled: true, className: 'traefik', host: 'unfold.example.com' },
  storage: { className: '' },
  workspaceNamespace: 'unfold-workspaces',
  createWorkspaceNamespace: true,
  workspaceStorageClass: 'encrypted',
  workspaceProvisioner: 'pod',
  workspacePodRuntimeClassName: 'kata',
  workspaceRuntimeClassName: 'kata',
  workspaceAllowUnsandboxed: false,
  delivery: { enabled: false, runtimeClassName: 'kata', namespace: 'unfold-verifier', createNamespace: true },
  externalSecrets: { enabled: false },
  secrets: [],
  reach: { models: [], issuers: [], forges: [], repositories: [], gitRewrites: [] },
  missingLiveSettings: [],
  passwordSignIn: false,
  ploeg: { enabled: true, namesConsumers: true, executorTypes: [], runtimeClasses: [], nodeArchitectures: [{ value: 'ploeg.nodeSelector', architecture: '' }, { value: 'ploeg.executor.nodeSelector', architecture: '' }], admissionPolicy: 'ploeg-unfold-agent-security', monitoring: {} },
  ...overrides,
});
const facts = (overrides: Partial<ClusterFacts> = {}): ClusterFacts => ({
  version: 'v1.33.5+k3s1',
  apis: ['apps/v1', 'batch/v1'],
  ingressClasses: [{ name: 'traefik', isDefault: false }],
  storageClasses: [{ name: 'local-path', isDefault: true }, { name: 'encrypted', isDefault: false }],
  runtimeClasses: [{ name: 'crun', handler: 'crun', nodeSelector: {} }, { name: 'kata', handler: 'kata-qemu', nodeSelector: {} }],
  nodes: [{ name: 'one', labels: { sandbox: 'yes', 'kubernetes.io/arch': 'amd64' }, ready: true }, { name: 'two', labels: { 'kubernetes.io/arch': 'amd64' }, ready: true }],
  namespaces: { 'unfold-workspaces': { exists: false } },
  secrets: {},
  ...overrides,
});
const about = (findings: Finding[], subject: string) => {
  const found = findings.filter(finding => finding.subject === subject);
  assert.equal(found.length, 1, `${subject} has ${found.length} findings`);
  return found[0];
};
const says = (finding: Finding, status: Finding['status'], found: RegExp, fix?: RegExp) => {
  assert.equal(finding.status, status, JSON.stringify(finding));
  assert.match(finding.found, found);
  if (fix) assert.match(finding.fix ?? '', fix);
};

test('a cluster that has everything the values name passes every line', () => {
  const findings = checkCluster(values(), facts());
  assert.deepEqual(findings.filter(({ status }) => status !== 'PASS'), []);
  assert.match(preflightReport(findings, values()), /7 passed, 0 to look at, 0 to fix\.\n.*\nThe cluster has what these values name\.$/);
});

test('a value Unfold does not start without is named', () => {
  const findings = checkCluster(values({ missingLiveSettings: ['config.execution.team'] }), facts());
  says(about(findings, 'config.execution.team'), 'FAIL', /does not start without it/, /^Set config\.execution\.team; values\.live\.example\.yaml shows how$/);
});

test('a class the cluster lacks names the ones it has and the value to set', () => {
  const findings = checkCluster(values({ ingress: { enabled: true, className: 'nginx', host: 'unfold.example.com' }, workspaceStorageClass: 'fast' }), facts());
  says(about(findings, 'ingress.className'), 'FAIL', /no IngressClass nginx\. It has: traefik\./, /^Add nginx to the cluster, or set ingress\.className: traefik$/);
  says(about(findings, 'workspaceStorageClass'), 'FAIL', /It has: local-path \(default\), encrypted\./, /set workspaceStorageClass to one of: local-path, encrypted$/);
});

test('an empty class passes only where the cluster has a default', () => {
  const empty = values({ ingress: { enabled: true, className: '', host: 'unfold.example.com' } });
  says(about(checkCluster(empty, facts()), 'storage.className'), 'PASS', /default is used: local-path/);
  says(about(checkCluster(empty, facts()), 'ingress.className'), 'FAIL', /no IngressClass is the default/, /^Set ingress\.className: traefik$/);
  says(about(checkCluster(empty, facts({ storageClasses: [] })), 'storage.className'), 'FAIL', /has no StorageClass/, /Install a storage provisioner/);
});

test('ingress off is a warning, and ingress on needs a host', () => {
  says(about(checkCluster(values({ ingress: { enabled: false, className: '', host: '' } }), facts()), 'ingress.enabled'), 'WARN', /ingress classes: traefik\./, /route your own gateway/);
  says(about(checkCluster(values({ ingress: { enabled: true, className: 'traefik', host: '' } }), facts()), 'ingress.host'), 'FAIL', /Empty/);
});

test('agent code needs a RuntimeClass that is a sandbox and has a ready node', () => {
  const runtime = (wanted: string, overrides: Partial<ClusterFacts> = {}, extra: Partial<PreflightValues> = {}) => about(checkCluster(values({ workspacePodRuntimeClassName: wanted, ...extra }), facts(overrides)), 'workspacePodRuntimeClassName');
  says(runtime('kata'), 'PASS', /handler kata-qemu on 2 of 2 nodes/);
  says(runtime('gvisor'), 'FAIL', /no RuntimeClass gvisor\. It has: crun, kata\./, /or set workspacePodRuntimeClassName: kata$/);
  says(runtime(''), 'FAIL', /node's own kernel\. This cluster has: kata\./, /^Set workspacePodRuntimeClassName: kata$/);
  says(runtime('', { runtimeClasses: [{ name: 'crun', handler: 'crun', nodeSelector: {} }] }), 'FAIL', /no Kata or gVisor RuntimeClass/, /Install Kata Containers or gVisor/);
  says(runtime('crun'), 'WARN', /does not know as Kata Containers or gVisor/);
  says(runtime('', {}, { workspaceAllowUnsandboxed: true }), 'WARN', /workspaceAllowUnsandboxed is true/);
  const labelled = [{ name: 'kata', handler: 'kata-qemu', nodeSelector: { sandbox: 'yes' } }];
  says(runtime('kata', { runtimeClasses: labelled }), 'PASS', /on 1 of 2 nodes/);
  says(runtime('kata', { runtimeClasses: labelled, nodes: [{ name: 'one', labels: { sandbox: 'yes' }, ready: false }] }), 'FAIL', /labelled sandbox=yes, and no node matches/);
});

test('Ploeg needs an amd64 node, and a mixed cluster needs Ploeg kept on it', () => {
  const node = (name: string, architecture: string, ready = true) => ({ name, labels: { 'kubernetes.io/arch': architecture }, ready });
  const placed = (server: string, workers: string) => ({ ploeg: { ...values().ploeg, nodeArchitectures: [{ value: 'ploeg.nodeSelector', architecture: server }, { value: 'ploeg.executor.nodeSelector', architecture: workers }] } });
  const architecture = (nodes: ClusterFacts['nodes'], overrides: Partial<PreflightValues> = {}) => about(checkCluster(values(overrides), facts({ nodes })), 'Node architecture');
  const mixed = [node('one', 'amd64'), node('two', 'arm64'), node('three', 'arm64')];
  says(architecture([node('one', 'amd64')]), 'PASS', /^Every ready node is amd64\.$/);
  says(architecture([node('one', 'arm64'), node('two', 'amd64', false)]), 'FAIL', /^The ready nodes are arm64, and Ploeg's released images, the agent's included, run on amd64 only\.$/, /^Add an amd64 node to the cluster\.$/);
  says(architecture([]), 'FAIL', /^No node is ready/);
  says(architecture(mixed), 'WARN', /^2 of 3 ready nodes are arm64, .*does not start\.$/, /^Set kubernetes\.io\/arch: amd64 in ploeg\.nodeSelector and ploeg\.executor\.nodeSelector, unless a taint/);
  says(architecture(mixed, placed('amd64', '')), 'WARN', /arm64/, /^Set kubernetes\.io\/arch: amd64 in ploeg\.executor\.nodeSelector, unless/);
  says(architecture(mixed, placed('amd64', 'amd64')), 'PASS', /ploeg\.nodeSelector and ploeg\.executor\.nodeSelector keep Ploeg on amd64\.$/);
  assert.deepEqual(checkCluster(values({ ploeg: { ...values().ploeg, enabled: false } }), facts({ nodes: mixed })).filter(({ subject }) => subject === 'Node architecture'), [], 'Unfold itself runs on arm64');
});

test('the sandbox provisioner reads its own RuntimeClass value and needs agent-sandbox', () => {
  const findings = checkCluster(values({ workspaceProvisioner: 'sandbox', workspaceRuntimeClassName: 'gvisor' }), facts());
  says(about(findings, 'workspaceRuntimeClassName'), 'FAIL', /no RuntimeClass gvisor/);
  says(about(findings, 'workspaceProvisioner'), 'FAIL', /agents\.x-k8s\.io\/v1beta1/, /workspaceProvisioner: pod/);
});

test('every RuntimeClass Ploeg and the verifier name is checked at its own path', () => {
  const findings = checkCluster(values({
    delivery: { enabled: true, runtimeClassName: 'gone', namespace: 'unfold-verifier', createNamespace: true },
    ploeg: { enabled: true, namesConsumers: true, monitoring: {}, executorTypes: [], nodeArchitectures: [], admissionPolicy: '', runtimeClasses: [{ value: 'ploeg.executor.runtimeClassName', name: 'kata' }, { value: 'ploeg.executor.teams[0].plan[1].roles[0].runtimeClassName', name: 'gone' }] },
  }), facts({ namespaces: { 'unfold-workspaces': { exists: false }, 'unfold-verifier': { exists: false } } }));
  assert.deepEqual(findings.filter(({ status }) => status === 'FAIL').map(({ subject }) => subject), [
    'delivery.verifier.runtimeClassName',
    'ploeg.executor.teams[0].plan[1].roles[0].runtimeClassName',
  ]);
  assert.equal(about(findings, 'ploeg.executor.runtimeClassName').status, 'PASS');
});

test('a component is asked for only when a value turns it on', () => {
  const executor = (...executorTypes: string[]) => values({ ploeg: { enabled: true, namesConsumers: true, executorTypes, runtimeClasses: [], nodeArchitectures: [], admissionPolicy: '', monitoring: { serviceMonitor: true } }, externalSecrets: { enabled: true } });
  const findings = checkCluster(executor('keda'), facts({ apis: ['external-secrets.io/v1beta1'] }));
  says(about(findings, 'ploeg.executor.type'), 'FAIL', /keda\.sh\/v1alpha1/, /ploeg\.executor\.type: cronjob/);
  says(about(findings, 'externalSecrets.enabled'), 'FAIL', /external-secrets\.io\/v1, .*too old/, /0\.17 or later/);
  says(about(findings, 'ploeg.monitoring.serviceMonitor.enabled'), 'FAIL', /Prometheus Operator/);
  assert.deepEqual(checkCluster(executor('cronjob'), facts()).filter(({ subject }) => subject === 'ploeg.executor.type'), []);
  assert.deepEqual(checkCluster({ ...executor('keda'), ploeg: { ...executor('keda').ploeg, enabled: false } }, facts()).filter(({ subject }) => subject.startsWith('ploeg.')), [], 'a Ploeg these values do not install needs nothing here');
});

test('the workspace namespace must not exist already unless Helm owns it or the chart leaves it alone', () => {
  const check = (create: boolean, fact: ClusterFacts['namespaces'][string]) => about(checkCluster(values({ createWorkspaceNamespace: create }), facts({ namespaces: { 'unfold-workspaces': fact } })), 'createWorkspaceNamespace');
  says(check(true, { exists: true }), 'FAIL', /Helm refuses the installation/, /createWorkspaceNamespace: false/);
  says(check(true, { exists: true, helmRelease: 'unfold', helmNamespace: 'unfold' }), 'PASS', /release unfold already owns/);
  says(check(true, { exists: true, helmRelease: 'unfold', helmNamespace: 'team-a' }), 'FAIL', /belongs to the Helm release unfold in team-a, so Helm refuses the installation in unfold/, /^Set workspaceNamespace to a namespace of its own .*When the installation in team-a is gone for good, createWorkspaceNamespace: false/);
  says(check(false, { exists: true }), 'PASS', /exists/);
  says(check(false, { exists: false }), 'FAIL', /does not exist/, /createWorkspaceNamespace: true/);
});

test('an old Kubernetes and an unreachable API server fail; a refused read only warns', () => {
  says(about(checkCluster(values(), facts({ version: 'v1.29.9' })), 'Kubernetes version'), 'FAIL', /1\.30 or later/, /Upgrade/);
  says(about(checkCluster(values(), facts({ version: null })), 'Kubernetes version'), 'FAIL', /did not answer/, /reach the Kubernetes API server/);
  const refused = checkCluster(values(), facts({ ingressClasses: null, storageClasses: null, runtimeClasses: null, nodes: null, namespaces: { 'unfold-workspaces': null } }));
  assert.deepEqual(refused.map(({ status }) => status), ['PASS', 'WARN', 'WARN', 'WARN', 'WARN', 'WARN', 'WARN']);
  assert.match(preflightReport(refused, values()), /Nothing here stops the installation\. Read the WARN lines before you install\.$/);
});

test('without rights on the whole cluster the check says what to have made and what to look up', () => {
  const own = values({ clusterRights: false, createWorkspaceNamespace: false });
  const refused = facts({ ingressClasses: null, storageClasses: null, runtimeClasses: null, nodes: null, namespaces: { 'unfold-workspaces': null } });
  const findings = checkCluster(own, refused);
  assert.deepEqual(findings.filter(({ status }) => status === 'WARN').map(({ fix }) => /"(kubectl .*)"/.exec(fix ?? '')?.[1]), ['kubectl get nodes -L kubernetes.io/arch', 'kubectl get ingressclass', 'kubectl get storageclass', 'kubectl get storageclass', 'kubectl get runtimeclass', undefined, 'kubectl get namespace unfold-workspaces']);
  says(about(findings, 'ploeg.security.workerAdmission'), 'WARN', /ValidatingAdmissionPolicy ploeg-unfold-agent-security .*whole cluster/, /by name: https:.*install-on-a-cluster-other-people-run\.md$/);
  assert.match(preflightReport(findings, own), /can still stop the installation\. Go through them with whoever runs the cluster\.$/);
  says(about(checkCluster({ ...own, createWorkspaceNamespace: true }, refused), 'createWorkspaceNamespace'), 'FAIL', /rights on the whole cluster/, /createWorkspaceNamespace: false$/);
  assert.deepEqual(checkCluster({ ...own, ploeg: { ...own.ploeg, admissionPolicy: '' } }, refused).filter(({ subject }) => subject === 'ploeg.security.workerAdmission'), []);
  assert.deepEqual(checkCluster(values(), facts()).filter(({ subject }) => subject === 'ploeg.security.workerAdmission'), [], 'an installer with rights on the cluster needs no grant');
});

test('the demo asks only for Kubernetes, storage and its namespace', () => {
  const findings = checkCluster(values({ mode: 'demo', ingress: { enabled: false, className: '', host: '' }, workspacePodRuntimeClassName: '' }), facts());
  assert.deepEqual(findings.map(({ subject }) => subject), ['Kubernetes version', 'storage.className', 'createWorkspaceNamespace']);
});

test('the reader keeps what the API server answers and turns a refused read into null', async () => {
  const answers: Record<string, unknown> = {
    '/version': { gitVersion: 'v1.33.5' },
    '/apis': { groups: [{ name: 'keda.sh', versions: [{ groupVersion: 'keda.sh/v1alpha1' }] }] },
    '/apis/networking.k8s.io/v1/ingressclasses': { items: [{ metadata: { name: 'traefik', annotations: { 'ingressclass.kubernetes.io/is-default-class': 'true' } } }] },
    '/apis/storage.k8s.io/v1/storageclasses': { items: [{ metadata: { name: 'local-path' } }] },
    '/api/v1/nodes': { items: [{ metadata: { name: 'one', labels: { sandbox: 'yes' } }, status: { conditions: [{ type: 'Ready', status: 'True' }] } }] },
    '/api/v1/namespaces/unfold-workspaces': { metadata: { annotations: { 'meta.helm.sh/release-name': 'unfold', 'meta.helm.sh/release-namespace': 'unfold' } } },
    '/api/v1/namespaces/unfold-verifier': undefined,
    '/api/v1/namespaces/unfold/secrets/ploeg-app': { data: { uri: Buffer.from('postgresql://ploeg:not-in-a-fact@db/app').toString('base64') } },
    '/api/v1/namespaces/unfold/secrets/gone': undefined,
  };
  const client = { request: async (path: string) => { if (!(path in answers)) throw new Error('forbidden'); return answers[path]; } };
  const read = await readCluster(client, values({ delivery: { enabled: true, runtimeClassName: 'kata', namespace: 'unfold-verifier', createNamespace: true }, secrets: ['ploeg-app', 'ploeg-app', 'gone', 'refused'].map(name => ({ value: 'any', namespace: 'unfold', name })) }));
  assert.doesNotMatch(JSON.stringify(read), /not-in-a-fact/);
  const { secrets, ...cluster } = read;
  assert.deepEqual([secrets['unfold/ploeg-app']?.keys.uri.bytes, secrets['unfold/gone']?.exists, secrets['unfold/refused']], [39, false, null]);
  assert.deepEqual(cluster, {
    version: 'v1.33.5',
    apis: ['keda.sh/v1alpha1'],
    ingressClasses: [{ name: 'traefik', isDefault: true }],
    storageClasses: [{ name: 'local-path', isDefault: false }],
    runtimeClasses: null,
    nodes: [{ name: 'one', labels: { sandbox: 'yes' }, ready: true }],
    namespaces: { 'unfold-workspaces': { exists: true, helmRelease: 'unfold', helmNamespace: 'unfold' }, 'unfold-verifier': { exists: false, helmRelease: undefined, helmNamespace: undefined } },
  });
});
