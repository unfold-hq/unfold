import { randomUUID } from 'node:crypto';
import { actionContext } from '../action-records.ts';
import { ChatService, type ChatAuthority, type ChatHistoryEntry, type ChatOptions, type ChatToolbox, type TurnOutcome, type TurnView } from '../chat/service.ts';
import type { ChatStore } from '../chat/store.ts';
import type { ChatRecord, ChatTurn } from '../chat/types.ts';
import type { ProjectDesk, ProjectDetail, StartedWork } from '../client-projects.ts';
import type { ClientProject } from '../integration-store.ts';
import { listedProjects } from '../mcp-start-work.ts';
import type { StartOptions } from '../start-work.ts';
import { TaskError } from '../task-providers/shared.ts';
import type { User } from '../types.ts';
import { titleFrom } from '../../public/core/start-work.js';
import { conversationInstructions } from './instructions.ts';
import { askedOf, newOffer, noteTool, offeringToolbox, outcomeOf, startFacts, startTool } from './offers.ts';
import type { Offer, OfferState, Part, ShownConversation, ShownPart, ShownTurn } from './types.ts';

/** The longest message, as Ploeg's chat admission takes it; how many turns the page shows and the model reads again. */
export const conversationLimits = { message: 4000, shown: 60, history: 10, reply: 4000 } as const;

const scanned = 200;
const news: ReadonlySet<string> = new Set(['needs_human', 'stale', 'awaiting_review', 'done', 'withdrawn', 'rejected', 'reverted']);
const outcomes: Record<OfferState, string> = { open: 'not pressed yet', doing: 'being carried out', done: 'done', left: 'the person said no', failed: 'refused' };
const interrupted = 'Unfold restarted while it was answering, so this answer is lost. Send your message again.';
const unsure = 'Unfold restarted while it was doing this. Look under Work whether it happened before you ask for it again.';
const newer = 'A newer one took its place.';
const inTheDemo = 'This is the demo, so no model reads along and nothing is spent. Your words are ready below as one piece of work.';

type Running = { turn: ChatTurn; abort: AbortController; doing: string };

export type ProjectConversationOptions = {
  chats: ChatStore;
  projects: Pick<ProjectDesk, 'held' | 'detail' | 'mayEdit' | 'remember'>;
  authority: ChatAuthority | undefined;
  tools: ChatToolbox;
  chat: Omit<ChatOptions, 'instructions'>;
  startOptions: (user: User) => Promise<StartOptions>;
  now?: () => Date;
};

const alike = (one: Offer, other: Offer) => one.tool === other.tool && (one.title || one.text).trim().toLowerCase() === (other.title || other.text).trim().toLowerCase();
const became = (offer: Offer) => offer.workItemId ? `Work Item ${offer.workItemId}` : offer.state === 'left' && offer.said ? 'replaced by a newer one' : outcomes[offer.state];
const partsOf = (turn: ChatTurn) => turn.responseParts as Part[];
const shownPart = (part: Part): ShownPart => {
  if (part.kind !== 'offer') return part;
  const { tool: _tool, args: _args, ...shown } = part;
  return shown;
};
const conversationId = (projectId: string, userId: string) => `${projectId}:${userId}`;

/**
 * A person's conversation in a Client Project (Unfold ADR 0107, proposed). They say what they want; a model turns it
 * into work, and every change waits as an offer for the person to press. What becomes of work they started here comes
 * back into the conversation without a model. Each person has their own; the project, its notes and its work are shared.
 */
export class ProjectConversations {
  private readonly options: ProjectConversationOptions;
  private readonly running = new Map<string, Running>();
  private readonly acting = new Set<string>();
  private closing = false;
  constructor(options: ProjectConversationOptions) { this.options = options; }

  private at(): string { return (this.options.now?.() ?? new Date()).toISOString(); }

  private mayTalk(user: User, project: ClientProject): boolean { return this.options.projects.mayEdit(user, project.tenant); }

  private speaker(user: User, projectId: string): ClientProject {
    const project = this.options.projects.held(user, projectId);
    if (!this.mayTalk(user, project)) throw new TaskError(403, 'forbidden', 'Viewers cannot start or change work.');
    if (actionContext.getStore()?.scope === 'mcp') throw new TaskError(403, 'person_only', 'Only a person talks here. Use the tools for work instead.');
    return project;
  }

  /** The conversation as its own person reads it. */
  shown(user: User, projectId: string): ShownConversation {
    const project = this.options.projects.held(user, projectId);
    const id = conversationId(projectId, user.id);
    this.recover(user, id);
    const running = this.running.get(id);
    const turns = this.options.chats.turns(id, conversationLimits.shown + 1);
    return {
      turns: turns.slice(-conversationLimits.shown).map(turn => this.view(running?.turn.id === turn.id ? running.turn : turn, running)),
      older: turns.length > conversationLimits.shown, answering: Boolean(running) || turns.some(turn => turn.state === 'active'), mayTalk: this.mayTalk(user, project), demo: this.options.chat.demo,
    };
  }

