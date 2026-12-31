import type { AppConfig, User } from './types.ts';

/**
 * The Ploeg Teams the configuration gives a person: the ones `ploeg.userTeams` names for them, and for anyone it does
 * not name the ones everybody shares. An administrator needs neither, and every Team stays bound by `ploeg.teams`.
 */
export function teamsGiven(ploeg: AppConfig['ploeg'], user: Pick<User, 'id'>): readonly string[] {
  return ploeg?.userTeams?.[user.id] ?? ploeg?.sharedTeams ?? [];
}
