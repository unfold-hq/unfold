import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { startPermissionLimits, startPermissionTexts, utcDay } from '../public/core/start-permission.js';
import type { ClientProject } from './integration-store.ts';
import type { StartOptions } from './start-work.ts';
import { TaskError } from './task-providers/shared.ts';
import type { User } from './types.ts';

/** What one person allows the AI clients they connected to start in one project without asking each time. `used` holds the requests of the last UTC day it was used on. */
export type StartPermission = { id: string; projectId: string; userId: string; userName: string; team: string; targets: { key: string; repository: string }[]; perDay: number; budgetUsd: number; until: string; statement: string; givenAt: string; used: { day: string; requests: string[] } };
/** A start permission as the project page shows it. `mine` says that the person reading gave it, `mayEnd` that they may end it. */
export type ShownPermission = { id: string; person: string; mine: boolean; mayEnd: boolean; team: string; repositories: string[]; perDay: number; budgetUsd: number; until: string; startedToday: number; givenAt: string; statement: string };
/** The caller's own permission as an AI client reads it with the projects it may start in. */
export type StandingPermission = { id: string; team: string; targets: string[]; perDay: number; leftToday: number; budgetUsd: number; until: string };
/** What a person can allow in a project now, or in `message` what the project needs first. `budgetUsd` is the project's own limit for one attempt. */
export type PermissionOffer = { offer: { project: string; team: string; repositories: string[]; budgetUsd: number | null } | null; message: string };

/** The start permissions people gave, one per person and project. */
export class StartPermissions {
  private readonly db: DatabaseSync;
  private readonly clock: () => number;
  constructor(db: DatabaseSync, clock: () => number = Date.now) { this.db = db; this.clock = clock; }

  /** Today in UTC, the day a permission counts its starts by. */
  today(): string { return utcDay(this.clock()); }

  /** The permissions of a project that still hold, the oldest first. */
  ofProject(projectId: string): StartPermission[] {
    const rows = this.db.prepare('SELECT body FROM start_permissions WHERE client_project_id=?').all(projectId) as { body: string }[];
    return rows.map(row => JSON.parse(row.body) as StartPermission).filter(permission => permission.until >= this.today()).sort((one, other) => one.givenAt.localeCompare(other.givenAt));
  }

  /** The permission `userId` gave in a project, while it still holds. */
  held(projectId: string, userId: string): StartPermission | undefined { return this.ofProject(projectId).find(permission => permission.userId === userId); }

  /** How many different starts a permission was used for today. */
  startedToday({ used }: StartPermission): number { return used.day === this.today() ? used.requests.length : 0; }

  /** Stores a permission in place of the one the same person gave before in that project. */
  put(permission: StartPermission): void {
    this.db.prepare('INSERT INTO start_permissions(client_project_id,user_id,body) VALUES(?,?,?) ON CONFLICT(client_project_id,user_id) DO UPDATE SET body=excluded.body').run(permission.projectId, permission.userId, JSON.stringify(permission));
  }

  /** Ends a permission. */
  end({ projectId, userId }: StartPermission): void { this.db.prepare('DELETE FROM start_permissions WHERE client_project_id=? AND user_id=?').run(projectId, userId); }

  /** Takes one of today's starts for each of `requestIds`, or none and answers false when they are not all left. The same request again takes nothing. */
  reserve(permission: StartPermission, requestIds: string[]): boolean {
    const requests = permission.used.day === this.today() ? permission.used.requests : [];
    const all = [...new Set([...requests, ...requestIds])];
    if (all.length === requests.length) return true;
    if (all.length > permission.perDay) return false;
    this.put({ ...permission, used: { day: this.today(), requests: all } });
    return true;
  }

  /** Gives the starts back that Ploeg refused, unless the permission changed or ended meanwhile. */
  release({ id, projectId, userId }: StartPermission, requestIds: string[]): void {
    const permission = this.held(projectId, userId);
    if (permission?.id === id) this.put({ ...permission, used: { ...permission.used, requests: permission.used.requests.filter(entry => !requestIds.includes(entry)) } });
  }

  /** The caller's own permission in a project as an AI client reads it, or null. */
  standing(projectId: string, userId: string): StandingPermission | null {
    const permission = this.held(projectId, userId);
    if (!permission) return null;
    const { id, team, targets, perDay, budgetUsd, until } = permission;
    return { id, team, targets: targets.map(target => target.key), perDay, leftToday: Math.max(0, perDay - this.startedToday(permission)), budgetUsd, until };
  }
}

/** What an Action Record and Ploeg name as the confirmation of a start under a permission: its id and the hash of the text the person agreed to. */
export function permissionConfirmation({ id, statement }: StartPermission): string { return `${id}:${createHash('sha256').update(statement).digest('hex')}`; }

/** Who reads and changes a project, and what a person can start in it. */
export type PermissionProjects = { held(user: User, id: string): ClientProject; editableProject(user: User, id: string): ClientProject };

const invalid = (message: string): never => { throw new TaskError(400, 'start_permission_invalid', message); };

function wholeNumber(value: unknown, label: string, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) return invalid(`${label} must be a whole number from 1 to ${max}.`);
  return value;
}

function budget(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.01 || value > startPermissionLimits.budgetUsd) return invalid(`The most for one attempt must be between $0.01 and $${startPermissionLimits.budgetUsd.toLocaleString('en-US')}.`);
  return Math.round(value * 100) / 100;
}

function lastDay(value: unknown, now: number): string {
  const [first, last] = [utcDay(now), utcDay(now, startPermissionLimits.days)];
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < first || value > last) return invalid(`The last day must be between ${first} and ${last}.`);
  return value;
}

