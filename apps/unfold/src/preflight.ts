import type { FenceValues } from './preflight-fences.ts';
import type { ReachValues } from './preflight-reach.ts';
import type { StandIn } from './preflight-stand-in.ts';
import { checkSecrets, secretFact, type SecretFact, type SecretReference } from './preflight-secrets.ts';
import type { KubernetesClient } from './runtime/kubernetes.ts';

/** The chart values the preflight reads, at the paths a person sets them. The chart passes names, switches and addresses, never a credential. */
export type PreflightValues = {
  mode: 'demo' | 'live';
  releaseNamespace: string;
  clusterRights: boolean;
  ingress: { enabled: boolean; className: string; host: string };
  storage: { className: string };
  workspaceNamespace: string;
  createWorkspaceNamespace: boolean;
  workspaceStorageClass: string;
  workspaceProvisioner: 'pod' | 'sandbox';
  workspacePodRuntimeClassName: string;
  workspaceRuntimeClassName: string;
  workspaceAllowUnsandboxed: boolean;
  delivery: { enabled: boolean; runtimeClassName: string; namespace: string; createNamespace: boolean };
  externalSecrets: { enabled: boolean };
  secrets: SecretReference[];
  reach: ReachValues;
  fences?: FenceValues;
  standIn?: StandIn;
  missingLiveSettings: string[];
  operatorTokenEnv?: string;
  passwordSignIn: boolean;
  ploeg: {
    enabled: boolean;
    namesConsumers: boolean;
    executorTypes: string[];
    runtimeClasses: { value: string; name: string }[];
    nodeArchitectures: { value: string; architecture: string }[];
    admissionPolicy: string;
    monitoring: { serviceMonitor?: boolean; prometheusRule?: boolean };
  };
};

export type ClassFact = { name: string; isDefault: boolean };
export type RuntimeClassFact = { name: string; handler: string; nodeSelector: Record<string, string> };
export type NodeFact = { name: string; labels: Record<string, string>; ready: boolean };
export type NamespaceFact = { exists: boolean; helmRelease?: string; helmNamespace?: string };

/** What the preflight read from the cluster. `null` marks a read the API server refused or did not answer. */
export type ClusterFacts = {
  version: string | null;
  apis: string[] | null;
  ingressClasses: ClassFact[] | null;
  storageClasses: ClassFact[] | null;
  runtimeClasses: RuntimeClassFact[] | null;
  nodes: NodeFact[] | null;
  namespaces: Record<string, NamespaceFact | null>;
  secrets: Record<string, SecretFact | null>;
};

/** One line of the report: the value or cluster property it is about, what the cluster has, and what to do when that does not fit. */
export type Finding = { status: 'PASS' | 'FAIL' | 'WARN'; subject: string; found: string; fix?: string };

const minimumKubernetes = { major: 1, minor: 30 };
const sandboxHandler = /kata|runsc|gvisor/i;
const architectureLabel = 'kubernetes.io/arch';
const ploegArchitecture = 'amd64';
const docs = 'https://github.com/unfold-hq/unfold/blob/development/docs/how-to';
const sandboxGuide = `${docs}/run-agent-code-in-a-sandbox-runtime.md`;
const sharedClusterGuide = `${docs}/install-on-a-cluster-other-people-run.md`;

const pass = (subject: string, found: string): Finding => ({ status: 'PASS', subject, found });
const fail = (subject: string, found: string, fix: string): Finding => ({ status: 'FAIL', subject, found, fix });
const warn = (subject: string, found: string, fix?: string): Finding => ({ status: 'WARN', subject, found, ...(fix ? { fix } : {}) });
const unread = (subject: string, what: string, command: string): Finding => warn(subject, `The API server did not let this check read ${what}, so the value is not compared with the cluster.`, `Compare it with the answer to "${command}", which whoever runs the cluster can give you`);
const defaults = (classes: ClassFact[]) => classes.map(({ name, isDefault }) => isDefault ? `${name} (default)` : name).join(', ');
const choice = (value: string, names: string[]) => names.length === 1 ? `set ${value}: ${names[0]}` : `set ${value} to one of: ${names.join(', ')}`;
const choose = (value: string, names: string[], wanted: string) => wanted ? `Add ${wanted} to the cluster, or ${choice(value, names)}` : choice(value, names).replace(/^s/, 'S');

