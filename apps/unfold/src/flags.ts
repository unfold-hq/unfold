import { existsSync, readFileSync, unwatchFile, watchFile } from 'node:fs';
import { resolve } from 'node:path';

/** The three kinds of flag: unfinished work with a removal date, a kill switch, and something only some people get. */
export type FlagKind = 'release' | 'ops' | 'permission';
/** OpenFeature's resolution reasons, without a percentage split. */
export type FlagReason = 'STATIC' | 'DEFAULT' | 'TARGETING_MATCH' | 'DISABLED' | 'ERROR';
/** OpenFeature's error codes. */
export type FlagErrorCode = 'FLAG_NOT_FOUND' | 'PARSE_ERROR' | 'GENERAL';
/** Where a flag's effective rule came from, lowest precedence first. */
export type FlagSource = 'code' | 'config' | 'file' | 'override';

/** What Unfold records about a flag besides its rule: who owns it, when it goes, and where it shows. */
export interface FlagMetadata {
  kind: FlagKind;
  owner: string;
  created: string;
  expires?: string;
  title: string;
  description: string;
  /** Sent to the browser as an evaluated value in `/api/bootstrap`. */
  client: boolean;
  /** A person may opt in or out of it under Settings › Labs. */
  labs: boolean;
}

/** A flagd flag rule whose variants are on or off: `state`, `variants`, `defaultVariant` and optional JsonLogic `targeting`. */
export interface FlagRule {
  state: 'ENABLED' | 'DISABLED';
  variants: Record<string, boolean>;
  defaultVariant: string;
  targeting?: unknown;
}

/** A flag this version of Unfold knows: a flagd rule with Unfold's metadata. */
export interface FlagDefinition extends FlagRule { metadata: FlagMetadata }

/** A flagd document: flag rules and shared `$evaluators`, as in a flagd flag file. */
export interface FlagDocument {
  flags?: Record<string, Partial<FlagRule>>;
  $evaluators?: Record<string, unknown>;
}

/** The code's registry: every flag with its full definition. */
export interface FlagRegistry {
  flags: Record<string, FlagDefinition>;
  $evaluators?: Record<string, unknown>;
}

/** Whom a flag is evaluated for: `targetingKey` plus any attributes targeting reads. */
export interface FlagContext { targetingKey?: string; [attribute: string]: unknown }

/** A flag's value for one context, with why it has that value. */
export interface FlagEvaluation {
  flagKey: string;
  value: boolean;
  variant?: string;
  reason: FlagReason;
  errorCode?: FlagErrorCode;
  errorMessage?: string;
  flagMetadata: Record<string, string>;
}

/** An administrator's forced variant, stored by the application: for everyone, or only for the Teams it names. */
export interface FlagOverride { variant: string; teams?: string[]; reason: string; by: string; at: string }

/** One flag as an administrator sees it. */
export interface FlagView {
  key: string;
  metadata: FlagMetadata;
  rule: FlagRule;
  source: FlagSource;
  override: FlagOverride | null;
  expired: boolean;
  evaluation: FlagEvaluation;
  evaluations: Record<string, number>;
  /** Every evaluation since the process started served one variant: a release flag that may be ready to remove. */
  settled: string | null;
}

const kinds: readonly FlagKind[] = ['release', 'ops', 'permission'];
const keyPattern = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const maxRefDepth = 16;
const watchIntervalMs = 5000;
const maxOverrideTeams = 50;

class FlagParseError extends Error {}

/** A key is `area.feature-name`: lowercase dotted segments, each starting with a letter. */
export function validFlagKey(key: string): boolean { return keyPattern.test(key); }

function plainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function checkRule(rule: unknown, where: string, partial: boolean): Partial<FlagRule> {
  if (!plainObject(rule)) throw new Error(`${where} must be an object`);
  const allowed = ['state', 'variants', 'defaultVariant', 'targeting', 'metadata'];
  for (const key of Object.keys(rule)) if (!allowed.includes(key)) throw new Error(`${where}.${key} is not a flagd flag field`);
  if (rule.state !== undefined && rule.state !== 'ENABLED' && rule.state !== 'DISABLED') throw new Error(`${where}.state must be ENABLED or DISABLED`);
  if (rule.variants !== undefined) {
    if (!plainObject(rule.variants) || !Object.keys(rule.variants).length) throw new Error(`${where}.variants must name at least one variant`);
    for (const [name, value] of Object.entries(rule.variants)) {
      if (!/^[A-Za-z0-9_.-]{1,64}$/.test(name)) throw new Error(`${where}.variants.${name} is not a variant name`);
      if (typeof value !== 'boolean') throw new Error(`${where}.variants.${name} must be true or false`);
    }
  }
  if (rule.defaultVariant !== undefined && typeof rule.defaultVariant !== 'string') throw new Error(`${where}.defaultVariant must name a variant`);
  if (rule.targeting !== undefined && !plainObject(rule.targeting)) throw new Error(`${where}.targeting must be a JsonLogic object`);
  if (!partial) for (const key of ['state', 'variants', 'defaultVariant'] as const) if (rule[key] === undefined) throw new Error(`${where}.${key} is required`);
  return rule as Partial<FlagRule>;
}

