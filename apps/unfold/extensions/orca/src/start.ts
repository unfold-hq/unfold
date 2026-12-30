import { randomUUID } from 'node:crypto';
import { choiceName } from '../shared/public/core/own-computer-rules.js';
import { startRequestId } from '../shared/public/core/start-request.js';
import { listedProjects, startChoice } from '../shared/src/mcp-start-work.ts';
import { placeHere } from '../shared/src/start-place.ts';
import { startPlan } from '../shared/src/start-plan.ts';
import { WorkRefused } from '../shared/src/work-plans.ts';
import type { StartForm, StartInput } from './contract.ts';
import { ownWorkForm } from './own-work.ts';
import type { Planned } from './work.ts';

type Json = Record<string, any>;

/** What the person can choose from, with the repository of the workspace they look at filled in. */
export function startForm(options: Json, repositoriesHere: string[], own: Json | null): StartForm {
  const projects = listedProjects(options as never).map(({ id, name, repositories, team }) => ({ id, name, repositories, team }));
  const repositories = (options.targets as Json[]).map(target => String(target.repository));
  return {
    problem: String(options.message ?? ''),
    projects, repositories, teams: (options.teams as Json[]).map(team => ({ id: String(team.id), agents: ((team.agents?.choices ?? []) as Json[]).map(choice => ({ name: String(choice.name), label: String(choiceName(choice as never)) })) })),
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
  const { message, perform } = startPlan(choice, title, brief, Boolean(options.demo));
  const requestId = startRequestId(title, randomUUID());
  return { message, confirm: 'Start', perform: (send, confirmation) => perform((path, body, agreed) => send(path, body, agreed ?? ''), { requestId }, confirmation) };
}
