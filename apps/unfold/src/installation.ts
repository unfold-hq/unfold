import { readFileSync } from 'node:fs';
import { isCollection, isMap, isScalar, LineCounter, parseDocument, type Document, type Node } from 'yaml';
import { forgeAddressRefusal } from './forge-address.ts';
import { schemaProblems, type Schema, type SchemaProblem } from './config-schema.ts';

/** A Ploeg Team, and what it may spend. */
export type InstallationTeam = { name: string; taskBudgetUsd: number; dailyCapUsd: number };

/** The settings file a person writes for a fresh installation, with every default filled in. */
export type Installation = {
  url: string;
  webhookUrl: string;
  ingress: false | { className: string; tlsSecret: string; namespace?: string };
  signIn: {
    issuer: string; clientId: string; name: string; scopes: string[];
    groups: { claim: string; admin: string; operator: string; viewer: string };
    tokenExchange: { url: string; clientId: string; audience: string; issuer?: string; keysUrl?: string };
  };
  models: { gateway: string; names: string[] };
  team: InstallationTeam;
  moreTeams: InstallationTeam[];
  agents: { image: string; runtimeClass: string; storageClass?: string };
  connect: { github: boolean; gitlab?: string; clickup: boolean };
  connectionStore: { kubernetesNamespace?: string; openbao?: { address: string; role: string; authMount: string; kvMount: string; pathPrefix: string } };
  database: { secret: string; namespace?: string };
  backup?: { bucket: string; region: string; prefix: string };
};

/** One thing wrong in the settings file: its line, the setting as a dotted path and what is wrong, in words. */
export type InstallationProblem = { line: number; setting: string; message: string };

/** Everything wrong in one settings file, in the order of its lines. */
export class InstallationError extends Error {
  readonly problems: readonly InstallationProblem[];
  constructor(problems: readonly InstallationProblem[]) {
    super(`The settings file has ${problems.length === 1 ? 'a problem' : `${problems.length} problems`}:\n${problems.map(problem => `  line ${problem.line}: ${problem.setting ? `${problem.setting} ` : ''}${problem.message}`).join('\n')}`);
    this.name = 'InstallationError';
    this.problems = problems;
  }
}

/** The settings file's schema, `docs/contracts/installation.v1.schema.json`. */
export const installationSchema = (): Schema => JSON.parse(readFileSync(new URL('../docs/contracts/installation.v1.schema.json', import.meta.url), 'utf8')) as Schema;

/** The agent image of the Ploeg this Unfold is built with, by digest, as `scripts/ploeg-contract.py pin` records it. */
const releasedAgentImage = (): string => (JSON.parse(readFileSync(new URL('../ploeg-release.json', import.meta.url), 'utf8')) as { agentImage: string }).agentImage;

/** The namespace of the agent workspaces, the Unfold chart's default. */
export const workspaceNamespace = 'unfold-workspaces';

const plainObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const segments = (pointer: string): string[] => pointer.split('/').slice(1).map(part => part.replaceAll('~1', '/').replaceAll('~0', '~'));
const dotted = (pointer: string): string => segments(pointer).reduce((path, part) => /^[0-9]+$/.test(part) ? `${path}[${part}]` : path ? `${path}.${part}` : part, '');

function withDefaults(schema: Schema, value: unknown): unknown {
  if (Array.isArray(value) && plainObject(schema.items)) return value.map(item => withDefaults(schema.items as Schema, item));
  if (!plainObject(value) || !plainObject(schema.properties)) return value;
  const filled: Record<string, unknown> = { ...value };
  for (const [key, property] of Object.entries(schema.properties as Record<string, Schema>)) {
    if (filled[key] === undefined && property.default !== undefined) filled[key] = structuredClone(property.default);
    if (filled[key] !== undefined) filled[key] = withDefaults(property, filled[key]);
  }
  return filled;
}

function lineOf(document: Document, counter: LineCounter, pointer: string): number {
  let node = document.contents as Node | null;
  let offset = node?.range?.[0] ?? 0;
  for (const part of segments(pointer)) {
    if (!isCollection(node)) break;
    if (isMap(node)) {
      const pair = node.items.find(item => isScalar(item.key) && String(item.key.value) === part);
      if (!pair) break;
      offset = (pair.key as Node).range?.[0] ?? offset;
      node = pair.value as Node | null;
    } else {
      node = (node.items[Number(part)] ?? null) as Node | null;
      offset = node?.range?.[0] ?? offset;
    }
  }
  return counter.linePos(offset).line;
}

const text = (value: unknown, ...path: string[]): string | undefined => {
  let at: unknown = value;
  for (const part of path) at = plainObject(at) ? at[part] : undefined;
  return typeof at === 'string' ? at : undefined;
};
const hostOf = (address: string | undefined): string | undefined => { try { return address ? new URL(address).hostname.toLowerCase() : undefined; } catch { return undefined; } };
const loopback = (host: string): boolean => host === 'localhost' || host.endsWith('.localhost') || /^127\./.test(host) || host === '[::1]' || host === '0.0.0.0';
const insideOnly = (host: string): boolean => loopback(host) || !host.includes('.') || /\.(svc|local|internal|lan|home|test|invalid)$/.test(host) || /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.|169\.254\.)/.test(host);

