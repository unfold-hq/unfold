import { randomUUID } from 'node:crypto';
import { startRequestId } from '../shared/public/core/start-request.js';
import { listedProjects, startChoice } from '../shared/src/mcp-start-work.ts';
import { startPlan } from '../shared/src/start-plan.ts';
import { WorkRefused } from '../shared/src/work-plans.ts';
import type { StartForm, StartInput } from './contract.ts';
import type { Planned } from './work.ts';

type Json = Record<string, any>;

const same = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();

/** What the person can choose from, with the repository of the workspace they look at filled in. */
export function startForm(options: Json, repositoriesHere: string[]): StartForm {
  const projects = listedProjects(options as never).map(({ id, name, repositories, team }) => ({ id, name, repositories, team }));
  const repositories = (options.targets as Json[]).map(target => String(target.repository));
  const here = repositories.find(repository => repositoriesHere.some(entry => same(entry, repository))) ?? '';
  const project = here ? projects.filter(entry => entry.repositories.some(repository => same(repository, here))) : projects;
  return {
    problem: String(options.message ?? ''),
    projects, repositories, teams: (options.teams as Json[]).map(team => ({ id: String(team.id), agents: ((team.agents?.choices ?? []) as Json[]).map(agent => String(agent.name)) })),
    suggested: { repository: here || (repositories.length === 1 ? repositories[0] : ''), project: project.length === 1 ? project[0].id : '' },
  };
}

/** The start behind a filled-in form, with the text the person agrees to. Throws one sentence when something is missing. */
export function plannedStart(options: Json, input: StartInput): Planned {
  const title = input.title.trim(), brief = input.brief.trim();
  if (!title) throw new WorkRefused('title_missing', 'Give the work a title.');
  if (!brief) throw new WorkRefused('brief_missing', 'Say what must change and how you will know it works.');
  const choice = startChoice(options as never, { project: input.project, repository: input.repository, team: input.team, agents: input.agent ? [input.agent] : [] });
  if (typeof choice === 'string') throw new WorkRefused('choice_missing', choice);
  const { message, perform } = startPlan(choice, title, brief, Boolean(options.demo));
  const requestId = startRequestId(title, randomUUID());
  return { message, confirm: 'Start', perform: (send, confirmation) => perform((path, body, agreed) => send(path, body, agreed ?? ''), { requestId }, confirmation) };
}