function checkMetadata(metadata: unknown, where: string): FlagMetadata {
  if (!plainObject(metadata)) throw new Error(`${where}.metadata must be an object`);
  if (!kinds.includes(metadata.kind as FlagKind)) throw new Error(`${where}.metadata.kind must be one of ${kinds.join(', ')}`);
  for (const key of ['owner', 'title', 'description'] as const) if (typeof metadata[key] !== 'string' || !String(metadata[key]).trim()) throw new Error(`${where}.metadata.${key} is required`);
  if (typeof metadata.created !== 'string' || !datePattern.test(metadata.created)) throw new Error(`${where}.metadata.created must be a date (YYYY-MM-DD)`);
  if (metadata.expires !== undefined && (typeof metadata.expires !== 'string' || !datePattern.test(metadata.expires))) throw new Error(`${where}.metadata.expires must be a date (YYYY-MM-DD)`);
  if (metadata.kind === 'release' && metadata.expires === undefined) throw new Error(`${where}.metadata.expires is required for a release flag`);
  for (const key of ['client', 'labs'] as const) if (typeof metadata[key] !== 'boolean') throw new Error(`${where}.metadata.${key} must be true or false`);
  return metadata as unknown as FlagMetadata;
}

/** Validates the code's flag registry: every key well-formed, every rule complete and every flag's metadata present. */
export function checkRegistry(raw: unknown): FlagRegistry {
  if (!plainObject(raw) || !plainObject(raw.flags)) throw new Error('The flag registry must have a flags object');
  const flags: Record<string, FlagDefinition> = {};
  for (const [key, value] of Object.entries(raw.flags)) {
    if (!validFlagKey(key)) throw new Error(`Flag key ${key} must be area.feature-name in lowercase`);
    const rule = checkRule(value, `flags.${key}`, false) as FlagRule & { metadata?: unknown };
    if (!Object.hasOwn(rule.variants, rule.defaultVariant)) throw new Error(`flags.${key}.defaultVariant names no variant`);
    flags[key] = { state: rule.state, variants: rule.variants, defaultVariant: rule.defaultVariant, ...(rule.targeting ? { targeting: rule.targeting } : {}), metadata: checkMetadata(rule.metadata, `flags.${key}`) };
  }
  if (raw.$evaluators !== undefined && !plainObject(raw.$evaluators)) throw new Error('$evaluators must be an object');
  return { flags, ...(raw.$evaluators ? { $evaluators: raw.$evaluators as Record<string, unknown> } : {}) };
}

/** Unfold's flag registry, read from `src/flag-registry.json`. */
export function loadRegistry(): FlagRegistry {
  return checkRegistry(JSON.parse(readFileSync(new URL('./flag-registry.json', import.meta.url), 'utf8')));
}

/**
 * Validates a deployment's flagd document against the registry. A rule may change a known flag's state, variants,
 * default variant and targeting, never its metadata. A flag the registry does not know is reported in `unknown` and
 * left out, so a deployment can name a flag before the version that adds it ships.
 */
