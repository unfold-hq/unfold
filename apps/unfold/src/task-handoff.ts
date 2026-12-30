import type { AppConfig, User } from './types.ts';
import type { TeamSpendCap } from './hand-off-spend.ts';
import { handOverGuide, type HeldTasks } from './held-tasks.ts';
import { PloegError, type PloegClient, type PloegItem, type PloegTeam } from './ploeg.ts';
import type { OwnWork } from './ploeg-own-work.ts';
import { assigneeHandles, commentOnTask, findTrackerUser, getHandoffTask, handoffNoteFormat, handoffUnsupported, isFixtureSource, lookupProvider, isHeld, setTrackerAssignee, taskProject, TaskError, trackerName, type HeldSource, type TaskSnapshot, type TaskSourceConfig } from './tasks.ts';

export type TaskPloegTeam = { id: string; assignee: string; queueDepth: number; paused: boolean | null; roles: string[]; spendCap?: TeamSpendCap | null };
export type TaskPloegWorkItem = { id: string; team: string; state: string; attempts: number; updatedAt: string; closeReason?: string; prUrl?: string; branch?: string; spentUsd?: number; budgetUsd?: number; /** Who does the task themselves, when somebody does. */ ownWork?: OwnWork };
export type TaskPloegStatus = { available: boolean; message?: string; demo: boolean; handoff: { allowed: boolean; reason?: string }; teams: TaskPloegTeam[]; assignedTeams: string[]; workItems: TaskPloegWorkItem[]; fetchedAt: string; warnings?: string[] };

const notStarted = ['queued', 'withdrawn', 'done', 'stale'];
const finished = ['withdrawn', 'done', 'stale'];
export type Routing = { teams: PloegTeam[]; all: PloegTeam[]; reported: boolean };
const olderTeams = 'This Ploeg version does not report which tracker users route work to its teams. Update Ploeg to hand tasks off from here.';
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, character => `&#${character.charCodeAt(0)};`);
const pinnedTo = (routing: Routing, source: TaskSourceConfig) => routing.all.find(team => team.pinnedScopes.includes(source.project));
const onTask = (team: PloegTeam, task: TaskSnapshot) => team.assignees.some(name => task.assignees?.some(person => assigneeHandles(task, person).includes(name.toLowerCase())));
const noteActions = { handed: 'Handed to Ploeg team', taken: 'Taken back from Ploeg team' };
const note = (source: TaskSourceConfig, kind: keyof typeof noteActions, team: string, person: string) => handoffNoteFormat(source) === 'text' ? `${noteActions[kind]} ${team} by ${person} from Unfold.` : `<p>${noteActions[kind]} <code>${escapeHtml(team)}</code> by ${escapeHtml(person)} from Unfold.</p>`;

/** The Ploeg teams a person may route a board's tasks to: the team the board is pinned to, or else every team of theirs with a tracker user to assign. */
export function routedTeams(routing: Routing, source: TaskSourceConfig, allows: (team: string) => boolean): { teams: PloegTeam[]; pinned?: string; reason?: string } {
  const pinned = pinnedTo(routing, source);
  if (!pinned) return { teams: routing.teams.filter(team => team.assignees.length) };
  if (!allows(pinned.id)) return { teams: [], pinned: pinned.id, reason: 'This board is pinned to a Ploeg team outside your access, so every hand-off from it runs there.' };
  if (!pinned.assignees.length) return { teams: [], pinned: pinned.id, reason: `This board is pinned to Ploeg team ${pinned.id}, which has no tracker user to assign. Assign the task in the tracker instead.` };
  return { teams: [pinned], pinned: pinned.id };
}

/** Hands tasks of trackers whose adapter supports hand-off to Ploeg by assigning a team's tracker user, and reports what Ploeg holds for a task. */
export class TaskHandoff {
  private readonly config: AppConfig;
  private readonly ploeg: PloegClient;
  private readonly held: HeldTasks;
  constructor(config: AppConfig, ploeg: PloegClient, held: HeldTasks) { this.config = config; this.ploeg = ploeg; this.held = held; }

  private get demo(): boolean { return this.config.mode === 'demo' && (!this.config.ploeg || this.config.ploeg.demo === true); }

