import { personTokenSettings } from './person-tokens.ts';
import { defaultWorkspaceRetentionDays } from './runtime/retention.ts';
import { readFileSync, existsSync, mkdirSync, chmodSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppConfig, ReadingModelSettings, RefinerModel, GitRewrite, Repository, Team, Placement, WorkspaceBackend } from './types.ts';
import { mcpHttpSettings } from './mcp-auth.ts';
import { isAgentHostOriginPattern } from './ahp/upgrade-auth.ts';
import { validateTaskSources } from './tasks.ts';
import { appCredentialFields } from './task-providers/index.ts';
import { reportSettings } from './reports.ts';
import { sentryTarget } from './error-reports.ts';
import { demoRefusesRealPloeg, validatePloeg } from './ploeg.ts';
import { validateCardRules } from './cards/settings.ts';
import { expectationKinds, expectationSettings } from '../public/core/expectations.js';
import { validateDeliveryConfig } from './delivery-config.ts';
import { notificationSettings } from './notify/settings.ts';
import { flagSettings, loadRegistry } from './flags.ts';
import { defaultJudgeModels } from './run-health/judge.ts';
import { acceptanceCalendarSettings } from './delivery-ledger.ts';
import { configuredOwnership, describeOwnership, ownership, repositoryKey, sameOwnership, type Ownership } from './tenancy.ts';
import { tenancySettings } from './tenant-scope.ts';
import { costExportReaderSettings } from './cost-export-readers.ts';
import { auditSettings } from './audit/settings.ts';
import { backupSettings } from './backup/settings.ts';
import { outboundEventsSettings } from './outbound/address.ts';
import { rateLimitSettings } from './rate-limits.ts';
import { trustedProxySettings } from './client-address.ts';
import { hstsSettings } from './security-headers.ts';
import { billingSettings } from './billing-export.ts';
import { billingExporters } from './billing-exporters.ts';
import { identitySettings } from './identity/settings.ts';
import { assertConfigFile, configSchema, deprecatedSettings } from './config-schema.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
export const defaultTeams: Team[] = [
  { id: 'delivery', name: 'Delivery team', description: 'An implementer makes the change. An independent reviewer checks the evidence.', roles: [
    { id: 'implementer', name: 'Implementer', mode: 'write', instruction: 'Implement the objective in the assigned repository. Make the smallest coherent change. Run the configured verification commands. Record actual results and unresolved risks. Do not merge or deploy. End with a concise summary.' },
    { id: 'reviewer', name: 'Reviewer', mode: 'read', instruction: 'Independently inspect the diff and verification evidence. Do not modify source or push. Return a verdict on its own line: VERDICT: approve, VERDICT: request_changes, or VERDICT: inconclusive. Approve only if the acceptance criteria are demonstrably satisfied. Explain concrete findings.' }
  ]},
  { id: 'investigation', name: 'Investigation team', description: 'An analyst investigates. A second reader challenges the findings.', roles: [
    { id: 'analyst', name: 'Analyst', mode: 'read', instruction: 'Investigate the objective without modifying source or pushing. Cite files and evidence. Identify what is verified and what remains uncertain. End with VERDICT: approve if the investigation is complete, otherwise VERDICT: inconclusive.' },
    { id: 'challenger', name: 'Challenger', mode: 'read', instruction: 'Review the investigation independently. Look for unsupported conclusions and overlooked constraints. Do not modify source. End with VERDICT: approve, VERDICT: request_changes, or VERDICT: inconclusive.' }
  ]}
];

function number(value: unknown, fallback: number, min: number, max: number, name: string): number {
  const parsed = value === undefined ? fallback : Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) throw new Error(`${name} must be between ${min} and ${max}`);
  return parsed;
}

const logFieldNames = ['namespace', 'pod', 'container'] as const;
function logsFieldNames(value: unknown): Partial<Record<(typeof logFieldNames)[number], string>> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.entries(value).some(([key, name]) => !(logFieldNames as readonly string[]).includes(key) || typeof name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name))) throw new Error('observability.logsFields maps namespace, pod and container to field names of the log store');
  return value;
}
function configuredUrl(value: string, name: string): string {
  const parsed = new URL(value);
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error(`${name} must be an HTTP(S) URL without embedded credentials`);
  return value.replace(/\/$/, '');
}

const oauthScopeToken = /^[!#-\[\]-~]{1,200}$/;

function oidcExchange(value: any): { audiences: string[]; match: 'subject' | 'email'; provision: boolean } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('auth.oidc.exchange must be an object');
  const unknown = Object.keys(value).find(key => !['audiences', 'match', 'provision'].includes(key));
  if (unknown) throw new Error(`auth.oidc.exchange.${unknown} is not a setting; it takes audiences, match and provision`);
  if (!Array.isArray(value.audiences) || !value.audiences.length || value.audiences.length > 20 || value.audiences.some((entry: unknown) => typeof entry !== 'string' || !/^[!-~]{1,300}$/.test(entry))) throw new Error('auth.oidc.exchange.audiences must list the 1 to 20 audiences whose tokens may be traded for an editor credential');
  const match = value.match ?? 'subject';
  if (match !== 'subject' && match !== 'email') throw new Error('auth.oidc.exchange.match must be subject or email');
  const provision = value.provision ?? false;
  if (typeof provision !== 'boolean') throw new Error('auth.oidc.exchange.provision must be true or false');
  if (provision && match !== 'subject') throw new Error('auth.oidc.exchange.provision needs match subject: only a token with the sub browser sign-in gets can create the account the browser would');
  return { audiences: [...new Set<string>(value.audiences)], match, provision };
}

