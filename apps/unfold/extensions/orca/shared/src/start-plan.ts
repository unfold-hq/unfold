// @ts-nocheck
import { clip, demoSays, plain } from './action-text.ts';
import { startSpend, teamSpendCap } from './hand-off-spend.ts';
import { buildersSay, startExtras, type StartChoice } from './mcp-start-work.ts';
import { ownComputer, type StartAgent } from './start-agents.ts';

type Json = Record<string, any>;

/**
 * One start before it happens: `message` is the whole text the person agrees to, and `perform` starts exactly that.
 * `identity` is the `requestId` a confirmed start is sent as, or the standing `permission` that covers it.
 */
export type StartPlan = { message: string; perform(send: (path: string, body: Json, confirmation?: string) => Promise<Json>, identity: { requestId: string } | { permission: string }, confirmation?: string): Promise<{ said: string; result: Json }> };

/** Which agents build a start, as Unfold's API takes them. */
export function chosenAgents(agent: StartAgent | null, versions: StartAgent[]): Json {
  return { ...(agent ? { agent: agent.key } : {}), ...(versions.length ? { versions: versions.map(({ key }) => key) } : {}) };
}

function versionsStarted(versions: Json[]): string {
  return versions.map(({ name, workItem, error }) => workItem ? ` ${name} builds its own version as Work Item ${workItem.id}.` : ` ${name} did not start: ${clip(error, 300)}`).join('');
}

/** Starts a Work Item from a title and a brief, for the choice `startChoice` made. */
export function startPlan(choice: StartChoice, title: string, brief: string, demo: boolean): StartPlan {
  const { project, target, team, agent, versions, named } = choice;
  const { by, kept, cost } = buildersSay(choice);
  const yours = agent?.key === ownComputer && !versions.length;
  const next = yours ? 'Ploeg queues it. The step that changes code then waits for you, to do on your own computer with your own agent, and the Team\'s agents do the rest.' : 'Ploeg queues it and the Team\'s agents work on it.';
  return {
    message: `${demoSays(demo)}Start "${title}" in ${target.repository} with Team ${team.id}${yours ? '' : by}${project ? `, for the project ${project.name}` : ''}? ${next}${kept} ${startSpend(team.id, teamSpendCap(team.spendCap), project?.budgetUsd ?? null, demo)}${demo ? '' : cost}${startExtras(project)} Brief: ${clip(brief, 1000)}`,
    async perform(send, identity, confirmation) {
      const result = await send('/api/ploeg/work-items', { ...identity, team: team.id, target: target.key, title, brief, ...(named ? { agent: '' } : {}), ...chosenAgents(agent, versions), ...(project ? { project: project.id, projectRevision: project.revision } : {}) }, confirmation);
      const { workItem, projectFiles, versions: others = [] } = result;
      const failed = ((projectFiles?.failed ?? []) as Json[]).map(file => ` ${clip(file.name, 200)} did not go along: ${clip(file.message, 200)}`).join('');
      const did = workItem.replayed ? `Work Item ${workItem.id} "${title}" was already started today from the same words` : `Started Work Item ${workItem.id} "${title}"`;
      return { said: `${did} in ${target.repository} with Team ${team.id}${agent && !versions.length && !yours ? ` and ${agent.name}` : ''}; it is ${plain(workItem.state)}.${versionsStarted(others)}${failed}`, result };
    },
  };
}