function kubernetesVersion(version: string | null): Finding {
  const subject = 'Kubernetes version';
  const needed = `${minimumKubernetes.major}.${minimumKubernetes.minor}`;
  if (version === null) return fail(subject, 'The API server did not answer from inside the cluster.', 'Let pods in this namespace reach the Kubernetes API server; Unfold starts agent workspaces through it.');
  const [, major, minor] = /^v?(\d+)\.(\d+)/.exec(version) ?? [];
  const supported = Number(major) > minimumKubernetes.major || (Number(major) === minimumKubernetes.major && Number(minor) >= minimumKubernetes.minor);
  return supported ? pass(subject, `${version}; ${needed} or later is needed.`) : fail(subject, `${version}; ${needed} or later is needed.`, `Upgrade the cluster to Kubernetes ${needed} or later.`);
}

function classChoice(value: string, kind: string, wanted: string, classes: ClassFact[] | null, whenNone: string): Finding {
  if (classes === null) return unread(value, `${kind} objects`, `kubectl get ${kind.toLowerCase()}`);
  const names = classes.map(({ name }) => name);
  if (wanted && names.includes(wanted)) return pass(value, `${wanted} exists.`);
  const fallback = classes.find(({ isDefault }) => isDefault);
  if (!wanted && fallback) return pass(value, `Empty, so the cluster's default is used: ${fallback.name}.`);
  if (!classes.length) return fail(value, `This cluster has no ${kind}.`, whenNone);
  return fail(value, wanted ? `This cluster has no ${kind} ${wanted}. It has: ${defaults(classes)}.` : `Empty, and no ${kind} is the default. This cluster has: ${defaults(classes)}.`, choose(value, names, wanted));
}

function ingress(values: PreflightValues, facts: ClusterFacts): Finding[] {
  if (!values.ingress.enabled) {
    const available = facts.ingressClasses?.length ? ` This cluster has these ingress classes: ${defaults(facts.ingressClasses)}.` : '';
    return [warn('ingress.enabled', `false, so the chart opens no address for people.${available}`, 'Set ingress.enabled: true with ingress.className, ingress.host and ingress.tlsSecret, or route your own gateway to the Unfold Service.')];
  }
  return [
    classChoice('ingress.className', 'IngressClass', values.ingress.className, facts.ingressClasses, 'Install an ingress controller, or set ingress.enabled: false and route your own gateway to the Unfold Service.'),
    ...(values.ingress.host ? [] : [fail('ingress.host', 'Empty while ingress.enabled is true.', 'Set ingress.host to the host name in baseUrl.')]),
  ];
}

function sandboxRuntime(value: string, wanted: string, facts: ClusterFacts): Finding {
  if (facts.runtimeClasses === null) return unread(value, 'RuntimeClass objects', 'kubectl get runtimeclass');
  const sandboxes = facts.runtimeClasses.filter(({ handler }) => sandboxHandler.test(handler)).map(({ name }) => name);
  const fix = sandboxes.length ? choose(value, sandboxes, wanted) : `Install Kata Containers or gVisor with its RuntimeClass, then set ${value} to that class: ${sandboxGuide}`;
  const listed = facts.runtimeClasses.length ? `It has: ${facts.runtimeClasses.map(({ name }) => name).join(', ')}.` : 'It has none.';
  if (!wanted) return fail(value, `Empty, so agent code would run on the node's own kernel. ${sandboxes.length ? `This cluster has: ${sandboxes.join(', ')}.` : 'This cluster has no Kata or gVisor RuntimeClass.'}`, fix);
  const runtime = facts.runtimeClasses.find(({ name }) => name === wanted);
  if (!runtime) return fail(value, `This cluster has no RuntimeClass ${wanted}. ${listed}`, fix);
  const selector = Object.entries(runtime.nodeSelector);
  const eligible = facts.nodes?.filter(({ ready, labels }) => ready && selector.every(([key, label]) => labels[key] === label));
  if (eligible && !eligible.length) return fail(value, `${wanted} runs only on ready nodes labelled ${selector.map(([key, label]) => `${key}=${label}`).join(', ') || '(any)'}, and no node matches.`, `Label the nodes that have the ${runtime.handler} runtime, or correct the RuntimeClass's scheduling.nodeSelector.`);
  if (!sandboxHandler.test(runtime.handler)) return warn(value, `${wanted} exists with handler ${runtime.handler}, which this check does not know as Kata Containers or gVisor.`, `Make sure it keeps agent code off the node's kernel: ${sandboxGuide}`);
  return pass(value, `${wanted} exists with handler ${runtime.handler}${eligible && facts.nodes ? ` on ${eligible.length} of ${facts.nodes.length} nodes` : ''}.`);
}

