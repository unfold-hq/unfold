// @ts-nocheck
import type { PloegTeam } from './ploeg.ts';

/** Who builds a task: the first agent, '' for the Team's own, and the others that each make a version of it. */
export type Builders = { agent?: string; versions?: string[] };

const names = await import(new URL('../public/core/agents.js', import.meta.url).href) as { agentName(key: string): string; buildersOf(chosen: Builders): string[]; builderNames(builders: string[], own?: string[]): string; versionsCost(count: number, budgetUsd: number | null, money: (usd: number) => string, free?: number): string; runAgentName(run: { harness?: string | null; harnessProfile?: string | null }): string };
export const { ownComputer } = await import(new URL('../public/core/own-computer-rules.js', import.meta.url).href) as { ownComputer: string };
export const { agentName, buildersOf, builderNames, versionsCost, runAgentName } = names;

/** An agent a person can choose for work they start. `key` is what Ploeg takes; `keeps` are the Roles that may not use it, each with the agent it keeps. */
export type StartAgent = { key: string; name: string; keeps: { role: string; name: string }[] };
/** The agents of a Team: what its Roles use when nobody chooses, by name, and what a person can choose instead. `most` is how many of them can build one task, each a version of its own; 1 with a Ploeg that knows no versions. */
export type StartAgents = { own: string[]; choices: StartAgent[]; most: number };

/**
 * The agents a person can choose between for work of one Team, or undefined when there is nothing to choose: Ploeg lists
 * no agents, or every Role has only its own. An agent Ploeg calls unqualified is left out, because Ploeg refuses it
 * unless the Team allows such agents, and it does not say which Teams do (Ploeg ADR-0098).
 */
export function startAgents(team: Pick<PloegTeam, 'roles' | 'maxVersions'>): StartAgents | undefined {
  const roles = team.roles.map(role => ({ id: role.id, standard: role.agents?.find(agent => agent.standard)?.key ?? '', others: (role.agents ?? []).filter(agent => !agent.standard && agent.qualified).map(agent => agent.key) }));
  const keys = [...new Set(roles.flatMap(role => role.others))];
  if (!keys.length) return undefined;
  const choices = keys.map(key => ({
    key, name: agentName(key),
    keeps: roles.filter(role => role.standard && role.standard !== key && !role.others.includes(key)).map(role => ({ role: role.id, name: agentName(role.standard) })),
  }));
  return { own: [...new Set(roles.flatMap(role => role.standard ? [agentName(role.standard)] : []))], choices, most: Math.min(team.maxVersions ?? 1, choices.length + 1) };
}

/** The Teams of a person by id, and for each Team that leaves a choice the agents a project can name. */
export function teamChoices(teams: Pick<PloegTeam, 'id' | 'roles' | 'maxVersions'>[]): { teams: string[]; agents: Record<string, StartAgents> } {
  return { teams: teams.map(team => team.id), agents: Object.fromEntries(teams.flatMap(team => { const agents = startAgents(team); return agents ? [[team.id, agents]] : []; })) };
}

/** Which Roles keep their own agent when the person chose this one, as one sentence with a leading space, or ''. */
export function keptAgents({ keeps }: StartAgent): string {
  return keeps.length ? ` ${keeps.map(({ role, name }) => `The ${role} keeps ${name}`).join('. ')}.` : '';
}