export function checkDocument(raw: unknown, registry: FlagRegistry, where = 'flags'): { document: FlagDocument; unknown: string[] } {
  if (raw === undefined || raw === null) return { document: {}, unknown: [] };
  if (!plainObject(raw)) throw new Error(`${where} must be a flagd document with a flags object`);
  for (const key of Object.keys(raw)) if (!['flags', '$evaluators', '$schema', 'metadata', 'file'].includes(key)) throw new Error(`${where}.${key} is not a flagd document field`);
  const unknown: string[] = [];
  const flags: Record<string, Partial<FlagRule>> = {};
  if (raw.flags !== undefined) {
    if (!plainObject(raw.flags)) throw new Error(`${where}.flags must be an object`);
    for (const [key, value] of Object.entries(raw.flags)) {
      if (!Object.hasOwn(registry.flags, key)) { unknown.push(key); continue; }
      const rule = checkRule(value, `${where}.flags.${key}`, true) as Partial<FlagRule> & { metadata?: unknown };
      if (rule.metadata !== undefined) throw new Error(`${where}.flags.${key}.metadata belongs to the code's registry, not a deployment`);
      const variants = rule.variants ?? registry.flags[key].variants;
      const defaultVariant = rule.defaultVariant ?? registry.flags[key].defaultVariant;
      if (!Object.hasOwn(variants, defaultVariant)) throw new Error(`${where}.flags.${key}.defaultVariant names no variant`);
      flags[key] = rule;
    }
  }
  if (raw.$evaluators !== undefined && !plainObject(raw.$evaluators)) throw new Error(`${where}.$evaluators must be an object`);
  return { document: { flags, ...(raw.$evaluators ? { $evaluators: raw.$evaluators as Record<string, unknown> } : {}) }, unknown };
}

/** The deployment's flag settings: an inline flagd document and an optional watched flagd file. `registry` stands in for the flags of the code, for a test of flags Unfold does not ship. */
export interface FlagSettings { document: FlagDocument; file?: string; unknown: string[]; registry?: FlagRegistry }

/** Reads `config.flags` and `UNFOLD_FLAGS_FILE`. The file, when named, wins over the inline document and is watched. */
export function flagSettings(raw: unknown, registry: FlagRegistry, env: NodeJS.ProcessEnv = process.env): FlagSettings {
  const { document, unknown } = checkDocument(raw, registry);
  if (plainObject(raw) && raw.file !== undefined && typeof raw.file !== 'string') throw new Error('flags.file must be a path');
  const named = env.UNFOLD_FLAGS_FILE || (plainObject(raw) && typeof raw.file === 'string' ? raw.file : undefined);
  return { document, ...(named ? { file: resolve(named) } : {}), unknown };
}

const truthy = (value: unknown): boolean => Array.isArray(value) ? value.length > 0 : Boolean(value);

