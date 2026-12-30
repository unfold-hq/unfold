import type { ClientProject, ClientProjects } from './integration-store.ts';
import type { PloegItem } from './ploeg.ts';
import type { User } from './types.ts';

/** A List whose tasks are the work of a Client Project, as Ploeg names it: the tracker, the List's id there and its name. */
export type ProjectList = { provider: string; list: string; name: string };
type WorkReads = {
  trackerTasks(user: User, since: string | undefined): Promise<PloegItem[]>;
  workItemFacts(id: string): Promise<{ workItem: { externalScope?: string } }>;
};
type Options = { ploeg: WorkReads; projects: Pick<ClientProjects, 'recordWork'>; lists: (project: string) => ProjectList[] };

const lookups = 25;

/**
 * Finds the Work Items that came from a Client Project's Lists and records them as its work. Ploeg says which List a
 * Work Item came from only one at a time, so each is asked about once.
 */
export class ListWork {
  private readonly options: Options;
  private readonly scopes = new Map<string, string>();

  constructor(options: Options) { this.options = options; }

  private async learnScope(id: string): Promise<void> {
    try { this.scopes.set(id, (await this.options.ploeg.workItemFacts(id)).workItem.externalScope ?? ''); } catch { return; }
  }

  /** Records the work that arrived from the Lists of `project` since it was made, every version of a task included, as far as `user` may see it: the newest first, a bounded number at a time. */
  async record(user: User, project: ClientProject): Promise<void> {
    const lists = this.options.lists(project.id);
    if (!lists.length) return;
    const found = await this.options.ploeg.trackerTasks(user, project.createdAt);
    const tasks = found.filter(item => lists.some(list => list.provider === item.provider)).reverse();
    const unknown = tasks.filter(item => !this.scopes.has(item.id)).slice(0, lookups);
    await Promise.all(unknown.map(item => this.learnScope(item.id)));
    for (const item of tasks) {
      const from = lists.find(list => list.provider === item.provider && list.list === this.scopes.get(item.id));
      if (from) for (const version of [item, ...found.filter(entry => entry.versionOf === item.id)]) this.options.projects.recordWork(project.id, version.id, { by: '', list: from.name, at: version.createdAt });
    }
  }
}
