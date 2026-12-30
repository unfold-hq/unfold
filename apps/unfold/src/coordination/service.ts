import { cleanText } from '../ask/service.ts';
import { ownWorkOf } from '../../public/core/own-work.js';
import type { ClientProject } from '../integration-store.ts';
import { PloegError, taskOf, type PloegClient, type PloegDetail, type PloegQuestion } from '../ploeg.ts';
import type { User } from '../types.ts';
import type { Answerer, Source } from './answerer.ts';
import type { Coordination, CoordinationStore, Message } from './store.ts';
import { addressed, asked, fromCoordinator, introduction, news, replied, settledAnswer, told, type Colleague, type Shared } from './words.ts';

/** The Epic a Work Item belongs to, by the id its tracker gave it. */
export type Epic = { id: string; title: string };
export type CoordinatorPloeg = Pick<PloegClient, 'detail' | 'note' | 'answerQuestion' | 'requeue'>;
export type CoordinatorOptions = {
  demo: boolean;
  ploeg: CoordinatorPloeg;
  /** The account behind a user id, or undefined when it is gone or disabled. */
  user: (id: string) => User | undefined;
  /** A project that account may change now, or undefined. */
  project: (user: User, id: string) => ClientProject | undefined;
  /** The Work Items of a project as far as the account sees them, newest first. */
  work: (user: User, project: ClientProject) => Promise<string[]>;
  /** The Epic of a Work Item, or null when it has none or Ploeg does not say. */
  epic?: (user: User, workItemId: string) => Promise<Epic | null>;
  /** What people approved for the project before work started. */
  approved: (project: ClientProject) => Source[];
  answerer?: Pick<Answerer, 'find'>;
  secrets?: readonly string[];
  now?: () => Date;
  log?: (line: string) => void;
};

/** How often projects are looked at, how much of one is read, and when the coordinator leaves it to a person. */
export const coordinatorLimits = Object.freeze({ intervalMs: 20_000, tasks: 40, answersPerTask: 2, messagesPerTask: 12, tries: 3, epicMs: 600_000 });

const working: ReadonlySet<string> = new Set(['ingested', 'queued', 'leased', 'active']);
const over: ReadonlySet<string> = new Set(['done', 'withdrawn']);
const doing: Record<string, string> = { ingested: 'has not started', queued: 'has not started', leased: 'is being worked on', needs_human: 'waits for a person', awaiting_review: 'is ready and waits for review', stale: 'has stopped', done: 'is done' };
const byPeople: ReadonlySet<string> = new Set(['person', 'tracker']);
const passing = (error: unknown) => !(error instanceof PloegError) || error.status >= 500 || error.status === 429;