function gitRewrites(value: unknown): GitRewrite[] {
  if (!Array.isArray(value) || value.length > 16) throw new Error('kubernetes.gitRewrites must list at most 16 { url, insteadOf } entries');
  return value.map((entry, index) => {
    const { url, insteadOf, ...rest } = (entry ?? {}) as Record<string, unknown>;
    const prefix = (item: unknown) => { if (typeof item !== 'string' || !item.endsWith('/')) return false; try { const parsed = new URL(item); return ['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password && !parsed.search && !parsed.hash; } catch { return false; } };
    if (Object.keys(rest).length || !prefix(url) || !prefix(insteadOf) || url === insteadOf) throw new Error(`kubernetes.gitRewrites[${index}] needs url and insteadOf, two different HTTP(S) URL prefixes ending in / without credentials`);
    return { url: url as string, insteadOf: insteadOf as string };
  });
}

function volumeDeleteAnnotations(value: unknown): Record<string, string> {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('kubernetes.volumeDeleteAnnotations must map annotation names to string values');
  const entries = Object.entries(value as Record<string, unknown>);
  const name = /^([a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*\/)?[A-Za-z0-9]([-A-Za-z0-9_.]{0,61}[A-Za-z0-9])?$/;
  if (entries.length > 8 || entries.some(([key, text]) => key.length > 316 || !name.test(key) || typeof text !== 'string' || text.length > 256)) throw new Error('kubernetes.volumeDeleteAnnotations must map at most 8 annotation names to string values');
  return Object.fromEntries(entries) as Record<string, string>;
}

const backendOrder: WorkspaceBackend[] = ['docker', 'kubernetes', 'local'];
const reservedEnvironment = /^(LITELLM_MASTER_KEY|LITELLM_ADMIN_URL|OPENCODE_SERVER_|UNFOLD_|PLOEG_|KUBERNETES_|DOCKER_HOST|BAO_TOKEN|VAULT_TOKEN|HOME|PATH)/;

function workspaceBackends(runtime: AppConfig['runtime'], explicitDefault: unknown): WorkspaceBackend[] {
  const declared = (runtime as { backends?: unknown }).backends;
  if (declared === undefined) return runtime.backend === 'external' ? [] : [runtime.backend];
  if (!Array.isArray(declared) || !declared.length || declared.some(item => !backendOrder.includes(item as WorkspaceBackend))) throw new Error('runtime.backends must list docker, kubernetes or local');
  const backends = [...new Set(declared as WorkspaceBackend[])];
  if (runtime.backend === 'external') throw new Error('An external OpenCode endpoint cannot be combined with managed workspace backends');
  if (explicitDefault === undefined) runtime.backend = backends[0];
  else if (!backends.includes(runtime.backend)) throw new Error('runtime.backend must be one of runtime.backends');
  return backends;
}

function agentEnvironmentNames(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 64 || value.some(name => typeof name !== 'string' || !/^[A-Z_][A-Z0-9_]{0,127}$/.test(name))) throw new Error('runtime.agentEnvironment must list uppercase environment variable names');
  for (const name of value as string[]) if (reservedEnvironment.test(name)) throw new Error(`runtime.agentEnvironment must not pass ${name} to agent workspaces`);
  return [...new Set(value as string[])];
}

function transportSetting(value: unknown, name: string): 'publish' | 'pull' {
  if (value === undefined) return 'publish';
  if (value !== 'publish' && value !== 'pull') throw new Error(`${name} must be publish or pull`);
  return value;
}

function dockerSettings(raw: unknown): NonNullable<AppConfig['docker']> {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (typeof value.image !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._\/:@-]{0,255}$/.test(value.image)) throw new Error('docker.image must name the agent image, for example unfold-agent:1.18.30');
  for (const key of ['socketPath', 'network', 'user']) if (value[key] !== undefined && (typeof value[key] !== 'string' || !(value[key] as string).length || (value[key] as string).length > 512)) throw new Error(`docker.${key} must be a non-empty string`);
  if (value.network !== undefined && !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(value.network as string)) throw new Error('docker.network must be a Docker network name');
  if (value.user !== undefined && !/^[0-9]{1,10}(:[0-9]{1,10})?$/.test(value.user as string)) throw new Error('docker.user must be a numeric uid or uid:gid');
  return {
    image: value.image, socketPath: value.socketPath as string | undefined, network: value.network as string | undefined, user: value.user as string | undefined,
    cpus: number(value.cpus, 2, 0.25, 64, 'docker.cpus'), memoryMb: number(value.memoryMb, 4096, 256, 262144, 'docker.memoryMb'), pidsLimit: number(value.pidsLimit, 512, 32, 65536, 'docker.pidsLimit'),
    gatewayUrl: value.gatewayUrl === undefined ? undefined : configuredUrl(String(value.gatewayUrl), 'docker.gatewayUrl'),
    transport: transportSetting(value.transport, 'docker.transport'),
    relayUrl: value.relayUrl === undefined ? undefined : configuredUrl(String(value.relayUrl), 'docker.relayUrl'),
    provisionTimeoutMs: number(value.provisionTimeoutMs, 180_000, 5_000, 3_600_000, 'docker.provisionTimeoutMs'),
  };
}

/**
 * Validates the binder and pack settings: `backfillPeriods`, how many closed periods before a person's first visit
 * their packs reach back (0–12; 1 by default, 4 in the demo), and `teams`, a sprint per Team (`lengthDays` 7–42 and
 * an `anchor` date on which a sprint starts) in place of the ISO week.
 */
const gatewayName = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;

function validateRepositoryMcp(value: unknown, repositoryId: string): void {
  const invalid = () => new Error(`Repository ${repositoryId} mcp requires litellmTeamId and 1–16 unique accessGroups, and nothing else`);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  const { litellmTeamId, accessGroups, ...rest } = value as Record<string, unknown>;
  if (Object.keys(rest).length || typeof litellmTeamId !== 'string' || !gatewayName.test(litellmTeamId)) throw invalid();
  if (!Array.isArray(accessGroups) || !accessGroups.length || accessGroups.length > 16 || new Set(accessGroups).size !== accessGroups.length || accessGroups.some(group => typeof group !== 'string' || !gatewayName.test(group))) throw invalid();
}

export function validateCards(raw: unknown, mode: AppConfig['mode']): NonNullable<AppConfig['cards']> {
  const value = raw === undefined ? {} : raw;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('cards must be an object');
  const data = value as Record<string, unknown>;
  if (Object.keys(data).some(key => !['backfillPeriods', 'teams', 'publishPullRequestComment', 'rules'].includes(key))) throw new Error('cards accepts backfillPeriods, teams, publishPullRequestComment and rules');
  if (data.publishPullRequestComment !== undefined && typeof data.publishPullRequestComment !== 'boolean') throw new Error('cards.publishPullRequestComment must be true or false');
  const rules = validateCardRules(data.rules);
  const backfillPeriods = number(data.backfillPeriods, mode === 'demo' ? 4 : 1, 0, 12, 'cards.backfillPeriods');
  if (!Number.isInteger(backfillPeriods)) throw new Error('cards.backfillPeriods must be a whole number');
  const teams: Record<string, { lengthDays: number; anchor: string }> = {};
  if (data.teams !== undefined) {
    if (!data.teams || typeof data.teams !== 'object' || Array.isArray(data.teams) || Object.keys(data.teams).length > 50) throw new Error('cards.teams must map at most 50 Teams to a sprint');
    for (const [team, sprint] of Object.entries(data.teams as Record<string, unknown>)) {
      if (!/^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,99}$/.test(team) || team.includes('~')) throw new Error('cards.teams keys must be Team names');
      const rule = (sprint && typeof sprint === 'object' && !Array.isArray(sprint) ? sprint : {}) as Record<string, unknown>;
      const lengthDays = number(rule.lengthDays, Number.NaN, 7, 42, `cards.teams.${team}.lengthDays`);
      if (!Number.isInteger(lengthDays)) throw new Error(`cards.teams.${team}.lengthDays must be a whole number of days`);
      const anchor = typeof rule.anchor === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(rule.anchor) ? Date.parse(`${rule.anchor}T00:00:00Z`) : Number.NaN;
      if (!Number.isFinite(anchor) || new Date(anchor).toISOString().slice(0, 10) !== rule.anchor) throw new Error(`cards.teams.${team}.anchor must be a date such as 2026-09-28`);
      teams[team] = { lengthDays, anchor: rule.anchor as string };
    }
  }
  return { backfillPeriods, teams, ...(data.publishPullRequestComment === true ? { publishPullRequestComment: true } : {}), ...(data.rules !== undefined ? { rules } : {}) };
}

/**
 * Checks the `judgement` block (RFC-0009): per Team, the Work Kind expectations it pins over the defaults in
 * public/core/expectations.js, as `teams.<team>.expectations.<kind>.<setting>`. Minutes are 1 to 600, cycles 1 to 50.
 */
export function judgementSettings(raw: unknown): NonNullable<AppConfig['judgement']> {
  if (raw === undefined) return { teams: {} };
  const object = (value: unknown, path: string) => { if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${path} must be an object`); return value as Record<string, unknown>; };
  const value = object(raw, 'judgement');
  for (const key of Object.keys(value)) if (key !== 'teams') throw new Error(`judgement.${key} is not a setting`);
  const teams: NonNullable<AppConfig['judgement']>['teams'] = {};
  for (const [team, rule] of Object.entries(object(value.teams ?? {}, 'judgement.teams'))) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,127}$/.test(team)) throw new Error(`judgement.teams.${team} is not a Team name`);
    const entry = object(rule, `judgement.teams.${team}`);
    for (const key of Object.keys(entry)) if (key !== 'expectations') throw new Error(`judgement.teams.${team}.${key} is not a setting`);
    const kinds: Record<string, Record<string, number | boolean>> = {};
    for (const [kind, settings] of Object.entries(object(entry.expectations ?? {}, `judgement.teams.${team}.expectations`))) {
      const path = `judgement.teams.${team}.expectations.${kind}`;
      if (!expectationKinds.includes(kind)) throw new Error(`${path}: ${kind} is not a Work Kind (${expectationKinds.join(', ')})`);
      kinds[kind] = {};
      for (const [setting, setValue] of Object.entries(object(settings, path))) {
        const type = (expectationSettings as Record<string, string>)[setting];
        if (!type) throw new Error(`${path}.${setting} is not a setting (${Object.keys(expectationSettings).join(', ')})`);
        if (type === 'boolean' ? typeof setValue !== 'boolean' : !Number.isInteger(setValue) || (setValue as number) < 1 || (setValue as number) > (type === 'minutes' ? 600 : 50)) throw new Error(`${path}.${setting} must be ${type === 'boolean' ? 'true or false' : type === 'minutes' ? 'whole minutes from 1 to 600' : 'a whole number from 1 to 50'}`);
        kinds[kind][setting] = setValue as number | boolean;
      }
    }
    teams[team] = { expectations: kinds };
  }
  return { teams };
}

/**
 * Checks the `runHealth` block (RFC-0007): `judgeModels`, the gateway models the shadow judge may use, in order of
 * preference. It defaults to Hetzner's free EU-hosted inference; the judge never falls back to a model not listed here.
 */
export function runHealthSettings(raw: unknown): NonNullable<AppConfig['runHealth']> {
  if (raw === undefined) return { judgeModels: [...defaultJudgeModels] };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('runHealth must be an object');
  const value = raw as Record<string, unknown>;
  for (const key of Object.keys(value)) if (key !== 'judgeModels') throw new Error(`runHealth.${key} is not a setting`);
  if (value.judgeModels === undefined) return { judgeModels: [...defaultJudgeModels] };
  const models = value.judgeModels;
  if (!Array.isArray(models) || !models.length || models.length > 8 || models.some(model => typeof model !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:/@-]{0,127}$/.test(model)) || new Set(models).size !== models.length) throw new Error('runHealth.judgeModels must list 1 to 8 distinct gateway model names');
  return { judgeModels: models as string[] };
}

const refinerKeys = ['name', 'goesTo', 'baseUrl', 'keyEnv', 'model', 'effort', 'temperature', 'topP', 'readChars', 'outputTokens', 'timeoutSeconds', 'parallel'];

function refinerModel(raw: unknown, at: string, more: string[] = []): RefinerModel {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${at} must be an object`);
  const value = raw as Record<string, unknown>;
  for (const key of Object.keys(value)) if (![...refinerKeys, ...more].includes(key)) throw new Error(`${at}.${key} is not a setting; put the key in the environment variable keyEnv names`);
  if (typeof value.baseUrl !== 'string') throw new Error(`${at}.baseUrl must be the OpenAI-compatible base URL, for example https://litellm.example/v1`);
  const keyEnv = value.keyEnv ?? 'UNFOLD_REFINER_KEY';
  if (typeof keyEnv !== 'string' || !/^UNFOLD_[A-Z0-9_]{1,100}$/.test(keyEnv)) throw new Error(`${at}.keyEnv must name a UNFOLD_ environment variable that holds Unfold’s own virtual key`);
  if (typeof value.model !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:/@-]{0,127}$/.test(value.model)) throw new Error(`${at}.model must name a model the endpoint serves`);
  if (value.effort !== undefined && !['low', 'medium', 'high'].includes(value.effort as string)) throw new Error(`${at}.effort must be low, medium or high`);
  const said = (name: 'name' | 'goesTo', most: number) => {
    const text = value[name];
    if (text === undefined) return {};
    if (typeof text !== 'string' || !text.trim() || text.length > most) throw new Error(`${at}.${name} must be a text of at most ${most} characters`);
    return { [name]: text.trim() };
  };
  const key = process.env[keyEnv];
  if (!key || key.length > 4096 || /[^\x21-\x7e]/.test(key)) throw new Error(`${at}.keyEnv names ${keyEnv}, which is not set to a valid key`);
  if (process.env.LITELLM_MASTER_KEY && key === process.env.LITELLM_MASTER_KEY) throw new Error(`${at} must use its own virtual key with a budget, never the LiteLLM master key`);
  const share = (name: 'temperature' | 'topP', least: number, most: number) => value[name] === undefined ? {} : { [name]: number(value[name], 0, least, most, `${at}.${name}`) };
  const whole = (name: string, otherwise: number, least: number, most: number) => Math.floor(number(value[name], otherwise, least, most, `${at}.${name}`));
  return {
    ...said('name', 64), ...said('goesTo', 160), baseUrl: configuredUrl(value.baseUrl, `${at}.baseUrl`), keyEnv, model: value.model, ...(value.effort ? { effort: value.effort as 'low' | 'medium' | 'high' } : {}), ...share('temperature', 0, 2), ...share('topP', 0.01, 1),
    readChars: whole('readChars', 400_000, 10_000, 3_000_000), outputTokens: whole('outputTokens', 32_000, 2_000, 128_000), timeoutSeconds: whole('timeoutSeconds', 600, 30, 3600), parallel: whole('parallel', 4, 1, 32),
  };
}

