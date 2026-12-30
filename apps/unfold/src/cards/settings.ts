import { newCalendar, type Calendar, type Hours } from './calendar.ts';
import { matcherOf } from './file-rules.ts';
import { defaultKind, gatesOf, kindsOf, type Gate, type KindOf, type Kinds, type Statuses } from './statuses.ts';

/** One repository's rules: its release environment, the paths it calls sensitive (`rarity`) and its test and documentation paths (`shape`). */
export type CardRepositorySettings = { releaseEnvironment?: string; rarity?: { sensitivePaths?: string[]; attentionPaths?: string[] }; shape?: { testPaths?: string[]; docPaths?: string[] } };
/** One board's rules, keyed `<provider>:<scope>`: its status kinds and gates. */
export type CardBoardSettings = { statusKinds?: Kinds; gates?: Statuses };
/** One Team's rules: its working hours. */
export type CardTeamSettings = { workingHours?: Hours };
/** The rules Unfold reads delivery facts with. Every setting is optional. Look first reads the paths of `repositories` too. */
export type CardRuleSettings = { bots?: string[]; flow?: boolean; repositories?: Record<string, CardRepositorySettings>; boards?: Record<string, CardBoardSettings>; teams?: Record<string, CardTeamSettings> };

const repoKey = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const boardKey = /^[a-z][a-z0-9_-]{0,31}:[^\u0000-\u001f]{0,256}$/;
const teamKey = /^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,99}$/;
const login = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}(?:\[bot\])?$/;
const environment = /^[a-z0-9][a-z0-9._-]{0,62}$/;

