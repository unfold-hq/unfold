import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseAllDocuments } from 'yaml';
import type { PreflightValues } from '../src/preflight.ts';
import { ploegEgress } from '../src/preflight-fences.ts';
import { standInPorts } from '../src/preflight-stand-in.ts';
import { minimalLive, minimalLiveValues, setValues } from './chart-support.ts';

type Manifest = { kind: string; metadata: { name: string; namespace?: string; labels?: Record<string, string>; annotations?: Record<string, string> }; rules?: { apiGroups: string[]; resources: string[]; verbs: string[]; resourceNames?: string[] }[]; spec: Record<string, any> };

const chart = fileURLToPath(new URL('../ops/helm/unfold', import.meta.url));
const live = ['-f', `${chart}/values.live.example.yaml`];
const complete = ['-f', `${chart}/values.live.example.yaml`, '-f', fileURLToPath(new URL('fixtures/preflight-complete-values.yaml', import.meta.url))];
const helm = (args: string[]) => spawnSync('helm', ['template', 'check', chart, '--namespace', 'unfold', ...args], { encoding: 'utf8' });
const skip = spawnSync('helm', ['version'], { stdio: 'ignore' }).status !== 0 && 'helm is unavailable';
const preflight = (args: string[]) => {
  const rendered = helm([...args, '--set', 'install=false']);
  assert.equal(rendered.status, 0, rendered.stderr);
  const manifests = documents(rendered.stdout);
  const pod = manifests.find(({ kind, metadata }) => kind === 'Pod' && metadata.annotations?.['helm.sh/hook'] === 'test');
  assert.ok(pod);
  return { manifests, pod, passed: JSON.parse(pod.spec.containers[0].env[0].value) as PreflightValues };
};

