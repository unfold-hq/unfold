import { connect } from 'node:net';
import { deliveryPublishers, findDeliveryPublisher } from './delivery-publishers/index.ts';
import { underAddress } from './delivery-publishers/shared.ts';
import { modelsWithoutPrice } from './gateway-prices.ts';
import type { Finding } from './preflight.ts';
import type { KubernetesClient } from './runtime/kubernetes.ts';

type Credential = { namespace: string; name: string; key: string };
type Forge = { value: string; kind: string; url: string; token?: Credential };

/** The addresses the values name and the Secret keys that open them, at the paths a person sets them. */
export type ReachValues = {
  gateway?: { url: string; key: Credential };
  inferenceUrl?: string;
  models: { value: string; alias: string }[];
  issuers: { value: string; url: string }[];
  forges: Forge[];
  repositories: { id: string; url: string; baseBranch: string }[];
  repositoryCredential?: { namespace: string; name: string };
  gitRewrites: { url: string; insteadOf: string }[];
  database?: Credential;
  /** Where KEDA counts the waiting Runs. Absent when Ploeg's workers start without KEDA. */
  scaler?: { host: string; port: string; dbName: string };
};

/** Reads one credential for one request. `undefined` when the Secret or its key is missing, which the check of the Secrets reports. */
export type ReadCredential = (credential: Credential) => Promise<string | undefined>;

type Refusal = { failure: string; fix: string };
type Answer = { status: number; text: string } | Refusal;

const timeoutMs = 5_000;
const largestAnswer = 2 * 1024 * 1024;
const shownAliases = 12;
const oldestGateway = [1, 103, 0];
const checkedRepositories = 20;

const pass = (subject: string, found: string): Finding => ({ status: 'PASS', subject, found });
const fail = (subject: string, found: string, fix: string): Finding => ({ status: 'FAIL', subject, found, fix });
const warn = (subject: string, found: string, fix: string): Finding => ({ status: 'WARN', subject, found, fix });
const printable = (text: string) => text.replace(/[^\x20-\x7e]/g, '').slice(0, 200);
const shown = (url: string) => { const { origin, pathname } = new URL(url); return printable(`${origin}${pathname === '/' ? '' : pathname}`); };
const parsed = (text: string): any => { try { return JSON.parse(text); } catch { return undefined; } };
const gatewayValue = 'ploeg.executor.litellm.adminUrl';
const inferenceValue = 'config.litellm.baseUrl';
const repositoryValue = ({ id }: { id: string }) => `config.repositories[${printable(id)}]`;
const openRoute = 'Correct the address, or let pods in this namespace reach it.';
const trustedCertificate = 'Give it a certificate from a public authority, or run images of Unfold, Ploeg and Ploeg\'s workers that trust yours.';

function refusal(error: any, host: string, route = openRoute): Refusal {
  const code = String(error?.cause?.code ?? error?.code ?? error?.name ?? '');
  if (/ENOTFOUND|EAI_AGAIN/.test(code)) return { failure: `${host} has no address in this cluster's DNS`, fix: 'Correct the address, or add the name to the DNS this cluster asks.' };
  if (code === 'ECONNREFUSED') return { failure: `${host} refuses the connection`, fix: route };
  if (code === 'CERT_HAS_EXPIRED') return { failure: `The certificate of ${host} has expired`, fix: 'Renew the certificate.' };
  if (code === 'ERR_TLS_CERT_ALTNAME_INVALID') return { failure: `The certificate of ${host} is for another name`, fix: 'Correct the address, or give it a certificate for this name.' };
  if (/CERT|SELF_SIGNED|UNABLE_TO|ERR_TLS|SSL/.test(code)) return { failure: `${host} shows a certificate this image does not trust (${printable(code)})`, fix: trustedCertificate };
  if (/Timeout|TIMEOUT/.test(code)) return { failure: `${host} did not answer within ${timeoutMs / 1000} seconds, which a firewall or NetworkPolicy can cause`, fix: route };
  return { failure: `${host} did not answer (${printable(code) || 'unknown error'})`, fix: route };
}

async function get(url: string, headers: Record<string, string> = {}): Promise<Answer> {
  try {
    const response = await fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body ?? []) {
      size += chunk.length;
      if (size > largestAnswer) break;
      chunks.push(chunk);
    }
    return { status: response.status, text: Buffer.concat(chunks).toString('utf8') };
  } catch (error) { return refusal(error, new URL(url).host); }
}