function workspaceRuntime(values: PreflightValues, facts: ClusterFacts): Finding {
  const value = values.workspaceProvisioner === 'sandbox' ? 'workspaceRuntimeClassName' : 'workspacePodRuntimeClassName';
  if (!values[value] && values.workspaceAllowUnsandboxed) return warn(value, 'Empty and workspaceAllowUnsandboxed is true, so agent code runs on the node\'s own kernel.', `Install a sandbox runtime before other people use this: ${sandboxGuide}`);
  return sandboxRuntime(value, values[value], facts);
}

function ploegNodes(values: PreflightValues, facts: ClusterFacts): Finding[] {
  const { ploeg } = values;
  if (!ploeg.enabled) return [];
  const subject = 'Node architecture';
  const ready = facts.nodes?.filter(node => node.ready);
  if (!ready) return [unread(subject, 'the nodes', `kubectl get nodes -L ${architectureLabel}`)];
  const others = ready.filter(({ labels }) => labels[architectureLabel] !== ploegArchitecture);
  const listed = [...new Set(others.map(({ labels }) => labels[architectureLabel] ?? 'unlabelled'))].join(', ');
  const needed = `Ploeg's released images, the agent's included, run on ${ploegArchitecture} only`;
  if (others.length === ready.length) return [fail(subject, `${ready.length ? `The ready nodes are ${listed}` : 'No node is ready'}, and ${needed}.`, `Add an ${ploegArchitecture} node to the cluster.`)];
  if (!others.length) return [pass(subject, `Every ready node is ${ploegArchitecture}.`)];
  const free = ploeg.nodeArchitectures.filter(({ architecture }) => architecture !== ploegArchitecture).map(({ value }) => value);
  if (!free.length) return [pass(subject, `${others.length} of ${ready.length} ready nodes are ${listed}, and ${ploeg.nodeArchitectures.map(({ value }) => value).join(' and ')} keep Ploeg on ${ploegArchitecture}.`)];
  return [warn(subject, `${others.length} of ${ready.length} ready nodes are ${listed}, and ${needed}, so a pod placed there does not start.`, `Set ${architectureLabel}: ${ploegArchitecture} in ${free.join(' and ')}, unless a taint already keeps pods off those nodes.`)];
}

function runtimes(values: PreflightValues, facts: ClusterFacts): Finding[] {
  return [
    workspaceRuntime(values, facts),
    ...(values.delivery.enabled ? [sandboxRuntime('delivery.verifier.runtimeClassName', values.delivery.runtimeClassName, facts)] : []),
    ...(values.ploeg.enabled ? values.ploeg.runtimeClasses.map(({ value, name }) => sandboxRuntime(value, name, facts)) : []),
  ];
}

function components(values: PreflightValues, facts: ClusterFacts): Finding[] {
  const { ploeg } = values;
  const needs = [
    { needed: ploeg.enabled && ploeg.executorTypes.some(type => type !== 'cronjob'), value: 'ploeg.executor.type', name: 'KEDA', api: 'keda.sh/v1alpha1', fix: 'Install KEDA 2.13 or later (https://keda.sh), or set ploeg.executor.type: cronjob' },
    { needed: ploeg.enabled && ploeg.executorTypes.includes('sandbox'), value: 'ploeg.executor.type', name: 'agent-sandbox with its extensions', api: 'extensions.agents.x-k8s.io/v1beta1', fix: 'Install kubernetes-sigs/agent-sandbox v1.0 with extensions, or set ploeg.executor.type: keda' },
    { needed: values.mode === 'live' && values.workspaceProvisioner === 'sandbox', value: 'workspaceProvisioner', name: 'agent-sandbox', api: 'agents.x-k8s.io/v1beta1', fix: 'Install kubernetes-sigs/agent-sandbox v1.0 with extensions, or set workspaceProvisioner: pod' },
    { needed: values.externalSecrets.enabled, value: 'externalSecrets.enabled', name: 'External Secrets Operator', api: 'external-secrets.io/v1', fix: 'Install External Secrets Operator 0.17 or later, or set externalSecrets.enabled: false and create the Secrets yourself' },
    { needed: ploeg.enabled && ploeg.monitoring.serviceMonitor, value: 'ploeg.monitoring.serviceMonitor.enabled', name: 'Prometheus Operator', api: 'monitoring.coreos.com/v1', fix: 'Install the Prometheus Operator, or set ploeg.monitoring.serviceMonitor.enabled: false' },
    { needed: ploeg.enabled && ploeg.monitoring.prometheusRule, value: 'ploeg.monitoring.prometheusRule.enabled', name: 'Prometheus Operator', api: 'monitoring.coreos.com/v1', fix: 'Install the Prometheus Operator, or set ploeg.monitoring.prometheusRule.enabled: false' },
  ];
  return needs.filter(({ needed }) => needed).map(({ value, name, api, fix }) => {
    if (facts.apis === null) return unread(value, 'which APIs the cluster serves', 'kubectl api-versions');
    return facts.apis.includes(api) ? pass(value, `The cluster serves ${api} of ${name}.`) : fail(value, `The cluster does not serve ${api}, so ${name} is missing or too old.`, fix);
  });
}

