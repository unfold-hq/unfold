import { randomUUID } from 'node:crypto';
import type { ClientProject } from '../integration-store.ts';
import type { Links, PublicLink } from '../links.ts';
import { PloegError, type PloegItem } from '../ploeg.ts';
import { ModelError, type StructuredModel } from '../refinement/model.ts';
import type { Reader } from '../refinement/types.ts';
import { findTaskProvider } from '../task-providers/index.ts';
import type { TaskBoard } from '../task-providers/registry.ts';
import { fileRequest, TaskError } from '../task-providers/shared.ts';
import { cached, linkedSource, setupTarget } from '../task-setup.ts';
import { listTasks, type TaskSnapshot, type TaskSourceConfig } from '../tasks.ts';
import type { AppConfig, User } from '../types.ts';
import { arranged, checkedGroups, orderLimits, orderQuestion, waitsFor, waitsOf, type ComparedTask, type OrderAdvice, type Wait } from './order.ts';

/** A List of a project whose open tasks can be compared: the tracker it is on and how the person's own account there stands. */
export type OrderList = { id: string; name: string; tracker: string; own: Pick<PublicLink, 'provider' | 'oauth' | 'approval' | 'linked'> };
/** A task in a group, with the words of it that show why it is there. */
export type OrderedTask = { id: string; title: string; url: string; started: boolean; words: string };
/** Tasks that change the same part, in the order to do them, and the waits that put them in it: `set` once the tracker holds it. */
export type OrderGroup = { id: string; part: string; because: string; advice: OrderAdvice; tasks: OrderedTask[]; waits: (Wait & { set: boolean })[] };
/** One look through a List. `read` is how many tasks were compared, `more` whether the List holds others. */
export type OrderCheck = { list: string; state: 'reading' | 'done' | 'failed'; at: string; read: number; more: boolean; groups: OrderGroup[]; problem: string };
/** What the page of a project shows about the order of its tasks. `lists` is empty where nothing can be compared. */
export type ShownOrder = { lists: OrderList[]; mayEdit: boolean; reader: Reader | null; checks: OrderCheck[] };
/** A List of a project as its connection knows it. */
export type ProjectSource = { id: string; name: string; provider: string; project: string };

export type TaskOrderOptions = {
  config: AppConfig;
  links?: Links;
  projects: { held(user: User, id: string): ClientProject; editableProject(user: User, id: string): ClientProject; mayEdit(user: User, tenant: string): boolean };
  lists: (projectId: string) => ProjectSource[];
  /** The work Ploeg has or had from trackers since a project was made, as far as the person may see it. */
  work: (user: User, since: string) => Promise<PloegItem[]>;
  /** Whether this person may use it. */
  enabled: (user: User) => boolean;
  reader?: { name: string; goesTo: string; readChars: number; model: Pick<StructuredModel, 'ask'> };
  /** Counts what a person did here, without a name of a task. */
  record?: (user: User, name: 'task_order.compared' | 'task_order.waits_set', props: Record<string, number>) => void;
  now?: () => Date;
  log?: (line: string) => void;
};

const keptFor = 24 * 60 * 60 * 1000;
const keptAtMost = 200;
const pagesAtMost = 10;
const readsAtOnce = 4;
const notStarted: ReadonlySet<string> = new Set(['ingested', 'queued', 'proposed', 'withdrawn']);

type Opened = { source: TaskSourceConfig; board: TaskBoard; label: string };

async function inTurns<Of, To>(values: readonly Of[], work: (value: Of) => Promise<To>): Promise<To[]> {
  const done: To[] = [];
  for (let at = 0; at < values.length; at += readsAtOnce) done.push(...await Promise.all(values.slice(at, at + readsAtOnce).map(work)));
  return done;
}

function refused(error: unknown, tracker: string): unknown {
  if (!(error instanceof TaskError)) return error;
  if (error.code === 'report_write_forbidden') return new TaskError(502, 'order_refused', `${tracker} does not let your account change tasks in this List. Ask for access there, or link another account.`);
  if (error.code === 'report_target_missing') return new TaskError(502, 'order_refused', `${tracker} could not find one of these tasks with your account. Check the order again.`);
  if (error.code === 'report_tracker_failed') return new TaskError(502, 'order_refused', error.message.replace('The tracker', tracker));
  return error;
}

/**
 * Finds the open tasks of a project's List that change the same part, and proposes which goes first or that they become
 * one task (Unfold ADR 0104). It starts only when a person asks, reads and writes the tracker with that person's own
 * account, and keeps what it found in memory for a day, for that person alone. A wait it sets is the tracker's own, so
 * Ploeg holds the task that waits.
 */
export class TaskOrderDesk {
  private readonly options: TaskOrderOptions;
  private readonly checks = new Map<string, OrderCheck>();
  private readonly setting = new Set<string>();
  constructor(options: TaskOrderOptions) { this.options = options; }

  private at(): Date { return this.options.now?.() ?? new Date(); }
  private key(user: User, projectId: string, list: string): string { return JSON.stringify([user.id, projectId, list]); }