const olderThan = (version: string, floor: number[]) => {
  const parts = version.split(/[.-]/).slice(0, 3).map(Number);
  const index = floor.findIndex((part, at) => parts[at] !== part);
  return index >= 0 && parts[index] < floor[index];
};

async function modelGateway(values: ReachValues, { url, key }: NonNullable<ReachValues['gateway']>, read: ReadCredential): Promise<Finding[]> {
  const subject = gatewayValue;
  const readiness = await get(underAddress(url, '/health/readiness'));
  if ('failure' in readiness) return [fail(subject, `${readiness.failure}.`, readiness.fix)];
  const state = parsed(readiness.text);
  if (typeof state?.db !== 'string') return [fail(subject, `${shown(url)} answers HTTP ${readiness.status} to /health/readiness, not as a LiteLLM gateway does.`, 'Set it to the root address of LiteLLM, without /v1.')];
  if (state.db !== 'connected') return [fail(subject, `LiteLLM answers, and its database is "${printable(state.db)}". Ploeg creates a key there for every Run.`, 'Give LiteLLM a PostgreSQL database (DATABASE_URL).')];
  const credential = await read(key);
  if (!credential) return [pass(subject, `LiteLLM answers at ${shown(url)}, with its database.`)];
  const headers = { authorization: `Bearer ${credential}` };
  const [details, keys, served, described] = await Promise.all(['/health/readiness/details', '/key/list?page=1&size=1', '/v1/models', '/model/info'].map(path => get(underAddress(url, path), headers)));
  if ('failure' in keys || keys.status !== 200) return [fail(subject, `LiteLLM does not let the key in Secret ${key.name} manage keys (${'failure' in keys ? keys.failure : `HTTP ${keys.status}`}).`, `Put LiteLLM's master key in key ${key.key} of Secret ${key.name}.`)];
  const version = String(state.litellm_version ?? ('text' in details ? parsed(details.text)?.litellm_version : undefined) ?? '');
  const floor = oldestGateway.join('.');
  const gateway = version && olderThan(version, oldestGateway)
    ? fail(subject, `LiteLLM is ${printable(version)}; Ploeg needs ${floor} or later.`, `Upgrade LiteLLM to ${floor} or later.`)
    : pass(subject, `LiteLLM ${printable(version) || 'of an unknown version'} answers with its database and accepts the key in Secret ${key.name}.`);
  return [gateway, ...models(values, served), ...prices(values, described)];
}

function models(values: ReachValues, served: Answer): Finding[] {
  const list = 'text' in served && served.status === 200 ? parsed(served.text)?.data : undefined;
  if (!Array.isArray(list)) return [];
  const aliases = list.map((model: any) => printable(String(model?.id)));
  const offered = aliases.length > shownAliases ? `${aliases.slice(0, shownAliases).join(', ')} and ${aliases.length - shownAliases} more` : aliases.join(', ') || 'none';
  const missing = values.models.filter(({ alias }) => !aliases.includes(alias));
  if (missing.length) return missing.map(({ value, alias }) => fail(value, `The gateway has no model ${printable(alias)}. It has: ${offered}.`, 'Name one of these models, or add this one to LiteLLM.'));
  return values.models.length ? [pass('Models', `The gateway has ${[...new Set(values.models.map(({ alias }) => printable(alias)))].join(', ')}.`)] : [];
}

function prices(values: ReachValues, described: Answer): Finding[] {
  const listed = 'text' in described && described.status === 200 ? parsed(described.text)?.data : undefined;
  if (!Array.isArray(listed)) return [];
  const named = new Map<string, string>();
  for (const { value, alias } of values.models) for (const model of modelsWithoutPrice(listed, alias)) if (!named.has(model)) named.set(model, value);
  return [...named].map(([model, value]) => warn(value, `The gateway has no price for ${printable(model)}. It counts what an agent does there as US$ 0, so no budget in dollars stops it.`, 'Give this model input_cost_per_token and output_cost_per_token in LiteLLM. Set both to 0 if it is free.'));
}

async function inference(url: string): Promise<Finding[]> {
  const subject = inferenceValue;
  const answer = await get(underAddress(url, '/models'));
  if ('failure' in answer) return [fail(subject, `${answer.failure}.`, answer.fix)];
  if ([200, 401, 403].includes(answer.status)) return [pass(subject, `${shown(url)} answers from this namespace. Agent workspaces reach it through workspaceEgress.`)];
  return [fail(subject, `${shown(url)} answers HTTP ${answer.status} to /models.`, 'Set it to the address of the gateway that ends in /v1.')];
}

