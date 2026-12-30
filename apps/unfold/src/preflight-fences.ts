import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { databaseAddress, fetchedFrom, type ReachValues, type ReadCredential } from './preflight-reach.ts';
import type { Finding } from './preflight.ts';

type Selector = { matchLabels?: Record<string, string>; matchExpressions?: unknown[] };
type Peer = { ipBlock?: { cidr: string; except?: string[] }; namespaceSelector?: Selector; podSelector?: Selector };
type Port = { protocol?: string; port?: number | string; endPort?: number };
export type EgressRule = { to?: Peer[]; ports?: Port[] };
type Endpoint = { peers?: Peer[]; port?: number | string };

/** The part of Ploeg's `networkPolicy` that decides where ploegd and its workers may call. */
type PloegPolicy = {
  privateCidrs?: string[];
  database?: Endpoint;
  gateway?: Endpoint;
  forge?: Endpoint;
  runtimeForgeUrls?: string[];
  kubernetesApi?: { peers?: Peer[]; ports?: Port[] };
  ploegd?: { extraEgress?: EgressRule[] };
};

/** The values that lead to the NetworkPolicies of an installation. `ploeg` is absent when Ploeg runs elsewhere or renders none. */
export type FenceValues = {
  namespace: string;
  workspaceNamespace: string;
  workspaceEgress: EgressRule[];
  /** Forges a person can connect on screen. */
  connectedForgeUrls: string[];
  ploeg?: { policy: PloegPolicy; workerNamespace: string; workerEgress: EgressRule[]; forgeUrls: string[]; callsKubernetes: boolean; personKeysUrl?: string };
};

/** Every address of a host name, as pods of this cluster see it. */
export type Resolve = (host: string) => Promise<string[]>;

/** Where an address leads: a Service, by its namespace, or a host outside the cluster. A NetworkPolicy tells the two apart. */
type Destination = { host: string; port: number; namespace?: string; addresses: string[] };
type Fence = { who: string; from: string; rules: EgressRule[]; to: Destination; fix: string };

const namespaceLabel = 'kubernetes.io/metadata.name';
const everywhere = '0.0.0.0/0';
const nodeLocalRanges = ['169.254.0.0/16', '127.0.0.0/8'];
const privateRanges = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10'];
const databasePort = 5432;
const kubernetesPorts: Port[] = [{ protocol: 'TCP', port: 6443 }, { protocol: 'TCP', port: 443 }];

const familyOf = (address: string) => isIP(address) === 6 ? 'ipv6' : 'ipv4';
const portOf = (url: URL) => Number(url.port) || (url.protocol === 'https:' ? 443 : 80);
const usable = (urls: (string | undefined)[]) => [...new Set(urls)].filter((url): url is string => url !== undefined && /^https?:/.test(url) && URL.canParse(url));

function inside(address: string, ranges: string[]): boolean {
  const list = new BlockList();
  for (const range of ranges) {
    const [network, prefix] = range.split('/');
    if (isIP(network)) list.addSubnet(network, Number(prefix), familyOf(network));
  }
  return list.check(address, familyOf(address));
}

const lookupAll: Resolve = async host => {
  try { return (await lookup(host, { all: true })).map(({ address }) => address); } catch { return []; }
};

async function destination(hostname: string, port: number, from: string, resolve: Resolve): Promise<Destination> {
  const host = hostname.replace(/^\[|\]$|\.$/g, '');
  if (isIP(host)) return { host, port, addresses: [host] };
  const labels = host.split('.');
  const found = await resolve(host);
  const ipv4 = found.filter(address => isIP(address) === 4);
  const addresses = ipv4.length ? ipv4 : found;
  if (labels.length === 1) return { host, port, addresses, namespace: from };
  if (labels[2] === 'svc' || (labels.length === 2 && (await resolve(`${host}.svc`)).length)) return { host, port, addresses, namespace: labels[1] };
  return { host, port, addresses };
}

function covers({ ipBlock, namespaceSelector, podSelector }: Peer, { namespace, addresses }: Destination, from: string): boolean {
  if (ipBlock) return (namespace !== undefined && ipBlock.cidr !== everywhere) || addresses.every(address => inside(address, [ipBlock.cidr]) && !inside(address, ipBlock.except ?? []));
  if (!namespaceSelector) return Boolean(podSelector) && namespace === from;
  const named = namespaceSelector.matchLabels?.[namespaceLabel];
  return namespace === undefined || named === undefined || named === namespace;
}

