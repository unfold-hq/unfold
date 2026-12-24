import type { KubernetesClient } from './runtime/kubernetes.ts';

type RuntimeClassed = { name?: string; runtimeClassName?: string; sandbox?: { runtimeClassName?: string } };

/** The chart values the preflight reads, at the paths a person sets them. The chart passes names and switches only, never a credential. */
export type PreflightValues = {
  mode: 'demo' | 'live';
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
  ploeg: {
    enabled: boolean;
    executor: RuntimeClassed & { enabled?: boolean; type?: string; teams?: (RuntimeClassed & { roles?: RuntimeClassed[] })[] };
    admittedRuntimeClasses: string[];
    monitoring: { serviceMonitor?: boolean; prometheusRule?: boolean };
  };
};

export type ClassFact = { name: string; isDefault: boolean };
export type RuntimeClassFact = { name: string; handler: string; nodeSelector: Record<string, string> };
export type NodeFact = { name: string; labels: Record<string, string>; ready: boolean };
export type NamespaceFact = { exists: boolean; helmRelease?: string };

/** What the preflight read from the cluster. `null` marks a read the API server refused or did not answer. */
export type ClusterFacts = {
  version: string | null;
  apis: string[] | null;
  ingressClasses: ClassFact[] | null;
  storageClasses: ClassFact[] | null;
  runtimeClasses: RuntimeClassFact[] | null;
  nodes: NodeFact[] | null;
  namespaces: Record<string, NamespaceFact | null>;
};

/** One line of the report: the value or cluster property it is about, what the cluster has, and what to do when that does not fit. */
export type Finding = { status: 'PASS' | 'FAIL' | 'WARN'; subject: string; found: string; fix?: string };

const minimumKubernetes = { major: 1, minor: 30 };
const sandboxHandler = /kata|runsc|gvisor/i;
const docs = 'https://github.com/unfold-hq/unfold/blob/development/docs/how-to';
const sandboxGuide = `${docs}/run-agent-code-in-a-sandbox-runtime.md`;

const pass = (subject: string, found: string): Finding => ({ status: 'PASS', subject, found });
const fail = (subject: string, found: string, fix: string): Finding => ({ status: 'FAIL', subject, found, fix });
const warn = (subject: string, found: string, fix?: string): Finding => ({ status: 'WARN', subject, found, ...(fix ? { fix } : {}) });
const unread = (subject: string, what: string): Finding => warn(subject, `The API server did not let this check read ${what}, so the value is not compared with the cluster.`);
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
  if (classes === null) return unread(value, `${kind} objects`);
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
  if (facts.runtimeClasses === null) return unread(value, 'RuntimeClass objects');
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

function runtimes(values: PreflightValues, facts: ClusterFacts): Finding[] {
  const { executor, admittedRuntimeClasses, enabled } = values.ploeg;
  const uses: [string, string | undefined][] = [];
  const collect = (path: string, holder: RuntimeClassed) => uses.push([`${path}.runtimeClassName`, holder.runtimeClassName], [`${path}.sandbox.runtimeClassName`, holder.sandbox?.runtimeClassName]);
  if (values.delivery.enabled) uses.push(['delivery.verifier.runtimeClassName', values.delivery.runtimeClassName]);
  if (enabled) {
    collect('ploeg.executor', executor);
    for (const team of executor.teams ?? []) {
      collect(`ploeg.executor.teams[${team.name}]`, team);
      for (const role of team.roles ?? []) collect(`ploeg.executor.teams[${team.name}].roles[${role.name}]`, role);
    }
    admittedRuntimeClasses.forEach((name, index) => uses.push([`ploeg.security.workerAdmission.runtimeClassNames[${index}]`, name]));
  }
  return [workspaceRuntime(values, facts), ...uses.filter(([, name]) => name).map(([path, name]) => sandboxRuntime(path, name!, facts))];
}

