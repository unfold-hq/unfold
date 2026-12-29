import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { actionContext } from './action-records.ts';
import { startInput } from './linked-handoff.ts';
import { LinkedSessionError } from './linked-sessions.ts';
import { buildersOf } from './start-agents.ts';
import type { StartOptions } from './start-work.ts';
import { TaskError } from './task-providers/shared.ts';
import type { User } from './types.ts';

/** How long a start waits for the person before Unfold forgets it. */
export const preparedForMs = 7 * 86_400_000;
/** The most starts that wait for one person; the oldest goes when another comes. */
export const preparedLimit = 20;
/** For how long the same words are the start the person already pressed, and not a new one. */
const sameStartMs = 86_400_000;

/**
 * Work an AI client asked to start where nobody could confirm it, ready for the person to start in Unfold. Nothing of
 * it reached Ploeg yet. `channel` is the client that asked, and `workItemId` the Work Item it became, or empty while
 * it waits. `versions` are the agents that build the same task too, each in a pull request of its own.
 */
export type PreparedStart = { id: string; userId: string; title: string; brief: string; project: { id: string; name: string } | null; target: string; repository: string; team: string; agent: PreparedAgent | null; versions?: PreparedAgent[]; channel: string; preparedAt: string; workItemId: string };
/** A prepared start as its own person reads it. */
export type ShownPreparedStart = Omit<PreparedStart, 'userId'>;
type PreparedAgent = { key: string; name: string };

const shown = ({ userId: _, ...start }: PreparedStart): ShownPreparedStart => start;

/** The starts that wait for the person who asked their AI client for them. */
export class PreparedStarts {
  private readonly db: DatabaseSync;
  private readonly clock: () => number;
  constructor(db: DatabaseSync, clock: () => number = Date.now) {
    this.db = db;
    this.clock = clock;
    db.exec('CREATE TABLE IF NOT EXISTS prepared_starts (user_id TEXT NOT NULL, id TEXT NOT NULL, prepared_at TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (user_id, id))');
  }

  private read(where: string, ...values: string[]): PreparedStart[] {
    const since = new Date(this.clock() - preparedForMs).toISOString();
    const rows = this.db.prepare(`SELECT body FROM prepared_starts WHERE prepared_at>=? AND ${where} ORDER BY prepared_at DESC, id`).all(since, ...values) as { body: string }[];
    return rows.map(row => JSON.parse(row.body) as PreparedStart);
  }

  /** One start a person's AI client prepared, started or not, while Unfold still keeps it. */
  held(userId: string, id: string): PreparedStart | undefined { return this.read('user_id=? AND id=?', userId, id)[0]; }

  /** What still waits for a person, the newest first. */
  waiting(userId: string): PreparedStart[] { return this.read('user_id=?', userId).filter(start => !start.workItemId); }

  /** Keeps a start for its person, and forgets what waited too long and what is beyond the limit. */
  put(start: PreparedStart): void {
    this.db.prepare('INSERT INTO prepared_starts(user_id,id,prepared_at,body) VALUES(?,?,?,?) ON CONFLICT(user_id,id) DO UPDATE SET prepared_at=excluded.prepared_at, body=excluded.body').run(start.userId, start.id, start.preparedAt, JSON.stringify(start));
    this.db.prepare('DELETE FROM prepared_starts WHERE prepared_at<?').run(new Date(this.clock() - preparedForMs).toISOString());
    for (const old of this.waiting(start.userId).slice(preparedLimit)) this.remove(old.userId, old.id);
  }

  /** Records the Work Item a prepared start became, so that its link leads there. */
  started(userId: string, id: string, workItemId: string): void {
    const start = this.held(userId, id);
    if (start) this.put({ ...start, workItemId });
  }

  /** Forgets a start. */
  remove(userId: string, id: string): void { this.db.prepare('DELETE FROM prepared_starts WHERE user_id=? AND id=?').run(userId, id); }
}

/** Keeps what an AI client could not have confirmed, shows it to its person and puts it away. */
export class PreparedStartDesk {
  private readonly starts: PreparedStarts;
  private readonly options: (user: User) => Promise<StartOptions>;
  private readonly clock: () => number;
  constructor({ starts, options, clock = Date.now }: { starts: PreparedStarts; options: (user: User) => Promise<StartOptions>; clock?: () => number }) { this.starts = starts; this.options = options; this.clock = clock; }

  /** What waits for the person. */
  waiting(user: User): ShownPreparedStart[] { return this.starts.waiting(user.id).map(shown); }

