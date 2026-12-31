/**
 * @typedef {{ own: string[], choices: { key: string, name: string, keeps: { role: string, name: string }[] }[], most?: number }} OfferedAgents
 */

/** Whether several harnesses can build one task. */
export const takesSeveral = agents => (agents?.most ?? 1) > 1;

/**
 * The chosen agents that the Team offers, its own (`''`) first and no more than can build one task. Without any of them
 * it is the Team's own.
 * @param {OfferedAgents | undefined} agents
 * @param {string[]} chosen
 * @returns {string[]}
 */
export function offeredBuilders(agents, chosen) {
  const offered = agents ? ['', ...agents.choices.map(({ key }) => key)].filter(key => chosen.includes(key)).slice(0, agents.most ?? 1) : [];
  return offered.length ? offered : [''];
}

/** The agents of a form as they are sent: the first one, and the others that each make a version of the same task. */
export function buildersBody([agent = '', ...versions]) { return { agent, versions }; }

/** The agents a form has chosen now, or `''` for the Team's own when every box is empty. */
export function pickedAgents(form) {
  const picked = new FormData(form).getAll('agent').map(String);
  return picked.length ? picked : [''];
}
