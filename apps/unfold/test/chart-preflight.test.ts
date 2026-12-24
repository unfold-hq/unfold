import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseAllDocuments } from 'yaml';
import { checkCluster, type PreflightValues } from '../src/preflight.ts';

type Manifest = { kind: string; metadata: { name: string; annotations?: Record<string, string> }; rules?: { resources: string[]; verbs: string[]; resourceNames?: string[] }[]; spec: Record<string, any> };

const chart = fileURLToPath(new URL('../ops/helm/unfold', import.meta.url));
const live = ['-f', `${chart}/values.live.example.yaml`];
const helm = (args: string[]) => spawnSync('helm', ['template', 'check', chart, '--namespace', 'unfold', ...args], { encoding: 'utf8' });
const skip = spawnSync('helm', ['version'], { stdio: 'ignore' }).status !== 0 && 'helm is unavailable';
const preflight = (args: string[]) => {
  const rendered = helm([...args, '--set', 'install=false']);
  assert.equal(rendered.status, 0, rendered.stderr);
  const manifests = parseAllDocuments(rendered.stdout).map(document => document.toJS() as Manifest | null).filter((manifest): manifest is Manifest => Boolean(manifest?.kind));
  const pod = manifests.find(({ kind }) => kind === 'Pod');
  assert.ok(pod);
  return { manifests, pod, passed: JSON.parse(pod.spec.containers[0].env[0].value) as PreflightValues };
};

test('install=false renders the check alone, without Unfold or Ploeg', { skip }, () => {
  const { manifests, pod } = preflight(live);
  assert.deepEqual(manifests.map(({ kind, metadata }) => `${kind}/${metadata.name}`).sort(), ['ClusterRole/unfold-check-check', 'ClusterRoleBinding/unfold-check-check', 'Pod/check-check', 'ServiceAccount/check-check']);
  assert.equal(pod.metadata.annotations?.['helm.sh/hook'], 'test');
  assert.deepEqual(pod.spec.containers[0].command, ['node', 'scripts/preflight.ts']);
});

test('the check may list classes and nodes and read the named namespaces, nothing else', { skip }, () => {
  const { manifests } = preflight([...live, '--set', 'delivery.enabled=true']);
  const rules = manifests.find(({ kind }) => kind === 'ClusterRole')!.rules!;
  assert.deepEqual(rules.map(({ resources, verbs, resourceNames }) => [...resources, ...verbs, ...(resourceNames ?? [])]), [
    ['ingressclasses', 'list'], ['storageclasses', 'list'], ['runtimeclasses', 'list'], ['nodes', 'list'], ['namespaces', 'get', 'unfold-workspaces', 'unfold-verifier'],
  ]);
});

test('the check works before the values are complete, which the installation refuses', { skip }, () => {
  const incomplete = ['--set', 'mode=live'];
  assert.notEqual(helm(incomplete).status, 0);
  const { passed } = preflight(incomplete);
  assert.equal(passed.mode, 'live');
  assert.equal(passed.ploeg.enabled, true);
});

test('the pod gets the values a person set at the paths the check reads, and no other', { skip }, () => {
  const { passed } = preflight([...live, '--set-json', 'extraEnv=[{"name":"OTHER","value":"not-for-the-check"}]', '--set-json', 'ploeg.executor={"enabled":true,"type":"cronjob","runtimeClassName":"kata","litellm":{"adminUrl":"http://not-for-the-check"},"teams":[{"name":"delivery","runtimeClassName":"gvisor","model":"not-for-the-check","roles":[{"name":"reviewer","sandbox":{"runtimeClassName":"kata"},"cap":"not-for-the-check"}]}]}', '--set-json', 'ploeg.security.workerAdmission.runtimeClassNames=["kata","gvisor"]', '--set', 'ploeg.monitoring.serviceMonitor.enabled=true']);
  assert.deepEqual(passed.ploeg, {
    enabled: true,
    executor: { enabled: true, type: 'cronjob', runtimeClassName: 'kata', teams: [{ name: 'delivery', runtimeClassName: 'gvisor', roles: [{ name: 'reviewer', sandbox: { runtimeClassName: 'kata' } }] }] },
    admittedRuntimeClasses: ['kata', 'gvisor'],
    monitoring: { serviceMonitor: true, prometheusRule: false },
  });
  assert.doesNotMatch(JSON.stringify(passed), /not-for-the-check/);
  assert.equal(checkCluster(passed, { version: 'v1.33.5', apis: null, ingressClasses: null, storageClasses: null, runtimeClasses: null, nodes: null, namespaces: {} }).filter(({ subject }) => /runtimeClassName/i.test(subject)).length, 6, 'one line for each RuntimeClass the values name');
});

test('install has one meaning, so a value other than false is refused', { skip }, () => {
  const refused = helm([...live, '--set', 'install=true']);
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /'\/install': value must be false/);
});
