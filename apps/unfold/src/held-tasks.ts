import type { PloegConnectionApi } from './ploeg-connection-api.ts';
import { PloegError } from './ploeg.ts';
import { heldSnapshot, memberName, TaskError, trackerName, type HeldSource, type TaskPage, type TaskSnapshot } from './tasks.ts';
import type { User } from './types.ts';

/** How many pages of open tasks Unfold walks to; Ploeg names the next page only in the answer before it. */
const pages = 20;

/**
 * Reads the tasks of a source whose tracker connection Ploeg holds, through Ploeg's Scope and item reads (system
 * ADR-0060, Ploeg ADR-0196). Unfold holds no token for such a source and asks its tracker nothing.
 */
export class HeldTasks {
  private readonly api: Pick<PloegConnectionApi, 'items' | 'item'>;
  constructor(api: Pick<PloegConnectionApi, 'items' | 'item'>) { this.api = api; }

  /** One page of the source's open tasks, each by title: Ploeg lists no description, label or assignee. */
  async list(user: User, source: HeldSource, page: number): Promise<TaskPage> {
    if (page > pages) throw new TaskError(400, 'task_page_invalid', `Unfold lists the first ${pages} pages of a List it reads through Ploeg.`);
    let after: string | undefined;
    for (let reached = 1; ; reached++) {
      const found = await this.read(source, 'list', () => this.api.items(user, source.held.connection, source.project, after));
      if (reached === page) return { tasks: found.items.map(item => heldSnapshot(source, { id: item.id, url: item.url, title: item.untrusted.title, closed: false, updatedAt: item.updatedAt })), ...(found.nextCursor && page < pages ? { nextPage: page + 1 } : {}) };
      if (!found.nextCursor) return { tasks: [] };
      after = found.nextCursor;
    }
  }

  /** One task with its description and labels. Ploeg reads any item the connection sees, so one outside the source's own List is absent here. */
  async task(user: User, source: HeldSource, id: string): Promise<TaskSnapshot> {
    const item = await this.read(source, 'task', () => this.api.item(user, source.held.connection, id));
    if (item.scope !== source.project || item.id !== id) throw absent(source, 'task');
    return heldSnapshot(source, { id: item.id, url: item.url, title: item.untrusted.title, closed: item.closed, updatedAt: item.updatedAt, description: item.untrusted.description, labels: item.untrusted.labels });
  }

  /** The List that holds a task, or undefined when the connection cannot read it. */
  async scope(user: User, source: HeldSource, id: string): Promise<string | undefined> {
    try { return (await this.api.item(user, source.held.connection, id)).scope || undefined; }
    catch (error) { if (error instanceof PloegError) return undefined; throw error; }
  }

  private async read<T>(source: HeldSource, what: 'list' | 'task', call: () => Promise<T>): Promise<T> {
    try { return await call(); }
    catch (error) {
      if (error instanceof PloegError && error.status === 404 && error.code === 'not_found') throw absent(source, what);
      if (error instanceof PloegError && error.code === 'tracker_unavailable') throw new PloegError(error.status, error.code, `Ploeg could not read ${trackerName(source)} just now. Try again in a minute.`);
      throw error;
    }
  }
}

function absent(source: HeldSource, what: 'list' | 'task'): TaskError {
  if (what === 'task') return new TaskError(404, 'task_not_found', `${source.name} has no such task, or ${memberName(source.held)} cannot open it in ${trackerName(source)}.`);
  return new TaskError(404, 'task_not_found', `Ploeg cannot open ${source.name}. In ${trackerName(source)}, share it with ${memberName(source.held)}, then try again.`);
}

/** What a person does to hand a task of a held source to Ploeg, or why assigning it starts nothing yet; `task` is how the sentence names it. */
export function handOverGuide(source: HeldSource, task = 'this task'): { ready: boolean; text: string } {
  const { binding } = source.held;
  const tracker = trackerName(source);
  if (binding?.state === 'active') return { ready: true, text: `In ${tracker}, assign ${task} to ${memberName(source.held)}. Ploeg then starts it for Team ${binding.team}, within the Team’s spend cap, and opens a pull request for your review.` };
  if (binding?.state === 'awaiting_webhook') return { ready: false, text: `Ploeg hears nothing from ${source.name} yet, so assigning ${task} there starts nothing. An administrator checks the List under Settings → Connections.` };
  if (binding?.state === 'shadowed') return { ready: false, text: `The installation’s configuration routes ${source.name}, so its own Team takes the tasks assigned in ${tracker}.` };
  return { ready: false, text: `${source.name} is not bound to a Team, so assigning ${task} starts nothing. An administrator binds it under Settings → Connections.` };
}