  private view(turn: ChatTurn, running: Running | undefined): ShownTurn {
    return { id: turn.id, at: turn.startedAt, text: turn.text, state: turn.state, doing: running?.turn.id === turn.id ? running.doing : '', parts: partsOf(turn).map(shownPart) };
  }

  private recover(user: User, id: string): void {
    const unlock = this.options.chats.acquire(id);
    if (!unlock) return;
    try {
      for (const turn of this.options.chats.turns(id, conversationLimits.shown)) {
        const lost = turn.state === 'active' && !this.running.has(id);
        const parts = partsOf(turn);
        const dropped = parts.some(part => part.kind === 'offer' && part.state === 'doing' && !this.acting.has(part.id));
        if (!lost && !dropped) continue;
        turn.responseParts = parts.map(part => part.kind === 'offer' && part.state === 'doing' && !this.acting.has(part.id) ? { ...part, state: 'failed', said: unsure } : part);
        if (lost) {
          turn.responseParts.push({ kind: 'problem', code: 'interrupted', text: interrupted } satisfies Part);
          Object.assign(turn, { state: 'error', finishedAt: this.at() });
          if (turn.admission) void this.options.authority?.finish(user, turn.admission.team, turn.admission.chatId).catch(() => undefined);
        }
        this.options.chats.saveTurn(turn);
      }
    } finally { unlock(); }
  }

  private record(user: User, project: ClientProject): ChatRecord {
    const id = conversationId(project.id, user.id), at = this.at();
    const kept = this.options.chats.get(id);
    return kept ? { ...kept, title: project.name, updatedAt: at } : { id, owner: { id: user.id, name: user.name, role: user.role }, title: project.name, team: '', createdAt: at, updatedAt: at, allowance: null, project: project.id };
  }

  /** Takes a message and answers it in the background; the page reads along with {@link shown}. */
  send(user: User, projectId: string, input: Record<string, unknown>): ShownConversation {
    const project = this.speaker(user, projectId);
    const text = typeof input.text === 'string' ? input.text.trim() : '';
    if (!text) throw new TaskError(400, 'conversation_empty', 'Write what you want first.');
    if (text.length > conversationLimits.message) throw new TaskError(400, 'conversation_long', `A message is at most ${conversationLimits.message.toLocaleString('en-US')} characters. Put a long text in a file on the project.`);
    const record = this.record(user, project);
    const unlock = this.running.has(record.id) ? undefined : this.options.chats.acquire(record.id);
    if (!unlock) throw new TaskError(409, 'conversation_answering', 'Unfold is still answering your last message.');
    try {
      const { chats } = this.options;
      const turn: ChatTurn = { chatId: record.id, id: randomUUID(), seq: chats.nextSeq(record.id), startedAt: this.at(), finishedAt: null, text, responseParts: [], state: 'active', admission: null };
      chats.save(record);
      chats.saveTurn(turn);
      const running: Running = { turn, abort: new AbortController(), doing: '' };
      this.running.set(record.id, running);
      void this.answer(user, project, record, running).finally(unlock);
    } catch (error) { unlock(); throw error; }
    return this.shown(user, projectId);
  }

  /** Stops the answer that is being written. What was offered already stays. */
  stop(user: User, projectId: string): ShownConversation {
    this.speaker(user, projectId);
    this.running.get(conversationId(projectId, user.id))?.abort.abort();
    return this.shown(user, projectId);
  }

  /** Ends every answer that is being written because Unfold stops. The next start says so in the conversation. */
  close(): void { this.closing = true; for (const { abort } of this.running.values()) abort.abort(); }

  private async answer(user: User, project: ClientProject, record: ChatRecord, running: Running): Promise<void> {
    const { chats, chat } = this.options;
    const { turn } = running;
    const add = (part: Part) => { if (this.closing) return; if (part.kind === 'offer') this.replace(record.id, part); turn.responseParts.push(part); if (chats.get(record.id)) chats.saveTurn(turn); };
    let outcome: TurnOutcome;
    try { outcome = chat.demo ? { state: 'complete' } : await this.ask(user, project, record, running, add); }
    catch (error) {
      console.error(JSON.stringify({ level: 'error', event: 'conversation.failed', project: project.id, message: String((error as Error)?.message ?? error).slice(0, 300) }));
      outcome = { state: 'error', error: { errorType: 'conversation_failed', message: 'Unfold could not answer.' } };
    }
    if (outcome.state === 'error') add({ kind: 'problem', code: outcome.error.errorType, text: outcome.error.message });
    if (chat.demo) add({ kind: 'said', text: inTheDemo });
    if ((chat.demo || outcome.state === 'error') && !partsOf(turn).some(part => part.kind === 'offer')) await this.wordForWord(user, project.id, turn.text, add);
    if (this.closing) return;
    Object.assign(turn, { state: outcome.state, finishedAt: this.at() });
    this.running.delete(record.id);
    if (!chats.get(record.id)) return;
    chats.saveTurn(turn);
    chats.save({ ...record, updatedAt: this.at(), ...(outcome.allowance ? { allowance: outcome.allowance } : {}) });
  }