const opens = ({ ports }: EgressRule, port: number) => !ports?.length || ports.some(open => (open.protocol ?? 'TCP') === 'TCP' && (typeof open.port !== 'number' || (port >= open.port && port <= (open.endPort ?? open.port))));

/**
 * A policy sees the port of the pod behind a Service, which can differ from the Service's own. So a rule that names the
 * Service's namespace counts on another port too, unless that port belongs to one of the `others` in the namespace.
 */
function allows(rule: EgressRule, to: Destination, from: string, others: Destination[] = []): boolean {
  if (!rule.to?.length) return opens(rule, to.port);
  const covering = rule.to.filter(peer => covers(peer, to, from));
  if (!covering.length || opens(rule, to.port)) return covering.length > 0;
  const taken = others.some(({ host, namespace, port }) => host !== to.host && namespace === to.namespace && opens(rule, port));
  return to.namespace !== undefined && !taken && covering.some(({ ipBlock }) => !ipBlock);
}

/** The rule Ploeg's chart derives for an address (`ploeg.netpol.endpointRule`). */
function derived(address: string, policy: PloegPolicy, { peers, port }: Endpoint = {}): EgressRule {
  const url = new URL(address);
  const labels = url.hostname.split('.');
  const peer: Peer = isIP(url.hostname) === 4 ? { ipBlock: { cidr: `${url.hostname}/32` } }
    : labels.length === 1 ? { podSelector: {} }
      : labels[2] === 'svc' ? { namespaceSelector: { matchLabels: { [namespaceLabel]: labels[1] } } }
        : { ipBlock: { cidr: everywhere, except: [...new Set([...policy.privateCidrs ?? privateRanges, ...nodeLocalRanges])] } };
  return { to: peers?.length ? peers : [peer], ports: [{ protocol: 'TCP', port: Number(port) || portOf(url) }] };
}

/** The rules Ploeg's chart renders for ploegd and its workers, as far as they decide on the addresses checked here. */
export function ploegEgress({ policy, workerEgress, forgeUrls, callsKubernetes }: NonNullable<FenceValues['ploeg']>, gatewayUrl?: string): { ploegd: EgressRule[]; workers: EgressRule[] } {
  const forges = usable([...forgeUrls, ...policy.runtimeForgeUrls ?? []]).map(url => derived(url, policy, policy.forge));
  return {
    ploegd: [
      { to: policy.database?.peers?.length ? policy.database.peers : [{ podSelector: {} }], ports: [{ protocol: 'TCP', port: Number(policy.database?.port) || databasePort }] },
      ...usable([gatewayUrl]).map(url => derived(url, policy, policy.gateway)),
      ...forges,
      ...(callsKubernetes ? [{ ...(policy.kubernetesApi?.peers?.length ? { to: policy.kubernetesApi.peers } : {}), ports: policy.kubernetesApi?.ports ?? kubernetesPorts }] : []),
      ...policy.ploegd?.extraEgress ?? [],
    ],
    workers: [...forges, ...workerEgress],
  };
}

const peersTo = ({ namespace, addresses }: Destination): Peer[] => namespace !== undefined ? [{ namespaceSelector: { matchLabels: { [namespaceLabel]: namespace } } }]
  : addresses.some(address => inside(address, [...privateRanges, ...nodeLocalRanges])) ? addresses.map(address => ({ ipBlock: { cidr: `${address}/${isIP(address) === 6 ? 128 : 32}` } }))
    : [{ ipBlock: { cidr: everywhere, except: [...privateRanges, ...nodeLocalRanges] } }];
const flow = (value: unknown): string => Array.isArray(value) ? `[${value.map(flow).join(', ')}]`
  : value && typeof value === 'object' ? `{${Object.entries(value).map(([key, entry]) => `${key}: ${flow(entry)}`).join(', ')}}` : String(value);
const listed = (names: string[]) => [...new Set(names)].join(', ').replace(/, ([^,]*)$/, ' and $1');
const callers = (fences: Fence[]) => listed(fences.map(({ who }) => who));

/**
 * Compares the NetworkPolicies the values lead to with where each address leads. The other checks call from a pod
 * that no policy selects, so they pass for an address that Ploeg, its workers or an agent workspace may not call.
 */
