import type { AppConfig, User } from './types.ts';
import { teamsGiven } from './ploeg-teams.ts';

export type PloegSettings = NonNullable<AppConfig['ploeg']>;
/** One Ploeg in the settings, with the id and the name people know it by. */
export type NamedPloeg = PloegSettings & { id: string; name: string };

/** The Ploegs the settings name: the list `ploegs`, or the single `ploeg`. */
export function configuredPloegs(config: Pick<AppConfig, 'ploeg' | 'ploegs'>): NamedPloeg[] {
  if (config.ploegs) return config.ploegs;
  return config.ploeg && !config.ploeg.demo ? [{ id: 'ploeg', name: 'Ploeg', ...config.ploeg }] : [];
}

/** The address of a Ploeg as Unfold keeps it: HTTP(S), without credentials, a query, a fragment or a slash at the end; undefined when it is none. */
export function addressOf(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim() || value.length > 2048) return undefined;
  try {
    const url = new URL(value.trim());
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash && !/[%\\]/.test(url.pathname) ? url.href.replace(/\/+$/, '') : undefined;
  } catch { return undefined; }
}
/** Whether this is a list of Team names as the settings and the screen take it. */
export const areTeamNames = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 50 && value.every(team => typeof team === 'string' && Boolean(team.trim()) && team.length <= 100 && !/[\u0000-\u001f\u007f]/.test(team));
/** Whether people can read this as the name of a Ploeg: one line of at most 60 characters. */
export const isPloegName = (value: unknown): value is string => typeof value === 'string' && Boolean(value.trim()) && value.length <= 60 && !/[\u0000-\u001f\u007f]/.test(value);

/** Whether Unfold may hand work to a Ploeg: one is connected, it is no demo, and Unfold has a credential for it. */
export const takesWork = (ploeg: AppConfig['ploeg']): boolean => Boolean(ploeg?.url && !ploeg.demo && (ploeg.tokenEnv || ploeg.stored));

const union = <T>(lists: (readonly T[] | undefined)[]): T[] => [...new Set(lists.flatMap(list => list ?? []))];

/** What holds for all connected Ploegs together, for the parts of Unfold that ask about neither one of them. */
export function together(ploegs: readonly PloegSettings[]): PloegSettings | undefined {
  const [first] = ploegs;
  if (!first || ploegs.length === 1) return first;
  const people = union(ploegs.map(ploeg => Object.keys(ploeg.userTeams ?? {})));
  const models = ploegs.flatMap(ploeg => ploeg.models ?? []);
  const gateway = ploegs.find(ploeg => ploeg.computerGateway)?.computerGateway;
  const personTokens = ploegs.find(ploeg => ploeg.personTokens)?.personTokens;
  const trackerUrl = ploegs.find(ploeg => ploeg.trackerUrl)?.trackerUrl;
  return {
    url: first.url, ...(first.tokenEnv ? { tokenEnv: first.tokenEnv } : {}), ...(first.stored ? { stored: true } : {}), ...(first.connects ? { connects: first.connects } : {}),
    ...(ploegs.every(ploeg => ploeg.teams) ? { teams: union(ploegs.map(ploeg => ploeg.teams)) } : {}),
    sharedTeams: union(ploegs.map(ploeg => ploeg.sharedTeams)),
    userTeams: Object.fromEntries(people.map(id => [id, union(ploegs.map(ploeg => teamsGiven(ploeg, { id } as User)))])),
    ...(models.length ? { models } : {}), ...(gateway ? { computerGateway: gateway } : {}), ...(personTokens ? { personTokens } : {}), ...(trackerUrl ? { trackerUrl } : {}),
  };
}
