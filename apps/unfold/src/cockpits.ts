import { randomUUID } from 'node:crypto';
import type { User } from './types.ts';
import { PloegError, type PloegClient } from './ploeg.ts';
import { plainRedactedText } from './redaction.ts';
import { ploegTrackerReference } from './task-providers/index.ts';
import { openInAppName, openInApps, workToOpen, type WorkToOpen } from '../public/core/open-in.js';

/**
 * The bounds of opening work in an app on a person's computer: how long the app's poll is held, how long the button
 * waits for the app's answer, how recently the app must have polled to be offered, how long an opening waits to be
 * collected, how long an answer to a collected one is still taken, and how much one person may have waiting.
 */
export const cockpitLimits = { holdMs: 25_000, answerMs: 20_000, listeningMs: 60_000, waitingMs: 60_000, collectedMs: 10 * 60_000, waitingPerPerson: 20, machinesPerPerson: 20, pollsPerMachine: 5, text: 300 } as const;

/** An app that listens on one computer of a person. */
export type Listening = { app: string; machine: string };
/** How far an opening got: nobody collected it yet, the app has it, the app opened it, or the app could not. */
export type OpeningState = 'waiting' | 'collected' | 'opened' | 'failed';
/** What the person who pressed the button learns. */
export type OpeningOutcome = { id: string; state: OpeningState; message: string; workspace: string };

type Opening = Listening & { id: string; ownerId: string; work: WorkToOpen; askedAt: number; state: OpeningState; settle: (outcome: OpeningOutcome) => void };
type Poll = { ownerId: string; hand: (openings: Opening[]) => void };
type Heard = Listening & { ownerId: string; at: number };
type Timing = { now?: () => number; holdMs?: number; answerMs?: number };

const fail = (status: number, code: string, message: string): never => { throw new PloegError(status, code, message); };
const machinePattern = /^[A-Za-z0-9][A-Za-z0-9.-]{0,62}$/;
const listeningApps = new Set(openInApps.filter(app => app.listens).map(app => app.id));

function listeningAt(app: unknown, machine: unknown): Listening {
  if (typeof app !== 'string' || !listeningApps.has(app)) return fail(400, 'cockpit_app', `Name an app that opens Work Items: ${[...listeningApps].join(', ')}.`);
  if (typeof machine !== 'string' || !machinePattern.test(machine)) return fail(400, 'cockpit_machine', 'Name the computer with 1 to 63 letters, digits, dots or dashes.');
  return { app, machine };
}

const answerText = (value: unknown) => typeof value === 'string' ? plainRedactedText(value).replace(/\s+/g, ' ').trim().slice(0, cockpitLimits.text) : '';

/**
 * Opens a Work Item in an app on a person's own computer. The app's plugin holds a poll open here with the person's
 * credential; a press on the button hands the work to that poll and waits for the plugin's answer. Everything lives in
 * this process's memory, and one person's openings and computers are never offered to another.
 */
export class Cockpits {
  private readonly clock: () => number;
  private readonly holdMs: number;
  private readonly answerMs: number;
  private openings = new Map<string, Opening>();
  private polls = new Map<string, Poll[]>();
  private heard = new Map<string, Heard>();
  private closed = false;

  constructor({ now = Date.now, holdMs = cockpitLimits.holdMs, answerMs = cockpitLimits.answerMs }: Timing = {}) {
    this.clock = now;
    this.holdMs = holdMs;
    this.answerMs = answerMs;
  }

  /** The apps that listen on the person's computers now, or did within {@link cockpitLimits.listeningMs}. */
  listening(user: User): Listening[] {
    this.prune();
    return [...this.heard.values()].filter(entry => entry.ownerId === user.id).map(({ app, machine }) => ({ app, machine })).sort((a, b) => a.app.localeCompare(b.app) || a.machine.localeCompare(b.machine));
  }