const checkerKeys = ['model', 'effort', 'temperature', 'topP', 'outputTokens', 'timeoutSeconds'];

function readingModel(raw: unknown, at: string, more: string[] = []): ReadingModelSettings {
  const reader = refinerModel(raw, at, ['checker', ...more]);
  const { checker } = raw as { checker?: unknown };
  if (checker === undefined) return reader;
  if (!checker || typeof checker !== 'object' || Array.isArray(checker)) throw new Error(`${at}.checker must be an object`);
  for (const key of Object.keys(checker)) if (!checkerKeys.includes(key)) throw new Error(`${at}.checker.${key} is not a setting; the checker uses the address and key of ${at}`);
  const { baseUrl, keyEnv, readChars, outputTokens, timeoutSeconds, parallel } = reader;
  return { ...reader, checker: refinerModel({ baseUrl, keyEnv, readChars, outputTokens, timeoutSeconds, parallel, ...checker }, `${at}.checker`) };
}

/**
 * Checks the `refiner` block that reads prototypes: an OpenAI-compatible base URL, the model, the `UNFOLD_` environment
 * variable holding Unfold's own virtual key (default `UNFOLD_REFINER_KEY`), which must be set and must not be the
 * gateway master key, and the limits of one question. `others` holds more models of the same shape to choose from, each
 * with a name of its own. Each may have a `checker`, another model on the same endpoint that looks over what it wrote.
 * Absent, or in the demo, nothing is read by a model.
 */
export function refinerSettings(raw: unknown, mode: AppConfig['mode']): AppConfig['refiner'] {
  if (raw === undefined || mode === 'demo') return undefined;
  const first = readingModel(raw, 'refiner', ['others']);
  const { others = [] } = raw as { others?: unknown };
  if (!Array.isArray(others) || others.length > 7) throw new Error('refiner.others must be a list of at most 7 models');
  const models = [first, ...others.map((other, index) => readingModel(other, `refiner.others[${index}]`))];
  const names = models.map(({ name, model }) => name ?? model);
  const twice = names.find((name, index) => names.indexOf(name) !== index);
  if (twice) throw new Error(`refiner names ${twice} twice; give each model a name of its own`);
  return { ...first, ...(others.length ? { others: models.slice(1) } : {}) };
}

const knowledgeKeys = ['name', 'url', 'personTokens', 'readers', 'keepDays'];

/**
 * Checks the `knowledge` block that lets people look in a knowledge source while they refine a prototype. There is no
 * key: Unfold exchanges the sign-in of each person for a short token of the source. `readers` has to name the models of
 * `refiner` that may read what comes from it, so that knowledge never goes to a model nobody chose for it, and a copy
 * goes after `keepDays`. Absent, or in the demo, nothing is looked up.
 */
export function knowledgeSettings(raw: unknown, mode: AppConfig['mode'], refiner: AppConfig['refiner']): AppConfig['knowledge'] {
  if (raw === undefined || mode === 'demo') return undefined;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('knowledge must be an object');
  const value = raw as Record<string, unknown>;
  for (const key of Object.keys(value)) if (!knowledgeKeys.includes(key)) throw new Error(`knowledge.${key} is not a setting; it takes ${knowledgeKeys.join(', ')}`);
  const { name, url, personTokens, readers, keepDays = 30 } = value;
  if (typeof name !== 'string' || !name.trim() || name.length > 64 || /[/\\\u0000-\u001f]/.test(name)) throw new Error('knowledge.name must be a text of at most 64 characters without slashes');
  if (typeof url !== 'string') throw new Error('knowledge.url must be the address of the MCP server, for example https://knowledge.example/mcp');
  if (!Number.isInteger(keepDays) || Number(keepDays) < 1 || Number(keepDays) > 365) throw new Error('knowledge.keepDays must be a whole number of days from 1 to 365');
  const names = refiner ? [refiner, ...refiner.others ?? []].map(reader => reader.name ?? reader.model) : [];
  if (!Array.isArray(readers) || !readers.length || readers.some(reader => !names.includes(reader))) throw new Error(`knowledge.readers must list which models of refiner may read this knowledge${names.length ? `: ${names.join(', ')}` : '; there are none yet'}`);
  return { name: name.trim(), url: configuredUrl(url, 'knowledge.url'), personTokens: personTokenSettings(personTokens, 'knowledge.personTokens'), readers: readers as string[], keepDays: Number(keepDays) };
}

/**
 * Checks the `dictation` block (ADR 0096): the OpenAI-compatible base URL and model that write down what a person says,
 * the `UNFOLD_` environment variable with Unfold's own key when the address wants one, where the voice goes in words
 * for that person, the language when the model should not guess it, and how long an answer may take (default 60
 * seconds). Absent, or in the demo, nobody is offered a microphone.
 */
export function dictationSettings(raw: unknown, mode: AppConfig['mode']): AppConfig['dictation'] {
  if (raw === undefined || mode === 'demo') return undefined;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('dictation must be an object');
  const { baseUrl, model, keyEnv, goesTo, language, timeoutSeconds, ...rest } = raw as Record<string, unknown>;
  const unknown = Object.keys(rest)[0];
  if (unknown) throw new Error(`dictation.${unknown} is not a setting; put the key in the environment variable keyEnv names`);
  if (typeof baseUrl !== 'string') throw new Error('dictation.baseUrl must be the OpenAI-compatible base URL, for example https://litellm.example/v1');
  if (typeof model !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:/@-]{0,127}$/.test(model)) throw new Error('dictation.model must name a model the endpoint serves');
  if (goesTo !== undefined && (typeof goesTo !== 'string' || !goesTo.trim() || goesTo.length > 160 || /[\u0000-\u001f\u007f]/.test(goesTo))) throw new Error('dictation.goesTo must say in at most 160 characters where the voice goes');
  if (language !== undefined && (typeof language !== 'string' || !/^[a-z]{2,3}$/.test(language))) throw new Error('dictation.language must be a language code such as nl or en');
  if (keyEnv !== undefined) {
    if (typeof keyEnv !== 'string' || !/^UNFOLD_[A-Z0-9_]{1,100}$/.test(keyEnv)) throw new Error('dictation.keyEnv must name a UNFOLD_ environment variable that holds Unfold’s own virtual key');
    const key = process.env[keyEnv];
    if (!key || key.length > 4096 || /[^\x21-\x7e]/.test(key)) throw new Error(`dictation.keyEnv names ${keyEnv}, which is not set to a valid key`);
    if (process.env.LITELLM_MASTER_KEY && key === process.env.LITELLM_MASTER_KEY) throw new Error('dictation must use its own virtual key, never the LiteLLM master key');
  }
  return {
    baseUrl: configuredUrl(baseUrl, 'dictation.baseUrl'), model, ...(keyEnv ? { keyEnv } : {}), ...(goesTo ? { goesTo: goesTo.trim() } : {}), ...(language ? { language } : {}),
    timeoutMs: number(timeoutSeconds, 60, 5, 600, 'dictation.timeoutSeconds') * 1000,
  };
}