  private listsOf(projectId: string): ProjectSource[] {
    return this.options.lists(projectId).filter(({ provider }) => {
      if (!findTaskProvider(provider)?.board) return false;
      try { setupTarget(this.options.config, provider); return true; } catch { return false; }
    });
  }

  private kept(user: User, projectId: string, list: string): OrderCheck | undefined {
    const oldest = this.at().getTime() - keptFor;
    for (const [key, check] of this.checks) if (check.state !== 'reading' && Date.parse(check.at) < oldest) this.checks.delete(key);
    return this.checks.get(this.key(user, projectId, list));
  }

  private keep(user: User, projectId: string, check: OrderCheck): void {
    const key = this.key(user, projectId, check.list);
    this.checks.delete(key);
    if (this.checks.size >= keptAtMost) this.checks.delete(this.checks.keys().next().value!);
    this.checks.set(key, check);
  }

  /** What the person sees now: the Lists that can be compared and what their own last look at each found. */
  shown(user: User, projectId: string): ShownOrder {
    const { projects, reader, links, enabled } = this.options;
    const project = projects.held(user, projectId);
    const mayEdit = projects.mayEdit(user, project.tenant);
    if (!reader || !links || !mayEdit || !enabled(user)) return { lists: [], mayEdit, reader: null, checks: [] };
    const lists = this.listsOf(projectId);
    return {
      mayEdit, reader: { name: reader.name, goesTo: reader.goesTo },
      lists: lists.map(({ id, name, provider }) => {
        const { adapter, link } = setupTarget(this.options.config, provider);
        const { oauth, approval, linked, provider: account } = links.describe(user.id, link);
        return { id, name, tracker: adapter.label, own: { provider: account, oauth, approval, linked } };
      }),
      checks: lists.flatMap(({ id }) => this.kept(user, projectId, id) ?? []),
    };
  }

  private chosen(user: User, projectId: string, value: unknown): { project: ClientProject; list: ProjectSource } {
    const project = this.options.projects.editableProject(user, projectId);
    if (!this.options.reader || !this.options.enabled(user)) throw new TaskError(404, 'order_off', 'This Unfold does not compare the tasks of a List.');
    const list = this.listsOf(projectId).find(({ id }) => id === value);
    if (!list) throw new TaskError(400, 'order_list', 'Choose a List of this project.');
    return { project, list };
  }

  private async opened(user: User, list: ProjectSource): Promise<Opened> {
    const { adapter, source } = await linkedSource(this.options.config, this.options.links, user.id, list.provider, list.project);
    return { source, board: adapter.board!, label: adapter.label };
  }

  /** The tasks an agent already works or worked on, by their id in the tracker, and whether each is done. */
  private async started(user: User, project: ClientProject, provider: string): Promise<Map<string, boolean>> {
    const work = (await this.options.work(user, project.createdAt)).filter(item => item.provider === provider && !notStarted.has(item.state));
    return new Map(work.map(item => [item.externalId, item.state === 'done']));
  }

  /** Starts looking through a List and answers at once; what it finds shows on the page. */
  async check(user: User, projectId: string, input: Record<string, unknown>): Promise<ShownOrder> {
    const { project, list } = this.chosen(user, projectId, input.list);
    if (this.kept(user, projectId, list.id)?.state === 'reading') throw new TaskError(409, 'order_busy', `Unfold is already looking through ${list.name}.`);
    const opened = await this.opened(user, list);
    const check: OrderCheck = { list: list.id, state: 'reading', at: this.at().toISOString(), read: 0, more: false, groups: [], problem: '' };
    this.keep(user, projectId, check);
    void this.compare(user, project, list, opened, check).then(
      found => {
        Object.assign(check, found, { state: 'done', at: this.at().toISOString() });
        this.options.record?.(user, 'task_order.compared', { tasks: found.read, groups: found.groups.length });
      },
      error => { Object.assign(check, { state: 'failed', at: this.at().toISOString(), problem: this.problem(error) }); },
    );
    return this.shown(user, projectId);
  }

  private problem(error: unknown): string {
    if (error instanceof TaskError || error instanceof ModelError || error instanceof PloegError) return error.message;
    (this.options.log ?? (line => console.error(line)))(JSON.stringify({ level: 'error', event: 'task_order.failed', message: String((error as Error)?.message ?? error).slice(0, 300) }));
    return 'Unfold could not compare these tasks. Try again.';
  }

  private async open(source: TaskSourceConfig, done: ReadonlySet<string>): Promise<{ tasks: TaskSnapshot[]; more: boolean }> {
    const tasks: TaskSnapshot[] = [];
    let page: number | undefined = 1;
    while (page && page <= pagesAtMost) {
      const { tasks: found, nextPage }: { tasks: TaskSnapshot[]; nextPage?: number } = await listTasks(source, page);
      tasks.push(...found.filter(task => task.status !== 'closed' && !done.has(task.id)));
      page = nextPage;
    }
    const latest = tasks.sort((one, other) => (other.updatedAt ?? '').localeCompare(one.updatedAt ?? ''));
    return { tasks: latest.slice(0, orderLimits.tasks), more: Boolean(page) || tasks.length > orderLimits.tasks };
  }