  /** The app's poll: the work to open on this computer, at once when there is any, else after at most `holdMs`. `gone` ends it when the app hung up. */
  async listen(user: User, at: Listening, { holdMs = this.holdMs, gone }: { holdMs?: number; gone?: AbortSignal } = {}): Promise<{ id: string; work: WorkToOpen }[]> {
    const key = this.key(user.id, at);
    this.hear(user, at, key);
    const handed = await new Promise<Opening[]>(resolve => {
      const poll: Poll = { ownerId: user.id, hand: openings => { clearTimeout(timer); gone?.removeEventListener('abort', leave); this.release(key, poll); resolve(openings); } };
      const leave = () => poll.hand([]);
      const timer = setTimeout(leave, Math.min(holdMs, this.holdMs));
      timer.unref?.();
      if (this.closed || gone?.aborted) return leave();
      gone?.addEventListener('abort', leave, { once: true });
      const polls = [...this.polls.get(key) ?? [], poll];
      this.polls.set(key, polls);
      if (polls.length > cockpitLimits.pollsPerMachine) polls[0].hand([]);
      this.handOut(key);
    });
    if (!gone?.aborted) this.hear(user, at, key);
    return handed.map(({ id, work }) => ({ id, work }));
  }

  /** Asks the app on one computer to open the work and waits at most `answerMs` for its answer. */
  async open(user: User, at: Listening, work: WorkToOpen): Promise<OpeningOutcome> {
    this.prune();
    const key = this.key(user.id, at);
    if (!this.heard.has(key)) return fail(409, 'cockpit_not_listening', `${openInAppName(at.app)} on ${at.machine} no longer listens to Unfold.`);
    if ([...this.openings.values()].filter(opening => opening.ownerId === user.id).length >= cockpitLimits.waitingPerPerson) return fail(429, 'cockpit_busy', 'As much of your work is already being opened as Unfold takes at once.');
    return new Promise<OpeningOutcome>(resolve => {
      const opening: Opening = { ...at, id: randomUUID(), ownerId: user.id, work, askedAt: this.clock(), state: 'waiting', settle: outcome => { clearTimeout(timer); resolve(outcome); } };
      const timer = setTimeout(() => opening.settle({ id: opening.id, state: opening.state, message: '', workspace: '' }), this.answerMs);
      timer.unref?.();
      this.openings.set(opening.id, opening);
      this.handOut(key);
    });
  }

  /** The app's answer about work it collected: opened, in which workspace, or why not. */
  settle(user: User, id: string, body: Record<string, unknown>): void {
    this.prune();
    const opening = this.openings.get(id);
    if (!opening || opening.ownerId !== user.id || opening.state !== 'collected') return fail(404, 'not_found', 'Nothing is being opened under this id. It was answered already, or it waited too long.');
    if (typeof body.opened !== 'boolean') return fail(400, 'cockpit_result', 'Say whether the work was opened with opened: true or false.');
    this.openings.delete(id);
    opening.settle({ id, state: body.opened ? 'opened' : 'failed', message: answerText(body.message), workspace: answerText(body.workspace) });
  }

  /** Ends every poll that is held open and holds no new one, so a server that stops does not wait for them. */
  close(): void {
    this.closed = true;
    for (const poll of [...this.polls.values()].flat()) poll.hand([]);
  }

  private key(ownerId: string, { app, machine }: Listening): string { return JSON.stringify([ownerId, app, machine]); }

  private hear(user: User, at: Listening, key: string): void {
    this.heard.delete(key);
    this.heard.set(key, { ...at, ownerId: user.id, at: this.clock() });
    const own = [...this.heard].filter(([, entry]) => entry.ownerId === user.id);
    for (const [oldest] of own.slice(0, Math.max(0, own.length - cockpitLimits.machinesPerPerson))) this.heard.delete(oldest);
  }

  private release(key: string, poll: Poll): void {
    const left = (this.polls.get(key) ?? []).filter(entry => entry !== poll);
    if (left.length) this.polls.set(key, left); else this.polls.delete(key);
  }