/**
 * Lets a person allow, in the browser, that the AI clients they connected start work in one project without asking each
 * time, and shows and ends what was allowed (system ADR-0070).
 */
export class StartPermissionDesk {
  private readonly permissions: StartPermissions;
  private readonly projects: PermissionProjects;
  private readonly options: (user: User) => Promise<StartOptions>;
  private readonly clock: () => number;
  constructor({ permissions, projects, options, clock = Date.now }: { permissions: StartPermissions; projects: PermissionProjects; options: (user: User) => Promise<StartOptions>; clock?: () => number }) { this.permissions = permissions; this.projects = projects; this.options = options; this.clock = clock; }

  /** The permissions of a project, as the person may see and end them. */
  shown(user: User, projectId: string): ShownPermission[] {
    this.projects.held(user, projectId);
    return this.permissions.ofProject(projectId).map(permission => {
      const mine = permission.userId === user.id;
      return { id: permission.id, person: permission.userName, mine, mayEnd: mine || user.role === 'admin', team: permission.team, repositories: permission.targets.map(target => target.repository), perDay: permission.perDay, budgetUsd: permission.budgetUsd, until: permission.until, startedToday: this.permissions.startedToday(permission), givenAt: permission.givenAt, statement: permission.statement };
    });
  }

  /** What the person can allow in a project now. */
  async offer(user: User, projectId: string): Promise<PermissionOffer> {
    const { message, project, targets } = await this.startable(user, projectId);
    return message ? { offer: null, message } : { offer: { project: project.name, team: project.team!, repositories: targets.map(target => target.repository), budgetUsd: project.budgetUsd ?? null }, message: '' };
  }

  /** Stores what the person agreed to, in place of what they allowed before in that project. `statement` must be the text Unfold writes for it, in one of its languages. */
  async give(user: User, projectId: string, input: Record<string, unknown>): Promise<ShownPermission[]> {
    const perDay = wholeNumber(input.perDay, 'Jobs a day', startPermissionLimits.perDay);
    const budgetUsd = budget(input.budgetUsd);
    const until = lastDay(input.until, this.clock());
    const { message, project, targets } = await this.startable(user, projectId);
    if (message) throw new TaskError(409, 'start_permission_unavailable', message);
    const texts = startPermissionTexts({ project: project.name, team: project.team!, repositories: targets.map(target => target.repository), perDay, budgetUsd, until });
    const statement = texts.find(text => text === input.statement);
    if (statement === undefined) throw new TaskError(409, 'start_permission_changed', `${project.name} changed while you were reading. Read what you allow again, then agree.`);
    const used = this.permissions.held(projectId, user.id)?.used ?? { day: '', requests: [] };
    this.permissions.put({ id: `sp-${randomBytes(6).toString('hex')}`, projectId, userId: user.id, userName: user.name, team: project.team!, targets, perDay, budgetUsd, until, statement, givenAt: new Date(this.clock()).toISOString(), used });
    return this.shown(user, projectId);
  }

  /** Ends a permission: the person who gave it, or an administrator. Work it started keeps running. */
  end(user: User, projectId: string, id: string): ShownPermission[] {
    this.projects.editableProject(user, projectId);
    const permission = this.permissions.ofProject(projectId).find(entry => entry.id === id);
    if (!permission) throw new TaskError(404, 'start_permission_not_found', 'This permission is already gone.');
    if (permission.userId !== user.id && user.role !== 'admin') throw new TaskError(403, 'forbidden', `Only ${permission.userName} or an administrator can end this.`);
    this.permissions.end(permission);
    return this.shown(user, projectId);
  }

  private async startable(user: User, projectId: string): Promise<{ message: string; project: ClientProject; targets: { key: string; repository: string }[] }> {
    const project = this.projects.editableProject(user, projectId);
    const { message: closed, teams, targets: ready, projects } = await this.options(user);
    const allowed = projects.find(entry => entry.id === projectId)?.targets ?? [];
    const targets = project.targets?.length ? ready.filter(target => allowed.includes(target.key)).map(({ key, repository }) => ({ key, repository })) : [];
    const message = closed ? closed
      : !project.targets?.length ? 'Add a repository to this project first, so it is clear where work may start.'
      : !targets.length ? 'No repository of this project is ready for agents yet.'
      : !project.team ? 'Choose a Team for this project first: that is who gets the work.'
      : !teams.some(team => team.id === project.team) ? `You are not in Team ${project.team}, so you cannot start work with it.` : '';
    return { message, project, targets };
  }
}

const permissionsRoute = /^\/api\/client-projects\/(cp-[0-9a-f]{12})\/start-permissions$/;
const permissionRoute = /^\/api\/client-projects\/(cp-[0-9a-f]{12})\/start-permissions\/(sp-[0-9a-f]{12})$/;

/** Serves the start permission routes of a project, or answers undefined for a path that is not one of them. A refusal is thrown with its status and code. */
export async function startPermissionRoute(desk: StartPermissionDesk, { method, path, user, body }: { method: string; path: string; user: User; body: () => Promise<Record<string, unknown>> }): Promise<{ status: number; body: unknown } | undefined> {
  const all = permissionsRoute.exec(path);
  if (all) {
    if (method === 'GET') return { status: 200, body: { ...await desk.offer(user, all[1]), permissions: desk.shown(user, all[1]) } };
    if (method === 'POST') return { status: 201, body: { permissions: await desk.give(user, all[1], await body()) } };
    throw new TaskError(405, 'method', 'Read what can be allowed with GET and allow it with POST.');
  }
  const one = permissionRoute.exec(path);
  if (!one) return undefined;
  if (method !== 'DELETE') throw new TaskError(405, 'method', 'End a permission with DELETE.');
  return { status: 200, body: { permissions: desk.end(user, one[1], one[2]) } };
}
