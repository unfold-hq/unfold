import type { PloegDetail, PloegItem, PloegRefusal } from './ploeg.ts';
import type { ChecklistAction, ChecklistLine, Onboarding } from './onboarding.ts';
import type { User } from './types.ts';

/** A List a person can hand a task over on by assigning it in the tracker: the member to assign, and where Ploeg works by default. */
export type HandOverList = { list: string; tracker: string; member: string; team: string; repository: string; active: boolean };
/** The First task and First pull request stages of the onboarding checklist. */
export type FirstTaskLines = { task: ChecklistLine; pullRequest: ChecklistLine };
type TaskReads = {
  trackerTasks(user: User, since: string | undefined, fresh?: boolean): Promise<PloegItem[]>;
  refusals(user: User, fresh?: boolean): Promise<PloegRefusal[]>;
  detail(user: User, id: string, fresh?: boolean): Promise<PloegDetail>;
};
type Clocks = Pick<Onboarding, 'clocks' | 'pullRequestOpened'>;
type Options = { ploeg: TaskReads; onboarding: Clocks; lists: () => HandOverList[] };
type Opened = { workItemId: string; url: string; at: string | undefined };

const detailReads = 10;
const ended: ReadonlySet<PloegItem['state']> = new Set(['done', 'withdrawn']);
const join = (items: string[]) => items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} or ${items.at(-1)}`;
const stages = { task: { id: 'first-task', stage: 10, title: 'First task' }, pullRequest: { id: 'first-pull-request', stage: 11, title: 'First pull request' } } as const;
const workItem = (id: string, label: string): ChecklistAction => ({ label, href: `#work/${id}`, kind: 'link' });
const waiting: ChecklistLine = { ...stages.pullRequest, status: 'pending', text: 'Nothing to do: Now shows the Work Item moving until its Run opens a pull request.' };

/** When a Work Item's pull request opened: its first checkpoint that names one, or undefined when Ploeg reports none. */
export function pullRequestOpenedAt(detail: Pick<PloegDetail, 'checkpoints'>): string | undefined {
  return detail.checkpoints.filter(entry => entry.prUrl).map(entry => entry.createdAt).sort((a, b) => Date.parse(a) - Date.parse(b))[0];
}

/**
 * The last two stages of the onboarding checklist (OpenSpec change `self-serve-onboarding`, slice S8), read from Ploeg:
 * whether it took in a tracker task since onboarding started, and whether that work opened a pull request, which stops
 * the second clock. Until a task arrives, the First task line says which List to use and whom to assign.
 */
export class FirstTask {
  private readonly ploeg: TaskReads;
  private readonly onboarding: Clocks;
  private readonly lists: () => HandOverList[];

  constructor(options: Options) { this.ploeg = options.ploeg; this.onboarding = options.onboarding; this.lists = options.lists; }

  /** The two lines as `user` may see them. Only a reader who manages the Tenant records the first task pull request. */
  async lines(user: User, input: { manage: boolean; fresh: boolean }): Promise<FirstTaskLines> {
    const { manage, fresh } = input;
    const { startedAt, firstTaskItem } = this.onboarding.clocks();
    if (firstTaskItem) {
      const item = await this.ploeg.detail(user, firstTaskItem, fresh).then(detail => detail.item, () => null);
      return opened(item ? { workItemId: item.id, url: item.pullRequest?.url ?? '' } : null);
    }
    const tasks = await this.ploeg.trackerTasks(user, startedAt, fresh).catch(() => null);
    if (!tasks) return unread(manage);
    if (!tasks.length) return { task: await this.handOver(user, startedAt, manage, fresh), pullRequest: waiting };
    const first = await this.firstPullRequest(user, tasks, startedAt !== undefined, fresh);
    if (!first) return { task: takenIn(tasks[0].id), pullRequest: moving(tasks) };
    if (manage) this.onboarding.pullRequestOpened(user, 'task', { at: first.at, workItemId: first.workItemId });
    return opened(first);
  }

  private async firstPullRequest(user: User, tasks: PloegItem[], timed: boolean, fresh: boolean): Promise<Opened | null> {
    const delivered = tasks.filter(task => task.pullRequest?.url).slice(0, detailReads).map(task => ({ workItemId: task.id, url: task.pullRequest!.url, at: undefined }));
    if (!timed || !delivered.length) return delivered[0] ?? null;
    const dated = await Promise.all(delivered.map(async entry => ({ ...entry, at: await this.ploeg.detail(user, entry.workItemId, fresh).then(pullRequestOpenedAt, () => undefined) })));
    const time = (entry: Opened) => entry.at === undefined ? Number.POSITIVE_INFINITY : Date.parse(entry.at);
    return dated.reduce((earliest, entry) => time(entry) < time(earliest) ? entry : earliest);
  }