  private idle(source: TaskSourceConfig, message: string): TaskPloegStatus {
    return { available: false, message, demo: this.demo || isFixtureSource(source), handoff: { allowed: false, reason: message }, teams: [], assignedTeams: [], workItems: [], fetchedAt: new Date().toISOString() };
  }

  private async team(user: User, source: TaskSourceConfig, id: string): Promise<{ team: PloegTeam; routing: Routing }> {
    if (user.role === 'viewer') throw new TaskError(403, 'forbidden', 'Viewers cannot hand tasks to Ploeg.');
    const unsupported = handoffUnsupported(source, this.config.ploeg);
    if (unsupported) throw new TaskError(422, 'handoff_unsupported', unsupported);
    const routing = await this.ploeg.routing(user, true);
    if (!routing.reported) throw new TaskError(404, 'handoff_team', olderTeams);
    const team = this.offered(user, source, routing).teams.find(entry => entry.id === id);
    if (!team) throw new TaskError(404, 'handoff_team', this.offered(user, source, routing).reason ?? 'You cannot hand this task to that Team: it is not one of your Teams, or it has no tracker user to assign. Choose another Team.');
    return { team, routing };
  }

  private offered(user: User, source: TaskSourceConfig, routing: Routing): { teams: PloegTeam[]; reason?: string } {
    return routedTeams(routing, source, team => this.ploeg.allows(user, team));
  }

  private async everyItem(user: User, task: TaskSnapshot, message: string): Promise<PloegItem[]> {
    let found: Awaited<ReturnType<PloegClient['trackerItems']>>;
    try { found = await this.ploeg.trackerItems(user, task.provider, task.id, true, false); }
    catch (error) { if (error instanceof PloegError) throw new TaskError(503, 'handoff_unverified', message); throw error; }
    if (!found.supported) throw new TaskError(503, 'handoff_unverified', `${message} ${found.message ?? ''}`.trim());
    return found.items;
  }

  private holding(user: User, item: PloegItem): string {
    return this.ploeg.allows(user, item.team) ? `Ploeg team ${item.team} already holds this task (${item.state.replace(/_/g, ' ')})` : 'A Ploeg team outside your access already holds this task';
  }

  private async items(user: User, task: Pick<TaskSnapshot, 'provider' | 'id'>, fresh: boolean): Promise<{ items: TaskPloegWorkItem[]; supported: boolean; message?: string }> {
    const found = await this.ploeg.trackerItems(user, task.provider, task.id, fresh);
    const ordered = [...found.items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 20);
    const links = new Map<string, string>();
    await Promise.all(ordered.slice(0, 3).map(async entry => {
      const detail = await this.ploeg.detail(user, entry.id, fresh).catch(() => undefined);
      const link = detail?.checkpoints.filter(checkpoint => checkpoint.prUrl).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.prUrl;
      if (link) links.set(entry.id, link);
    }));
    const project = (entry: PloegItem): TaskPloegWorkItem => ({ id: entry.id, team: entry.team, state: entry.state, attempts: entry.attempts, updatedAt: entry.updatedAt, ...(links.has(entry.id) ? { prUrl: links.get(entry.id) } : {}), ...(entry.latestShift?.branch ? { branch: entry.latestShift.branch } : {}), ...(entry.latestShift?.closeReason ? { closeReason: entry.latestShift.closeReason } : {}), ...(entry.latestShift ? { spentUsd: entry.latestShift.spentUsd, budgetUsd: entry.latestShift.budgetUsd } : {}), ...(entry.ownWork ? { ownWork: entry.ownWork } : {}) });
    return { items: ordered.map(project), supported: found.supported, ...(found.message ? { message: found.message } : {}) };
  }