const everybody: ReadonlySet<string> = new Set(['all', 'anyone', 'anybody', 'everyone', 'everybody', 'project']);
const spelled = (words: string) => words.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The Work Item an agent names: by the id it was shown here, by the reference Ploeg showed it (VIK-40, clickup-86abc), or by the id or title it has in the tracker. */
function namedTask(tasks: Round['tasks'], words: string): PloegDetail | undefined {
  const name = spelled(words);
  const known = [...tasks.values()];
  return tasks.get(name) ?? tasks.get(/^#(\d+)\b/.exec(words.trim())?.[1] ?? '')
    ?? known.find(({ item }) => [item.externalId, item.title].some(entry => entry && spelled(entry) === name))
    ?? known.find(({ item }) => item.externalId && name.endsWith(` ${spelled(item.externalId)}`) && !/\s/.test(words.trim()));
}

type Round = { project: ClientProject; coordination: Coordination; user: User; tasks: Map<string, PloegDetail> };

/** Whether a Work Item is about another task. The versions of one task never hear of each other, so that each stays its own agent's work. */
const besides = (id: string, tasks: Round['tasks']) => { const task = taskOf(tasks.get(id)?.item ?? { id }); return ({ item }: PloegDetail) => taskOf(item) !== task; };
const merged = (detail: PloegDetail) => detail.item.state === 'done' && Boolean(detail.item.pullRequest);
const delivery = (detail: PloegDetail) => detail.runs.filter(run => run.writes && run.state === 'finished' && run.solution.trim()).sort((one, other) => (one.finishedAt ?? '').localeCompare(other.finishedAt ?? '')).at(-1)?.solution.trim() ?? '';
const colleague = ({ item }: PloegDetail): Colleague => ({ id: item.id, title: item.title, doing: ownWorkOf(item) && item.state === 'needs_human' ? 'is being done by a person' : doing[item.state] ?? item.state });

/**
 * Lets the agents of one Client Project work together (Unfold ADR 0086). It reads what their Runs reported, carries a
 * message of one task to another, tells every task what is settled, and answers a question that is settled already. It
 * acts as the person who switched it on, through Ploeg's own notes, answers and resumes, and never merges, spends more
 * or changes what a task asks for.
 */
export class Coordinator {
  private readonly store: CoordinationStore;
  private readonly options: CoordinatorOptions;
  private readonly gone = new Set<string>();
  private readonly epics = new Map<string, { epic: Epic | null; until: number }>();
  private readonly live = new Map<string, boolean>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private ticking: Promise<void> | null = null;

  constructor(store: CoordinationStore, options: CoordinatorOptions) { this.store = store; this.options = options; }

  /** Starts the loop; does nothing in the demo, which runs no agents. */
  start(): void {
    if (this.options.demo || this.timer) return;
    this.timer = setInterval(() => { void this.tick(); }, coordinatorLimits.intervalMs);
    this.timer.unref?.();
  }

  stop(): void { if (this.timer) clearInterval(this.timer); this.timer = undefined; }

  /** Whether the agents of a project talk while they work, or null before the coordinator looked at one of its tasks. */
  talks(projectId: string): boolean | null { return this.live.get(projectId) ?? null; }

  /** One look at every project with a coordinator, never two at once. Throws nothing. */
  tick(): Promise<void> {
    this.ticking ??= (async () => {
      for (const coordination of this.store.all()) {
        try { await this.look(coordination); }
        catch (error) { this.log('coordination.try_again', coordination.projectId, error); }
      }
    })().finally(() => { this.ticking = null; });
    return this.ticking;
  }

  private async look(coordination: Coordination): Promise<void> {
    if (coordination.until < this.at().slice(0, 10)) return this.store.end(coordination.projectId);
    const user = this.options.user(coordination.userId);
    const project = user && user.role !== 'viewer' ? this.options.project(user, coordination.projectId) : undefined;
    if (!user || !project) return this.store.end(coordination.projectId);
    const round: Round = { project, coordination, user, tasks: await this.read(user, project) };
    for (const detail of round.tasks.values()) {
      this.live.set(project.id, detail.liveMessages === true);
      this.observe(round, detail);
      await this.hear(round, detail);
    }
    for (const message of this.store.open(project.id)) await this.guarded(message.id, project.id, () => message.kind === 'tell' ? this.passOn(round, message) : this.settle(round, message));
    for (const detail of round.tasks.values()) await this.guarded(detail.item.id, project.id, () => this.inform(round, detail));
  }

  private async guarded(what: string, projectId: string, step: () => Promise<void>): Promise<void> {
    try { await step(); } catch (error) { this.log('coordination.step_failed', projectId, error, what); }
  }

  private async read(user: User, project: ClientProject): Promise<Map<string, PloegDetail>> {
    const known = new Set(this.store.shared(project.id).filter(message => message.kind === 'delivered').map(message => message.from));
    const wanted = (await this.options.work(user, project)).slice(0, coordinatorLimits.tasks).filter(id => !known.has(id) && !this.gone.has(id));
    const tasks = new Map<string, PloegDetail>();
    for (const id of wanted) {
      try {
        const detail = await this.options.ploeg.detail(user, id, true);
        if (detail.item.state === 'withdrawn') this.gone.add(id);
        tasks.set(id, detail);
      } catch (error) { if (passing(error)) throw error; }
    }
    return tasks;
  }

  private observe({ project, tasks }: Round, detail: PloegDetail): void {
    const { item, questions = [] } = detail;
    const another = besides(item.id, tasks);
    const base = { projectId: project.id, from: item.id, fromTitle: item.title, createdAt: this.at() };
    for (const question of questions) {
      const said = addressed(question.text);
      const named = said ? tasks.get(said.to) : undefined;
      const to = named && another(named) ? named : undefined;
      const target = to ? { to: to.item.id, toTitle: to.item.title } : {};
      if (question.waitingForPerson) this.store.add({ ...base, ...target, key: `question:${item.id}:${question.id}`, kind: 'question', questionId: question.id, text: to ? said!.text : question.text, state: 'waiting' });
      else if (question.to !== 'person' && to && this.store.toldBy(project.id, item.id) < coordinatorLimits.messagesPerTask) this.store.add({ ...base, ...target, key: `tell:${item.id}:${question.id}`, kind: 'tell', questionId: question.id, text: said!.text, state: 'waiting' });
      else if (this.decidedByAPerson(project.id, item.id, question)) this.store.add({ ...base, key: `decision:${item.id}:${question.id}`, kind: 'decision', questionId: question.id, text: `${question.text.trim()} Answer: ${question.answer!.trim()}`, state: 'shared' });
    }
    if (merged(detail)) this.store.add({ ...base, key: `delivered:${item.id}`, kind: 'delivered', text: delivery(detail) || item.title, state: 'shared' });
  }

  /** Writes down what an agent said while it worked: for the task it names, or for the tasks around it. */
  private async hear(round: Round, { item, messages = [] }: PloegDetail): Promise<void> {
    const { project, tasks } = round;
    for (const said of messages) {
      const key = `live:${item.id}:${said.id}`;
      if (this.store.has(project.id, key)) continue;
      const base = { key, projectId: project.id, from: item.id, fromTitle: item.title, fromTask: taskOf(item), text: said.text, createdAt: this.at() };
      const addressee = everybody.has(spelled(said.to)) ? '' : said.to;
      const named = addressee ? namedTask(tasks, addressee) : undefined;
      const target = named ? { to: named.item.id, toTitle: named.item.title } : {};
      const missed = this.keptBack(round, item.id, addressee, named);
      if (missed) this.store.add({ ...base, ...target, kind: 'tell', toTitle: named?.item.title ?? said.to, state: 'missed', reason: missed, settledAt: this.at() });
      else if (named) this.store.add({ ...base, ...target, kind: 'tell', state: 'waiting' });
      else { const epic = await this.epicOf(round.user, item.id); this.store.add({ ...base, kind: 'said', circle: epic?.id ?? '', toTitle: epic?.title ?? '', state: 'shared', settledAt: this.at() }); }
    }
  }

  private keptBack({ project, tasks }: Round, from: string, to: string, named: PloegDetail | undefined): string {
    if (to && !named) return 'No task at work in this project has that name.';
    if (named && !besides(from, tasks)(named)) return 'The agents that build one task do not hear each other.';
    return this.store.toldBy(project.id, from) < coordinatorLimits.messagesPerTask ? '' : `This task already said ${coordinatorLimits.messagesPerTask} things to others.`;
  }

  private async epicOf(user: User, id: string): Promise<Epic | null> {
    const known = this.epics.get(id), now = this.now().getTime();
    if (known && known.until > now) return known.epic;
    let epic: Epic | null = null;
    try { epic = await this.options.epic?.(user, id) ?? null; } catch (error) { if (passing(error)) throw error; }
    this.epics.set(id, { epic, until: now + coordinatorLimits.epicMs });
    return epic;
  }

  /** Whether a shared message is for this Work Item: what is settled always, what an agent said only in its own Epic and never for another version of its task. */
  private async concerns(user: User, message: Message, { item }: PloegDetail): Promise<boolean> {
    if (message.from === item.id) return false;
    if (message.kind !== 'said') return true;
    return message.fromTask !== taskOf(item) && (!message.circle || message.circle === (await this.epicOf(user, item.id))?.id);
  }

  private async sharedWith(round: Round, detail: PloegDetail, after = 0): Promise<Message[]> {
    const found: Message[] = [];
    for (const message of this.store.shared(round.project.id, after)) if (await this.concerns(round.user, message, detail)) found.push(message);
    return found;
  }

  private decidedByAPerson(projectId: string, from: string, question: PloegQuestion): boolean {
    if (question.to !== 'person' || !question.answer || !byPeople.has(question.answeredBy ?? '') || fromCoordinator(question.answer)) return false;
    const message = this.store.question(projectId, from, question.id);
    return !message || !['answering', 'answered'].includes(message.state) || !['coordinator', 'agent'].includes(message.answeredBy);
  }

  private async passOn(round: Round, message: Message): Promise<void> {
    const to = round.tasks.get(message.to);
    if (!to || over.has(to.item.state)) return this.finish(message, 'missed', { reason: `#${message.to} was already finished.` });
    const owed = this.store.open(round.project.id).find(entry => entry.kind === 'question' && entry.from === message.to && entry.to === message.from && entry.state !== 'answering');
    if (owed) {
      this.store.change(owed.id, { state: 'answering', answer: message.text, quotes: [], answeredBy: 'agent' });
      return this.finish(message, 'sent');
    }
    const from = round.tasks.get(message.from);
    if (await this.note(round, to, `unfold-coordinate-${message.id}`, told(from ? colleague(from) : { id: message.from, title: message.fromTitle, doing: '' }, message.text, to.liveMessages))) this.finish(message, 'sent');
  }

  private async settle(round: Round, message: Message): Promise<void> {
    const from = round.tasks.get(message.from);
    const question = from?.questions?.find(entry => entry.id === message.questionId);
    if (!from || !question) return this.finish(message, 'missed', { reason: 'The task no longer asks this.' });
    if (message.state === 'answering') return this.answer(round, message, from, question);
    if (!question.waitingForPerson) return this.finish(message, question.answer ? 'answered' : 'missed', question.answer ? { answer: question.answer, answeredBy: 'person' } : { reason: 'The task no longer asks this.' });
    if (message.state === 'proposed') return;
    const to = message.to ? round.tasks.get(message.to) : undefined;
    const busy = to && !over.has(to.item.state);
    if (message.state === 'asked' && busy) return message.reason ? this.ask(round, message, from, to) : undefined;
    if (this.store.answeredFor(round.project.id, message.from) >= coordinatorLimits.answersPerTask) return this.forAPerson(message, 'This task was already answered twice without a person, so it may not be clear enough.');
    const found = await this.options.answerer?.find(round.user, message.from, message.text, await this.sources(round, from)) ?? { kind: 'none' as const };
    if (found.kind === 'answer') return this.store.change(message.id, { state: round.coordination.mode === 'answer' ? 'answering' : 'proposed', answer: found.answer, quotes: found.quotes, answeredBy: 'coordinator' });
    if (found.kind === 'failed' && message.tries + 1 < coordinatorLimits.tries) return this.store.change(message.id, { tries: message.tries + 1 });
    if (busy) return this.ask(round, message, from, to);
    this.forAPerson(message, found.kind === 'failed' ? found.reason : 'Nothing that is settled answers this.');
  }

  private async ask(round: Round, message: Message, from: PloegDetail, to: PloegDetail): Promise<void> {
    const reached = await this.note(round, to, `unfold-coordinate-${message.id}`, asked(colleague(from), message.text, to.liveMessages));
    this.store.change(message.id, { state: 'asked', reason: reached ? '' : `#${message.to} is not being worked on now, so its agent cannot answer yet.` });
  }

  private sharedOf({ kind, from, fromTitle, text, person }: Message): Shared { return { kind: kind as Shared['kind'], from, title: fromTitle, text, by: this.nameOf(person) || 'A person' }; }
  private nameOf(id: string): string { return id ? this.options.user(id)?.name ?? '' : ''; }

  private async answer(round: Round, message: Message, from: PloegDetail, question: PloegQuestion): Promise<void> {
    if (question.waitingForPerson) {
      const to = message.to ? round.tasks.get(message.to) : undefined;
      const person = ['coordinator', 'agent'].includes(message.answeredBy) ? '' : (this.nameOf(message.answeredBy) || 'a person');
      const text = message.answeredBy === 'agent' ? replied(to ? colleague(to) : { id: message.to, title: message.toTitle, doing: '' }, message.answer) : settledAnswer(message.answer, message.quotes, person);
      try { await this.options.ploeg.answerQuestion(round.user, message.from, message.questionId, { commandId: `unfold-coordinate-${message.id}`, answer: text }); }
      catch (error) {
        if (passing(error)) throw error;
        return this.forAPerson(message, this.clean(error));
      }
    }
    const now = await this.options.ploeg.detail(round.user, message.from, true);
    if (now.item.state === 'needs_human' && now.resume?.ready) await this.options.ploeg.requeue(round.user, message.from, { commandId: `unfold-coordinate-on-${message.id}`, expectedState: 'needs_human', resume: true });
    round.tasks.set(from.item.id, now);
    this.finish(message, 'answered');
  }

  private async sources(round: Round, asking: PloegDetail): Promise<Source[]> {
    const { project, tasks } = round;
    const heard = (await this.sharedWith(round, asking)).filter(message => message.kind === 'said').toReversed();
    const settled = this.store.shared(project.id).filter(message => message.kind !== 'said').toReversed().map(message => ({ name: message.kind === 'delivered' ? `What #${message.from} ${message.fromTitle} delivered` : message.from ? `What a person decided for #${message.from} ${message.fromTitle}` : `What ${this.nameOf(message.person) || 'a person'} decided for the project`, text: message.text }));
    const own = [project.goal, project.brief].filter(Boolean).join('\n\n');
    const others = [...tasks.values()].filter(besides(asking.item.id, tasks));
    return [
      ...settled,
      ...(own ? [{ name: `The brief of ${project.name}`, text: own }] : []),
      ...this.options.approved(project),
      ...others.filter(detail => !merged(detail) && delivery(detail)).map(detail => ({ name: `What the agent of #${detail.item.id} ${detail.item.title} reports, not merged yet`, text: delivery(detail) })),
      ...heard.map(message => ({ name: `What the agent of #${message.from} ${message.fromTitle} said while it worked, not checked`, text: message.text })),
      ...others.filter(({ item }) => item.state !== 'withdrawn' && item.state !== 'proposed').map(({ item }) => ({ name: `The task of #${item.id} ${item.title}`, text: item.description })),
    ];
  }

  private async inform(round: Round, detail: PloegDetail): Promise<void> {
    const { item } = detail;
    if (!working.has(item.state) || item.waitingFor?.length) return;
    const seen = this.store.told(round.project.id, item.id);
    const all = this.store.shared(round.project.id, seen ?? 0);
    const fresh = await this.sharedWith(round, detail, seen ?? 0);
    const upto = all.at(-1)?.seq ?? seen ?? 0;
    const others = [...round.tasks.values()].filter(besides(item.id, round.tasks)).filter(other => !over.has(other.item.state) && other.item.state !== 'proposed').map(colleague);
    if (seen !== undefined && !fresh.length) return;
    if (seen === undefined && !others.length && !fresh.length) return;
    const said = fresh.map(message => this.sharedOf(message));
    const text = seen === undefined ? await this.introduce(round, detail, others, said) : news(said);
    if (await this.note(round, detail, `unfold-coordinate-${item.id}-${seen === undefined ? 'hello' : 'news'}-${upto}`, text)) this.store.tell(round.project.id, item.id, upto);
  }

  private async introduce({ user }: Round, { item, liveMessages = false }: PloegDetail, others: Colleague[], said: Shared[]): Promise<string> {
    const epic = await this.epicOf(user, item.id);
    const colleagues: Colleague[] = [];
    for (const other of others) colleagues.push({ ...other, near: epic !== null && (await this.epicOf(user, other.id))?.id === epic.id });
    return introduction(colleagues, said, { live: liveMessages, epic: epic?.title ?? '' });
  }

  private async note({ user }: Round, { item }: PloegDetail, commandId: string, text: string): Promise<boolean> {
    if (!working.has(item.state)) return false;
    try { await this.options.ploeg.note(user, item.id, { commandId, text }); return true; }
    catch (error) { if (passing(error)) throw error; this.log('coordination.not_delivered', item.id, error); return false; }
  }

  private forAPerson(message: Message, reason: string): void { this.finish(message, 'person', { reason, answer: '', quotes: [], answeredBy: '' }); }
  private finish(message: Message, state: Message['state'], change: Parameters<CoordinationStore['change']>[1] = {}): void { this.store.change(message.id, { ...change, state, settledAt: this.at() }); }
  private now(): Date { return this.options.now?.() ?? new Date(); }
  private at(): string { return this.now().toISOString(); }
  private clean(error: unknown): string { return cleanText(String((error as Error)?.message ?? error), 300, this.options.secrets ?? []); }
  private log(event: string, about: string, error: unknown, step?: string): void { (this.options.log ?? (line => console.error(line)))(JSON.stringify({ level: 'warn', event, about, ...(step ? { step } : {}), message: this.clean(error) })); }
}