async function issuer({ value, url }: ReachValues['issuers'][number]): Promise<Finding> {
  const answer = await get(underAddress(url, '/.well-known/openid-configuration'));
  if ('failure' in answer) return fail(value, `${answer.failure}.`, answer.fix);
  const discovery = answer.status === 200 ? parsed(answer.text) : undefined;
  if (typeof discovery?.issuer !== 'string') return fail(value, `${shown(url)} answers HTTP ${answer.status} to /.well-known/openid-configuration, without an issuer.`, 'Copy the issuer from the provider\'s OpenID configuration.');
  if (discovery.issuer.replace(/\/$/, '') !== url.replace(/\/$/, '')) return fail(value, `The provider calls itself ${printable(discovery.issuer)}.`, `Set ${value}: ${printable(discovery.issuer)}`);
  return pass(value, `${shown(url)} answers and names the same issuer.`);
}

async function forge({ value, kind, url, token }: Forge, read: ReadCredential): Promise<Finding> {
  const credential = token && await read(token);
  const adapter = findDeliveryPublisher(kind);
  if (!adapter) return fail(value, `Unfold knows no forge called ${printable(kind)}.`, `Use one of ${deliveryPublishers().map(known => known.kind).join(', ')}.`);
  const request = adapter.accountRequest(url, credential ?? '');
  const answer = await get(request.url, credential ? request.headers : {});
  if ('failure' in answer) return fail(value, `${answer.failure}.`, answer.fix);
  if (!credential) return answer.status < 500 ? pass(value, `${shown(url)} answers.`) : fail(value, `${shown(url)} answers HTTP ${answer.status}.`, openRoute);
  if (answer.status === 200 || answer.status === 403) return pass(value, `${shown(url)} answers and knows the token in Secret ${token!.name}.`);
  if (answer.status === 401) return fail(value, `${shown(url)} refuses the token in Secret ${token!.name}.`, `Put a valid token in key ${token!.key} of that Secret.`);
  return fail(value, `${shown(url)} answers HTTP ${answer.status} to ${new URL(request.url).pathname}, not as ${adapter.label} does.`, `Set ${value} to the root address of the forge.`);
}

/** Where git clones `url` from, after the longest rewrite that fits. */
export function fetchedFrom(url: string, rewrites: ReachValues['gitRewrites']): string {
  const longest = rewrites.filter(({ insteadOf }) => url.startsWith(insteadOf)).sort((one, other) => other.insteadOf.length - one.insteadOf.length)[0];
  return longest ? `${longest.url}${url.slice(longest.insteadOf.length)}` : url;
}

