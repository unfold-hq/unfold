import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseAllDocuments } from 'yaml';
import { minimalLive, setValues } from './chart-support.ts';

type Variable = { name: string; value?: string; valueFrom?: { secretKeyRef?: { name: string; key: string; optional?: boolean } } };
type Manifest = { kind: string; metadata: { name: string; labels: Record<string, string>; annotations?: Record<string, string> }; data?: Record<string, string>; spec: Record<string, any> };

const chart = fileURLToPath(new URL('../ops/helm/unfold', import.meta.url));
const skip = spawnSync('helm', ['version'], { stdio: 'ignore' }).status !== 0 && 'helm is unavailable';
const live = [...minimalLive, ...setValues(['storeKey.existingSecret=unfold-store-key', 'credentialRefs.CLICKUP_TOKEN.name=clickup', 'credentialRefs.CLICKUP_TOKEN.key=token'])];
const render = (args: string[]) => {
  const rendered = spawnSync('helm', ['template', 'unfold', chart, '--namespace', 'unfold', '--set', 'ploeg.enabled=false', ...args], { encoding: 'utf8' });
  assert.equal(rendered.status, 0, rendered.stderr);
  return parseAllDocuments(rendered.stdout).map(document => document.toJS() as Manifest | null).filter((manifest): manifest is Manifest => Boolean(manifest?.kind));
};
const upgrade = (args: string[]) => render(['--is-upgrade', ...args]);
const beforeUpgrade = (manifests: Manifest[]) => manifests.filter(manifest => manifest.metadata.annotations?.['helm.sh/hook'] === 'pre-upgrade');
const named = (manifests: Manifest[], kind: string, name: string) => {
  const found = manifests.find(manifest => manifest.kind === kind && manifest.metadata.name === name);
  assert.ok(found, `renders ${kind} ${name}`);
  return found;
};
const container = (manifest: Manifest) => (manifest.spec.template?.spec ?? manifest.spec).containers[0];

test('an upgrade starts the new version with the new settings before it changes anything', { skip }, () => {
  const manifests = upgrade(live);
  const pod = named(manifests, 'Pod', 'unfold-start-check');
  const files = named(manifests, 'ConfigMap', 'unfold-start-check');
  const workbench = container(named(manifests, 'Deployment', 'unfold'));
  assert.deepEqual(beforeUpgrade(manifests).map(({ kind }) => kind).sort(), ['ConfigMap', 'Pod']);
  assert.ok(Number(files.metadata.annotations?.['helm.sh/hook-weight']) < Number(pod.metadata.annotations?.['helm.sh/hook-weight']), 'the settings exist before the pod starts');
  assert.equal(files.data?.['config.json'], named(manifests, 'ConfigMap', 'unfold-config').data?.['config.json']);
  assert.equal(container(pod).image, workbench.image);
  assert.deepEqual(container(pod).envFrom, workbench.envFrom);
  const settings = (variables: Variable[]) => variables.filter(({ name }) => !['UNFOLD_DATA_DIR', 'UNFOLD_START_CHECK_LIMITS'].includes(name));
  assert.deepEqual(settings(container(pod).env), settings(workbench.env), 'a Secret an administrator made is as required as in the workbench');
  assert.ok(pod.spec.activeDeadlineSeconds < 300, 'the pod gives up before helm does, so the upgrade fails on the pod');
});

test('the start check never touches the running version', { skip }, () => {
  const manifests = upgrade(live);
  const pod = named(manifests, 'Pod', 'unfold-start-check');
  const selector = named(manifests, 'Service', 'unfold').spec.selector as Record<string, string>;
  assert.ok(Object.entries(selector).some(([key, value]) => pod.metadata.labels[key] !== value), 'the Service sends it no traffic');
  assert.ok(pod.spec.volumes.every((volume: Record<string, unknown>) => !volume.persistentVolumeClaim), 'it does not mount the data volume');
  assert.match(container(pod).env.find(({ name }: Variable) => name === 'UNFOLD_DATA_DIR').value, /^\/tmp\//);
  assert.equal(pod.spec.automountServiceAccountToken, false);
  assert.deepEqual(container(pod).securityContext, { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ['ALL'] } });
});

test('a Secret this upgrade creates itself is awaited, not required', { skip }, () => {
  const manifests = upgrade([...minimalLive, ...setValues(['externalSecrets.enabled=true', 'externalSecrets.secretStoreRef.name=vault', 'externalSecrets.storeKey.key=unfold/store', 'externalSecrets.credentials.PLOEG_OPERATOR_TOKEN.key=unfold/ploeg', 'credentialRefs.CLICKUP_TOKEN.name=clickup', 'credentialRefs.CLICKUP_TOKEN.key=token'])]);
  const variables = container(named(manifests, 'Pod', 'unfold-start-check')).env as Variable[];
  const optional = variables.filter(({ valueFrom }) => valueFrom?.secretKeyRef?.optional).map(({ name }) => name);
  assert.deepEqual(optional.sort(), ['PLOEG_OPERATOR_TOKEN', 'UNFOLD_STORE_KEY']);
  assert.deepEqual(JSON.parse(variables.find(({ name }) => name === 'UNFOLD_START_CHECK_LIMITS')!.value!), { awaited: ['UNFOLD_STORE_KEY', 'PLOEG_OPERATOR_TOKEN'], unmounted: ['/data'] });
  assert.ok((container(named(manifests, 'Deployment', 'unfold')).env as Variable[]).every(({ valueFrom }) => !valueFrom?.secretKeyRef?.optional), 'the workbench still waits for every Secret');
});

test('the check carries the feature flags, and prefers the node that will run the new version', { skip }, () => {
  const manifests = upgrade([...live, '--set-json', 'featureFlags={"flags":{}}', '--set-json', 'affinity={"nodeAffinity":{"requiredDuringSchedulingIgnoredDuringExecution":{"nodeSelectorTerms":[{"matchExpressions":[{"key":"pool","operator":"Exists"}]}]}}}']);
  const pod = named(manifests, 'Pod', 'unfold-start-check');
  assert.equal(named(manifests, 'ConfigMap', 'unfold-start-check').data?.['flags.json'], named(manifests, 'ConfigMap', 'unfold-flags').data?.['flags.json']);
  assert.ok(pod.spec.affinity.nodeAffinity);
  assert.deepEqual(pod.spec.affinity.podAffinity.preferredDuringSchedulingIgnoredDuringExecution[0].podAffinityTerm.labelSelector.matchLabels, named(manifests, 'Deployment', 'unfold').spec.selector.matchLabels);
});

test('a first install, a check of the cluster and startCheck.enabled false have no start check', { skip }, () => {
  for (const manifests of [render(live), upgrade([...live, '--set', 'startCheck.enabled=false']), upgrade([...live, '--set', 'install=false'])]) assert.deepEqual(beforeUpgrade(manifests), []);
});