  private async handOver(user: User, startedAt: string | undefined, manage: boolean, fresh: boolean): Promise<ChecklistLine> {
    const refused = startedAt === undefined ? undefined : (await this.ploeg.refusals(user, fresh).catch(() => [])).filter(entry => Date.parse(entry.refusedAt) >= Date.parse(startedAt)).sort((a, b) => Date.parse(b.refusedAt) - Date.parse(a.refusedAt))[0];
    if (refused) return { ...stages.task, status: 'problem', reason: refused.code, text: `Ploeg refused ${refused.title ? `“${refused.title}”` : 'the task'}${refused.reason ? `: ${refused.reason}` : '.'}`, fix: 'Now says what to change on the task. Ploeg takes it in after that.', action: { label: 'Open Now', href: '#now', kind: 'link' } };
    const lists = this.lists();
    const active = lists.filter(entry => entry.active);
    const lead = active[0];
    if (lead) {
      const same = active.filter(entry => entry.member === lead.member && entry.tracker === lead.tracker);
      return { ...stages.task, status: 'pending', text: `In ${lead.tracker}, assign a small task in ${join(same.map(entry => entry.list))} to ${lead.member || 'the member Unfold works as'}. Team ${lead.team} then works on it in ${lead.repository}${same.length > 1 ? ' or the repository of its List' : ''}, within its spend cap, and opens a pull request.`, ...(manage ? { action: { label: 'Check again', kind: 'refresh' } } : {}) };
    }
    if (lists.length) return { ...stages.task, status: 'pending', reason: 'lists_not_active', text: `Unfold does not hear about tasks in ${join(lists.map(entry => entry.list))} yet, so assigning one there starts nothing.`, ...(manage ? { action: { label: 'Check again', kind: 'refresh' } } : {}) };
    return { ...stages.task, status: 'pending', text: 'Assign a small task to the Team’s user in your tracker, or hand one over from Tasks.', action: { label: 'Open Tasks', href: '#tasks', kind: 'link' } };
  }
}

function takenIn(id: string): ChecklistLine {
  return { ...stages.task, status: 'ok', text: `Ploeg took in a task as Work Item #${id}.`, action: workItem(id, 'Open the Work Item') };
}

function opened(first: { workItemId: string; url: string } | null): FirstTaskLines {
  if (!first) return { task: { ...stages.task, status: 'ok', text: 'Ploeg took in a task.' }, pullRequest: { ...stages.pullRequest, status: 'ok', text: 'A Run opened the first pull request for a task.' } };
  return { task: takenIn(first.workItemId), pullRequest: { ...stages.pullRequest, status: 'ok', text: `A Run opened a pull request for Work Item #${first.workItemId}. A person reviews and merges it; Ploeg never merges.`, ...(first.url ? { action: { label: 'Open the pull request', href: first.url, kind: 'link', external: true } } : {}) } };
}

function moving(tasks: PloegItem[]): ChecklistLine {
  const live = tasks.filter(task => !ended.has(task.state));
  const current = live.find(task => task.state !== 'needs_human');
  if (current) return { ...waiting, text: `Nothing to do: an agent is working on Work Item #${current.id} and opens a pull request when it is done.`, action: workItem(current.id, 'Follow the Work Item') };
  if (live[0]) return { ...stages.pullRequest, status: 'problem', reason: 'needs_human', text: `Work Item #${live[0].id} stopped before it opened a pull request and needs a person.`, fix: 'Read why it stopped on the Work Item.', action: workItem(live[0].id, 'Open the Work Item') };
  const last = tasks.at(-1)!;
  return { ...waiting, text: `Work Item #${last.id} ended without a pull request. Assign another task to try again.`, action: workItem(last.id, 'Open the Work Item') };
}

function unread(manage: boolean): FirstTaskLines {
  const again = manage ? { fix: 'Check again in a minute.', action: { label: 'Check again', kind: 'refresh' as const } } : {};
  return { task: { ...stages.task, status: 'unknown', text: 'Ploeg’s Work Items could not be read, so Unfold cannot tell whether a task arrived.', ...again }, pullRequest: { ...stages.pullRequest, status: 'unknown', text: 'Ploeg’s Work Items could not be read.' } };
}