/** What no single setting shows: settings that contradict each other, or that name an address nobody could reach. */
function contradictions(settings: Record<string, unknown>): SchemaProblem[] {
  const found: SchemaProblem[] = [];
  const add = (path: string, message: string) => { found.push({ path, message }); };
  const connect = plainObject(settings.connect) ? settings.connect : undefined;
  const teams = [{ at: 'team', team: settings.team }, ...(Array.isArray(settings.moreTeams) ? settings.moreTeams : []).map((team: unknown, index) => ({ at: `moreTeams/${index}`, team }))]
    .flatMap(({ at, team }) => plainObject(team) ? [{ at, team }] : []);
  const store = plainObject(settings.connectionStore) ? settings.connectionStore : {};

  for (const path of ['url', 'webhookUrl', 'signIn.issuer', 'signIn.tokenExchange.url', 'signIn.tokenExchange.issuer', 'signIn.tokenExchange.keysUrl', 'models.gateway', 'connect.gitlab', 'connectionStore.openbao.address']) {
    const host = hostOf(text(settings, ...path.split('.')));
    if (host && loopback(host)) add(`/${path.replaceAll('.', '/')}`, `must not be ${host}: inside the cluster that is the pod itself`);
  }
  const gitlab = text(settings, 'connect', 'gitlab');
  const gitlabHost = hostOf(gitlab);
  const refusal = gitlab && gitlabHost && !loopback(gitlabHost) ? forgeAddressRefusal(gitlab) : null;
  if (refusal) add('/connect/gitlab', `must be ${refusal.needs}, because Unfold adds repositories from no other GitLab: ${refusal.found}`);
  const webhookHost = hostOf(text(settings, 'webhookUrl'));
  if (webhookHost && !loopback(webhookHost) && insideOnly(webhookHost) && (connect?.github === true || connect?.clickup === true)) add('/webhookUrl', `must be reachable from the internet, because GitHub and ClickUp deliver their webhooks there, and ${webhookHost} is not`);
  if (webhookHost && webhookHost === hostOf(text(settings, 'url')) && plainObject(settings.ingress)) add('/webhookUrl', 'must be another host than url: the Ingress for url sends every path of its host to Unfold, so no webhook would reach Ploeg');

  const issuer = text(settings, 'signIn', 'issuer');
  if (issuer?.includes('/.well-known/')) add('/signIn/issuer', 'must be the issuer itself, without /.well-known/openid-configuration');
  const authentik = /^(https:\/\/[^/]+)\/application\/o\/[^/]+\/?$/.exec(issuer ?? '');
  if (authentik && plainObject(settings.signIn) && plainObject(settings.signIn.tokenExchange) && settings.signIn.tokenExchange.issuer === undefined) add('/signIn/tokenExchange/issuer', `is required with authentik, which never gives the exchanged token the issuer of the sign-in: name ${authentik[1]}/ when the provider of the exchanged token uses the global issuer, or ${authentik[1]}/application/o/<its slug>/ when it has its own`);

  if (connect && connect.github !== true && connect.gitlab === undefined) add('/connect', 'must allow a forge: set github to true, or gitlab to its address');
  for (const [index, { at, team }] of teams.entries()) {
    if (typeof team.taskBudgetUsd === 'number' && typeof team.dailyCapUsd === 'number' && team.taskBudgetUsd > team.dailyCapUsd) add(`/${at}/taskBudgetUsd`, `must not be above ${dotted(`/${at}/dailyCapUsd`)} (${team.dailyCapUsd}), or Ploeg would never start a task`);
    if (team.name !== undefined && teams.findIndex(({ team: { name } }) => name === team.name) < index) add(`/${at}/name`, `must be another name than ${team.name}, which an earlier Team has`);
  }
  if (Object.keys(store).length !== 1) add('/connectionStore', 'must name one store: kubernetesNamespace or openbao');
  if (store.kubernetesNamespace === workspaceNamespace) add('/connectionStore/kubernetesNamespace', `must not be ${workspaceNamespace}: agent code runs there`);
  return found;
}

/** Reads a settings file. Throws one {@link InstallationError} that lists everything wrong in it. */
export function readInstallation(source: string): Installation {
  const counter = new LineCounter();
  const document = parseDocument(source, { lineCounter: counter, prettyErrors: false });
  if (document.errors.length) throw new InstallationError(document.errors.map(error => ({ line: counter.linePos(error.pos[0]).line, setting: '', message: `is not valid YAML: ${error.message}` })));
  const settings: unknown = document.toJS();
  if (!plainObject(settings)) throw new InstallationError([{ line: 1, setting: '', message: 'must hold settings; print an example to start from with --example' }]);
  const schema = installationSchema();
  const filled = withDefaults(schema, settings) as Record<string, unknown>;
  const found = schemaProblems(schema, settings);
  for (const problem of contradictions(filled)) if (!found.some(known => known.path === problem.path)) found.push(problem);
  if (found.length) throw new InstallationError(found.map(({ path, message }) => ({ line: lineOf(document, counter, path), setting: dotted(path), message })).sort((a, b) => a.line - b.line));
  const complete = filled as Installation;
  return { ...complete, agents: { ...complete.agents, image: complete.agents.image ?? releasedAgentImage() } };
}