function components(values: PreflightValues, facts: ClusterFacts): Finding[] {
  const { ploeg } = values;
  const executorType = ploeg.executor.type || 'keda';
  const needs = [
    { needed: ploeg.enabled && ploeg.executor.enabled && executorType !== 'cronjob', value: 'ploeg.executor.type', name: 'KEDA', api: 'keda.sh/v1alpha1', fix: 'Install KEDA 2.13 or later (https://keda.sh), or set ploeg.executor.type: cronjob' },
    { needed: ploeg.enabled && ploeg.executor.enabled && executorType === 'sandbox', value: 'ploeg.executor.type', name: 'agent-sandbox with its extensions', api: 'extensions.agents.x-k8s.io/v1beta1', fix: 'Install kubernetes-sigs/agent-sandbox v1.0 with extensions, or set ploeg.executor.type: keda' },
    { needed: values.mode === 'live' && values.workspaceProvisioner === 'sandbox', value: 'workspaceProvisioner', name: 'agent-sandbox', api: 'agents.x-k8s.io/v1beta1', fix: 'Install kubernetes-sigs/agent-sandbox v1.0 with extensions, or set workspaceProvisioner: pod' },
    { needed: values.externalSecrets.enabled, value: 'externalSecrets.enabled', name: 'External Secrets Operator', api: 'external-secrets.io/v1', fix: 'Install External Secrets Operator 0.17 or later, or set externalSecrets.enabled: false and create the Secrets yourself' },
    { needed: ploeg.enabled && ploeg.monitoring.serviceMonitor, value: 'ploeg.monitoring.serviceMonitor.enabled', name: 'Prometheus Operator', api: 'monitoring.coreos.com/v1', fix: 'Install the Prometheus Operator, or set ploeg.monitoring.serviceMonitor.enabled: false' },
    { needed: ploeg.enabled && ploeg.monitoring.prometheusRule, value: 'ploeg.monitoring.prometheusRule.enabled', name: 'Prometheus Operator', api: 'monitoring.coreos.com/v1', fix: 'Install the Prometheus Operator, or set ploeg.monitoring.prometheusRule.enabled: false' },
  ];
  return needs.filter(({ needed }) => needed).map(({ value, name, api, fix }) => {
    if (facts.apis === null) return unread(value, 'which APIs the cluster serves');
    return facts.apis.includes(api) ? pass(value, `The cluster serves ${api} of ${name}.`) : fail(value, `The cluster does not serve ${api}, so ${name} is missing or too old.`, fix);
  });
}

function namespace(value: string, name: string, create: boolean, fact: NamespaceFact | null | undefined): Finding {
  if (!fact) return unread(value, `the namespace ${name}`);
  if (!create) return fact.exists ? pass(value, `false, and the namespace ${name} exists.`) : fail(value, `false, and the namespace ${name} does not exist.`, `Create it with the label pod-security.kubernetes.io/enforce=restricted, or set ${value}: true`);
  if (!fact.exists) return pass(value, `true; the chart will create the namespace ${name}.`);
  if (fact.helmRelease) return pass(value, `true, and the Helm release ${fact.helmRelease} already owns the namespace ${name}.`);
  return fail(value, `true, but the namespace ${name} already exists and no Helm release owns it, so Helm refuses the installation.`, `Set ${value}: false, and label the namespace: kubectl label namespace ${name} pod-security.kubernetes.io/enforce=restricted`);
}