function lookup(data: unknown, path: unknown): unknown {
  if (path === '' || path === null || path === undefined) return data;
  let current: unknown = data;
  for (const part of String(path).split('.')) {
    if (current === null || current === undefined || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function flagdLookup(data: Record<string, unknown>, path: unknown): unknown {
  const text = String(path ?? '');
  if (text.startsWith('$flagd.')) return lookup(data.$flagd, text.slice('$flagd.'.length));
  return lookup(data, text);
}

function evaluate(rule: unknown, data: Record<string, unknown>): unknown {
  if (Array.isArray(rule)) return rule.map(item => evaluate(item, data));
  if (!plainObject(rule)) return rule;
  const ops = Object.keys(rule);
  if (ops.length !== 1) throw new FlagParseError(`A JsonLogic rule has exactly one operator, found ${ops.length}`);
  const op = ops[0];
  const raw = rule[op];
  const args = Array.isArray(raw) ? raw : [raw];
  const value = (index: number) => evaluate(args[index], data);
  switch (op) {
    case 'var': {
      const path = value(0);
      const found = flagdLookup(data, path);
      return found === undefined ? (args.length > 1 ? value(1) : null) : found;
    }
    case 'if': case '?:': {
      for (let i = 0; i + 1 < args.length; i += 2) if (truthy(value(i))) return value(i + 1);
      return args.length % 2 === 1 ? value(args.length - 1) : null;
    }
    case '==': return value(0) == value(1);
    case '===': return value(0) === value(1);
    case '!=': return value(0) != value(1);
    case '!==': return value(0) !== value(1);
    case '!': return !truthy(value(0));
    case '!!': return truthy(value(0));
    case 'or': { let last: unknown = null; for (let i = 0; i < args.length; i++) { last = value(i); if (truthy(last)) return last; } return last; }
    case 'and': { let last: unknown = null; for (let i = 0; i < args.length; i++) { last = value(i); if (!truthy(last)) return last; } return last; }
    case 'in': {
      const needle = value(0);
      const haystack = value(1);
      if (Array.isArray(haystack)) return haystack.includes(needle);
      if (typeof haystack === 'string') return haystack.includes(String(needle));
      return false;
    }
    default: throw new FlagParseError(`Unknown JsonLogic operator ${op}`);
  }
}

function resolveRefs(rule: unknown, evaluators: Record<string, unknown>, depth = 0): unknown {
  if (depth > maxRefDepth) throw new FlagParseError('$ref nests too deeply or refers to itself');
  if (Array.isArray(rule)) return rule.map(item => resolveRefs(item, evaluators, depth));
  if (!plainObject(rule)) return rule;
  if (Object.keys(rule).length === 1 && typeof rule.$ref === 'string') {
    if (!Object.hasOwn(evaluators, rule.$ref)) throw new FlagParseError(`$ref names no evaluator ${rule.$ref}`);
    return resolveRefs(evaluators[rule.$ref], evaluators, depth + 1);
  }
  return Object.fromEntries(Object.entries(rule).map(([key, value]) => [key, resolveRefs(value, evaluators, depth)]));
}

/** A flagd variant key that targeting returned as a boolean resolves as its string form, as flagd does. */
function variantName(result: unknown): string | null {
  if (result === null || result === undefined) return null;
  if (typeof result === 'string') return result;
  if (typeof result === 'boolean' || typeof result === 'number') return String(result);
  throw new FlagParseError('Targeting must return a variant name or null');
}

const evaluationError = (error: unknown): Pick<FlagEvaluation, 'reason' | 'errorCode' | 'errorMessage'> => ({ reason: 'ERROR', errorCode: error instanceof FlagParseError ? 'PARSE_ERROR' : 'GENERAL', errorMessage: error instanceof Error ? error.message : String(error) });
const statusError = (status: number, code: string, message: string) => Object.assign(new Error(message), { status, code });

/** Where administrator overrides persist. */
export interface FlagStore {
  flagOverrides(): Record<string, FlagOverride>;
  setFlagOverride(flagKey: string, override: FlagOverride | null, actor: string): void;
  /** Flags with a rollout an earlier version stored; they no longer apply and are only named in the log. */
  storedFlagRollouts?(): string[];
}

/** Whether an override reaches a context: always without Teams, otherwise for the Team the flag is asked about, or for a member of one who did not opt out. */
function reaches(override: FlagOverride, flagKey: string, context: FlagContext): boolean {
  if (!override.teams) return true;
  if (typeof context.team === 'string') return override.teams.includes(context.team);
  const optedOut = Array.isArray(context.labsOff) && context.labsOff.includes(flagKey);
  return !optedOut && Array.isArray(context.teams) && context.teams.some(team => override.teams!.includes(team));
}

/**
 * Unfold's feature flags: each is on or off, for everyone or per Team. Rules layer from the code's registry, then the
 * configuration file's flagd document, then a watched flagd file; each layer replaces only the fields it names. An
 * administrator's override wins over all of them. Targeting is a small part of flagd's JsonLogic: `var`, `if`,
 * comparisons for equality, `!`, `!!`, `and`, `or`, `in` and `$ref` to shared `$evaluators`.
 */
export class FeatureFlags {
  readonly registry: FlagRegistry;
  private readonly config: FlagDocument;
  private readonly file?: string;
  private readonly store?: FlagStore;
  private readonly log: (line: string) => void;
  private readonly now: () => Date;
  private readonly counts = new Map<string, Map<string, number>>();
  private readonly failed = new Set<string>();
  private fileDocument: FlagDocument = {};
  private overrides: Record<string, FlagOverride> = {};
  private watching = false;
  private fileError = '';

  constructor({ registry = loadRegistry(), settings = { document: {}, unknown: [] }, store, now = () => new Date(), log = (line: string) => console.error(line) }: { registry?: FlagRegistry; settings?: FlagSettings; store?: FlagStore; now?: () => Date; log?: (line: string) => void } = {}) {
    this.registry = registry;
    this.config = settings.document;
    this.file = settings.file;
    this.store = store;
    this.log = log;
    this.now = now;
    if (settings.unknown.length) log(JSON.stringify({ level: 'warn', event: 'flag.unknown', flags: settings.unknown, message: 'The configuration names flags this version does not know; they are ignored.' }));
    if (this.file) this.reloadFile();
    this.overrides = store?.flagOverrides() ?? {};
    const rollouts = (store?.storedFlagRollouts?.() ?? []).filter(key => Object.hasOwn(registry.flags, key));
    if (rollouts.length) log(JSON.stringify({ level: 'warn', event: 'flag.rollout_ignored', flags: rollouts, message: 'A rollout an earlier version stored no longer applies. Turn the flag on for everyone or for Teams under Settings, Labs.' }));
  }

  /** Re-reads the flag file. An unreadable or invalid file keeps the last good document and is logged. */
  reloadFile(): boolean {
    if (!this.file) return false;
    try {
      if (!existsSync(this.file)) { this.fileDocument = {}; this.fileError = ''; return true; }
      const { document, unknown } = checkDocument(JSON.parse(readFileSync(this.file, 'utf8')), this.registry, this.file);
      this.fileDocument = document;
      if (unknown.length) this.log(JSON.stringify({ level: 'warn', event: 'flag.unknown', flags: unknown, file: this.file }));
      this.fileError = '';
      return true;
    } catch (error) {
      this.fileError = error instanceof Error ? error.message : String(error);
      this.log(JSON.stringify({ level: 'error', event: 'flag.file_invalid', file: this.file, message: this.fileError }));
      return false;
    }
  }

  /** Polls the flag file for changes, as a mounted ConfigMap changes, until `close`. Does nothing without a file. */
  watch(): void {
    if (!this.file || this.watching) return;
    this.watching = true;
    watchFile(this.file, { interval: watchIntervalMs, persistent: false }, () => {
      if (this.reloadFile()) this.log(JSON.stringify({ level: 'info', event: 'flag.file_reloaded', file: this.file }));
    });
  }

  /** Stops watching the flag file. */
  close(): void {
    if (this.file && this.watching) unwatchFile(this.file);
    this.watching = false;
  }

  /** The flag file's path and the error that made the last reload fail, if any. */
  fileStatus(): { file: string | null; error: string } { return { file: this.file ?? null, error: this.fileError }; }

  private rule(flagKey: string): { rule: FlagRule; source: FlagSource } {
    const base = this.registry.flags[flagKey];
    let source: FlagSource = 'code';
    const rule: FlagRule = { state: base.state, variants: base.variants, defaultVariant: base.defaultVariant, ...(base.targeting ? { targeting: base.targeting } : {}) };
    for (const [layer, document] of [['config', this.config], ['file', this.fileDocument]] as const) {
      const change = document.flags?.[flagKey];
      if (!change) continue;
      Object.assign(rule, change);
      source = layer;
    }
    return { rule, source };
  }

  private evaluators(): Record<string, unknown> {
    return { ...(this.registry.$evaluators ?? {}), ...(this.config.$evaluators ?? {}), ...(this.fileDocument.$evaluators ?? {}) };
  }

  private resolve(flagKey: string, defaultValue: boolean, context: FlagContext): FlagEvaluation {
    if (!Object.hasOwn(this.registry.flags, flagKey)) return { flagKey, value: defaultValue, reason: 'ERROR', errorCode: 'FLAG_NOT_FOUND', errorMessage: `Flag ${flagKey} is not in the registry`, flagMetadata: {} };
    const { rule, source } = this.rule(flagKey);
    const kind = this.registry.flags[flagKey].metadata.kind;
    const pick = (variant: string, reason: FlagReason, from: FlagSource = source): FlagEvaluation => {
      if (!Object.hasOwn(rule.variants, variant)) throw new Error(`Targeting returned ${variant}, which is not a variant of ${flagKey}`);
      return { flagKey, value: rule.variants[variant], variant, reason, flagMetadata: { source: from, kind } };
    };
    try {
      const override = this.overrides[flagKey];
      if (override && Object.hasOwn(rule.variants, override.variant) && reaches(override, flagKey, context)) return pick(override.variant, override.teams ? 'TARGETING_MATCH' : 'STATIC', 'override');
      if (rule.state === 'DISABLED') return { flagKey, value: defaultValue, reason: 'DISABLED', flagMetadata: { source, kind } };
      if (!rule.targeting || !Object.keys(rule.targeting as object).length) return pick(rule.defaultVariant, 'STATIC');
      const chosen = variantName(evaluate(resolveRefs(rule.targeting, this.evaluators()), { ...context, $flagd: { flagKey } }));
      return chosen === null ? pick(rule.defaultVariant, 'DEFAULT') : pick(chosen, 'TARGETING_MATCH');
    } catch (error) {
      return { flagKey, value: defaultValue, ...evaluationError(error), flagMetadata: { source, kind } };
    }
  }

  private record(evaluation: FlagEvaluation): void {
    const label = evaluation.variant ?? evaluation.reason.toLowerCase();
    const counts = this.counts.get(evaluation.flagKey) ?? new Map<string, number>();
    counts.set(label, (counts.get(label) ?? 0) + 1);
    this.counts.set(evaluation.flagKey, counts);
    const failure = `${evaluation.flagKey}:${evaluation.errorCode}`;
    if (evaluation.reason !== 'ERROR' || this.failed.has(failure)) return;
    this.failed.add(failure);
    this.log(JSON.stringify({ level: 'warn', event: 'flag.evaluation_failed', 'feature_flag.key': evaluation.flagKey, 'error.type': evaluation.errorCode, 'feature_flag.error.message': evaluation.errorMessage ?? '' }));
  }

  /** Evaluates one flag for a context; `defaultValue` answers when the flag is unknown, disabled or its rule is broken. */
  evaluate(flagKey: string, defaultValue: boolean, context: FlagContext = {}): FlagEvaluation {
    const evaluation = this.resolve(flagKey, defaultValue, context);
    this.record(evaluation);
    return evaluation;
  }

  /** Whether a flag is on for a context; off when it cannot be evaluated. */
  enabled(flagKey: string, context: FlagContext = {}): boolean { return this.evaluate(flagKey, false, context).value; }

  private details(flagKey: string, context: FlagContext): FlagEvaluation {
    const base = this.registry.flags[flagKey];
    return this.evaluate(flagKey, base.variants[base.defaultVariant], context);
  }

  private keys(wanted: (metadata: FlagMetadata) => boolean): string[] {
    return Object.entries(this.registry.flags).filter(([, flag]) => wanted(flag.metadata)).map(([key]) => key);
  }

  /** Every flag the browser may see, as `{ key: value }`. Targeting rules never leave the server. */
  clientValues(context: FlagContext): Record<string, boolean> {
    return Object.fromEntries(this.keys(metadata => metadata.client).map(key => [key, this.details(key, context).value]));
  }

  /** The flags a person may opt in to or out of, each with its metadata and its value for them. */
  labs(context: FlagContext): { key: string; metadata: FlagMetadata; evaluation: FlagEvaluation }[] {
    return this.keys(metadata => metadata.labs).map(key => ({ key, metadata: this.registry.flags[key].metadata, evaluation: this.details(key, context) }));
  }

  /** Whether a flag's removal date has passed. */
  expired(flagKey: string): boolean {
    const expires = this.registry.flags[flagKey]?.metadata.expires;
    return Boolean(expires) && this.now().toISOString().slice(0, 10) > String(expires);
  }

  /** How often each variant of a flag was served since the process started. */
  evaluations(flagKey: string): Record<string, number> { return Object.fromEntries(this.counts.get(flagKey) ?? []); }

  /** Every flag with its effective rule, source, override, expiry and evaluation for one context, for administrators. */
  list(context: FlagContext): FlagView[] {
    return Object.entries(this.registry.flags).map(([key, flag]) => {
      const { rule, source } = this.rule(key);
      const override = this.overrides[key] ?? null;
      const evaluations = this.evaluations(key);
      const served = Object.keys(evaluations);
      const total = Object.values(evaluations).reduce((sum, count) => sum + count, 0);
      return { key, metadata: flag.metadata, rule, source: override ? 'override' : source, override, expired: this.expired(key), evaluation: this.details(key, context), evaluations, settled: served.length === 1 && total >= 50 ? served[0] : null };
    });
  }

  /** Sets or clears an administrator override, for everyone or for the Teams it names, and persists it. Throws for an unknown flag or variant. */
  setOverride(flagKey: string, variant: string | null, actor: string, reason: string, teams?: string[]): FlagOverride | null {
    if (!Object.hasOwn(this.registry.flags, flagKey)) throw statusError(404, 'flag_not_found', `Flag ${flagKey} is not in the registry.`);
    const { variants } = this.rule(flagKey).rule;
    if (variant !== null && !Object.hasOwn(variants, variant)) throw statusError(400, 'flag_variant', `Choose one of ${Object.keys(variants).join(', ')}.`);
    if (teams && (!teams.length || teams.length > maxOverrideTeams || !teams.every(team => /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(team)))) throw statusError(400, 'flag_teams', `Choose one to ${maxOverrideTeams} Teams.`);
    const override = variant === null ? null : { variant, ...(teams ? { teams: [...new Set(teams)] } : {}), reason, by: actor, at: this.now().toISOString() };
    this.store?.setFlagOverride(flagKey, override, actor);
    const { [flagKey]: _replaced, ...rest } = this.overrides;
    this.overrides = override ? { ...rest, [flagKey]: override } : rest;
    return override;
  }
}