/**
 * Checks the `decider` block the tripwire asks (RFC-0008, ADR-0042): an OpenAI-compatible base URL, the `UNFOLD_`
 * environment variable holding Unfold's own virtual key (default `UNFOLD_DECIDER_KEY`), which must be set and must not
 * be the gateway master key, the model (default Hetzner's free `hetzner-qwen3-8-27b`), the name a hit shows, and at
 * most `requestsPerMinute` screens (default 8). Absent, or in the demo, there is no decider and the tripwire is off.
 */
export function deciderSettings(raw: unknown, mode: AppConfig['mode']): AppConfig['decider'] {
  if (raw === undefined || mode === 'demo') return undefined;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('decider must be an object');
  const value = raw as Record<string, unknown>;
  for (const key of Object.keys(value)) if (!['baseUrl', 'keyEnv', 'model', 'name', 'requestsPerMinute'].includes(key)) throw new Error(`decider.${key} is not a setting; put the key in the environment variable keyEnv names`);
  if (typeof value.baseUrl !== 'string') throw new Error('decider.baseUrl must be the OpenAI-compatible base URL, for example https://litellm.example/v1');
  const keyEnv = value.keyEnv ?? 'UNFOLD_DECIDER_KEY';
  if (typeof keyEnv !== 'string' || !/^UNFOLD_[A-Z0-9_]{1,100}$/.test(keyEnv)) throw new Error('decider.keyEnv must name a UNFOLD_ environment variable that holds Unfold’s own virtual key');
  const model = value.model ?? 'hetzner-qwen3-8-27b';
  if (typeof model !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:/@-]{0,127}$/.test(model)) throw new Error('decider.model must name a model the endpoint serves');
  const name = value.name ?? 'Hetzner Qwen';
  if (typeof name !== 'string' || !name.trim() || name.length > 64 || /[\u0000-\u001f\u007f]/.test(name)) throw new Error('decider.name must be a short name of at most 64 characters');
  const key = process.env[keyEnv];
  if (!key || key.length > 4096 || /[^\x21-\x7e]/.test(key)) throw new Error(`decider.keyEnv names ${keyEnv}, which is not set to a valid key`);
  if (process.env.LITELLM_MASTER_KEY && key === process.env.LITELLM_MASTER_KEY) throw new Error('decider must use its own zero-budget virtual key, never the LiteLLM master key');
  return { baseUrl: configuredUrl(value.baseUrl, 'decider.baseUrl'), keyEnv, model, name: name.trim(), requestsPerMinute: Math.floor(number(value.requestsPerMinute, 8, 1, 60, 'decider.requestsPerMinute')) };
}

/**
 * Checks the `cardThemes` block: an optional read-only themes folder, the asset quota, and optional art generation
 * through an OpenAI-compatible endpoint with its own key. The key is named by a `UNFOLD_` environment variable, which
 * `runtime.agentEnvironment` can never pass to an agent workspace, must be set, and must not be the gateway master
 * key. The demo ignores art generation, because it never calls a model.
 */
export function cardThemeSettings(raw: unknown, mode: AppConfig['mode']): AppConfig['cardThemes'] {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('cardThemes must be an object');
  const value = raw as Record<string, unknown>;
  for (const key of Object.keys(value)) if (!['directory', 'assetQuotaMb', 'ai'].includes(key)) throw new Error(`cardThemes.${key} is not a setting; custom code skins are not supported`);
  if (value.directory !== undefined && (typeof value.directory !== 'string' || !value.directory.trim() || value.directory.length > 1024)) throw new Error('cardThemes.directory must be a folder path');
  const directory = typeof value.directory === 'string' ? resolve(value.directory) : undefined;
  if (directory && !existsSync(directory)) throw new Error(`cardThemes.directory ${directory} does not exist`);
  const settings: NonNullable<AppConfig['cardThemes']> = { ...(directory ? { directory } : {}), assetQuotaMb: number(value.assetQuotaMb, 256, 1, 4096, 'cardThemes.assetQuotaMb') };
  if (value.ai === undefined || mode === 'demo') return settings;
  const ai = value.ai as Record<string, unknown>;
  if (!ai || typeof ai !== 'object' || Array.isArray(ai)) throw new Error('cardThemes.ai must be an object');
  for (const key of Object.keys(ai)) if (!['baseUrl', 'model', 'keyEnv', 'maxTokens', 'timeoutMs', 'requestsPerHour'].includes(key)) throw new Error(`cardThemes.ai.${key} is not a setting; put the key in the environment variable keyEnv names`);
  if (typeof ai.baseUrl !== 'string') throw new Error('cardThemes.ai.baseUrl must be the OpenAI-compatible base URL, for example https://litellm.example/v1');
  if (typeof ai.model !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:/@-]{0,127}$/.test(ai.model)) throw new Error('cardThemes.ai.model must name a model the endpoint serves');
  if (typeof ai.keyEnv !== 'string' || !/^UNFOLD_[A-Z0-9_]{1,100}$/.test(ai.keyEnv)) throw new Error('cardThemes.ai.keyEnv must name a UNFOLD_ environment variable that holds Unfold’s own virtual key');
  const key = process.env[ai.keyEnv];
  if (!key || key.length > 4096 || /[^\x21-\x7e]/.test(key)) throw new Error(`cardThemes.ai.keyEnv names ${ai.keyEnv}, which is not set to a valid key`);
  if (process.env.LITELLM_MASTER_KEY && key === process.env.LITELLM_MASTER_KEY) throw new Error('cardThemes.ai must use its own low-budget virtual key, never the LiteLLM master key');
  settings.ai = { baseUrl: configuredUrl(ai.baseUrl, 'cardThemes.ai.baseUrl'), model: ai.model, keyEnv: ai.keyEnv, maxTokens: number(ai.maxTokens, 4096, 256, 16000, 'cardThemes.ai.maxTokens'), timeoutMs: number(ai.timeoutMs, 90_000, 5_000, 300_000, 'cardThemes.ai.timeoutMs'), requestsPerHour: number(ai.requestsPerHour, 30, 1, 500, 'cardThemes.ai.requestsPerHour') };
  return settings;
}

export function placements(config: AppConfig): Placement[] {
  if (config.mode === 'demo') return [];
  const names: Record<WorkspaceBackend, Placement['name']> = { docker: 'Container on the workbench host', kubernetes: 'Pod in the workspace namespace', local: 'Working directory on the workbench host (trusted only)' };
  const isolation: Record<WorkspaceBackend, Placement['isolation']> = { docker: 'container', kubernetes: 'pod', local: 'working-directory' };
  return (config.runtime.backends ?? []).map(id => ({ id, name: names[id], isolation: isolation[id], default: id === config.runtime.backend }));
}

/**
 * Reads the optional product-event export sink. `UNFOLD_INSIGHT_EXPORT` is `off`, `faro` or `otlp`;
 * `UNFOLD_INSIGHT_EXPORT_URL` names the collector and is required unless the sink is off; and
 * `UNFOLD_INSIGHT_EXPORT_LEVEL` is `aggregate` (the daily rollup) or `events` (each event with its actor hash).
 */
export function insightSettings(): AppConfig['insight'] {
  const mode = process.env.UNFOLD_INSIGHT_EXPORT || 'off';
  if (!['off', 'faro', 'otlp'].includes(mode)) throw new Error('UNFOLD_INSIGHT_EXPORT must be off, faro or otlp');
  const url = process.env.UNFOLD_INSIGHT_EXPORT_URL;
  if (mode === 'off') return url === undefined ? undefined : { export: 'off', level: insightLevel(process.env.UNFOLD_INSIGHT_EXPORT_LEVEL) };
  if (!url) throw new Error('UNFOLD_INSIGHT_EXPORT_URL is required when UNFOLD_INSIGHT_EXPORT is faro or otlp');
  return { export: mode as 'faro' | 'otlp', url: configuredUrl(url, 'UNFOLD_INSIGHT_EXPORT_URL'), level: insightLevel(process.env.UNFOLD_INSIGHT_EXPORT_LEVEL) };
}

function insightLevel(value: string | undefined): 'aggregate' | 'events' {
  if (value === undefined || value === '') return 'aggregate';
  if (!['aggregate', 'events'].includes(value)) throw new Error('UNFOLD_INSIGHT_EXPORT_LEVEL must be aggregate or events');
  return value as 'aggregate' | 'events';
}

/**
 * Reads where errors are reported. `UNFOLD_SENTRY_DSN` is a Sentry-protocol DSN (Sentry, GlitchTip, Bugsink);
 * `UNFOLD_ERROR_OTLP_URL` is an OTLP/HTTP logs endpoint (an OpenTelemetry collector's `/v1/logs`). Either, both or
 * neither; `UNFOLD_ERROR_ENVIRONMENT` names the environment reports carry and defaults to the mode.
 */