function object(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${path} must be an object`);
  return value as Record<string, unknown>;
}
function only(value: Record<string, unknown>, path: string, keys: string[]): void {
  const extra = Object.keys(value).find(key => !keys.includes(key));
  if (extra) throw new Error(`${path}.${extra} is not a setting; it accepts ${keys.join(', ')}`);
}
function strings(value: unknown, path: string, max = 100, pattern?: RegExp): string[] {
  if (!Array.isArray(value) || value.length > max || value.some(item => typeof item !== 'string' || !item.trim() || item.length > 256 || (pattern && !pattern.test(item)))) throw new Error(`${path} must list at most ${max} names`);
  return [...value as string[]];
}
function flag(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`${path} must be true or false`);
  return value;
}

function pathLists<K extends string>(value: unknown, path: string, keys: readonly K[]): Partial<Record<K, string[]>> {
  const lists = object(value, path);
  only(lists, path, [...keys]);
  return Object.fromEntries(Object.entries(lists).map(([key, list]) => {
    const patterns = strings(list, `${path}.${key}`);
    matcherOf(key, patterns);
    return [key, patterns];
  })) as Partial<Record<K, string[]>>;
}

/** Validates `cards.rules` strictly, compiling every pattern, calendar and status list so a mistake fails at start-up. */
export function validateCardRules(raw: unknown): CardRuleSettings {
  if (raw === undefined) return {};
  const data = object(raw, 'cards.rules');
  only(data, 'cards.rules', ['bots', 'flow', 'repositories', 'boards', 'teams']);
  const out: CardRuleSettings = {};
  if (data.bots !== undefined) out.bots = strings(data.bots, 'cards.rules.bots', 50, login);
  if (data.flow !== undefined) out.flow = flag(data.flow, 'cards.rules.flow');
  if (data.repositories !== undefined) {
    const repositories = object(data.repositories, 'cards.rules.repositories');
    if (Object.keys(repositories).length > 500) throw new Error('cards.rules.repositories names at most 500 repositories');
    out.repositories = {};
    for (const [repo, value] of Object.entries(repositories)) {
      const path = `cards.rules.repositories.${repo}`;
      if (!repoKey.test(repo)) throw new Error(`${path} must be keyed owner/name`);
      const rule = object(value, path);
      only(rule, path, ['releaseEnvironment', 'rarity', 'shape']);
      const entry: CardRepositorySettings = {};
      if (rule.releaseEnvironment !== undefined) { if (typeof rule.releaseEnvironment !== 'string' || !environment.test(rule.releaseEnvironment)) throw new Error(`${path}.releaseEnvironment must be a lowercase environment name`); entry.releaseEnvironment = rule.releaseEnvironment; }
      if (rule.rarity !== undefined) entry.rarity = pathLists(rule.rarity, `${path}.rarity`, ['sensitivePaths', 'attentionPaths']);
      if (rule.shape !== undefined) entry.shape = pathLists(rule.shape, `${path}.shape`, ['testPaths', 'docPaths']);
      out.repositories[repo.toLowerCase()] = entry;
    }
  }
  if (data.boards !== undefined) {
    const boards = object(data.boards, 'cards.rules.boards');
    out.boards = {};
    for (const [key, value] of Object.entries(boards)) {
      const path = `cards.rules.boards.${key}`;
      if (!boardKey.test(key)) throw new Error(`${path} must be keyed <provider>:<board id>, for example vikunja:10`);
      const rule = object(value, path);
      only(rule, path, ['statusKinds', 'gates']);
      const entry: CardBoardSettings = {};
      if (rule.statusKinds !== undefined) { entry.statusKinds = object(rule.statusKinds, `${path}.statusKinds`) as Kinds; kindsOf(entry.statusKinds); }
      if (rule.gates !== undefined) { entry.gates = object(rule.gates, `${path}.gates`) as Statuses; gatesOf(entry.gates); }
      out.boards[key] = entry;
    }
  }
  if (data.teams !== undefined) {
    const teams = object(data.teams, 'cards.rules.teams');
    out.teams = {};
    for (const [team, value] of Object.entries(teams)) {
      const path = `cards.rules.teams.${team}`;
      if (!teamKey.test(team)) throw new Error(`${path} must be keyed by a Team name`);
      const rule = object(value, path);
      only(rule, path, ['workingHours']);
      const entry: CardTeamSettings = {};
      if (rule.workingHours !== undefined) { entry.workingHours = object(rule.workingHours, `${path}.workingHours`) as Hours; newCalendar(entry.workingHours); }
      out.teams[team] = entry;
    }
  }
  return out;
}

/** The rules one Work Item's delivery facts are read with. */
export type CardRules = { bots: readonly string[]; flow: boolean; releaseEnvironment(repo: string): string; calendar(team: string): Calendar; kindOf(provider: string, scope: string): KindOf; gateOf(provider: string, scope: string): (status: string) => Gate | null };

/** Compiles validated settings: production is the release environment, statuses are read by name and work is counted Monday to Friday, unless the settings say otherwise. */
export function resolveCardRules(settings: CardRuleSettings): CardRules {
  const compiled = <From, To>(entries: [string, From | undefined][], compile: (value: From) => To) => new Map(entries.flatMap(([key, value]) => value === undefined ? [] : [[key, compile(value)] as const]));
  const boards = Object.entries(settings.boards ?? {});
  const calendars = compiled(Object.entries(settings.teams ?? {}).map(([team, rule]) => [team, rule.workingHours]), newCalendar);
  const kinds = compiled(boards.map(([board, rule]) => [board, rule.statusKinds]), kindsOf);
  const gates = compiled(boards.map(([board, rule]) => [board, rule.gates]), gatesOf);
  const usual = newCalendar();
  const boardOf = <T>(map: Map<string, T>, provider: string, scope: string) => map.get(`${provider}:${scope}`) ?? map.get(`${provider}:*`);
  return {
    bots: settings.bots ?? [], flow: settings.flow !== false,
    releaseEnvironment: repo => settings.repositories?.[repo.toLowerCase()]?.releaseEnvironment ?? 'production',
    calendar: team => calendars.get(team) ?? usual,
    kindOf: (provider, scope) => boardOf(kinds, provider, scope) ?? defaultKind,
    gateOf: (provider, scope) => boardOf(gates, provider, scope) ?? (() => null),
  };
}