export async function checkFences(values: FenceValues, reach: ReachValues, read: ReadCredential, resolve: Resolve = lookupAll): Promise<Finding[]> {
  const { namespace, workspaceNamespace, workspaceEgress, connectedForgeUrls, ploeg } = values;
  const fences: Fence[] = [];
  const at = (address: string, from: string) => { const url = new URL(address); return destination(url.hostname, portOf(url), from, resolve); };
  const setPeers = (value: string, to: Destination) => `Set ${value}.peers: ${flow(peersTo(to))}`;
  const addRule = (value: string, to: Destination) => `Add to ${value}: ${flow({ to: peersTo(to), ports: [{ protocol: 'TCP', port: to.port }] })}`;

  if (ploeg) {
    const { ploegd, workers } = ploegEgress(ploeg, reach.gateway?.url);
    const address = await databaseAddress(reach, read);
    if (address) {
      const to = await destination(address.hostname, Number(address.port) || databasePort, namespace, resolve);
      const port = to.port === (Number(ploeg.policy.database?.port) || databasePort) ? '' : `, and ploeg.networkPolicy.database.port: ${to.port}`;
      fences.push({ who: 'Ploeg', from: namespace, rules: ploegd, to, fix: `${setPeers('ploeg.networkPolicy.database', to)}${port}` });
    }
    for (const url of usable([reach.gateway?.url])) {
      const to = await at(url, namespace);
      fences.push({ who: 'Ploeg', from: namespace, rules: ploegd, to, fix: setPeers('ploeg.networkPolicy.gateway', to) });
    }
    for (const url of usable([ploeg.personKeysUrl])) {
      const to = await at(url, namespace);
      fences.push({ who: 'Ploeg', from: namespace, rules: ploegd, to, fix: addRule('ploeg.networkPolicy.ploegd.extraEgress', to) });
    }
    const opened = new Set(usable([...ploeg.forgeUrls, ...ploeg.policy.runtimeForgeUrls ?? []]).map(url => new URL(url).origin));
    const forges = usable([...ploeg.forgeUrls, ...connectedForgeUrls]);
    for (const url of forges) {
      const to = await at(url, ploeg.workerNamespace);
      const { origin } = new URL(url);
      const listing = opened.has(origin) ? '' : `Add ${origin} to ploeg.networkPolicy.runtimeForgeUrls`;
      const needsPeers = !allows(derived(url, ploeg.policy, ploeg.policy.forge), to, ploeg.workerNamespace);
      const others = forges.length > 1 ? '. These peers replace the rule of every forge, so name one for each' : '';
      const peers = needsPeers ? `${setPeers('ploeg.networkPolicy.forge', to)}${others}` : '';
      const fix = [listing, peers].filter(Boolean).join('. ');
      fences.push({ who: 'Ploeg', from: namespace, rules: ploegd, to, fix }, { who: 'Ploeg\'s workers', from: ploeg.workerNamespace, rules: workers, to, fix });
    }
  }
  const cloned = [...reach.repositories.map(({ url }) => url), ...connectedForgeUrls.map(url => `${url}/`)].map(url => fetchedFrom(url, reach.gitRewrites));
  for (const url of new Set(usable([reach.inferenceUrl, ...cloned]).map(address => new URL(address).origin))) {
    const to = await at(url, workspaceNamespace);
    fences.push({ who: 'agent workspaces', from: workspaceNamespace, rules: workspaceEgress, to, fix: addRule('workspaceEgress', to) });
  }

  const judged = fences.filter(({ to }) => to.addresses.length > 0);
  const destinations = judged.map(({ to }) => to);
  const closed = judged.filter(({ rules, to, from }) => !rules.some(rule => allows(rule, to, from, destinations)));
  if (closed.length) return [...new Set(closed.map(({ fix }) => fix))].map(fix => {
    const same = closed.filter(fence => fence.fix === fix);
    const { host, port, namespace: home, addresses } = same[0].to;
    const place = home === undefined ? addresses.join(', ') : `in namespace ${home}`;
    return { status: 'FAIL', subject: 'NetworkPolicy rules', found: `${callers(same).replace(/^./, first => first.toUpperCase())} may not call ${host} (${place}) on port ${port}: no rule of these values covers it.`, fix: `${fix}.` };
  });
  return judged.length ? [{ status: 'PASS', subject: 'NetworkPolicy rules', found: `They let ${callers(judged)} call ${listed(judged.map(({ to }) => to.host))}.` }] : [];
}