/** Compares the values with the cluster and says for each what was found and, when it does not fit, what to fill in. */
export function checkCluster(values: PreflightValues, facts: ClusterFacts): Finding[] {
  const live = values.mode === 'live';
  const noStorage = 'Install a storage provisioner whose StorageClass gives ReadWriteOnce volumes.';
  return [
    kubernetesVersion(facts.version),
    ...(live || values.ingress.enabled ? ingress(values, facts) : []),
    classChoice('storage.className', 'StorageClass', values.storage.className, facts.storageClasses, noStorage),
    ...(live ? [classChoice('workspaceStorageClass', 'StorageClass', values.workspaceStorageClass, facts.storageClasses, noStorage), ...runtimes(values, facts)] : []),
    ...components(values, facts),
    namespace('createWorkspaceNamespace', values.workspaceNamespace, values.createWorkspaceNamespace, facts.namespaces[values.workspaceNamespace]),
    ...(values.delivery.enabled ? [namespace('delivery.verifier.createNamespace', values.delivery.namespace, values.delivery.createNamespace, facts.namespaces[values.delivery.namespace])] : []),
  ];
}

/** Reads what {@link checkCluster} compares. A read that fails becomes `null` and never stops the others. */
export async function readCluster(client: Pick<KubernetesClient, 'request'>, values: PreflightValues): Promise<ClusterFacts> {
  const read = async <T>(path: string, take: (body: any) => T, allowMissing = false): Promise<T | null> => {
    try { return take(await client.request(path, 'GET', undefined, allowMissing)); } catch { return null; }
  };
  const classes = (annotation: string) => (body: any): ClassFact[] => body.items.map((item: any) => ({ name: item.metadata.name, isDefault: item.metadata.annotations?.[annotation] === 'true' }));
  const owned = [values.workspaceNamespace, ...(values.delivery.enabled ? [values.delivery.namespace] : [])];
  const [version, apis, ingressClasses, storageClasses, runtimeClasses, nodes, ...namespaces] = await Promise.all([
    read('/version', body => String(body.gitVersion)),
    read('/apis', body => body.groups.flatMap((group: any) => group.versions.map((served: any) => String(served.groupVersion))) as string[]),
    read('/apis/networking.k8s.io/v1/ingressclasses', classes('ingressclass.kubernetes.io/is-default-class')),
    read('/apis/storage.k8s.io/v1/storageclasses', classes('storageclass.kubernetes.io/is-default-class')),
    read('/apis/node.k8s.io/v1/runtimeclasses', body => body.items.map((item: any) => ({ name: item.metadata.name, handler: item.handler, nodeSelector: item.scheduling?.nodeSelector ?? {} })) as RuntimeClassFact[]),
    read('/api/v1/nodes', body => body.items.map((item: any) => ({ name: item.metadata.name, labels: item.metadata.labels ?? {}, ready: item.status?.conditions?.some((condition: any) => condition.type === 'Ready' && condition.status === 'True') ?? false })) as NodeFact[]),
    ...owned.map(name => read(`/api/v1/namespaces/${name}`, body => ({ exists: Boolean(body), helmRelease: body?.metadata?.annotations?.['meta.helm.sh/release-name'] }) as NamespaceFact, true)),
  ]);
  return { version, apis, ingressClasses, storageClasses, runtimeClasses, nodes, namespaces: Object.fromEntries(owned.map((name, index) => [name, namespaces[index]])) };
}

/** The report as the Job prints it: every finding, then what to do next. */
export function preflightReport(findings: Finding[], mode: PreflightValues['mode']): string {
  const count = (status: Finding['status']) => findings.filter(finding => finding.status === status).length;
  const [failed, warned] = [count('FAIL'), count('WARN')];
  return [
    `Unfold preflight for mode ${mode}. This check installs nothing.`,
    '',
    ...findings.flatMap(({ status, subject, found, fix }) => [`${status} ${subject}`, `     found: ${found}`, ...(fix ? [`     fix:   ${fix}`] : [])]),
    '',
    `${count('PASS')} passed, ${warned} to look at, ${failed} to fix.`,
    'Not checked: whether the Secrets exist, whether the model gateway, forge and identity provider answer, and whether the network plugin enforces NetworkPolicy.',
    failed ? 'Correct the values or the cluster, then run this check again.' : warned ? 'Nothing here stops the installation. Read the WARN lines before you install.' : 'The cluster has what these values name.',
  ].join('\n');
}