function admissionPolicy({ clusterRights, ploeg }: PreflightValues): Finding[] {
  if (clusterRights || !ploeg.admissionPolicy) return [];
  return [warn('ploeg.security.workerAdmission', `Ploeg's chart creates the ValidatingAdmissionPolicy ${ploeg.admissionPolicy} and its binding, and both belong to the whole cluster.`, `Ask whoever runs the cluster for the right to these two objects by name: ${sharedClusterGuide}`)];
}

function namespace({ value, nameValue, name, create }: { value: string; nameValue: string; name: string; create: boolean }, { releaseNamespace: installsInto, clusterRights }: PreflightValues, fact: NamespaceFact | null | undefined): Finding {
  if (create && !clusterRights) return fail(value, `true, and creating the namespace ${name} takes rights on the whole cluster, which preflight.clusterRights: false says you do not have.`, `Have ${name} created with the label pod-security.kubernetes.io/enforce=restricted, and set ${value}: false`);
  if (!fact) return unread(value, `the namespace ${name}`, `kubectl get namespace ${name}`);
  if (!create) return fact.exists ? pass(value, `false, and the namespace ${name} exists.`) : fail(value, `false, and the namespace ${name} does not exist.`, `Create it with the label pod-security.kubernetes.io/enforce=restricted, or set ${value}: true`);
  if (!fact.exists) return pass(value, `true; the chart will create the namespace ${name}.`);
  if (fact.helmRelease && fact.helmNamespace && fact.helmNamespace !== installsInto) return fail(value, `true, but the namespace ${name} belongs to the Helm release ${fact.helmRelease} in ${fact.helmNamespace}, so Helm refuses the installation in ${installsInto}.`, `Set ${nameValue} to a namespace of its own for this installation, such as ${installsInto}-${name.replace(/^unfold-/, '')}. When the installation in ${fact.helmNamespace} is gone for good, ${value}: false takes over what it left`);
  if (fact.helmRelease) return pass(value, `true, and the Helm release ${fact.helmRelease} already owns the namespace ${name}.`);
  return fail(value, `true, but the namespace ${name} already exists and no Helm release owns it, so Helm refuses the installation.`, `Set ${value}: false, and label the namespace: kubectl label namespace ${name} pod-security.kubernetes.io/enforce=restricted`);
}

const liveSetting = (setting: string): Finding => fail(setting, 'Empty. Mode live runs agent work only under Ploeg, so Unfold does not start without it and Helm refuses the installation.', `Set ${setting}; values.live.example.yaml shows how`);

/** Compares the values with the cluster and says for each what was found and, when it does not fit, what to fill in. */
export function checkCluster(values: PreflightValues, facts: ClusterFacts): Finding[] {
  const live = values.mode === 'live';
  const noStorage = 'Install a storage provisioner whose StorageClass gives ReadWriteOnce volumes.';
  return [
    kubernetesVersion(facts.version),
    ...(live ? ploegNodes(values, facts) : []),
    ...values.missingLiveSettings.map(liveSetting),
    ...(live || values.ingress.enabled ? ingress(values, facts) : []),
    classChoice('storage.className', 'StorageClass', values.storage.className, facts.storageClasses, noStorage),
    ...(live ? [classChoice('workspaceStorageClass', 'StorageClass', values.workspaceStorageClass, facts.storageClasses, noStorage), ...runtimes(values, facts)] : []),
    ...components(values, facts),
    ...(live ? admissionPolicy(values) : []),
    namespace({ value: 'createWorkspaceNamespace', nameValue: 'workspaceNamespace', name: values.workspaceNamespace, create: values.createWorkspaceNamespace }, values, facts.namespaces[values.workspaceNamespace]),
    ...(values.delivery.enabled ? [namespace({ value: 'delivery.verifier.createNamespace', nameValue: 'delivery.verifier.namespace', name: values.delivery.namespace, create: values.delivery.createNamespace }, values, facts.namespaces[values.delivery.namespace])] : []),
    ...checkSecrets(values, facts.secrets, facts.namespaces),
  ];
}