export function errorReportSettings(mode: string): AppConfig['errorReports'] {
  const sentryDsn = process.env.UNFOLD_SENTRY_DSN || undefined;
  const otlp = process.env.UNFOLD_ERROR_OTLP_URL || undefined;
  if (!sentryDsn && !otlp) return undefined;
  if (sentryDsn) sentryTarget(sentryDsn);
  const otlpUrl = otlp ? configuredUrl(otlp, 'UNFOLD_ERROR_OTLP_URL') : undefined;
  const environment = process.env.UNFOLD_ERROR_ENVIRONMENT || mode;
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(environment)) throw new Error('UNFOLD_ERROR_ENVIRONMENT must be a short name such as production or staging');
  return { ...(sentryDsn ? { sentryDsn } : {}), ...(otlpUrl ? { otlpUrl } : {}), environment };
}

/**
 * Reads the remote MCP servers the workbench tells editors about. `UNFOLD_PLOEG_MCP_URL` is the exact resource URL of
 * `ploeg-mcp http`, and `UNFOLD_PLOEG_MCP_CLIENT_ID` the public OAuth client registered for it. Both or neither; there is no default.
 */
export function mcpServerSettings(): AppConfig['mcpServers'] {
  const url = process.env.UNFOLD_PLOEG_MCP_URL || undefined;
  const clientId = process.env.UNFOLD_PLOEG_MCP_CLIENT_ID || undefined;
  if (!url && !clientId) return undefined;
  if (!url || !clientId) throw new Error('UNFOLD_PLOEG_MCP_URL and UNFOLD_PLOEG_MCP_CLIENT_ID must be set together');
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new Error('UNFOLD_PLOEG_MCP_URL must be an absolute URL'); }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname);
  if (!(parsed.protocol === 'https:' || (parsed.protocol === 'http:' && loopback)) || parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error('UNFOLD_PLOEG_MCP_URL must be an HTTPS URL without credentials, query or fragment');
  if (!/^[A-Za-z0-9._:-]{1,200}$/.test(clientId)) throw new Error('UNFOLD_PLOEG_MCP_CLIENT_ID must be an OAuth client id');
  return { ploeg: { url, clientId } };
}

/** Whether people may sign in with a local name and password: `UNFOLD_LOCAL_LOGIN` (`true` or `false`), else `auth.localLogin`, else on. */
export function localLoginSetting(configured: unknown): boolean {
  const variable = process.env.UNFOLD_LOCAL_LOGIN;
  if (variable !== undefined && variable !== '') {
    if (variable !== 'true' && variable !== 'false') throw new Error('UNFOLD_LOCAL_LOGIN must be true or false');
    return variable === 'true';
  }
  if (configured !== undefined && typeof configured !== 'boolean') throw new Error('auth.localLogin must be true or false');
  return configured ?? true;
}

/** Reads `UNFOLD_INSIGHT_EVENTS`: product events are recorded unless it is `off`, as ADR-0023's tenant default says. */
export function productEventsSetting(): boolean {
  const value = process.env.UNFOLD_INSIGHT_EVENTS || 'on';
  if (!['on', 'off'].includes(value)) throw new Error('UNFOLD_INSIGHT_EVENTS must be on or off');
  return value === 'on';
}

export const managedExecutionGuide = 'https://github.com/unfold-hq/unfold/blob/development/docs/workflows/managed-execution.md';

/**
 * Refuses to start a live Unfold that Ploeg does not authorize. Ploeg authorizes and budgets every
 * agent Run (system ADR-0002), so live mode needs an `execution` block and a `ploeg` connection with
 * a server credential. Demo mode makes no model calls and is unaffected.
 */
export function requirePloegExecution(config: Pick<AppConfig, 'mode' | 'execution' | 'ploeg'>): void {
  if (config.mode !== 'live') return;
  const missing = [
    ...(!config.ploeg || config.ploeg.demo ? ['ploeg.url'] : []),
    ...(!config.ploeg?.tokenEnv ? ['ploeg.tokenEnv'] : []),
    ...(!config.execution?.team ? ['execution.team'] : []),
  ];
  if (!missing.length) return;
  throw new Error(`Live mode runs agent work only under Ploeg's authorization, and standalone live mode is retired. Configure ${missing.join(', ')} (see config/live.example.json) and set the variable ploeg.tokenEnv names to Unfold's Ploeg consumer token. Guide: ${managedExecutionGuide}. For the credential-free demonstration, run npm run demo.`);
}

const demoRefusal = (what: string, instead = 'Set mode: live') => new Error(`Demo mode gives every visitor admin; it cannot use ${what}. ${instead}`);
const plain = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * Refuses a demo-mode configuration that would reach a real external system with a credential. Demo mode signs every
 * visitor in as the administrator `demo-operator`, so a credential it held would act for whoever opens the page. Error
 * reports (`UNFOLD_SENTRY_DSN`, `UNFOLD_ERROR_OTLP_URL`) stay allowed: they only send, and give a visitor nothing to act with.
 */
export function refuseDemoCredentials(raw: Record<string, unknown>, env: NodeJS.ProcessEnv = process.env): void {
  if (raw.ploeg !== undefined) {
    if (!plain(raw.ploeg) || raw.ploeg.demo !== true) throw new Error(demoRefusesRealPloeg);
    if (raw.ploeg.tokenEnv !== undefined) throw demoRefusal('ploeg.tokenEnv, and the demo Ploeg needs no credential', 'Remove ploeg.tokenEnv, or set mode: live');
    if (raw.ploeg.personTokens !== undefined) throw demoRefusal('ploeg.personTokens, which exchange sign-in tokens for a real Ploeg', 'Remove ploeg.personTokens, or set mode: live');
  }
  if (raw.execution !== undefined) throw demoRefusal('execution, which runs agent work under a real Ploeg');
  if (raw.delivery !== undefined) throw demoRefusal('delivery, whose verifier and publisher hold forge credentials');
  if (raw.billing !== undefined) throw demoRefusal('billing, which writes lines into a real billing tool with its credential', 'Remove billing, or set mode: live');
  if (raw.links !== undefined) throw demoRefusal('links: a GitLab or ClickUp account one visitor links would act for every visitor', 'Remove links, or set mode: live');
  for (const source of Array.isArray(raw.taskSources) ? raw.taskSources : []) {
    if (plain(source) && source.tokenEnv !== undefined) throw demoRefusal(`the token of task source ${String(source.id)} (tokenEnv)`, 'Remove its tokenEnv, or set mode: live');
    const app = plain(source) ? appCredentialFields().find(field => source[field] !== undefined) : undefined;
    if (app) throw demoRefusal(`the app credential of task source ${String((source as Record<string, unknown>).id)} (${app})`, `Remove its ${app}, or set mode: live`);
  }
  if (plain(raw.notifications) && raw.notifications.slack !== undefined) throw demoRefusal('notifications.slack: its bot token and signing secret would act in a real Slack workspace for every visitor', 'Remove notifications.slack, or set mode: live');
  if (plain(raw.reports) && raw.reports.tokenEnv !== undefined) throw demoRefusal('reports.tokenEnv, which files reports into a real tracker', 'Remove reports, or set mode: live');
  const reportsApp = plain(raw.reports) ? appCredentialFields().find(field => (raw.reports as Record<string, unknown>)[field] !== undefined) : undefined;
  if (reportsApp) throw demoRefusal(`reports.${reportsApp}, which files reports into a real tracker`, 'Remove reports, or set mode: live');
  if (env.LITELLM_MASTER_KEY) throw demoRefusal('the LiteLLM master key in LITELLM_MASTER_KEY', 'Unset LITELLM_MASTER_KEY, or set mode: live');
}

/**
 * Checks each repository's optional `tenant` and `client`, and that no instance-qualified repository key
 * ({@link repositoryKey}) is registered twice for different owners: a repository belongs to exactly one Tenant and
 * Client (system ADR-0017). The error names both entries.
 */
export function validateRepositoryOwners(repositories: Repository[]): void {
  const held = new Map<string, { index: number; id: string; owner: Ownership }>();
  repositories.forEach((repo, index) => {
    const owner = ownership(configuredOwnership(repo as unknown as Record<string, unknown>, `repositories[${index}] (${repo.id})`));
    const key = repositoryKey(repo.url);
    const first = held.get(key);
    if (first && !sameOwnership(first.owner, owner)) throw new Error(`repositories[${first.index}] (${first.id}) and repositories[${index}] (${repo.id}) register the same repository ${key} for different owners (${describeOwnership(first.owner)}; ${describeOwnership(owner)}). A repository belongs to exactly one Tenant and Client.`);
    if (!first) held.set(key, { index, id: repo.id, owner });
  });
}