async function repository({ id, url, baseBranch }: ReachValues['repositories'][number], values: ReachValues, read: ReadCredential): Promise<Finding> {
  const subject = repositoryValue({ id });
  const source = fetchedFrom(url, values.gitRewrites);
  const secret = values.repositoryCredential;
  const [username, password] = secret ? await Promise.all(['username', 'password'].map(key => read({ ...secret, key }))) : [];
  const answer = await get(underAddress(source, '/info/refs?service=git-upload-pack'), username && password ? { authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}` } : {});
  if ('failure' in answer) return fail(subject, `${answer.failure}.`, answer.fix);
  const account = username && password ? `the account in Secret ${secret!.name}` : 'an anonymous reader';
  if (answer.status !== 200 || !answer.text.includes('service=git-upload-pack')) return fail(subject, `${shown(source)} answers HTTP ${answer.status} to ${account}, so git cannot clone it.`, 'Correct the URL, or give an account that may read this repository in workspaceGitSecretName.');
  if (!answer.text.includes(` refs/heads/${baseBranch}\n`)) return fail(subject, `${shown(source)} can be read and has no branch ${printable(baseBranch)}.`, 'Set baseBranch to the branch work starts from. An empty repository needs a first commit.');
  return pass(subject, `${account.replace(/^./, first => first.toUpperCase())} can read ${shown(source)} and its branch ${printable(baseBranch)}.`);
}

const clusterName = (host: string) => host.toLowerCase().replace(/\.$/, '').replace(/\.svc(\.cluster\.local)?$/, '').split('.');

function sameServer(one: string, other: string): boolean {
  const [shorter, longer] = [clusterName(one), clusterName(other)].sort((left, right) => left.length - right.length);
  return shorter.every((label, at) => label === longer[at]);
}

function scaler({ host, port, dbName }: NonNullable<ReachValues['scaler']>, address: URL): Finding {
  const uriPort = address.port || '5432';
  const uriDatabase = decodeURIComponent(address.pathname.slice(1) || address.username);
  const read = printable(`${host}:${port}/${dbName}`);
  const written = printable(`${address.hostname}:${uriPort}/${uriDatabase}`);
  const found = `KEDA counts the waiting Runs in ${read}, and Ploeg keeps them in ${written}.`;
  if (!sameServer(host, address.hostname) || port !== uriPort) return warn('ploeg.executor.scaler.host', `${found} If these are two databases, no worker starts and nothing reports it.`, 'Give host and port the values of the connection URI, unless both lead to the same database.');
  if (dbName !== uriDatabase) return fail('ploeg.executor.scaler.dbName', found, `Set ploeg.executor.scaler.dbName: ${printable(uriDatabase)}`);
  return pass('ploeg.executor.scaler', 'KEDA counts the waiting Runs in the database Ploeg uses. Its password is not tried.');
}

/** The connection URI Ploeg gets. `undefined` without a Secret, `null` when its value is no PostgreSQL URI. */
export async function databaseAddress(values: Pick<ReachValues, 'database'>, read: ReadCredential): Promise<URL | null | undefined> {
  const credential = (values.database && await read(values.database))?.trim();
  if (!credential) return undefined;
  const address = URL.canParse(credential) ? new URL(credential) : undefined;
  return address?.hostname && /^postgres(ql)?:$/.test(address.protocol) ? address : null;
}

async function database(values: ReachValues, read: ReadCredential): Promise<Finding[]> {
  const address = await databaseAddress(values, read);
  if (address === undefined) return [];
  const subject = 'ploeg.database.existingSecret';
  if (!address) return [fail(subject, `Key ${values.database!.key} of Secret ${values.database!.name} is not a postgresql:// connection URI.`, 'Store the URI as postgresql://user:password@host:5432/database.')];
  const port = Number(address.port || 5432);
  const host = printable(`${address.hostname}:${port}`);
  const route = 'Correct the host in the connection URI, or let pods in this namespace reach PostgreSQL.';
  const refused = await new Promise<Refusal | undefined>(done => {
    const socket = connect({ host: address.hostname.replace(/^\[|\]$/g, ''), port, timeout: timeoutMs });
    const settle = (outcome?: Refusal) => { socket.destroy(); done(outcome); };
    socket.once('connect', () => settle()).once('timeout', () => settle(refusal({ code: 'TIMEOUT' }, host, route))).once('error', error => settle(refusal(error, host, route)));
  });
  const connection = refused ? fail(subject, `${refused.failure}.`, refused.fix) : pass(subject, `PostgreSQL at ${host} takes connections. Its password is not tried.`);
  return values.scaler ? [connection, scaler(values.scaler, address)] : [connection];
}

/** Reads credentials from Secrets one at a time, when a check needs them. */
export function credentialReader(client: Pick<KubernetesClient, 'request'>): ReadCredential {
  return async ({ namespace, name, key }) => {
    try {
      const encoded = (await client.request(`/api/v1/namespaces/${namespace}/secrets/${name}`, 'GET', undefined, true))?.data?.[key];
      return encoded ? Buffer.from(encoded, 'base64').toString('utf8') : undefined;
    } catch { return undefined; }
  };
}

const addressed = async (value: string, url: string, check: () => Promise<Finding[]>) => /^https?:\/\//.test(url) && URL.canParse(url) ? check() : [fail(value, `${printable(url) || 'Empty'} is not an http:// or https:// address.`, 'Write the whole address, with its scheme.')];

/** Calls each service the values name from inside the cluster, with the credential the values give it, and reads only. A credential goes to its own service and nowhere else: redirects are not followed. */
export async function checkReach(values: ReachValues, read: ReadCredential): Promise<Finding[]> {
  const repositories = values.repositories.slice(0, checkedRepositories);
  const unchecked = values.repositories.length - repositories.length;
  const findings = await Promise.all([
    database(values, read),
    ...(values.gateway ? [addressed(gatewayValue, values.gateway.url, () => modelGateway(values, values.gateway!, read))] : []),
    ...(values.inferenceUrl ? [addressed(inferenceValue, values.inferenceUrl, () => inference(values.inferenceUrl!))] : []),
    ...values.issuers.map(one => addressed(one.value, one.url, async () => [await issuer(one)])),
    ...values.forges.map(one => addressed(one.value, one.url, async () => [await forge(one, read)])),
    ...repositories.map(one => addressed(repositoryValue(one), one.url, async () => [await repository(one, values, read)])),
  ]);
  return [...findings.flat(), ...(unchecked ? [warn('config.repositories', `${unchecked} more repositories are not checked.`, 'Open Settings, Connections in Unfold after the installation to check them.')] : [])];
}
