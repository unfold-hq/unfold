// @ts-nocheck
import type { StartOptions } from './start-work.ts';

/** Where a start goes: a project by id or name, a repository, or both. An empty one is left for {@link startChoice} to fill in or to ask about. */
export type StartPlace = { project: string; repository: string };

const same = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();

/** The place a start goes when the person names none: the repository they have open, else the only one there is, with the project when it belongs to one. Empty when there is something to choose. */
export function placeHere({ targets, projects }: StartOptions, openRepositories: string[]): StartPlace {
  const here = targets.find(({ repository }) => openRepositories.some(open => same(open, repository))) ?? (targets.length === 1 ? targets[0] : undefined);
  if (!here) return { project: '', repository: '' };
  const holding = projects.filter(project => project.targets.includes(here.key));
  return { project: holding.length === 1 ? holding[0].id : '', repository: here.repository };
}

/** The place a person named, a project or a repository, with what they have open filling in the rest. Null when nothing they can start work in is called that. */
export function placeNamed(options: StartOptions, name: string, openRepositories: string[]): StartPlace | null {
  const { targets, projects } = options;
  const project = projects.find(entry => entry.id === name || same(entry.name, name));
  if (project) return { project: name, repository: placeHere({ ...options, targets: targets.filter(({ key }) => project.targets.includes(key)) }, openRepositories).repository };
  const target = targets.find(({ key, repository }) => key === name || same(repository, name));
  return target ? { project: placeHere(options, [target.repository]).project, repository: target.repository } : null;
}