  /** One start of the person's, also after they started it. */
  one(user: User, id: string): ShownPreparedStart {
    const start = this.starts.held(user.id, id);
    if (!start) throw new TaskError(404, 'prepared_start_not_found', 'This start is no longer here: you put it away, or it waited longer than a week. Ask for it again.');
    return shown(start);
  }

  /** Puts a start ready for the person, once for the same words. Nothing runs and nothing is spent. */
  async prepare(user: User, input: Record<string, unknown>): Promise<ShownPreparedStart> {
    if (user.role === 'viewer') throw new TaskError(403, 'forbidden', 'Viewers cannot start work.');
    const { team, target, title, brief } = readable(input);
    const options = await this.options(user);
    const repository = options.targets.find(entry => entry.key === target)?.repository;
    if (!repository) throw new TaskError(404, 'unknown_target', 'This repository is not ready in Ploeg, or you do not reach it.');
    const project = named(options.projects.find(entry => entry.id === input.project && entry.targets.includes(target)), input.project, 'project_not_found', 'This project is gone, does not name this repository, or you do not reach it.');
    const agents = options.teams.find(entry => entry.id === team)?.agents;
    const offered = (key: unknown) => named(agents?.choices.find(entry => entry.key === key), key, 'unknown_agent', `Team ${team} does not offer this agent.`);
    const agent = offered(input.agent);
    const versions = buildersOf({ agent: agent?.key, versions: listed(input.versions) }).slice(1).flatMap(key => offered(key) ?? []);
    if (versions.length && versions.length >= (agents?.most ?? 1)) throw new TaskError(409, 'too_many_versions', `At most ${agents?.most ?? 1} agents can build one task. Name fewer.`);
    const id = `ps-${createHash('sha256').update(JSON.stringify([user.id, title, brief, project?.id, target, team, agent?.key, ...versions.map(({ key }) => key)])).digest('hex').slice(0, 12)}`;
    const before = this.starts.held(user.id, id);
    if (before && (!before.workItemId || this.clock() - Date.parse(before.preparedAt) < sameStartMs)) return shown(before);
    const start: PreparedStart = {
      id, userId: user.id, title, brief, project: project && { id: project.id, name: project.name }, target, repository, team, agent: agent && { key: agent.key, name: agent.name }, ...(versions.length ? { versions: versions.map(({ key, name }) => ({ key, name })) } : {}),
      channel: actionContext.getStore()?.via ?? '', preparedAt: new Date(this.clock()).toISOString(), workItemId: '',
    };
    this.starts.put(start);
    return shown(start);
  }

  /** Puts a start away without starting it. */
  putAway(user: User, id: string): ShownPreparedStart[] {
    this.one(user, id);
    this.starts.remove(user.id, id);
    return this.waiting(user);
  }
}

function readable(input: Record<string, unknown>): Pick<PreparedStart, 'team' | 'target' | 'title' | 'brief'> {
  try { return startInput(input, 'prepared'); }
  catch (error) { throw error instanceof LinkedSessionError ? new TaskError(error.status, error.code, error.message) : error; }
}

function listed(versions: unknown = []): string[] {
  if (Array.isArray(versions) && versions.every(key => typeof key === 'string')) return versions;
  throw new TaskError(400, 'start_input', 'Name the agents that make another version in a list.');
}

function named<Entry>(found: Entry | undefined, asked: unknown, code: string, message: string): Entry | null {
  if (asked === undefined || asked === null || asked === '') return null;
  if (!found) throw new TaskError(404, code, message);
  return found;
}

const oneRoute = /^\/api\/prepared-starts\/(ps-[0-9a-f]{12})$/;

/** Serves the prepared start routes, or answers undefined for a path that is not one of them. A refusal is thrown with its status and code. */
export async function preparedStartRoute(desk: PreparedStartDesk, { method, path, user, body }: { method: string; path: string; user: User; body: () => Promise<Record<string, unknown>> }): Promise<{ status: number; body: unknown } | undefined> {
  if (path === '/api/prepared-starts') {
    if (method === 'GET') return { status: 200, body: { starts: desk.waiting(user) } };
    if (method === 'POST') return { status: 201, body: { start: await desk.prepare(user, await body()) } };
    throw new TaskError(405, 'method', 'Read what waits for you with GET and put a start ready with POST.');
  }
  const one = oneRoute.exec(path);
  if (!one) return undefined;
  if (method === 'GET') return { status: 200, body: { start: desk.one(user, one[1]) } };
  if (method === 'DELETE') return { status: 200, body: { starts: desk.putAway(user, one[1]) } };
  throw new TaskError(405, 'method', 'Read a start with GET and put it away with DELETE. Start it with POST /api/ploeg/work-items.');
}