  private async report(user: User, source: TaskSourceConfig, task: TaskSnapshot, fresh: boolean): Promise<TaskPloegStatus> {
    const unsupported = handoffUnsupported(source, this.config.ploeg);
    if (unsupported) return this.idle(source, unsupported);
    let routing: Routing;
    let found: Awaited<ReturnType<TaskHandoff['items']>>;
    try { [routing, found] = await Promise.all([this.ploeg.routing(user, fresh), this.items(user, task, fresh)]); }
    catch (error) { if (error instanceof PloegError) return this.idle(source, error.message); throw error; }
    const offer = routing.reported ? this.offered(user, source, routing) : { teams: [] };
    const teams = offer.teams;
    const assignedTeams = routing.teams.filter(team => team.assignees.length && onTask(team, task)).map(team => team.id);
    const reason = user.role === 'viewer' ? 'Viewers cannot hand tasks to Ploeg.' : task.status !== 'open' ? 'Only an open task can be handed to Ploeg.' : !routing.reported ? olderTeams : offer.reason ?? (!teams.length ? `None of your Ploeg teams has a tracker user Unfold can assign. Assign the task to Ploeg’s own account in ${trackerName(source)} instead.` : undefined);
    const active = found.items.find(entry => !['withdrawn', 'done', 'stale'].includes(entry.state));
    const message = found.message ?? (active ? `Ploeg team ${active.team} holds this task (${active.state.replace(/_/g, ' ')}).` : assignedTeams.length ? `Handed to Ploeg team ${assignedTeams.join(', ')}; Ploeg has not listed it yet.` : undefined);
    return { available: true, ...(message ? { message } : {}), demo: false, handoff: reason ? { allowed: false, reason } : { allowed: true }, teams: teams.map(team => ({ id: team.id, assignee: team.assignees[0], queueDepth: team.queueDepth, paused: team.paused, roles: team.roles.map(role => role.id), ...(team.spendCap === undefined ? {} : { spendCap: team.spendCap }) })), assignedTeams, workItems: found.items, fetchedAt: new Date().toISOString() };
  }

  /** Reports Ploeg's teams, the task's current hand-off and the Work Items Ploeg holds for it. */
  async status(user: User, source: TaskSourceConfig, taskId: string, fresh = false): Promise<TaskPloegStatus> {
    if (isHeld(source)) return this.heldStatus(user, source, taskId, fresh);
    const unsupported = handoffUnsupported(source, this.config.ploeg);
    if (unsupported) return this.idle(source, unsupported);
    const { task } = await getHandoffTask(source, taskId);
    return this.report(user, source, task, fresh);
  }

  /** Where a task of a held source stands. Unfold offers no Team for it: a person assigns the task in the tracker, and `handoff.reason` says to whom. */
  private async heldStatus(user: User, source: HeldSource, taskId: string, fresh: boolean): Promise<TaskPloegStatus> {
    const task = await this.held.task(user, source, taskId);
    let found: Awaited<ReturnType<TaskHandoff['items']>>;
    try { found = await this.items(user, task, fresh); }
    catch (error) { if (error instanceof PloegError) return this.idle(source, error.message); throw error; }
    const reason = task.status === 'open' ? handOverGuide(source).text : 'Only an open task can be handed to Ploeg.';
    return { available: true, ...(found.message ? { message: found.message } : {}), demo: false, handoff: { allowed: false, reason }, teams: [], assignedTeams: [], workItems: found.items, fetchedAt: new Date().toISOString() };
  }

