import { randomUUID } from 'node:crypto';
import { PloegError } from '../ploeg.ts';
import { TaskError } from '../task-providers/shared.ts';
import type { ClientProject } from '../integration-store.ts';
import type { User } from '../types.ts';
import type { CoordinationMode, CoordinationStore, Message } from './store.ts';

/** A message as the project page shows it. `by` is the name of whoever decided or answered. */
export type ShownMessage = Pick<Message, 'id' | 'kind' | 'from' | 'fromTitle' | 'to' | 'toTitle' | 'text' | 'state' | 'answer' | 'quotes' | 'reason' | 'createdAt' | 'settledAt'> & { by: string };
/** The coordinator of one project as a person reads it. `answers` says whether a model can look for answers here. */
export type ShownCoordination = { /** Whether agents talk while they work here, null when nothing was looked at yet. */ live: boolean | null; /** The other projects of the same Client whose agents work together. */ others: string[]; on: { mode: CoordinationMode; until: string; person: string } | null; mayEdit: boolean; answers: boolean; demo: boolean; introduced: number; messages: ShownMessage[]; hidden: number };
export type CoordinationDeskOptions = {
  store: CoordinationStore; demo: boolean; answers: boolean;
  projects: { held(user: User, id: string): ClientProject; editableProject(user: User, id: string): ClientProject; mayEdit(user: User, tenant: string): boolean; ofSameClient(project: ClientProject): ClientProject[] };
  /** Whether the agents of a project talk while they work, as the coordinator last saw it. */
  talks: (projectId: string) => boolean | null;
  /** Whether the person may read this Work Item now. */
  reads: (user: User, workItemId: string) => Promise<boolean>;
  name: (userId: string) => string;
  now?: () => Date;
};

/** The longest a coordinator works before a person switches it on again, what a person can say at once, and how many messages the page shows. */
export const coordinationLimits = Object.freeze({ days: 30, words: 1000, shown: 50 });

/** Switches the coordinator of a project on and off, shows what it passed on, and takes what people say to all agents. */
export class CoordinationDesk {
  private readonly options: CoordinationDeskOptions;
  constructor(options: CoordinationDeskOptions) { this.options = options; }

  async shown(user: User, projectId: string): Promise<ShownCoordination> {
    const { store, projects, demo, answers, name } = this.options;
    const project = projects.held(user, projectId);
    const on = store.of(projectId);
    const newest = store.newest(projectId, coordinationLimits.shown);
    const items = [...new Set(newest.flatMap(message => [message.from, message.to]).filter(Boolean))];
    const readable = new Set((await Promise.all(items.map(async id => await this.options.reads(user, id) ? id : ''))).filter(Boolean));
    const messages = newest.filter(message => [message.from, message.to].every(id => !id || readable.has(id)));
    return {
      live: on ? this.options.talks(projectId) : null, others: this.others(project).map(other => other.name), on: on ? { mode: on.mode, until: on.until, person: name(on.userId) } : null, mayEdit: projects.mayEdit(user, project.tenant), answers, demo, introduced: store.introduced(projectId),
      messages: messages.map(message => this.view(message)), hidden: newest.length - messages.length,
    };
  }

  async switchOn(user: User, projectId: string, input: Record<string, unknown>): Promise<ShownCoordination> {
    this.options.projects.editableProject(user, projectId);
    if (input.mode !== 'propose' && input.mode !== 'answer') throw new TaskError(400, 'coordination_mode', 'Choose whether you see an answer first or the coordinator sends it.');
    const now = this.options.now?.() ?? new Date();
    const until = new Date(now.getTime() + coordinationLimits.days * 86_400_000).toISOString().slice(0, 10);
    this.options.store.put({ projectId, userId: user.id, mode: input.mode, until, since: now.toISOString() });
    return this.shown(user, projectId);
  }

  async switchOff(user: User, projectId: string): Promise<ShownCoordination> {
    this.options.projects.editableProject(user, projectId);
    this.options.store.end(projectId);
    return this.shown(user, projectId);
  }

  private others(project: ClientProject): ClientProject[] { return this.options.projects.ofSameClient(project).filter(other => this.options.store.of(other.id)); }

