import { cleanText } from '../ask/service.ts';
import type { ClientProject } from '../integration-store.ts';
import { PloegError, taskOf, type PloegClient, type PloegDetail, type PloegQuestion } from '../ploeg.ts';
import type { User } from '../types.ts';
import type { Answerer, Source } from './answerer.ts';
import type { Coordination, CoordinationStore, Message } from './store.ts';
import { addressed, asked, fromCoordinator, introduction, news, replied, settledAnswer, told, type Colleague, type Shared } from './words.ts';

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
  /** What people approved for the project before work started. */
  approved: (project: ClientProject) => Source[];
  answerer?: Pick<Answerer, 'find'>;
  secrets?: readonly string[];
  now?: () => Date;
  log?: (line: string) => void;
};

/** How often projects are looked at, how much of one is read, and when the coordinator leaves it to a person. */
export const coordinatorLimits = Object.freeze({ intervalMs: 20_000, tasks: 40, answersPerTask: 2, messagesPerTask: 6, tries: 3 });

const working: ReadonlySet<string> = new Set(['ingested', 'queued', 'leased', 'active']);
const over: ReadonlySet<string> = new Set(['done', 'withdrawn']);
const doing: Record<string, string> = { ingested: 'has not started', queued: 'has not started', leased: 'is being worked on', needs_human: 'waits for a person', awaiting_review: 'is ready and waits for review', stale: 'has stopped', done: 'is done' };
const byPeople: ReadonlySet<string> = new Set(['person', 'tracker']);
const passing = (error: unknown) => !(error instanceof PloegError) || error.status >= 500 || error.status === 429;

type Round = { project: ClientProject; coordination: Coordination; user: User; tasks: Map<string, PloegDetail> };

/** Whether a Work Item is about another task. The versions of one task never hear of each other, so that each stays its own agent's work. */
const besides = (id: string, tasks: Round['tasks']) => { const task = taskOf(tasks.get(id)?.item ?? { id }); return ({ item }: PloegDetail) => taskOf(item) !== task; };
const merged = (detail: PloegDetail) => detail.item.state === 'done' && Boolean(detail.item.pullRequest);
const delivery = (detail: PloegDetail) => detail.runs.filter(run => run.writes && run.state === 'finished' && run.solution.trim()).sort((one, other) => (one.finishedAt ?? '').localeCompare(other.finishedAt ?? '')).at(-1)?.solution.trim() ?? '';
const colleague = ({ item }: PloegDetail): Colleague => ({ id: item.id, title: item.title, doing: doing[item.state] ?? item.state });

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
    for (const detail of round.tasks.values()) this.observe(round, detail);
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
    if (await this.note(round, to, `unfold-coordinate-${message.id}`, told(from ? colleague(from) : { id: message.from, title: message.fromTitle, doing: '' }, message.text))) this.finish(message, 'sent');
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
    const found = await this.options.answerer?.find(round.user, message.from, message.text, this.sources(round, message.from)) ?? { kind: 'none' as const };
    if (found.kind === 'answer') return this.store.change(message.id, { state: round.coordination.mode === 'answer' ? 'answering' : 'proposed', answer: found.answer, quotes: found.quotes, answeredBy: 'coordinator' });
    if (found.kind === 'failed' && message.tries + 1 < coordinatorLimits.tries) return this.store.change(message.id, { tries: message.tries + 1 });
    if (busy) return this.ask(round, message, from, to);
    this.forAPerson(message, found.kind === 'failed' ? found.reason : 'Nothing that is settled answers this.');
  }

  private async ask(round: Round, message: Message, from: PloegDetail, to: PloegDetail): Promise<void> {
    const reached = await this.note(round, to, `unfold-coordinate-${message.id}`, asked(colleague(from), message.text));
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

  private sources({ project, tasks }: Round, asking: string): Source[] {
    const settled = this.store.shared(project.id).toReversed().map(message => ({ name: message.kind === 'delivered' ? `What #${message.from} ${message.fromTitle} delivered` : message.from ? `What a person decided for #${message.from} ${message.fromTitle}` : `What ${this.nameOf(message.person) || 'a person'} decided for the project`, text: message.text }));
    const own = [project.goal, project.brief].filter(Boolean).join('\n\n');
    const others = [...tasks.values()].filter(besides(asking, tasks));
    return [
      ...settled,
      ...(own ? [{ name: `The brief of ${project.name}`, text: own }] : []),
      ...this.options.approved(project),
      ...others.filter(detail => !merged(detail) && delivery(detail)).map(detail => ({ name: `What the agent of #${detail.item.id} ${detail.item.title} reports, not merged yet`, text: delivery(detail) })),
      ...others.filter(({ item }) => item.state !== 'withdrawn' && item.state !== 'proposed').map(({ item }) => ({ name: `The task of #${item.id} ${item.title}`, text: item.description })),
    ];
  }

  private async inform(round: Round, detail: PloegDetail): Promise<void> {
    const { item } = detail;
    if (!working.has(item.state) || item.waitingFor?.length) return;
    const seen = this.store.told(round.project.id, item.id);
    const all = this.store.shared(round.project.id, seen ?? 0);
    const fresh = all.filter(message => message.from !== item.id);
    const upto = all.at(-1)?.seq ?? seen ?? 0;
    const others = [...round.tasks.values()].filter(besides(item.id, round.tasks)).filter(other => !over.has(other.item.state) && other.item.state !== 'proposed').map(colleague);
    if (seen !== undefined && !fresh.length) return;
    if (seen === undefined && !others.length && !fresh.length) return;
    const settled = fresh.map(message => this.sharedOf(message));
    const text = seen === undefined ? introduction(others, settled) : news(settled);
    if (await this.note(round, detail, `unfold-coordinate-${item.id}-${seen === undefined ? 'hello' : 'news'}-${upto}`, text)) this.store.tell(round.project.id, item.id, upto);
  }

  private async note({ user }: Round, { item }: PloegDetail, commandId: string, text: string): Promise<boolean> {
    if (!working.has(item.state)) return false;
    try { await this.options.ploeg.note(user, item.id, { commandId, text }); return true; }
    catch (error) { if (passing(error)) throw error; this.log('coordination.not_delivered', item.id, error); return false; }
  }

  private forAPerson(message: Message, reason: string): void { this.finish(message, 'person', { reason, answer: '', quotes: [], answeredBy: '' }); }
  private finish(message: Message, state: Message['state'], change: Parameters<CoordinationStore['change']>[1] = {}): void { this.store.change(message.id, { ...change, state, settledAt: this.at() }); }
  private at(): string { return (this.options.now?.() ?? new Date()).toISOString(); }
  private clean(error: unknown): string { return cleanText(String((error as Error)?.message ?? error), 300, this.options.secrets ?? []); }
  private log(event: string, about: string, error: unknown, step?: string): void { (this.options.log ?? (line => console.error(line)))(JSON.stringify({ level: 'warn', event, about, ...(step ? { step } : {}), message: this.clean(error) })); }
}
