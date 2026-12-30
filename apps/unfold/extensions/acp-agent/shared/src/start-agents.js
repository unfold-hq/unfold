var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
const names = await import(__rewriteRelativeImportExtension(new URL('../public/core/agents.js', import.meta.url).href));
export const { ownComputer } = await import(__rewriteRelativeImportExtension(new URL('../public/core/own-computer-rules.js', import.meta.url).href));
export const { agentName, buildersOf, builderNames, versionsCost, runAgentName } = names;
/**
 * The agents a person can choose between for work of one Team, or undefined when there is nothing to choose: Ploeg lists
 * no agents, or every Role has only its own. An agent Ploeg calls unqualified is left out, because Ploeg refuses it
 * unless the Team allows such agents, and it does not say which Teams do (Ploeg ADR-0098).
 */
export function startAgents(team) {
    const roles = team.roles.map(role => ({ id: role.id, standard: role.agents?.find(agent => agent.standard)?.key ?? '', others: (role.agents ?? []).filter(agent => !agent.standard && agent.qualified).map(agent => agent.key) }));
    const keys = [...new Set(roles.flatMap(role => role.others))];
    if (!keys.length)
        return undefined;
    const choices = keys.map(key => ({
        key, name: agentName(key),
        keeps: roles.filter(role => role.standard && role.standard !== key && !role.others.includes(key)).map(role => ({ role: role.id, name: agentName(role.standard) })),
    }));
    return { own: [...new Set(roles.flatMap(role => role.standard ? [agentName(role.standard)] : []))], choices, most: Math.min(team.maxVersions ?? 1, choices.length + 1) };
}
/** The Teams of a person by id, and for each Team that leaves a choice the agents a project can name. */
export function teamChoices(teams) {
    return { teams: teams.map(team => team.id), agents: Object.fromEntries(teams.flatMap(team => { const agents = startAgents(team); return agents ? [[team.id, agents]] : []; })) };
}
/** Which Roles keep their own agent when the person chose this one, as one sentence with a leading space, or ''. */
export function keptAgents({ keeps }) {
    return keeps.length ? ` ${keeps.map(({ role, name }) => `The ${role} keeps ${name}`).join('. ')}.` : '';
}