  private async compare(user: User, project: ClientProject, list: ProjectSource, { source, board }: Opened, check: OrderCheck): Promise<Pick<OrderCheck, 'read' | 'more' | 'groups'>> {
    const known = await this.started(user, project, list.provider);
    const { tasks: open, more } = await this.open(source, new Set([...known].filter(([, done]) => done).map(([id]) => id)));
    const tasks = open.map(({ id, title, description, url }): ComparedTask => ({ id, title, description, url, started: known.has(id) }));
    check.read = tasks.length;
    if (tasks.filter(({ started }) => !started).length < 1 || tasks.length < 2) return { read: tasks.length, more, groups: [] };
    const { value } = await this.options.reader!.model.ask(orderQuestion(tasks, this.options.reader!.readChars));
    const found = checkedGroups(value, tasks);
    const about = [...new Set(found.flatMap(group => group.tasks.map(({ id }) => id)))];
    const request = cached(source, { fresh: true });
    const there: Wait[] = (await inTurns(about, async id => (await board.waits(id, request)).map(after => ({ task: id, after })))).flat();
    const started = new Set(tasks.filter(task => task.started).map(({ id }) => id));
    const byId = new Map(tasks.map(task => [task.id, task]));
    const planned = [...there];
    const groups = found.map((group): OrderGroup => {
      const ordered = arranged(group.tasks, planned, started);
      const waits = waitsOf(ordered, started).map(wait => ({ ...wait, set: waitsFor(there, wait.task, wait.after) }));
      planned.push(...waits);
      return { id: randomUUID(), part: group.part, because: group.because, advice: group.advice, waits, tasks: ordered.map(({ id, words }) => { const { title, url, started: running } = byId.get(id)!; return { id, title, url, started: running, words }; }) };
    });
    return { read: tasks.length, more, groups };
  }

  /** Puts the tasks of one group after each other in the tracker, with the account of the person who asks. What is set already stays as it is. */
  async wait(user: User, projectId: string, input: Record<string, unknown>): Promise<ShownOrder> {
    const { project, list } = this.chosen(user, projectId, input.list);
    const group = this.kept(user, projectId, list.id)?.groups.find(({ id }) => id === input.group);
    if (!group) throw new TaskError(404, 'order_group', 'This proposal is not here any more. Check the order again.');
    if (this.setting.has(group.id)) throw new TaskError(409, 'order_busy', 'These tasks are being put in order right now.');
    this.setting.add(group.id);
    const already = group.waits.filter(({ set }) => set).length;
    try {
      const { source, board, label } = await this.opened(user, list);
      const started = await this.started(user, project, list.provider);
      const request = cached(source, { fresh: true });
      const title = (id: string) => group.tasks.find(task => task.id === id)?.title ?? id;
      try {
        for (const wait of group.waits.filter(({ set }) => !set)) {
          if (started.has(wait.task)) throw new TaskError(409, 'order_started', `An agent has started on “${title(wait.task)}”, so it cannot wait any more. Check the order again.`);
          if ((await board.waits(wait.after, request)).includes(wait.task)) throw new TaskError(409, 'order_turned', `In ${label}, “${title(wait.after)}” now waits on “${title(wait.task)}”. Check the order again.`);
          if (!(await board.waits(wait.task, request)).includes(wait.after)) await board.waitsOn(wait.task, wait.after, (method, path, body) => fileRequest(source, method, path, body));
          wait.set = true;
        }
      } catch (error) { throw refused(error, label); }
    } finally {
      this.setting.delete(group.id);
      const waits = group.waits.filter(({ set }) => set).length - already;
      if (waits) this.options.record?.(user, 'task_order.waits_set', { waits });
    }
    return this.shown(user, projectId);
  }
}

const route = /^\/api\/client-projects\/(cp-[0-9a-f]{12})\/order(\/waits)?$/;

/** Serves the routes about the order of a project's tasks, or answers undefined for a path that is not one of them. */
export async function taskOrderRoute(desk: TaskOrderDesk, { method, path, user, body }: { method: string; path: string; user: User; body: () => Promise<Record<string, unknown>> }): Promise<{ status: number; body: unknown } | undefined> {
  const found = route.exec(path);
  if (!found) return undefined;
  const [, project, waits] = found;
  if (waits) {
    if (method === 'POST') return { status: 200, body: await desk.wait(user, project, await body()) };
    throw new TaskError(405, 'method', 'Put tasks after each other with POST.');
  }
  if (method === 'GET') return { status: 200, body: desk.shown(user, project) };
  if (method === 'POST') return { status: 202, body: await desk.check(user, project, await body()) };
  throw new TaskError(405, 'method', 'Read what was found with GET and look through a List with POST.');
}