  private async ask(user: User, project: ClientProject, record: ChatRecord, running: Running, add: (part: Part) => void): Promise<TurnOutcome> {
    const { authority, tools, chat, projects, startOptions } = this.options;
    const [detail, options, teams] = await Promise.all([projects.detail(user, project.id), startOptions(user).catch(() => null), authority?.teams(user).catch(() => []) ?? []]);
    record.team = teams.find(team => team.id === project.team)?.id ?? teams[0]?.id ?? '';
    const where = options ? listedProjects(options).find(entry => entry.id === project.id) : undefined;
    const service = new ChatService(authority, offeringToolbox(tools, project.id, options, offer => add({ kind: 'offer', ...offer })), { ...chat, maxOutputTokens: conversationLimits.reply, instructions: conversationInstructions(detail, where?.repositories.length ? where : undefined, this.at()) });
    const view: TurnView = {
      say: text => { running.doing = ''; add({ kind: 'said', text }); },
      admitted: (team, chatId) => { running.turn.admission = { team, chatId }; this.options.chats.saveTurn(running.turn); },
      tool: ({ title }) => ({ run: () => { running.doing = title; }, confirm: async () => false, done: () => { running.doing = ''; } }),
    };
    return service.respond(user, record.team, running.turn.text, this.history(record.id, running.turn.id), view, running.abort.signal);
  }

  private history(id: string, current: string): ChatHistoryEntry[] {
    const turns = this.options.chats.turns(id, scanned).filter(turn => turn.id !== current && turn.text && turn.state !== 'active').slice(-conversationLimits.history);
    return turns.flatMap(turn => {
      const answer = partsOf(turn).flatMap(part => part.kind === 'said' ? [part.text] : part.kind === 'offer' ? [`[Offered "${part.title || part.text.slice(0, 200)}": ${became(part)}]`] : []).join('\n');
      return [{ role: 'user' as const, content: turn.text.slice(0, 2000) }, ...(answer ? [{ role: 'assistant' as const, content: answer.slice(0, 4000) }] : [])];
    });
  }

  private async wordForWord(user: User, projectId: string, text: string, add: (part: Part) => void): Promise<void> {
    const args = { title: titleFrom(text), brief: text, project: projectId };
    try {
      const plan = await this.options.tools.plan(user, startTool, args);
      if (plan.kind === 'confirm') { add({ kind: 'offer', ...newOffer(startTool, args, askedOf(plan.message, text), { facts: startFacts(await this.options.startOptions(user).catch(() => null), args) }) }); return; }
      const { done, said, workItemId } = outcomeOf(startTool, plan.answer);
      add(done ? { kind: 'offer', ...newOffer(startTool, args, '', { state: 'done', said, workItemId }) } : { kind: 'problem', code: 'cannot_start', text: said });
    } catch (error) { add({ kind: 'problem', code: 'cannot_start', text: error instanceof Error ? error.message : 'Unfold could not put this ready.' }); }
  }

  private turnWith(id: string, offerId: string): { turn: ChatTurn; offer: Offer } | undefined {
    const running = this.running.get(id)?.turn;
    const turns = this.options.chats.turns(id, scanned).map(turn => turn.id === running?.id ? running : turn);
    for (const turn of turns) for (const part of partsOf(turn)) if (part.kind === 'offer' && part.id === offerId) return { turn, offer: part };
    return undefined;
  }

  private replace(id: string, offer: Offer): void {
    const running = this.running.get(id)?.turn;
    const before = this.options.chats.turns(id, scanned).flatMap(turn => partsOf(turn.id === running?.id ? running : turn));
    for (const part of before) if (part.kind === 'offer' && part.state === 'open' && alike(part, offer)) this.change(id, part.id, { state: 'left', said: newer });
  }

  private change(id: string, offerId: string, change: Partial<Offer>): void {
    const found = this.turnWith(id, offerId);
    if (!found) return;
    found.turn.responseParts = partsOf(found.turn).map(part => part.kind === 'offer' && part.id === offerId ? { ...part, ...change } : part);
    this.options.chats.saveTurn(found.turn);
  }

