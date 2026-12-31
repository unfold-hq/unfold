import { randomUUID } from 'node:crypto';
import { ownComputer, ownComputerStep } from '../shared/public/core/own-computer-rules.js';
import { startRequestId } from '../shared/public/core/start-request.js';
import { listedProjects, startChoice } from '../shared/src/mcp-start-work.ts';
import { placeHere } from '../shared/src/start-place.ts';
import { startPlan } from '../shared/src/start-plan.ts';
import { WorkRefused } from '../shared/src/work-plans.ts';
import type { StartForm, StartInput } from './contract.ts';
import { ownWorkForm } from './own-work.ts';
import type { Planned } from './work.ts';

type Json = Record<string, any>;

/** A Team with the agents a person can choose there, and which of them may do the building step on the person's own computer. */
function teamOf(team: Json): StartForm['teams'][number] {
  const choices = (team.agents?.choices ?? []) as Json[];
  const runsHere = (builder: string) => Boolean(ownComputerStep(team as never, { builders: [builder] }));
  return { id: String(team.id), agents: choices.map(({ name }) => ({ name: String(name), label: String(name) })), computer: [{ key: '', name: '' }, ...choices].filter(({ key }) => runsHere(String(key))).map(({ name }) => String(name)) };
}

/** What the person can choose from, with the repository of the workspace they look at filled in. */
export function startForm(options: Json, repositoriesHere: string[], own: Json | null): StartForm {
  const projects = listedProjects(options as never).map(({ id, name, repositories, team }) => ({ id, name, repositories, team }));
  const repositories = (options.targets as Json[]).map(target => String(target.repository));
  return {
    problem: String(options.message ?? ''),
    projects, repositories, teams: (options.teams as Json[]).map(teamOf),
    suggested: placeHere(options as never, repositoriesHere), own: ownWorkForm(own),
  };
}

/** The start behind a filled-in form, with the text the person agrees to. Throws one sentence when something is missing. */
export function plannedStart(options: Json, input: StartInput): Planned {
  const title = input.title.trim(), brief = input.brief.trim();
  if (!title) throw new WorkRefused('title_missing', 'Give the work a title.');
  if (!brief) throw new WorkRefused('brief_missing', 'Say what must change and how you will know it works.');
  const choice = startChoice(options as never, { project: input.project, repository: input.repository, team: input.team, agents: input.agent ? [input.agent] : [] });
  if (typeof choice === 'string') throw new WorkRefused('choice_missing', choice);
  if (input.here && !teamOf(choice.team).computer.includes(choice.agent?.name ?? '')) throw new WorkRefused('own_computer_not_offered', 'This Team does not run that agent on your own computer. Leave it to the cluster, or choose another agent.');
  const { message, perform } = startPlan({ ...choice, ...(input.here ? { runsOn: ownComputer } : {}) }, title, brief, Boolean(options.demo));
  const requestId = startRequestId(title, randomUUID());
  return { message, confirm: 'Start', perform: (send, confirmation) => perform((path, body, agreed) => send(path, body, agreed ?? ''), { requestId }, confirmation) };
}