export function loadConfig(argv = process.argv.slice(2)): AppConfig {
  const fileIndex = argv.indexOf('--config');
  const configFile = fileIndex >= 0 ? argv[fileIndex + 1] : process.env.UNFOLD_CONFIG;
  if (fileIndex >= 0 && !configFile) throw new Error('--config requires a file path');
  const raw = configFile ? JSON.parse(readFileSync(resolve(configFile), 'utf8')) : {};
  const mode = argv.includes('--demo') ? 'demo' : process.env.UNFOLD_MODE || raw.mode || 'live';
  if (!['live', 'demo'].includes(mode)) throw new Error('mode must be live or demo');
  if (mode === 'demo') refuseDemoCredentials(raw);
  if (configFile) assertConfigFile(raw, configFile);
  for (const { path, message } of deprecatedSettings(configSchema(), raw)) console.error(JSON.stringify({ level: 'warn', event: 'config.deprecated', setting: path, message }));
  const dataDir = resolve(process.env.UNFOLD_DATA_DIR || raw.dataDir || '.unfold');
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  chmodSync(dataDir, 0o700);
  const repositories: Repository[] = mode === 'demo' ? [{ id: 'order-service', name: 'Order service', description: 'A small checkout service with a reproducible rounding regression.', url: fileURLToPath(new URL('../examples/order-service/', import.meta.url)), baseBranch: 'main', verify: ['node', '--test'] }] : raw.repositories || [];
  const ids = new Set<string>();
  for (const repo of repositories) {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(repo.id) || ids.has(repo.id)) throw new Error('Repository IDs must be unique lowercase slugs');
    ids.add(repo.id);
    if (!repo.name || !repo.url || !repo.baseBranch || !Array.isArray(repo.verify) || repo.verify.some((v: unknown) => typeof v !== 'string')) throw new Error(`Invalid repository ${repo.id}`);
    if (mode === 'live') configuredUrl(repo.url, `Repository ${repo.id}`);
    if (repo.trackerUrl) configuredUrl(repo.trackerUrl, `Repository ${repo.id} trackerUrl`);
    if (repo.executionOwner !== undefined && !['interactive', 'ploeg'].includes(repo.executionOwner)) throw new Error(`Invalid execution owner for repository ${repo.id}`);
    if (repo.mcp !== undefined) validateRepositoryMcp(repo.mcp, repo.id);
  }
  validateRepositoryOwners(repositories);
  if (raw.teams !== undefined && raw.crews !== undefined && JSON.stringify(raw.teams) !== JSON.stringify(raw.crews)) throw new Error('Set teams only: crews, its retired name, lists different Teams');
  const teams = mode === 'demo' ? defaultTeams.filter(team => team.id === 'delivery') : raw.teams || raw.crews || defaultTeams;
  if (!Array.isArray(teams) || !teams.length) throw new Error('At least one team is required in teams');
  const teamIds = new Set<string>();
  for (const team of teams) {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(team.id) || teamIds.has(team.id)) throw new Error('Team IDs in teams must be unique lowercase slugs');
    teamIds.add(team.id);
    if (!Array.isArray(team.roles) || !team.roles.length || team.roles.length > 8) throw new Error(`Team ${team.id} requires 1–8 roles`);
    const roleIds = new Set();
    for (const role of team.roles) {
      if (!role.id || roleIds.has(role.id) || !role.name || !role.instruction || !['read','write'].includes(role.mode)) throw new Error(`Invalid role in ${team.id}`);
      if (role.maxToolCalls !== undefined) number(role.maxToolCalls, 80, 1, 2000, `teams.${team.id}.roles.${role.id}.maxToolCalls`);
      roleIds.add(role.id);
    }
  }
  const baseUrl = process.env.UNFOLD_BASE_URL || raw.baseUrl;
  const litellmBase = process.env.LITELLM_BASE_URL || raw.litellm?.baseUrl;
  const adminKey = process.env.LITELLM_MASTER_KEY || '';
  if (raw.litellm?.masterKey) throw new Error('Set LITELLM_MASTER_KEY in the environment, not in a configuration file');
  if (mode === 'live' && !litellmBase && repositories.some(repo => repo.mcp)) throw new Error('Repository mcp requires the LiteLLM gateway base URL');
  const models = raw.models || [{ id: 'coding', name: 'Coding', providerId: 'litellm', modelId: 'coding' }];
  const runtime = { kind: mode === 'demo' ? 'demo' : 'opencode', backend: 'local', binary: 'opencode', timeoutMs: 20 * 60 * 1000, ...raw.runtime };
  if (mode === 'demo') runtime.kind = 'demo';
  if (process.env.OPENCODE_URL) { runtime.endpoint = configuredUrl(process.env.OPENCODE_URL, 'OPENCODE_URL'); runtime.backend = 'external'; }
  if (process.env.OPENCODE_SERVER_PASSWORD) runtime.password = process.env.OPENCODE_SERVER_PASSWORD;
  if (process.env.OPENCODE_SERVER_USERNAME) runtime.username = process.env.OPENCODE_SERVER_USERNAME;
  if (!['demo','opencode','command'].includes(runtime.kind) || !['local','external','docker','kubernetes'].includes(runtime.backend)) throw new Error('Unsupported runtime or workspace backend');
  if (mode === 'live' && runtime.kind === 'demo') throw new Error('The demonstration runtime requires demo mode');
  if (mode === 'live' && runtime.backend === 'external') throw new Error(`${process.env.OPENCODE_URL ? 'OPENCODE_URL selects' : 'runtime.backend external is'} an external OpenCode endpoint, which cannot run a live session: every live session receives a scoped model credential, and an external endpoint cannot receive one safely. Unset OPENCODE_URL and use the local, docker or kubernetes workspace backend.`);
  if (runtime.endpoint) configuredUrl(runtime.endpoint, 'runtime.endpoint');
  runtime.backends = workspaceBackends(runtime, raw.runtime?.backend);
  runtime.agentEnvironment = agentEnvironmentNames(raw.runtime?.agentEnvironment);
  const docker = runtime.backends.includes('docker') ? dockerSettings(raw.docker) : undefined;
  if (runtime.backends.includes('kubernetes') && !raw.kubernetes) throw new Error('The kubernetes workspace backend requires a kubernetes configuration block');
  if (raw.kubernetes) { raw.kubernetes.transport = transportSetting(raw.kubernetes.transport, 'kubernetes.transport'); if (raw.kubernetes.relayUrl !== undefined) raw.kubernetes.relayUrl = configuredUrl(String(raw.kubernetes.relayUrl), 'kubernetes.relayUrl'); if (raw.kubernetes.transport === 'pull' && !raw.kubernetes.relayUrl) throw new Error('kubernetes.transport pull requires kubernetes.relayUrl, the workbench URL reachable from agent pods'); }
  if (raw.kubernetes) {
    raw.kubernetes.provisioner = raw.kubernetes.provisioner ?? 'pod';
    raw.kubernetes.volumeDeleteAnnotations = volumeDeleteAnnotations(raw.kubernetes.volumeDeleteAnnotations);
    raw.kubernetes.workspaceRetentionDays = number(raw.kubernetes.workspaceRetentionDays, defaultWorkspaceRetentionDays, 0, 365, 'kubernetes.workspaceRetentionDays');
    for (const key of ['cpu', 'memory', 'cpuRequest', 'memoryRequest']) if (raw.kubernetes[key] !== undefined && (typeof raw.kubernetes[key] !== 'string' || !/^[0-9]+(\.[0-9]+)?(m|[KMGT]i?)?$/.test(raw.kubernetes[key]))) throw new Error(`kubernetes.${key} must be a Kubernetes quantity such as 500m or 1Gi`);
    if (raw.kubernetes.userNamespaces !== undefined && typeof raw.kubernetes.userNamespaces !== 'boolean') throw new Error('kubernetes.userNamespaces must be true or false');
    if (raw.kubernetes.userNamespaces && raw.kubernetes.provisioner === 'sandbox') throw new Error('kubernetes.userNamespaces cannot be combined with the sandbox provisioner; a Kata guest kernel already remaps the workload');
    if (!['pod', 'sandbox'].includes(raw.kubernetes.provisioner)) throw new Error('kubernetes.provisioner must be pod or sandbox');
    if (raw.kubernetes.gitRewrites !== undefined) raw.kubernetes.gitRewrites = gitRewrites(raw.kubernetes.gitRewrites);
    if (raw.kubernetes.runtimeClassName !== undefined && (typeof raw.kubernetes.runtimeClassName !== 'string' || !/^[A-Za-z0-9_.-]{1,253}$/.test(raw.kubernetes.runtimeClassName))) throw new Error('kubernetes.runtimeClassName must be a RuntimeClass name');
    if (raw.kubernetes.runtimeClassName && raw.kubernetes.provisioner === 'sandbox') throw new Error('kubernetes.runtimeClassName applies to the pod provisioner; the sandbox provisioner takes kubernetes.sandbox.runtimeClassName');
    if (raw.kubernetes.runtimeClassName && raw.kubernetes.userNamespaces) throw new Error('kubernetes.runtimeClassName cannot be combined with kubernetes.userNamespaces; a sandboxed runtime such as Kata already remaps the workload in its guest kernel');
    if (raw.kubernetes.provisioner === 'sandbox') {
      if (raw.kubernetes.transport !== 'pull') throw new Error('kubernetes.provisioner sandbox requires kubernetes.transport pull');
      const sandbox = raw.kubernetes.sandbox ?? {};
      for (const key of ['runtimeClassName', 'warmPool']) if (sandbox[key] !== undefined && (typeof sandbox[key] !== 'string' || !/^[A-Za-z0-9_.-]{1,253}$/.test(sandbox[key]))) throw new Error(`kubernetes.sandbox.${key} must be a name`);
      raw.kubernetes.sandbox = { runtimeClassName: sandbox.runtimeClassName ?? 'kata', warmPool: sandbox.warmPool };
    }
  }
  if (raw.kubernetes?.agentSecrets !== undefined && (!Array.isArray(raw.kubernetes.agentSecrets) || raw.kubernetes.agentSecrets.some((name: unknown) => typeof name !== 'string' || !/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(name)))) throw new Error('kubernetes.agentSecrets must list Kubernetes Secret names');
  let links: AppConfig['links'];
  if (raw.links !== undefined) {
    if (!raw.links || typeof raw.links !== 'object' || Array.isArray(raw.links)) throw new Error('links must be an object');
    if (raw.links.gitlab !== undefined) {
      const gitlab = raw.links.gitlab;
      if (!gitlab || typeof gitlab !== 'object' || Array.isArray(gitlab)) throw new Error('links.gitlab must be an object');
      const clientId = process.env.UNFOLD_GITLAB_CLIENT_ID || gitlab.clientId;
      if (clientId !== undefined && (typeof clientId !== 'string' || !/^[A-Za-z0-9_-]{8,200}$/.test(clientId))) throw new Error('links.gitlab.clientId must be an OAuth application ID');
      const scopes = gitlab.scopes ?? ['read_api', 'read_repository', 'write_repository'];
      if (!Array.isArray(scopes) || !scopes.length || scopes.length > 10 || scopes.some((scope: unknown) => typeof scope !== 'string' || !/^[a-z_]{1,40}$/.test(scope))) throw new Error('links.gitlab.scopes must list OAuth scope names');
      links = { gitlab: { baseUrl: configuredUrl(gitlab.baseUrl ?? 'https://gitlab.com', 'links.gitlab.baseUrl'), clientId, scopes } };
    }
    if (raw.links.clickup !== undefined) {
      const clickup = raw.links.clickup;
      if (!clickup || typeof clickup !== 'object' || Array.isArray(clickup)) throw new Error('links.clickup must be an object');
      const clientId = process.env.UNFOLD_CLICKUP_CLIENT_ID || clickup.clientId;
      if (clientId !== undefined && (typeof clientId !== 'string' || !/^[A-Za-z0-9_-]{4,200}$/.test(clientId))) throw new Error('links.clickup.clientId must be an OAuth application ID');
      if (clickup.clientSecretEnv !== undefined && (typeof clickup.clientSecretEnv !== 'string' || !/^[A-Z][A-Z0-9_]{0,127}$/.test(clickup.clientSecretEnv))) throw new Error('links.clickup.clientSecretEnv must name an environment variable');
      const clientSecret = clickup.clientSecretEnv ? process.env[clickup.clientSecretEnv] : undefined;
      if (clickup.clientSecretEnv && (!clientSecret || clientSecret.length > 4096 || /[^\x21-\x7e]/.test(clientSecret))) throw new Error(`links.clickup.clientSecretEnv names ${clickup.clientSecretEnv}, which is not set to a valid secret`);
      links = { ...(links ?? {}), clickup: { clientId, ...(clientSecret ? { clientSecret } : {}), apiUrl: configuredUrl(clickup.apiUrl ?? 'https://api.clickup.com', 'links.clickup.apiUrl'), appUrl: configuredUrl(clickup.appUrl ?? 'https://app.clickup.com', 'links.clickup.appUrl') } };
    }
  }
  let gatewayPolicy: AppConfig['gatewayPolicy'];
  if (raw.gatewayPolicy !== undefined) {
    if (!raw.gatewayPolicy || typeof raw.gatewayPolicy !== 'object' || Array.isArray(raw.gatewayPolicy)) throw new Error('gatewayPolicy must be an object');
    gatewayPolicy = {};
    for (const key of ['providers', 'regions'] as const) {
      const list = raw.gatewayPolicy[key];
      if (list === undefined) continue;
      if (!Array.isArray(list) || !list.length || list.length > 50 || list.some((item: unknown) => typeof item !== 'string' || !/^[a-z0-9_.-]{1,64}$/.test(item))) throw new Error(`gatewayPolicy.${key} must list lowercase names`);
      gatewayPolicy[key] = [...new Set(list as string[])];
    }
  }
  const cards = validateCards(raw.cards, mode);
  let observability: AppConfig['observability'];
  if (raw.observability !== undefined) {
    const o = raw.observability;
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('observability must be an object');
    observability = {};
    if (o.grafanaUrl !== undefined) observability.grafanaUrl = configuredUrl(o.grafanaUrl, 'observability.grafanaUrl');
    if (o.logsUrl !== undefined) observability.logsUrl = configuredUrl(o.logsUrl, 'observability.logsUrl');
    if (o.logsFields !== undefined) observability.logsFields = logsFieldNames(o.logsFields);
    if (o.metricsUrl !== undefined) observability.metricsUrl = configuredUrl(o.metricsUrl, 'observability.metricsUrl');
    if (o.dashboards !== undefined) {
      if (!o.dashboards || typeof o.dashboards !== 'object' || Array.isArray(o.dashboards) || Object.entries(o.dashboards).some(([key, value]) => !/^[a-z0-9-]{1,40}$/.test(key) || typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(value))) throw new Error('observability.dashboards maps short names to Grafana dashboard uids');
      observability.dashboards = o.dashboards;
    }
    for (const key of ['tracesDatasource', 'logsDatasource'] as const) if (o[key] !== undefined) { if (typeof o[key] !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(o[key])) throw new Error(`observability.${key} must be a datasource uid`); observability[key] = o[key]; }
    for (const key of ['traceQuery', 'logsQuery'] as const) if (o[key] !== undefined) { if (typeof o[key] !== 'string' || o[key].length > 500) throw new Error(`observability.${key} must be a query template`); observability[key] = o[key]; }
  }
  const refiner = refinerSettings(raw.refiner, mode);
  const config: AppConfig = {
    mode, host: process.env.UNFOLD_HOST || raw.host || '127.0.0.1', port: number(process.env.UNFOLD_PORT ?? raw.port, 4080, 0, 65535, 'port'),
    dataDir, publicDir: resolve(raw.publicDir || `${root}/public`), browserDir: process.env.UNFOLD_BROWSER_DIR ? resolve(process.env.UNFOLD_BROWSER_DIR) : undefined, baseUrl: baseUrl ? configuredUrl(baseUrl, 'baseUrl') : undefined,
    repositories, teams, models, runtime, docker,
    taskSources: validateTaskSources(raw.taskSources, repositories, mode),
    auth: { secureCookies: baseUrl?.startsWith('https://') ?? false, sessionHours: 12, bootstrapName: process.env.UNFOLD_ADMIN_NAME || 'admin', ...raw.auth, bootstrapPassword: process.env.UNFOLD_ADMIN_PASSWORD },
    maxConcurrentSessions: number(raw.maxConcurrentSessions, 2, 1, 16, 'maxConcurrentSessions'), maxBudgetUsd: number(raw.maxBudgetUsd, 25, 0.01, 10000, 'maxBudgetUsd'),
    kubernetes: raw.kubernetes,
    ploeg: validatePloeg(raw.ploeg, mode),
    execution: raw.execution,
    links,
    gatewayPolicy,
    observability,
    insight: insightSettings(),
    audit: auditSettings(raw.audit),
    ...(mode === 'live' ? { backup: backupSettings(raw.backup) } : {}),
    errorReports: errorReportSettings(mode),
    mcpServers: mcpServerSettings(),
    productEvents: productEventsSetting(),
    cards,
    cardThemes: cardThemeSettings(raw.cardThemes, mode),
    decider: deciderSettings(raw.decider, mode),
    dictation: dictationSettings(raw.dictation, mode),
    refiner,
    knowledge: knowledgeSettings(raw.knowledge, mode, refiner),
    runHealth: runHealthSettings(raw.runHealth),
    judgement: judgementSettings(raw.judgement),
    flags: flagSettings(raw.flags, loadRegistry()),
    litellm: litellmBase && (adminKey || raw.execution) ? { baseUrl: configuredUrl(litellmBase, 'litellm.baseUrl'), adminUrl: configuredUrl(process.env.LITELLM_ADMIN_URL || raw.litellm?.adminUrl || litellmBase.replace(/\/v1\/?$/, ''), 'litellm.adminUrl'), masterKey: adminKey, models: models.map((model: any) => model.modelId), ttl: raw.litellm?.ttl || '4h', settlementDelayMs: number(raw.litellm?.settlementDelayMs, 60000, 0, 3600000, 'litellm.settlementDelayMs') } : undefined
  };
  if (config.execution !== undefined) {
    const value = config.execution;
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !['team', 'heartbeatMs'].includes(key)) || typeof value.team !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,127}$/.test(value.team)) throw new Error('execution requires a configured Ploeg team');
    if (!config.ploeg || config.ploeg.demo || !config.ploeg.tokenEnv) throw new Error('execution requires a real Ploeg API connection with a server credential');
    if (config.ploeg.teams && !config.ploeg.teams.includes(value.team)) throw new Error('execution.team must be within the Ploeg consumer scope');
    value.heartbeatMs = number(value.heartbeatMs, 15000, 1000, 20000, 'execution.heartbeatMs');
    if (config.runtime.agentEnvironment?.includes(config.ploeg.tokenEnv)) throw new Error('The Ploeg consumer credential must never enter an agent workspace');
    if (config.litellm) config.litellm.masterKey = '';
    if (mode === 'live' && !config.litellm?.baseUrl) throw new Error('Ploeg execution requires an inference gateway base URL');
    if (mode === 'live' && config.gatewayPolicy) throw new Error('Ploeg execution requires provider and region restrictions to be enforced in the control-plane gateway policy');
  }
  const agentHostOrigins = (raw.auth ?? {}).agentHostOrigins;
  if (agentHostOrigins !== undefined) {
    if (!Array.isArray(agentHostOrigins) || agentHostOrigins.length > 20 || !agentHostOrigins.every(isAgentHostOriginPattern)) throw new Error('auth.agentHostOrigins must list up to 20 page origins such as vscode-file://vscode-app or https://vscode.dev, or "*" for any');
    config.auth.agentHostOrigins = agentHostOrigins.map((origin: string) => origin.trim().replace(/\/+$/, ''));
  }
  const agentHostOriginMode = (raw.auth ?? {}).agentHostOriginMode;
  if (agentHostOriginMode !== undefined && agentHostOriginMode !== 'report' && agentHostOriginMode !== 'enforce') throw new Error('auth.agentHostOriginMode must be "report" or "enforce"');
  config.auth.agentHostOriginMode = agentHostOriginMode ?? 'report';
  const oidc = (raw.auth ?? {}).oidc;
  if (oidc !== undefined) {
    if (!oidc || typeof oidc !== 'object' || Array.isArray(oidc)) throw new Error('auth.oidc must be an object');
    if (typeof oidc.clientId !== 'string' || !/^[A-Za-z0-9_.:-]{1,200}$/.test(oidc.clientId)) throw new Error('auth.oidc.clientId must be the application client id');
    const scopes = oidc.scopes ?? ['openid', 'email', 'profile'];
    if (!Array.isArray(scopes) || !scopes.length || scopes.length > 20 || scopes.some((scope: unknown) => typeof scope !== 'string' || !oauthScopeToken.test(scope)) || !scopes.includes('openid')) throw new Error('auth.oidc.scopes must list scope names including openid');
    const roles: Record<string, string[]> = { admin: ['unfold-admins'], operator: ['unfold-operators'], viewer: ['unfold-viewers'], ...(oidc.roles ?? {}) };
    for (const role of ['admin', 'operator', 'viewer']) if (!Array.isArray(roles[role]) || roles[role].length > 20 || roles[role].some((group: unknown) => typeof group !== 'string' || !/^[A-Za-z0-9_.:@ -]{1,100}$/.test(group))) throw new Error(`auth.oidc.roles.${role} must list group names`);
    for (const key of ['roleClaim', 'groupsClaim', 'displayName', 'clientSecretEnv']) if (oidc[key] !== undefined && (typeof oidc[key] !== 'string' || !oidc[key] || oidc[key].length > 100)) throw new Error(`auth.oidc.${key} must be a short string`);
    if (oidc.subjectNamespace !== undefined && (typeof oidc.subjectNamespace !== 'string' || !oidc.subjectNamespace.trim() || oidc.subjectNamespace.length > 300)) throw new Error('auth.oidc.subjectNamespace must be a non-empty string of at most 300 characters');
    const exchange = oidc.exchange === undefined ? undefined : oidcExchange(oidc.exchange);
    const clientSecret = oidc.clientSecretEnv ? process.env[oidc.clientSecretEnv] : undefined;
    if (oidc.clientSecretEnv && !clientSecret) throw new Error(`auth.oidc.clientSecretEnv names ${oidc.clientSecretEnv}, which is not set`);
    config.auth.oidc = { issuer: configuredUrl(oidc.issuer, 'auth.oidc.issuer'), ...(oidc.subjectNamespace !== undefined ? { subjectNamespace: oidc.subjectNamespace.replace(/\/$/, '') } : {}), clientId: oidc.clientId, ...(clientSecret ? { clientSecret } : {}), scopes, displayName: oidc.displayName ?? 'Authentik', roleClaim: oidc.roleClaim ?? 'unfold_role', groupsClaim: oidc.groupsClaim ?? 'groups', roles: roles as Record<'admin' | 'operator' | 'viewer', string[]>, ...(exchange ? { exchange } : {}) };
  } else delete (config.auth as { oidc?: unknown }).oidc;
  config.auth.localLogin = localLoginSetting(raw.auth?.localLogin);
  if (!config.auth.localLogin && !config.auth.oidc) throw new Error('Local password sign-in is turned off (auth.localLogin or UNFOLD_LOCAL_LOGIN is false) and auth.oidc is not configured, so nobody could sign in. Configure auth.oidc, or turn local sign-in back on.');
  for (const [at, exchange] of [['ploeg.personTokens', config.ploeg?.personTokens], ['knowledge.personTokens', config.knowledge?.personTokens]] as const) {
    if (!exchange) continue;
    if (!config.auth.oidc) throw new Error(`${at} needs auth.oidc: Unfold exchanges the token a person signed in with`);
    if (!process.env[exchange.clientSecretEnv]) throw new Error(`${at}.clientSecretEnv names ${exchange.clientSecretEnv}, which is not set`);
    if (config.runtime.agentEnvironment?.includes(exchange.clientSecretEnv)) throw new Error('The token exchange secret must never enter an agent workspace');
  }
  const mcp = mcpHttpSettings();
  if (mcp) {
    if (mode !== 'live') throw new Error('UNFOLD_MCP_RESOURCE serves unfold-mcp over HTTP for signed-in people, which needs live mode');
    if (!config.auth.oidc) throw new Error('UNFOLD_MCP_RESOURCE needs auth.oidc: an MCP sign-in maps to the account the same person has from single sign-on');
    if (!mcp.subjectNamespace && new URL(mcp.issuer).origin !== new URL(config.auth.oidc.issuer).origin) throw new Error('UNFOLD_MCP_ISSUER is on another origin than auth.oidc.issuer, so its subjects may not be the same people; serve both from one identity provider, or set UNFOLD_MCP_SUBJECT_NAMESPACE to the namespace whose subjects match');
    config.mcp = mcp;
  }
  config.runtime.maxToolCalls = number(raw.runtime?.maxToolCalls, 80, 1, 2000, 'runtime.maxToolCalls');
  config.runtime.reconnectGraceMs = number(raw.runtime?.reconnectGraceMs, 300_000, 1000, 900_000, 'runtime.reconnectGraceMs');
  if (raw.runtime?.briefCheck !== undefined && typeof raw.runtime.briefCheck !== 'boolean') throw new Error('runtime.briefCheck must be true or false');
  config.runtime.briefCheck = raw.runtime?.briefCheck ?? true;
  if (!existsSync(config.publicDir)) throw new Error('Browser application directory is missing');
  if (config.browserDir && !existsSync(`${config.browserDir}/index.html`)) throw new Error('UNFOLD_BROWSER_DIR holds no index.html; npm run browser:build writes one to dist');
  if (config.taskSources?.some(source => source.ploeg) && !config.execution) throw new Error('Ploeg tracker targets require shared execution configuration');
  config.delivery = validateDeliveryConfig(raw.delivery, config);
  config.reports = reportSettings(raw.reports, config.taskSources, mode);
  if (raw.notifications !== undefined) config.notifications = notificationSettings(raw.notifications);

  config.acceptanceCalendar = acceptanceCalendarSettings(raw.acceptanceCalendar);
  if (raw.tenancy !== undefined) config.tenancy = tenancySettings(raw.tenancy);
  if (raw.outboundEvents !== undefined) config.outboundEvents = outboundEventsSettings(raw.outboundEvents);
  const proxies = trustedProxySettings(raw.trustedProxies);
  if (proxies) config.trustedProxies = proxies;
  const hsts = hstsSettings(raw.hsts, config.baseUrl);
  if (hsts) config.hsts = hsts;
  config.rateLimits = rateLimitSettings(raw.rateLimits);
  const billing = billingSettings(raw.billing, billingExporters, { env: process.env, dataDir, agentEnvironment: config.runtime.agentEnvironment ?? [] });
  if (billing) config.billing = billing;
  if (raw.identity !== undefined) config.identity = identitySettings(raw.identity, { oidc: Boolean(config.auth.oidc), baseUrl: config.baseUrl });
  if (raw.costExportReaders !== undefined) config.costExportReaders = costExportReaderSettings(raw.costExportReaders, config);
  return config;
}
