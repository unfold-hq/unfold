import { noticeTitle, routed, type NotificationMessage } from './triggers.ts';

/** A project whose repository just got its guide, with the Lists that wait for a person to start them. */
export type ReadyProject = { id: string; name: string; lists: string[] };

/** The project that waits for a person now that a Work Item put the guide in its repository, and whether a project still waits. */
export type NotifyProjects = { readyAfter(workItemId: string): ReadyProject | null; waits(id: string): boolean };

/** The notice to the person who let an agent write the guide of a repository, once it is merged: agents can start, and what is left for a person to do. */
export function readyProjectMessage({ id, name, lists }: ReadyProject, baseUrl?: string): NotificationMessage {
  const left = lists.length ? `One step left: start taking tasks from ${lists.map(noticeTitle).join(', ')}.` : 'Give them the first work.';
  return { trigger: 'needs_you', title: 'Agents can start in your project', body: `${noticeTitle(name)} · ${left}`, ...routed(baseUrl, `projects/${encodeURIComponent(id)}`), tag: `project-${id}`, about: 'handed_off', project: id };
}