/** Reads what {@link checkCluster} compares. A read that fails becomes `null` and never stops the others. */
export async function readCluster(client: Pick<KubernetesClient, 'request'>, values: PreflightValues): Promise<ClusterFacts> {
  const read = async <T>(path: string, take: (body: any) => T, allowMissing = false): Promise<T | null> => {
    try { return take(await client.request(path, 'GET', undefined, allowMissing)); } catch { return null; }
  };
  const classes = (annotation: string) => (body: any): ClassFact[] => body.items.map((item: any) => ({ name: item.metadata.name, isDefault: item.metadata.annotations?.[annotation] === 'true' }));
  const owned = [values.workspaceNamespace, ...(values.delivery.enabled ? [values.delivery.namespace] : [])];
  const secrets = [...new Set(values.secrets.map(({ namespace, name }) => `${namespace}/${name}`))];
  const eachOf = async <T>(names: string[], one: (name: string) => Promise<T>) => Object.fromEntries(await Promise.all(names.map(async name => [name, await one(name)] as const)));
  const [version, apis, ingressClasses, storageClasses, runtimeClasses, nodes, namespaceFacts, secretFacts] = await Promise.all([
    read('/version', body => String(body.gitVersion)),
    read('/apis', body => body.groups.flatMap((group: any) => group.versions.map((served: any) => String(served.groupVersion))) as string[]),
    read('/apis/networking.k8s.io/v1/ingressclasses', classes('ingressclass.kubernetes.io/is-default-class')),
    read('/apis/storage.k8s.io/v1/storageclasses', classes('storageclass.kubernetes.io/is-default-class')),
    read('/apis/node.k8s.io/v1/runtimeclasses', body => body.items.map((item: any) => ({ name: item.metadata.name, handler: item.handler, nodeSelector: item.scheduling?.nodeSelector ?? {} })) as RuntimeClassFact[]),
    read('/api/v1/nodes', body => body.items.map((item: any) => ({ name: item.metadata.name, labels: item.metadata.labels ?? {}, ready: item.status?.conditions?.some((condition: any) => condition.type === 'Ready' && condition.status === 'True') ?? false })) as NodeFact[]),
    eachOf(owned, name => read(`/api/v1/namespaces/${name}`, body => ({ exists: Boolean(body), helmRelease: body?.metadata?.annotations?.['meta.helm.sh/release-name'], helmNamespace: body?.metadata?.annotations?.['meta.helm.sh/release-namespace'] }) as NamespaceFact, true)),
    eachOf(secrets, place => read(`/api/v1/namespaces/${place.replace('/', '/secrets/')}`, secretFact, true)),
  ]);
  return { version, apis, ingressClasses, storageClasses, runtimeClasses, nodes, namespaces: namespaceFacts, secrets: secretFacts };
}

/** The report as the Job prints it: every finding, then what to do next. */
export function preflightReport(findings: Finding[], { mode, clusterRights }: Pick<PreflightValues, 'mode' | 'clusterRights'>): string {
  const warnings = clusterRights ? 'Nothing here stops the installation. Read the WARN lines before you install.' : 'What a WARN line leaves open can still stop the installation. Go through them with whoever runs the cluster.';
  const count = (status: Finding['status']) => findings.filter(finding => finding.status === status).length;
  const [failed, warned] = [count('FAIL'), count('WARN')];
  return [
    `Unfold preflight for mode ${mode}. This check installs nothing.`,
    '',
    ...findings.flatMap(({ status, subject, found, fix }) => [`${status} ${subject}`, `     found: ${found}`, ...(fix ? [`     fix:   ${fix}`] : [])]),
    '',
    `${count('PASS')} passed, ${warned} to look at, ${failed} to fix.`,
    'Not checked: the tracker, NetworkPolicies your cluster adds of its own, and a certificate from the side of Ploeg or its workers.',
    failed ? 'Correct the values or the cluster, then run this check again.' : warned ? warnings : 'The cluster has what these values name.',
  ].join('\n');
}