  private handOut(key: string): void {
    this.prune();
    const [poll] = this.polls.get(key) ?? [];
    const waiting = [...this.openings.values()].filter(opening => opening.state === 'waiting' && this.key(opening.ownerId, opening) === key);
    if (!poll || !waiting.length) return;
    for (const opening of waiting) opening.state = 'collected';
    poll.hand(waiting);
  }

  private prune(): void {
    const now = this.clock();
    for (const [key, entry] of this.heard) if (now - entry.at >= cockpitLimits.listeningMs && !this.polls.has(key)) this.heard.delete(key);
    for (const [id, opening] of this.openings) if (now - opening.askedAt >= (opening.state === 'waiting' ? cockpitLimits.waitingMs : cockpitLimits.collectedMs)) this.openings.delete(id);
  }
}

/** One request to the cockpit routes, as `http.ts` hands it over. `base` is this workbench's address and `gone` aborts when the caller hangs up. */
export type CockpitRequest = { method: string; path: string; query: URLSearchParams; user: User; base: string; gone: AbortSignal; body: () => Promise<Record<string, unknown>> };

const workItemRoute = /^\/api\/cockpits\/work-items\/([1-9][0-9]{0,18})$/;
const resultRoute = /^\/api\/cockpits\/opens\/([0-9a-f-]{36})\/result$/;

/** Whether `path` is a cockpit route, so `http.ts` sends it here. */
export function isCockpitRoute(path: string): boolean { return path === '/api/cockpits/opens' || workItemRoute.test(path) || resultRoute.test(path); }

async function workOf(ploeg: Pick<PloegClient, 'detail'>, user: User, id: string, base: string): Promise<WorkToOpen | null> {
  const detail = await ploeg.detail(user, id, true);
  const { provider, externalId } = detail.item;
  const reference = provider === 'ploeg' ? '' : ploegTrackerReference(provider, externalId) ?? externalId;
  return workToOpen(detail, { reference, address: `${base}/#work/${id}` });
}

function holdOf(query: URLSearchParams): number {
  const seconds = Number(query.get('wait') ?? cockpitLimits.holdMs / 1000);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : cockpitLimits.holdMs;
}

/** Serves `GET|POST /api/cockpits/opens`, `POST /api/cockpits/opens/:id/result` and `GET /api/cockpits/work-items/:id`; refusals throw {@link PloegError}. */
export async function cockpitRoute(cockpits: Cockpits, ploeg: Pick<PloegClient, 'detail'>, request: CockpitRequest): Promise<{ status: number; body: unknown }> {
  const { method, path, query, user, base } = request;
  const [, workItemId] = workItemRoute.exec(path) ?? [];
  if (workItemId) {
    if (method !== 'GET') return fail(405, 'method', 'Read what an app would open with GET.');
    return { status: 200, body: { work: await workOf(ploeg, user, workItemId, base), listening: cockpits.listening(user) } };
  }
  const [, openingId] = resultRoute.exec(path) ?? [];
  if (openingId) {
    if (method !== 'POST') return fail(405, 'method', 'Say how opening the work went with POST.');
    cockpits.settle(user, openingId, await request.body());
    return { status: 200, body: { ok: true } };
  }
  if (method === 'GET') {
    const handed = await cockpits.listen(user, listeningAt(query.get('app'), query.get('machine')), { holdMs: holdOf(query), gone: request.gone });
    return { status: 200, body: { opens: handed.map(({ id, work }) => ({ id, ...work })) } };
  }
  if (method !== 'POST') return fail(405, 'method', 'Wait for work to open with GET, or open work with POST.');
  const input = await request.body();
  const at = listeningAt(input.app, input.machine);
  if (typeof input.workItemId !== 'string' || !/^[1-9][0-9]{0,18}$/.test(input.workItemId)) return fail(400, 'ploeg_id', 'A Work Item id is a whole number, such as 42.');
  const work = await workOf(ploeg, user, input.workItemId, base);
  if (!work) return fail(409, 'cockpit_nothing_to_open', 'This Work Item has no branch to open yet. An agent makes one when it starts.');
  return { status: 200, body: { open: await cockpits.open(user, at, work) } };
}