  /** Assigns the team's tracker user to an open, unchanged task and leaves a comment; repeating it changes nothing. */
  async handOff(user: User, source: TaskSourceConfig, taskId: string, teamId: string, revision: string): Promise<TaskPloegStatus> {
    const { team, routing } = await this.team(user, source, teamId);
    const { task } = await getHandoffTask(source, taskId);
    if (task.status !== 'open') throw new TaskError(409, 'task_closed', 'Only an open task can be handed to Ploeg. Refresh the task.');
    if (task.revision !== revision) throw new TaskError(409, 'task_changed', 'The task changed after you opened it. Reload it and review the current version.');
    const warnings: string[] = [];
    let outcome = 'already_assigned';
    if (!onTask(team, task)) {
      const holder = routing.all.find(other => other.id !== team.id && onTask(other, task));
      if (holder) throw new TaskError(409, 'handoff_active', this.ploeg.allows(user, holder.id) ? `This task is already handed to Ploeg team ${holder.id}. Take it back from ${holder.id} first.` : 'This task is already assigned to a Ploeg team outside your access.');
      const active = (await this.everyItem(user, task, 'The workbench could not confirm with Ploeg that nobody holds this task yet. Try again shortly.')).find(entry => !finished.includes(entry.state));
      if (active) throw new TaskError(409, 'handoff_active', `${this.holding(user, active)}. Finish or cancel that work in the Ploeg view first.`);
      const assignee = team.assignees[0];
      const userId = await findTrackerUser(source, assignee);
      if (!userId) throw new TaskError(502, 'handoff_assignee_unknown', `${trackerName(source)} has no user named ${assignee} that the workbench token can see. Check the team's tracker user in Ploeg's configuration.`);
      try { await setTrackerAssignee(source, task.id, userId, true); }
      catch (error) { if (!(error instanceof TaskError && error.code === 'task_write_conflict' && onTask(team, (await getHandoffTask(source, task.id)).task))) throw error; }
      outcome = 'assigned';
      await commentOnTask(source, task.id, note(source, 'handed', team.id, user.name)).catch((error: unknown) => { warnings.push(`The task is handed off, but the workbench could not leave a comment on it. ${error instanceof TaskError ? error.message : ''}`.trim()); });
    }
    this.log(user, source, task.id, team.id, 'handoff', outcome, outcome === 'assigned' && !warnings.length);
    return { ...await this.report(user, source, (await getHandoffTask(source, task.id)).task, true), ...(warnings.length ? { warnings } : {}) };
  }

  /** Removes the team's tracker user while Ploeg has not started the task, and leaves a comment. */
  async takeBack(user: User, source: TaskSourceConfig, taskId: string, teamId: string): Promise<TaskPloegStatus> {
    const { team } = await this.team(user, source, teamId);
    const { task, assigneeIds } = await getHandoffTask(source, taskId);
    const items = await this.everyItem(user, task, 'The workbench could not confirm with Ploeg that this work has not started. Try again, or cancel it from the Ploeg view.');
    if (items.some(entry => !notStarted.includes(entry.state))) throw new TaskError(409, 'handoff_started', 'Ploeg has already started; cancel it from the Ploeg view instead.');
    const warnings: string[] = [];
    const present = [...new Set(team.assignees.map(name => assigneeIds.get(name.toLowerCase())).filter((id): id is number => id !== undefined))];
    for (const id of present) await setTrackerAssignee(source, task.id, id, false);
    if (present.length) await commentOnTask(source, task.id, note(source, 'taken', team.id, user.name)).catch((error: unknown) => { warnings.push(`The task is taken back, but the workbench could not leave a comment on it. ${error instanceof TaskError ? error.message : ''}`.trim()); });
    this.log(user, source, task.id, team.id, 'take_back', present.length ? 'removed' : 'not_assigned', present.length > 0 && !warnings.length);
    return { ...await this.report(user, source, (await getHandoffTask(source, task.id)).task, true), ...(warnings.length ? { warnings } : {}) };
  }

  /** Finds the configured source of a provider that hands off to Ploeg, among `reached` (every source unless given), whose project or home List holds a tracker task. */
  async lookup(user: User, provider: string | null, id: string | null, reached: readonly TaskSourceConfig[] = this.config.taskSources ?? []): Promise<{ sourceId: string }> {
    lookupProvider(provider, id);
    const sources = reached.filter(source => source.provider === provider).sort((a, b) => Number(b.executionOwner === 'ploeg') - Number(a.executionOwner === 'ploeg'));
    const reader = (source: TaskSourceConfig) => isHeld(source) ? `ploeg:${source.held.connection}` : source.baseUrl;
    for (const read of sources.filter((source, index) => sources.findIndex(other => reader(other) === reader(source)) === index)) {
      const project = isHeld(read) ? await this.held.scope(user, read, id) : await taskProject(read, id);
      const match = project && sources.find(source => source.baseUrl === read.baseUrl && source.project === project);
      if (match) return { sourceId: match.id };
    }
    throw new TaskError(404, 'task_source_unknown', 'No configured task connection holds this task.');
  }

  private log(user: User, source: TaskSourceConfig, taskId: string, team: string, action: string, outcome: string, commented: boolean): void {
    console.log(JSON.stringify({ level: 'info', event: `task.${action}`, actor: user.id, sourceId: source.id, taskId, team, outcome, commented }));
  }
}