  /** The person pressed the button of an offer, or turned it down. An offer whose effect changed since they read it shows what it would do now. */
  async decide(user: User, projectId: string, offerId: string, input: Record<string, unknown>): Promise<ShownConversation> {
    this.speaker(user, projectId);
    if (typeof input.yes !== 'boolean') throw new TaskError(400, 'offer_decision', 'Say yes or no to the offer.');
    const id = conversationId(projectId, user.id);
    const unlock = this.options.chats.acquire(id);
    if (!unlock) throw new TaskError(409, 'offer_settled', 'This was already dealt with.');
    try {
      this.recover(user, id);
      const offer = this.turnWith(id, offerId)?.offer;
      if (!offer) throw new TaskError(404, 'offer_not_found', 'This offer is no longer here.');
      if (offer.state !== 'open') throw new TaskError(409, 'offer_settled', 'This was already dealt with.');
      if (!input.yes) { this.change(id, offerId, { state: 'left' }); return this.shown(user, projectId); }
      this.acting.add(offerId);
      this.change(id, offerId, { state: 'doing' });
      try { this.change(id, offerId, await this.carryOut(user, projectId, offer)); }
      catch (error) { this.change(id, offerId, { state: 'failed', said: error instanceof Error ? error.message : 'Unfold could not do this.' }); }
      finally { this.acting.delete(offerId); }
      return this.shown(user, projectId);
    } finally { unlock(); }
  }

  private async carryOut(user: User, projectId: string, offer: Offer): Promise<Partial<Offer>> {
    if (offer.tool === noteTool) { this.options.projects.remember(user, projectId, offer.args.text); return { state: 'done', said: 'Every agent that starts here from now on reads this.' }; }
    const { tools } = this.options;
    const plan = await tools.plan(user, offer.tool, offer.args);
    if (plan.kind === 'confirm') {
      const text = askedOf(plan.message, offer.brief);
      if (text !== offer.text) return { state: 'open', text, said: 'This changed since you read it. Look again, then press the button.' };
    }
    const answer = plan.kind === 'answer' ? plan.answer : await tools.perform(user, offer.tool, offer.args, plan.requestState);
    const { done, said, workItemId } = outcomeOf(offer.tool, answer);
    return { state: done ? 'done' : 'failed', said, workItemId };
  }

  /** Tells the person in their conversation what became of the work they started in the project, once per change, from `detail` as they just read it. */
  heard(user: User, detail: ProjectDetail): void {
    const { chats } = this.options;
    const id = conversationId(detail.project.id, user.id);
    const record = chats.get(id);
    if (!record) return;
    const parts = chats.turns(id, scanned).flatMap(partsOf);
    const started = new Set(parts.flatMap(part => part.kind === 'offer' && part.workItemId ? [part.workItemId] : []));
    const told = new Map(parts.flatMap(part => part.kind === 'news' ? [[part.workItemId, `${part.state} ${part.waitsFor}`] as const] : []));
    const theirs = ({ id: item, startedBy, startedAt }: StartedWork) => started.has(item) || (startedAt >= record.createdAt && (startedBy === user.name || startedBy.startsWith(`${user.name}, `)));
    for (const work of detail.work.toReversed()) {
      if (!news.has(work.state) || !theirs(work) || told.get(work.id) === `${work.state} ${work.waitsFor}`) continue;
      const at = this.at();
      chats.saveTurn({ chatId: id, id: randomUUID(), seq: chats.nextSeq(id), startedAt: at, finishedAt: at, text: '', responseParts: [{ kind: 'news', workItemId: work.id, title: work.title, state: work.state, waitsFor: work.waitsFor } satisfies Part], state: 'complete', admission: null });
    }
  }
}

const route = /^\/api\/client-projects\/(cp-[0-9a-f]{12})\/conversation(?:\/(stop)|\/offers\/(of-[0-9a-f]{12}))?$/;

/** Serves the conversation of a project, or answers undefined for a path that is not one of its routes. */
export async function projectConversationRoute(desk: ProjectConversations, { method, path, user, body }: { method: string; path: string; user: User; body: () => Promise<Record<string, unknown>> }): Promise<{ status: number; body: ShownConversation } | undefined> {
  const found = route.exec(path);
  if (!found) return undefined;
  const [, project, stop, offer] = found;
  if (offer) {
    if (method === 'POST') return { status: 200, body: await desk.decide(user, project, offer, await body()) };
    throw new TaskError(405, 'method', 'Say yes or no to an offer with POST.');
  }
  if (stop) {
    if (method === 'POST') return { status: 200, body: desk.stop(user, project) };
    throw new TaskError(405, 'method', 'Stop the answer with POST.');
  }
  if (method === 'GET') return { status: 200, body: desk.shown(user, project) };
  if (method === 'POST') return { status: 202, body: desk.send(user, project, await body()) };
  throw new TaskError(405, 'method', 'Read the conversation with GET and say something with POST.');
}