  /** Something a person decides for the whole project, which every task gets, and with `client` also the tasks of the other projects of the same Client. */
  async say(user: User, projectId: string, input: Record<string, unknown>): Promise<ShownCoordination> {
    const project = this.options.projects.editableProject(user, projectId);
    const text = typeof input.text === 'string' ? input.text.trim() : '';
    if (!text || text.length > coordinationLimits.words) throw new TaskError(400, 'coordination_words', `Write what every agent has to know, in at most ${coordinationLimits.words} characters.`);
    if (!this.options.store.of(projectId)) throw new TaskError(409, 'coordination_off', 'Switch the coordinator on first: it brings your words to the agents.');
    const key = `said:${randomUUID()}`;
    for (const { id } of [project, ...(input.client === true ? this.others(project) : [])]) this.options.store.add({ projectId: id, key, kind: 'decision', text, person: user.id, state: 'shared', createdAt: this.at() });
    return this.shown(user, projectId);
  }

  /** Sends an answer the coordinator found, as the person who looked at it, or leaves the question to a person. */
  async decide(user: User, projectId: string, messageId: string, input: Record<string, unknown>): Promise<ShownCoordination> {
    this.options.projects.editableProject(user, projectId);
    const message = this.options.store.get(projectId, messageId);
    if (!message || (message.from && !await this.options.reads(user, message.from))) throw new TaskError(404, 'coordination_message', 'This project has no such message.');
    if (message.state !== 'proposed') throw new TaskError(409, 'coordination_settled', 'Somebody already dealt with this question. Look again.');
    if (typeof input.send !== 'boolean') throw new TaskError(400, 'coordination_decision', 'Say whether the answer is sent.');
    this.options.store.change(messageId, input.send ? { state: 'answering', answeredBy: user.id } : { state: 'person', answer: '', quotes: [], answeredBy: '', reason: 'A person did not send the answer that was found.', settledAt: this.at() });
    return this.shown(user, projectId);
  }

  private view({ id, kind, from, fromTitle, to, toTitle, text, state, answer, quotes, reason, createdAt, settledAt, answeredBy, person }: Message): ShownMessage {
    const by = person ? this.options.name(person) : (['', 'coordinator', 'agent', 'person'].includes(answeredBy) ? answeredBy : this.options.name(answeredBy));
    return { id, kind, from, fromTitle, to, toTitle, text, state, answer, quotes, reason, createdAt, settledAt, by };
  }

  private at(): string { return (this.options.now?.() ?? new Date()).toISOString(); }
}

/** Whether a person may read a Work Item, from an attempt to read it. A Ploeg that is away throws. */
export async function mayRead(read: () => Promise<unknown>): Promise<boolean> {
  try { await read(); return true; } catch (error) { if (error instanceof PloegError && [403, 404].includes(error.status)) return false; throw error; }
}

const route = /^\/api\/client-projects\/(cp-[0-9a-f]{12})\/coordination(?:\/messages(?:\/([0-9a-f-]{36}))?)?$/;

/** Serves the coordinator routes of a project, or answers undefined for a path that is not one of them. */
export async function coordinationRoute(desk: CoordinationDesk, { method, path, user, body }: { method: string; path: string; user: User; body: () => Promise<Record<string, unknown>> }): Promise<{ status: number; body: unknown } | undefined> {
  const found = route.exec(path);
  if (!found) return undefined;
  const [, project, message] = found;
  if (message) {
    if (method === 'POST') return { status: 200, body: await desk.decide(user, project, message, await body()) };
    throw new TaskError(405, 'method', 'Send an answer or leave it to a person with POST.');
  }
  if (path.endsWith('/messages')) {
    if (method === 'POST') return { status: 201, body: await desk.say(user, project, await body()) };
    throw new TaskError(405, 'method', 'Tell every agent something with POST.');
  }
  if (method === 'GET') return { status: 200, body: await desk.shown(user, project) };
  if (method === 'PUT') return { status: 200, body: await desk.switchOn(user, project, await body()) };
  if (method === 'DELETE') return { status: 200, body: await desk.switchOff(user, project) };
  throw new TaskError(405, 'method', 'Read the coordinator with GET, switch it on with PUT and off with DELETE.');
}