test('install=false renders the check alone, without Unfold or Ploeg', { skip }, () => {
  const { manifests, pod } = preflight(live);
  assert.deepEqual(manifests.map(({ kind, metadata }) => `${kind}/${metadata.name}`).sort(), ['ClusterRole/unfold-check-check', 'ClusterRoleBinding/unfold-check-check', 'NetworkPolicy/check-check-workspace', 'Pod/check-check', 'Pod/check-check-workspace-1', 'Role/check-check-workspace-1', 'Role/unfold-check-check', 'RoleBinding/check-check-workspace-1', 'RoleBinding/unfold-check-check', 'ServiceAccount/check-check']);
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

test('without rights on the whole cluster the check renders nothing outside its namespaces', { skip }, () => {
  const { manifests, passed } = preflight([...complete, '--set', 'preflight.clusterRights=false', '--set', 'createWorkspaceNamespace=false']);
  assert.deepEqual(manifests.filter(({ kind }) => kind.startsWith('Cluster')), []);
  assert.deepEqual(manifests.filter(({ kind, rules }) => kind === 'Role' && rules?.some(({ resources }) => resources.includes('secrets'))).map(({ metadata }) => metadata.namespace), [...new Set(passed.secrets.map(({ namespace }) => namespace))].sort());
  assert.equal(passed.clusterRights, false);
  const installed = helm([...complete, '--set', 'ploeg.security.workerAdmission.enabled=true']);
  assert.equal(documents(installed.stdout).find(({ kind }) => kind === 'ValidatingAdmissionPolicy')?.metadata.name, passed.ploeg.admissionPolicy);
  assert.equal(preflight([...complete, '--set', 'ploeg.security.workerAdmission.enabled=false']).passed.ploeg.admissionPolicy, '');
  assert.deepEqual(['P1', 'unsupported'].map(profile => preflight(['--set', 'mode=live', '--set', `ploeg.supportProfile=${profile}`]).passed.ploeg.admissionPolicy), ['ploeg-unfold-agent-security', '']);
});

test('the workbench gets rights on sandboxes only when agents run in them', { skip }, () => {
  const groups = (...args: string[]) => documents(helm([...complete, ...args]).stdout).flatMap(({ kind, rules }) => kind === 'Role' ? (rules ?? []).flatMap(({ apiGroups }) => apiGroups) : []);
  assert.equal(groups().some(group => group.endsWith('agents.x-k8s.io')), false);
  assert.equal(groups('--set', 'workspaceProvisioner=sandbox').filter(group => group.endsWith('agents.x-k8s.io')).length, 2);
});

test('the check works before the values are complete, which the installation refuses', { skip }, () => {
  const incomplete = ['--set', 'mode=live'];
  assert.notEqual(helm(incomplete).status, 0);
  const { passed } = preflight(incomplete);
  assert.equal(passed.mode, 'live');
  assert.equal(passed.ploeg.enabled, true);
});

test('live values without a Ploeg address, token or Team are refused before anything changes, and the check names them', { skip }, () => {
  assert.equal(helm(minimalLive).status, 0);
  for (const setting of ['config.ploeg.url', 'config.ploeg.tokenEnv', 'config.execution.team']) {
    const without = setValues(minimalLiveValues.filter(value => !value.startsWith(`${setting}=`)));
    assert.match(helm(without).stderr, new RegExp(`set ${setting.replaceAll('.', '\\.')} \\(`));
    assert.deepEqual(preflight(without).passed.missingLiveSettings, [setting]);
  }
  assert.deepEqual(preflight(live).passed.missingLiveSettings, []);
  assert.deepEqual(preflight(['--set', 'mode=demo']).passed.missingLiveSettings, []);
});

test('the pod gets the values a person set at the paths the check reads, and no other', { skip }, () => {
  const { passed } = preflight([...complete, '--set-json', 'extraEnv=[{"name":"OTHER","value":"not-for-the-check"}]', '--set', 'ploeg.executor.type=sandbox', '--set', 'ploeg.executor.runtimeClassName=kata', '--set-json', 'ploeg.executor.teams=[{"name":"delivery","model":"coding","executorType":"keda","runtimeClassName":"gvisor","plan":[{"roles":[{"name":"builder","writes":true}]},{"roles":[{"name":"reviewer","sandbox":{"runtimeClassName":"kata"},"cap":"1"}]}]},{"name":"research"}]', '--set-json', 'ploeg.security.workerAdmission={"enabled":true,"runtimeClassNames":["kata","gvisor"]}', '--set', 'ploeg.monitoring.serviceMonitor.enabled=true', '--set-json', 'ploeg.executor.nodeSelector={"kubernetes.io/arch":"amd64"}']);
  assert.deepEqual(passed.ploeg, {
    enabled: true,
    namesConsumers: true,
    executorTypes: ['keda', 'sandbox'],
    runtimeClasses: [
      { value: 'ploeg.executor.runtimeClassName', name: 'kata' },
      { value: 'ploeg.executor.teams[0].plan[1].roles[0].sandbox.runtimeClassName', name: 'kata' },
      { value: 'ploeg.executor.teams[0].runtimeClassName', name: 'gvisor' },
      { value: 'ploeg.security.workerAdmission.runtimeClassNames[0]', name: 'kata' },
      { value: 'ploeg.security.workerAdmission.runtimeClassNames[1]', name: 'gvisor' },
    ],
    nodeArchitectures: [{ value: 'ploeg.nodeSelector', architecture: '' }, { value: 'ploeg.executor.nodeSelector', architecture: 'amd64' }],
    admissionPolicy: 'ploeg-unfold-agent-security',
    monitoring: { serviceMonitor: true, prometheusRule: false },
  });
  assert.doesNotMatch(JSON.stringify(passed), /not-for-the-check/);
});

const secretKeys = (node: unknown): string[] => {
  if (Array.isArray(node)) return node.flatMap(secretKeys);
  if (typeof node !== 'object' || node === null) return [];
  return Object.entries(node).flatMap(([field, child]) => {
    if (field === 'secretKeyRef') return [`${child.name}/${child.key}`];
    if (field === 'secretTargetRef') return child.map((ref: { name: string; key: string }) => `${ref.name}/${ref.key}`);
    if (field === 'secretRef' || field === 'imagePullSecrets') return [child].flat().map((ref: { name: string }) => `${ref.name}/`);
    return field === 'secretName' ? [`${child}/`] : secretKeys(child);
  });
};
const sorted = (node: any): unknown => Array.isArray(node) ? node.map(sorted) : node && typeof node === 'object' ? Object.fromEntries(Object.keys(node).sort().map(key => [key, sorted(node[key])])) : node;
const documents = (yaml: string) => parseAllDocuments(yaml).map(document => document.toJS() as Manifest | null).filter((manifest): manifest is Manifest => Boolean(manifest?.kind));

test('the check knows every Secret key the installed pods read, Ploeg\'s defaults included', { skip }, () => {
  for (const extra of [[], ['--set', 'ploeg.executor.enabled=false'], ['--set', 'ploeg.executor.type=cronjob'], ['--set-json', 'ploeg.executor.teams=[{"name":"delivery","model":"coding","budget":"5"}]', '--set-json', 'ploeg.executor.forgejo.readTokenSecret=null'], ['--set', 'ploeg.executor.gitlab.url=https://gitlab.example', '--set', 'ploeg.executor.gitlab.mintPerRun=true', '--set-json', 'ploeg.executor.forgejo=null', '--set', 'ploeg.executor.forge=gitlab', '--set-json', 'ploeg.executor.gitlab.readTokenSecret={"name":"agent-reader-token","key":"GITLAB_TOKEN"}']]) {
    const installed = helm([...complete, ...extra]);
    assert.equal(installed.status, 0, installed.stderr);
    const read = new Set(documents(installed.stdout).filter(({ metadata }) => !metadata.annotations?.['helm.sh/hook']).flatMap(secretKeys));
    const known = preflight([...complete, ...extra]).passed.secrets.filter(({ namespace }) => namespace === 'unfold');
    const covers = (place: string) => known.some(({ name, key }) => place === `${name}/${key ?? ''}` || place === `${name}/`);
    assert.deepEqual([...read].filter(place => !covers(place)), [], `read by a pod and not checked with ${extra.join(' ') || 'the complete values'}`);
    const unread = known.filter(({ name, key, env }) => key && !env && !read.has(`${name}/${key}`) && !read.has(`${name}/`)).map(({ value }) => value);
    assert.deepEqual(unread, [], `checked and read by no pod with ${extra.join(' ') || 'the complete values'}`);
  }
});

test('credentials the configuration names come from the Secret that holds them', { skip }, () => {
  const { passed } = preflight([...complete, '--set-json', 'config.auth={"oidc":{"clientSecretEnv":"UNFOLD_OIDC_SECRET"}}', '--set', 'config.ploeg.personTokens.clientSecretEnv=UNFOLD_EXCHANGE', '--set-json', 'credentialRefs={"UNFOLD_EXCHANGE":{"name":"unfold-exchange","key":"client-secret"}}', '--set', 'workspaceAgentSecrets={package-registry}']);
  const at = (value: string) => passed.secrets.filter(reference => reference.value === value).map(({ namespace, name, key }) => [namespace, name, key].filter(Boolean).join('/'));
  assert.deepEqual(at('config.auth.oidc.clientSecretEnv'), ['unfold/unfold-credentials/UNFOLD_OIDC_SECRET']);
  assert.deepEqual(at('config.ploeg.personTokens.clientSecretEnv'), [], 'its own Secret replaces credentialsSecret');
  assert.deepEqual(at('credentialRefs.UNFOLD_EXCHANGE'), ['unfold/unfold-exchange/client-secret']);
  assert.deepEqual(at('workspaceGitSecretName'), ['unfold-workspaces/repository-readonly/username', 'unfold-workspaces/repository-readonly/password']);
  assert.deepEqual(at('workspaceAgentSecrets'), ['unfold-workspaces/package-registry']);
  assert.equal(passed.passwordSignIn, false);
});

test('a backup bucket needs its key pair in the Secret with the credentials', { skip }, () => {
  const keys = (...extra: string[]) => preflight([...complete, ...extra]).passed.secrets.filter(({ value }) => value === 'config.backup.url').map(({ name, key }) => `${name}/${key}`);
  assert.deepEqual(keys(), []);
  assert.deepEqual(keys('--set', 'config.backup.url=https://s3.example.com/acme-backups').sort(), ['unfold-credentials/UNFOLD_BACKUP_ACCESS_KEY_ID', 'unfold-credentials/UNFOLD_BACKUP_SECRET_ACCESS_KEY']);
});

test('the check calls the addresses the values name with the credentials that belong to them', { skip }, () => {
  const { reach } = preflight([...complete, '--set', 'config.auth.oidc.issuer=https://idp.example/o/unfold/', '--set', 'ploeg.operator.personTokens.issuer=https://idp.example/o/ploeg/', '--set', 'ploeg.executor.forgejo.publicUrl=https://forge.example', '--set-json', 'ploeg.executor.workerAuth.additionalLLMPolicies=[{"team":"delivery","role":"operator","budgetUsd":5,"models":["openai/review"],"ttl":"4h"}]']).passed;
  const here = (name: string, key: string) => ({ namespace: 'unfold', name, key });
  assert.deepEqual(reach, {
    gateway: { url: 'http://litellm.ai.svc:4000', key: here('agent-litellm-master', 'LITELLM_MASTER_KEY') },
    inferenceUrl: 'https://gateway.internal.example/v1',
    models: [
      { value: 'config.models[0].modelId', alias: 'replace-with-your-litellm-model-alias' },
      { value: 'ploeg.executor.teams[0].model', alias: 'coding' },
      { value: 'ploeg.executor.workerAuth.additionalLLMPolicies[0].models[0]', alias: 'review' },
    ],
    issuers: [{ value: 'config.auth.oidc.issuer', url: 'https://idp.example/o/unfold/' }, { value: 'ploeg.operator.personTokens.issuer', url: 'https://idp.example/o/ploeg/' }],
    forges: [{ value: 'ploeg.executor.forgejo.publicUrl', kind: 'forgejo', url: 'https://forge.example', token: here('agent-builder-token', 'FORGEJO_TOKEN') }],
    repositories: [{ id: 'application', url: 'https://forge.example/organization/application.git', baseBranch: 'main' }],
    repositoryCredential: { namespace: 'unfold-workspaces', name: 'repository-readonly' },
    gitRewrites: [{ url: 'http://forgejo-http.forge.svc.cluster.local:3000/', insteadOf: 'https://forge.example/' }],
    database: here('ploeg-app', 'uri'),
    scaler: { host: 'ploeg-db-rw.unfold.svc', port: '5432', dbName: 'app' },
  });
  assert.equal(preflight([...complete, '--set', 'ploeg.executor.type=cronjob']).passed.reach.scaler, undefined, 'a CronJob asks no database whether work waits');
  assert.deepEqual(preflight(['--set', 'ploeg.enabled=false']).passed.reach, { models: [], issuers: [], forges: [], repositories: [], gitRewrites: [] }, 'the demo reaches nothing');
});

const connectedGitlab = ['--set-json', 'ploeg.config.connections={"enabled":true,"requireClaims":{"groups":["admins"]},"allow":[{"port":"forge","kind":"gitlab","instance":"gitlab","methods":["token"]}],"instances":{"gitlab":{"kind":"gitlab","url":"https://gitlab.example.com/"},"clickup":{"kind":"clickup"}}}', '--set-json', 'ploeg.secretStore={"type":"kubernetes","kubernetes":{"namespace":"unfold-connections"}}'];

test('a forge that can be connected on screen is called too', { skip }, () => {
  const { reach, fences } = preflight([...complete, ...connectedGitlab]).passed;
  assert.deepEqual(reach.forges.at(-1), { value: 'ploeg.config.connections.instances.gitlab.url', kind: 'gitlab', url: 'https://gitlab.example.com' });
  assert.deepEqual(fences?.connectedForgeUrls, ['https://gitlab.example.com']);
  assert.equal(preflight(['--set', 'mode=demo']).passed.fences, undefined);
  assert.equal(preflight([...complete, '--set', 'ploeg.networkPolicy.enabled=false']).passed.fences?.ploeg, undefined);
});

test('the check expects the network rules that Ploeg\'s chart renders', { skip }, () => {
  const peers = '[{"ipBlock":{"cidr":"192.168.7.4/32"}}]';
  const extra = '[{"to":[{"ipBlock":{"cidr":"203.0.113.7/32"}}],"ports":[{"protocol":"TCP","port":443}]}]';
  const behindGateway = ['--set', 'ploeg.executor.credentialGateway.enabled=true', '--set-json', `ploeg.executor.credentialGateway.mcp={"egress":${extra}}`];
  const cases: { args: string[]; workers?: string }[] = [
    { args: [] },
    { args: [...connectedGitlab, '--set', 'ploeg.networkPolicy.runtimeForgeUrls={https://gitlab.example.com,http://10.1.2.3:8080}', '--set', 'ploeg.networkPolicy.privateCidrs={10.0.0.0/8}'] },
    { args: ['--set-json', `ploeg.networkPolicy={"database":{"peers":${peers},"port":6432},"gateway":{"peers":${peers},"port":4001},"forge":{"peers":${peers}},"ploegd":{"extraEgress":${extra}},"worker":{"extraEgress":${extra}}}`] },
    { args: ['--set', 'ploeg.executor.litellm.adminUrl=http://litellm:4000', '--set', 'ploeg.executor.forgejo.url=https://forge.example.com'] },
    { args: behindGateway, workers: 'ploeg-credential-gateway' },
  ];
  for (const { args, workers = 'ploeg-worker' } of cases) {
    const { fences, reach } = preflight([...complete, ...args]).passed;
    const installed = helm([...complete, ...args]);
    assert.equal(installed.status, 0, installed.stderr);
    const policies = documents(installed.stdout).filter(({ kind }) => kind === 'NetworkPolicy');
    const rendered = (name: string) => policies.find(({ metadata }) => metadata.name === name)!.spec.egress.map((rule: unknown) => JSON.stringify(sorted(rule)));
    const expected = ploegEgress(fences!.ploeg!, reach.gateway?.url);
    for (const [name, rules] of [['ploeg-ploegd', expected.ploegd], [workers, expected.workers]] as const) {
      for (const rule of rules) assert.ok(rendered(name).includes(JSON.stringify(sorted(rule))), `${name} has no rule ${JSON.stringify(rule)} with ${args.join(' ') || 'the complete values'}, only ${rendered(name).join('\n')}`);
    }
  }
});

test('the check may read the Secrets the values name, one by one, and no other', { skip }, () => {
  const { manifests, passed } = preflight(complete);
  const roles = manifests.filter(({ kind, rules }) => kind === 'Role' && rules?.some(({ resources }) => resources.includes('secrets')));
  assert.deepEqual(roles.map(({ metadata }) => metadata.namespace), ['unfold'], 'without a cluster the chart cannot see that the workspace namespace exists');
  assert.deepEqual(roles[0].rules, [{ apiGroups: [''], resources: ['secrets'], resourceNames: [...new Set(passed.secrets.filter(({ namespace }) => namespace === 'unfold').map(({ name }) => name))], verbs: ['get'] }]);
  const none = preflight(['--set', 'ploeg.enabled=false']);
  assert.deepEqual(none.passed.secrets, []);
  assert.deepEqual(none.manifests.filter(({ kind }) => kind === 'Role'), [], 'an empty resourceNames list would grant every Secret');
});

test('the stand-in for an agent workspace holds nothing and may be called on one port', { skip }, () => {
  const { manifests, passed, pod } = preflight(complete);
  const standIn = manifests.find(({ kind, metadata }) => kind === 'Pod' && metadata.name === passed.standIn?.name)!;
  assert.deepEqual(passed.standIn, { namespace: 'unfold', name: 'check-check-workspace-1' }, 'without a cluster the chart cannot see that the RuntimeClass exists');
  assert.equal(standIn.spec.automountServiceAccountToken, false);
  assert.equal(standIn.spec.containers[0].env, undefined);
  for (const { spec } of [standIn, pod]) assert.deepEqual([spec.securityContext.runAsNonRoot, spec.containers[0].securityContext.readOnlyRootFilesystem, spec.containers[0].securityContext.capabilities.drop, spec.containers[0].image, spec.imagePullSecrets], [true, true, ['ALL'], pod.spec.containers[0].image, [{ name: 'registry-pull' }]]);
  const policy = manifests.find(({ kind }) => kind === 'NetworkPolicy')!.spec;
  assert.deepEqual(policy.podSelector.matchLabels, standIn.metadata.labels);
  assert.deepEqual([policy.policyTypes, policy.egress, policy.ingress.length], [['Ingress', 'Egress'], undefined, 1]);
  assert.deepEqual([policy.ingress[0].from[0].podSelector.matchLabels, policy.ingress[0].ports], [pod.metadata.labels, [{ protocol: 'TCP', port: standInPorts.open }]]);
  assert.deepEqual(manifests.find(({ kind, metadata }) => kind === 'Role' && metadata.name === passed.standIn?.name)?.rules, [{ apiGroups: [''], resources: ['pods'], resourceNames: [passed.standIn?.name], verbs: ['get'] }]);
  assert.equal(preflight(['--set', 'ploeg.enabled=false']).passed.standIn, undefined, 'the demo runs no agent in the cluster');
});

test('install has one meaning, so a value other than false is refused', { skip }, () => {
  const refused = helm([...live, '--set', 'install=true']);
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /'\/install': value must be false/);
});
