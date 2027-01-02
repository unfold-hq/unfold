import { randomUUID } from 'node:crypto';
import { destination, scoped, scopedAnswer, scopedBoard, scopedProject, spaceKey } from './spaces.ts';
import { hostname } from 'node:os';
import { setTimeout as pause } from 'node:timers/promises';
import { confirmationFor, UnfoldError, type Unfold } from '../shared/extensions/acp-agent/lib/unfold.mjs';
import { boardOf, itemOn, itemsOf, newlyWaiting, problemsOf, projectsOf, statusOf, waitingKey, type Read } from './board.ts';
import { Changes } from './changes.ts';
import { Computer, type Docker, type News } from './computer.ts';
import { Gateway } from './gateway.ts';
import { Connection, credentialFile, serverAddress, serverOfClaudeCode, vaultOf, type Vault } from './connection.ts';
import type { ActionKind, Asked, Board, Change, PanelState, Preview, ProjectHere, ProjectView, Requests, StartInput, TakenTicket, TicketRef, Tone } from './contract.ts';
import { fitted, longest, type OrcaHost } from './host.ts';
import { Looks, sayToAgents, tellProject } from './look.ts';
import { machineName, Openings } from './openings.ts';
import { ownWorkIn, plannedOwnWork } from './own-work.ts';
import { decideIn, readProject, sayIn, stopIn } from './projects.ts';
import { plannedStart, startForm } from './start.ts';
import { Steps } from './steps.ts';
import { addToTicket, bringBack, giveTicket, makeTicket, messageOf as firstMessageOf, readTeams, readTicket, readTickets, takeTicket } from './tickets.ts';
import type { WorkPlan } from '../shared/src/work-plans.ts';
import { confirms, planned, workView, type Planned } from './work.ts';
import { runProgram, workItemOf, Workspaces, type Opened, type Run } from './workspaces.ts';

type Json = Record<string, any>;
type Handler<K extends keyof Requests> = (input: Requests[K] extends { input: infer I } ? I : undefined) => Promise<Requests[K]['output']> | Requests[K]['output'];
type Pending = { plan: Planned; expires: number; commandId: string; confirmation: string; done?: Promise<{ said: string; id: string }> };
/** What a test replaces: the network, the programs, the place of the credential and the time between looks. */
export type PluginOptions = { fetch?: typeof fetch; run?: Run; docker?: Docker; vault?: Vault; wait?(ms: number): Promise<void>; lookEveryMs?: number; answerEveryMs?: number; stepsEveryMs?: number; claudeCodeServer?(): Promise<string> };

const agreedForMs = 10 * 60_000;
const noticesAtOnce = 3;
const slowestLookMs = 5 * 60_000;
const answerLookMs = 1500;
const stepsLookMs = 4000;
const watchedMs = 90_000;
const knownKey = 'known-waiting';
const tooOldToOpen = 'This Unfold is too old to say which branch to open. Ask whoever runs it for version 0.4.0-rc.392 or newer.';
const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);

/** The plugin's worker: it keeps the sign-in, follows what waits for the person and makes the changes they agree to. */
export class UnfoldPlugin {
  /** Resolves once the kept sign-in was picked up. */
  readonly ready: Promise<void>;
  #spaces = new Map<string, UnfoldPlugin>();
  #handlers = new Map<string, (input: any) => unknown>();
  #optionsForSpace: PluginOptions;
  #parent?: UnfoldPlugin;
  #address = '';
  #changing = false;
  #orca: OrcaHost;
  #run: Run;
  #workspaces: Workspaces;
  #computer: Computer;
  #steps = new Steps();
  #looks = new Looks();
  #changes: Changes;
  #connection!: Connection;
  #gateway: Gateway;
  #openings: Openings;
  #lookEveryMs: number;
  #answerEveryMs: number;
  #stepsEveryMs: number;
  #watched: { id: string; until: number } = { id: '', until: 0 };
  #watching = false;
  #read: Read | null = null;
  #answering = new Set<string>();
  #viewer: { id: string; role: string } | null = null;
  #problem = '';
  #suggested = '';
  #asked: Asked | null = null;
  #focus: { workspaceId: string; branch: string } = { workspaceId: '', branch: '' };
  #plans = new Map<string, Pending>();
  #opened = new Map<string, string>();
  #timer: NodeJS.Timeout | undefined;
  #looking: Promise<void> | null = null;
  #failures = 0;
  #stopped = false;

  constructor(orca: OrcaHost, options: PluginOptions = {}, space?: { parent: UnfoldPlugin; address: string }) {
    this.#optionsForSpace = options;
    if (space) {
      this.#parent = space.parent;
      this.#address = space.address;
      const prefix = spaceKey(space.address);
      const storage = orca.storage;
      orca = { ...orca, storage: { get: key => storage.get(prefix + '.' + key), set: (key, value) => storage.set(prefix + '.' + key, value) } };
    }
    this.#orca = orca;
    this.#gateway = new Gateway(orca);
    this.#run = options.run ?? runProgram;
    this.#workspaces = new Workspaces(orca, this.#run);
    this.#changes = new Changes(this.#workspaces, this.#looks, message => orca.log(message));
    this.#computer = new Computer({ orca, changed: () => this.#publish(), tell: news => this.#tell(news), ...(options.docker ? { docker: options.docker } : {}) });
    this.#lookEveryMs = options.lookEveryMs ?? 30_000;
    this.#answerEveryMs = options.answerEveryMs ?? answerLookMs;
    this.#stepsEveryMs = options.stepsEveryMs ?? stepsLookMs;
    this.#openings = new Openings({ machine: machineName(hostname()), unfold: () => this.#connection.unfold, open: change => this.#openFromUnfold(change), log: message => orca.log(message), ...(options.wait ? { wait: options.wait } : {}) });
    if (!space) this.#registerCommands();
    this.#registerPanel();
    if (!space) orca.events.on('workspace.changed', ({ context }) => this.#focused(context));
    if (!space) orca.hooks.on('agent.launch.before', (event, next) => this.#nameWorkItem(event, next));
    this.ready = this.#begin(options);
  }

  /** Stops following Unfold. */
  stop(): void {
    for (const child of this.#spaces.values()) child.stop();
    this.#stopped = true;
    this.#openings.stop();
    clearTimeout(this.#timer);
  }

  async #begin({ vault, claudeCodeServer = serverOfClaudeCode, fetch, wait }: PluginOptions): Promise<void> {
    this.#connection = new Connection({ vault: vault ?? await vaultOf(this.#orca), changed: () => this.#connectionChanged(), ...(fetch ? { fetch } : {}), ...(wait ? { wait } : {}) }, this.#gateway);
    const chosen = String(await this.#orca.settings.get('server') ?? '');
    this.#suggested = this.#address || chosen || await claudeCodeServer();
    this.#focused(await this.#orca.host.call('workspace.readContext').catch(() => null));
    await this.#computer.begin();
    await this.#connection.restore(this.#suggested);
    if (!this.#parent) {
      const servers = await this.#orca.storage.get('spaces') ?? [];
      for (const server of servers) {
        try {
          const address = serverAddress(server);
          if (address !== this.#connection.view.server && !this.#spaces.has(spaceKey(address))) await this.#addSpace(address);
        } catch { this.#orca.log('An additional Unfold connection could not be restored.'); }
      }
      if (this.#spaces.size) this.#publish();
    }
  }

  async #addSpace(address: string): Promise<UnfoldPlugin> {
    const key = spaceKey(address);
    const vault = await vaultOf(this.#orca, credentialFile() + '.' + key, 'credential.' + key);
    const child = new UnfoldPlugin(this.#orca, { ...this.#optionsForSpace, vault }, { parent: this, address });
    await child.ready;
    if (this.#stopped) { child.stop(); throw new Error('Unfold stopped.'); }
    this.#spaces.set(key, child);
    return child;
  }

  async #manage(action: string, input: { server: string; name?: string; password?: string }): Promise<PanelState> {
    if (this.#changing) throw new Error('Another connection is changing.');
    this.#changing = true;
    try {
      const server = serverAddress(input.server), key = spaceKey(server);
      if (server === this.#connection.view.server) throw new Error('This is the original server.');
      let child = this.#spaces.get(key);
      if (!child && action === 'connect') {
        child = await this.#addSpace(server);
        await this.#saveSpaces();
      }
      if (!child) throw new Error('This Unfold server is disconnected.');
      if (action === 'remove') {
        await child.#connection.signOut();
        await child.#gateway.forget(server);
        child.stop();
        this.#spaces.delete(key);
        await this.#saveSpaces();
      } else {
        if (child.#connection.view.phase === 'ready') throw new Error('Already connected.');
        if (action === 'password') await child.#connection.signInWithPassword(input.name ?? '', input.password ?? '');
        else await child.#connection.connect(server);
        await child.#looking;
      }
      this.#publish();
      return this.#state();
    } finally { this.#changing = false; }
  }

  async #saveSpaces(): Promise<void> {
    await this.#orca.storage.set('spaces', [...this.#spaces.values()].map(child => child.#address));
  }

  async #hereAcrossSpaces(input: Requests['project-here']['input']): Promise<ProjectHere> {
    const { key, local } = destination('project-here', input);
    const active: [string, UnfoldPlugin][] = [['', this], ...this.#spaces.entries()];
    const choices = active.flatMap(([prefix, child]) => child.#state().projects.map(row => ({
      id: scoped(prefix, row.id), name: row.name, server: child.#connection.view.server
    })));
    if (!input.chosen) return { id: '', repository: '', choices };
    const child = key ? this.#spaces.get(key) : this;
    if (!child || child.#connection.view.phase !== 'ready') return { id: '', repository: '', choices };
    const answer = await child.#projectHere({ ...input, chosen: local.chosen! });
    return { ...answer, choices, id: answer.id === local.chosen ? input.chosen : '' };
  }

  #registerCommands(): void {
    this.#orca.commands.register('open', () => this.#ask('board'));
    this.#orca.commands.register('start', () => this.#ask('start'));
    this.#orca.commands.register('refresh', async () => { await this.ready; await this.#lookAgain(); return this.#status().tooltip; });
  }

  #registerPanel(): void {
    const handle = <K extends keyof Requests>(name: K, handler: Handler<K>) => {
      this.#handlers.set(name, handler);
      if (!this.#parent) this.#orca.panels.handle(name, async input => {
        await this.ready;
        if (name.startsWith('space-') || ['connect', 'password', 'sign-out', 'cancel-sign-in', 'start-form', 'start-preview'].includes(name)) return handler(input);
        if (name === 'refresh') await Promise.all([...this.#spaces.values()].map(child => child.#lookAgain()));
        if (name === 'project-here' && (this.#spaces.size || input.chosen?.startsWith('@'))) return this.#hereAcrossSpaces(input);
        const { key, local } = destination(name, input);
        if (!key) return handler(input);
        const child = this.#spaces.get(key);
        if (!child || child.#connection.view.phase !== 'ready') throw new Error('This Unfold server is disconnected.');
        if (name === 'show') return handler(input);
        return scopedAnswer(key, name, await child.#handlers.get(name)!(local));
      });
    };
    handle('space-gateway', async input => {
      const server = serverAddress(input.server);
      const target = server === this.#connection.view.server ? this : this.#spaces.get(spaceKey(server));
      if (!target || this.#changing) throw new Error('Connect to this server first.');
      this.#changing = true;
      try { return await target.#gateway.change(server, input); }
      finally { this.#changing = false; }
    });
    handle('space-connect', input => this.#manage('connect', input));
    handle('space-password', input => this.#manage('password', input));
    handle('space-remove', input => this.#manage('remove', input));
    handle('state', () => this.#state());
    handle('connect', async ({ server }) => {
      if (this.#spaces.has(spaceKey(serverAddress(server)))) throw new Error('This server is already listed.');
      if (this.#spaces.size && this.#suggested && serverAddress(server) !== serverAddress(this.#suggested)) throw new Error('Reconnect the original server or add another connection.');
      await this.#connection.connect(server);
      if (this.#connection.view.phase !== 'signed-out') {
        this.#suggested = this.#connection.view.server;
        await this.#orca.settings.set('server', this.#suggested);
      }
      return this.#settledState();
    });
    handle('password', async ({ name, password }) => { await this.#connection.signInWithPassword(name, password); return this.#settledState(); });
    handle('cancel-sign-in', () => { this.#connection.cancel(); return this.#state(); });
    handle('sign-out', async () => { await this.#connection.signOut(); return this.#state(); });
    handle('refresh', async () => { await this.#lookAgain(); return this.#state(); });
    handle('work', ({ id }) => this.#work(id));
    handle('preview', async ({ id, kind, text, questionId }) => this.#propose(await this.#plan(id, kind, text, questionId), kind === 'stop' || kind === 'reject' ? 'danger' : 'neutral'));
    handle('confirm', ({ token }) => this.#confirm(token));
    handle('start-form', async () => startForm(await this.#options(), this.#focus.workspaceId ? await this.#workspaces.repositoriesOf(this.#focus.workspaceId) : [], await this.#ownWorkOptions()));
    handle('start-preview', async input => this.#propose(input.mine ? this.#openingAfter(plannedOwnWork(await this.#ownWorkOptions(), input), true) : await this.#startPlan(input), 'neutral'));
    handle('open-workspace', async ({ id }) => ({ said: (await this.#openWork(id)).said }));
    handle('agent-preview', async ({ id }) => this.#propose(await this.#agentPlan(id), 'neutral'));
    handle('project', ({ id }) => this.#project(id));
    handle('show', ({ id }) => { this.#asked = { view: id ? 'work' : 'board', id, started: false, at: Date.now() }; this.#publish(); return this.#state(); });
    handle('desktop-chats', async input => {
      if (input.version !== 1 || !input.id) throw new Error('Unsupported Desktop chat version.');
      const unfold = this.#unfold;
      const login = this.#connection.view;
      const page = unfold.base + '/#settings/agent-sessions';
      const { server, ...body } = input;
      if ((input.op !== 'status' || server !== undefined) && server !== page) throw new Error('Check the linked Unfold server.');
      const answer = await unfold.post('/api/desktop-chats', body);
      if (this.#connection.view !== login) throw new Error('The Unfold connection changed.');
      return { ...answer, page };
    });
    handle('project-here', asked => this.#projectHere(asked));
    handle('project-tickets', async ({ id }) => ({ lists: await readTickets(this.#unfold, id, this.#standing) }));
    handle('ticket', ref => readTicket(this.#unfold, ref, this.#standing));
    handle('ticket-teams', ({ project, ...ref }) => readTeams(this.#unfold, ref, project));
    handle('ticket-make', ticket => makeTicket(this.#unfold, ticket));
    handle('ticket-add', words => addToTicket(this.#unfold, words));
    const measurements = (server: string, user: string) => {
      const target = server === this.#connection.view.server ? this : this.#spaces.get(spaceKey(server));
      if (!target || this.#changing) throw new Error('This Unfold server is disconnected.');
      const login = target.#connection.view;
      if (login.phase !== 'ready' || login.demo || login.server !== server || login.user !== user) throw new Error('The Unfold connection changed.');
      return target.#unfold;
    };
    handle('space-desktop-choice', ({ server, user, change }) => {
      const unfold = measurements(server, user);
      return choiceFor(unfold, change);
    });
    handle('space-desktop-samples', ({ server, user, revision, samples }) => submitTo(measurements(server, user), { revision, samples }));
    const choiceFor = async (unfold: Unfold, input: Requests['desktop-choice']['input']) => {
      const result = input ? await unfold.post('/api/insight/desktop', { revision: input.revision, enabled: input.enabled }) : await unfold.get('/api/insight/desktop');
      if (!result || typeof result.revision !== 'string' || typeof result.enabled !== 'boolean') throw new Error('Desktop measurements are unavailable.');
      return { revision: result.revision, enabled: result.enabled };
    };
    const submitTo = async (unfold: Unfold, { revision, samples }: Requests['desktop-samples']['input']) => {
      const result = await unfold.post('/api/insight/desktop', { revision, samples: samples.map(({ action, outcome, ms }) => ({ action, outcome, ms })) });
      return { accepted: Number(result?.accepted ?? 0) };
    };
    handle('desktop-choice', input => choiceFor(this.#unfold, input));
    handle('desktop-samples', input => submitTo(this.#unfold, input));
    handle('ticket-take', ({ project, ...ref }) => this.#take(ref, project));
    handle('ticket-give', ({ project, team, revision, doneWhen, note, work, picture, ...ref }) => this.#give({ ref, project, team, revision, doneWhen: doneWhen.trim(), ...(note?.trim() ? { note: note.trim() } : {}), ...(work ? { work } : {}), ...(picture ? { picture } : {}) }));
    handle('work-bring-back', ({ id }) => this.#andLook(bringBack(this.#unfold, id)));
    handle('work-look', async ({ id }) => this.#looks.read(this.#unfold, await this.#detail(id), this.#listed(id), this.#viewer));
    handle('work-say', ({ id, text, questionId }) => this.#andLook(sayToAgents(this.#unfold, id, text, questionId, this.#viewer)));
    handle('work-change', async ({ id }) => { const [detail, change] = await Promise.all([this.#detail(id), this.#changeOf(id)]); return this.#changes.read(this.#unfold, detail, this.#listed(id), this.#viewer, change); });
    handle('work-picture', asked => this.#changes.picture(this.#unfold, asked));
    handle('project-tell', ({ id, text }) => tellProject(this.#unfold, id, text));
    handle('project-say', async ({ id, text }) => { await sayIn(this.#unfold, id, text); return this.#project(id); });
    handle('project-stop', async ({ id }) => { await stopIn(this.#unfold, id); return this.#project(id); });
    handle('project-decide', async ({ id, offer, yes, agreed }) => { await decideIn(this.#unfold, id, offer, yes, agreed); void this.#lookAgain(); return this.#project(id); });
  }

  get #unfold(): Unfold {
    const unfold = this.#connection.unfold;
    if (!unfold) throw new Error('Sign in to Unfold first.');
    return unfold;
  }

  get #board(): Board | null { return this.#read && boardOf(this.#read, this.#focus.branch); }

  #state(): PanelState {
    const spaces = [...this.#spaces].map(([key, child]) => {
      const { connection, projects, board, problem } = child.#state();
      return { connection, problem, projects: projects.map(row => ({ ...row, id: scoped(key, row.id) })), board: scopedBoard(key, board) };
    });
    return { ...(spaces.length ? { spaces } : {}), connection: this.#connection.view, suggestedServer: this.#suggested, board: this.#board, projects: this.#read ? projectsOf(this.#read) : [], problem: this.#problem, asked: this.#asked };
  }

  async #settledState(): Promise<PanelState> {
    await this.#looking;
    return this.#state();
  }

  #status(): { text: string; tooltip: string; tone: Tone } {
    const board = this.#board;
    if (this.#spaces.size) {
      const connected = [this, ...this.#spaces.values()].filter(child => child.#connection.view.phase === 'ready');
      const count = connected.reduce((total, child) => total + (child.#board?.needs ?? 0), 0);
      if (connected.length) return { text: count ? `${count} waiting` : 'Unfold', tooltip: `${count} waiting across ${connected.length} connected servers`, tone: count ? 'warning' : 'neutral' };
    }
    if (this.#connection.view.phase !== 'ready') return { text: 'Unfold', tooltip: 'Sign in to Unfold', tone: 'neutral' };
    return board ? statusOf(board) : { text: 'Unfold', tooltip: this.#problem || 'Reading Unfold', tone: 'neutral' };
  }

  #publish(): void {
    if (this.#stopped) return;
    if (this.#parent) { this.#parent.#publish(); return; }
    const status = this.#status();
    void this.#orca.host.call('statusBar.update', { id: 'waiting', ...status, tooltip: fitted(status.tooltip, longest.tooltip) }).catch(error => this.#orca.log(`The status bar was not updated: ${messageOf(error)}`));
    this.#orca.panels.post('state', this.#state());
  }

  #connectionChanged(): void {
    if (this.#stopped) return;
    if (this.#connection.view.phase === 'ready') { this.#openings.listen(); void this.#look(); return; }
    this.#openings.stop();
    this.#read = null;
    this.#viewer = null;
    this.#problem = '';
    this.#plans.clear();
    clearTimeout(this.#timer);
    this.#publish();
  }

  #look(): Promise<void> {
    this.#looking ??= this.#lookOnce().finally(() => { this.#looking = null; });
    return this.#looking;
  }

  /** Reads Unfold from now. A read that still runs may be from before what the person just did. */
  async #lookAgain(): Promise<void> {
    await this.#looking;
    await this.#look();
  }

  async #lookOnce(): Promise<void> {
    const unfold = this.#connection.unfold;
    if (!unfold || this.#stopped) return;
    clearTimeout(this.#timer);
    try {
      await this.#connection.renew().catch(error => { if (error instanceof UnfoldError && error.status === 401) throw error; });
      this.#viewer ??= (await unfold.get('/api/bootstrap')).user;
      const [now, handoffs] = await Promise.all([unfold.get('/api/ploeg/now'), unfold.get('/api/handoffs').then((answer: Json) => answer.handoffs as Json[], () => this.#read?.handoffs ?? [])]);
      this.#read = { now, handoffs, viewer: this.#actingAs };
      this.#problem = problemsOf(this.#read);
      this.#failures = 0;
      await this.#notify(boardOf(this.#read));
      await this.#computer.follow(unfold, itemsOf(this.#read), this.#actingAs);
    } catch (error) {
      if (error instanceof UnfoldError && error.status === 401) return this.#connection.signOut(messageOf(error));
      this.#failures += 1;
      this.#problem = messageOf(error);
    }
    this.#publish();
    if (!this.#stopped) this.#timer = setTimeout(() => void this.#look(), Math.min(this.#lookEveryMs * 2 ** this.#failures, slowestLookMs)).unref();
  }

  async #notify(board: Board): Promise<void> {
    const waiting = board.groups.filter(group => group.key === 'needs' || group.key === 'review').flatMap(group => group.rows);
    const known = await this.#orca.storage.get(knownKey) as string[] | null;
    await this.#orca.storage.set(knownKey, waiting.map(waitingKey));
    if (!known || await this.#orca.settings.get('notify') === false) return;
    for (const news of newlyWaiting(board, new Set(known)).slice(0, noticesAtOnce)) await this.#tell(news);
  }

  async #tell(news: News): Promise<void> {
    await this.#orca.host.call('notifications.show', { title: fitted(news.title, longest.noticeTitle), body: fitted(news.body, longest.noticeBody) }).catch(error => this.#orca.log(`A notification was not shown: ${messageOf(error)}`));
  }

  #focused(context: { workspaceId?: string; branch?: string } | null): void {
    this.#focus = { workspaceId: context?.workspaceId ?? '', branch: context?.branch ?? '' };
    if (this.#read) this.#publish();
  }

  #listed(id: string): Json | undefined { return this.#read ? itemsOf(this.#read).find(item => String(item.id) === id) : undefined; }

  #detail(id: string): Promise<Json> {
    if (!/^[1-9][0-9]{0,19}$/.test(id)) throw new Error('A Work Item has a whole number, such as 42.');
    return this.#unfold.get(`/api/ploeg/work-items/${id}`);
  }

  #options(): Promise<Json> { return this.#unfold.get('/api/ploeg/start-options'); }

  /** Where the person can do work themselves, or null from an Unfold that cannot keep it. */
  #ownWorkOptions(): Promise<Json | null> {
    return this.#unfold.get('/api/ploeg/own-work/options').catch(error => { this.#orca.log(`Unfold did not say where you can do work yourself: ${messageOf(error)}`); return null; });
  }

  async #work(id: string): Promise<Requests['work']['output']> {
    const detail = await this.#detail(id), listed = this.#listed(id);
    const [ownStep, steps] = await Promise.all([this.#computer.view(this.#unfold, detail, this.#actingAs), this.#steps.read(this.#unfold, detail).catch(error => { this.#orca.log(`The agent's steps were not read: ${messageOf(error)}`); return []; })]);
    this.#watch(id, (detail.runs ?? []).some((run: Json) => run.state === 'running'));
    const workspace = await this.#changeOf(id).then(found => this.#workspaces.standing(found, ownWorkIn(detail.item)?.mine)).catch(error => ({ state: 'no-project' as const, note: `This work cannot open here now. ${messageOf(error)}` }));
    return workView(detail, listed, { viewer: this.#viewer, page: this.#unfold.workItemLink(id), workspace, ownStep, steps });
  }

  /** Keeps telling an open panel what the agent of this Work Item does. A panel that shows it asks again at every look, so one that is gone is told for a short while only. */
  #watch(id: string, works: boolean): void {
    this.#watched = works ? { id, until: Date.now() + watchedMs } : { id: '', until: 0 };
    if (works && !this.#watching) void this.#tellSteps();
  }

  async #tellSteps(): Promise<void> {
    this.#watching = true;
    try {
      for (;;) {
        await pause(this.#stepsEveryMs, undefined, { ref: false });
        const { id, until } = this.#watched, unfold = this.#connection.unfold;
        if (this.#stopped || !unfold || until < Date.now()) return;
        this.#orca.panels.post('steps', { id: this.#address ? scoped(spaceKey(this.#address), id) : id, steps: await this.#steps.read(unfold, await this.#detail(id)) });
      }
    } catch (error) { this.#orca.log(`The agent's steps were not followed: ${messageOf(error)}`); } finally { this.#watching = false; }
  }

  async #project(id: string): Promise<ProjectView> {
    const project = await readProject(this.#unfold, id, this.#standing);
    if (project.answering) void this.#followAnswer(id);
    return project;
  }

  /** The work the last look at Unfold knows, to say who has a ticket. */
  get #standing(): { items: Json[]; viewer: string } { return { items: this.#read ? itemsOf(this.#read) : [], viewer: this.#actingAs }; }

  /** The project of Unfold for a clone on this computer: the one the person chose, the only one of its repository, or the one with the same name. */
  async #projectHere({ path, name: here, chosen }: Requests['project-here']['input']): Promise<ProjectHere> {
    const [options, repositories] = await Promise.all([this.#options(), this.#workspaces.repositoriesAt(path)]);
    const projects = (options.projects as Json[]).map(({ id, name, targets }) => ({ id: String(id), name: String(name), targets: targets as string[] }));
    const target = (options.targets as Json[]).find(({ repository }) => repositories.some(open => open.toLowerCase() === String(repository).toLowerCase()));
    const holding = target ? projects.filter(({ targets }) => targets.includes(target.key)) : [], choices = holding.length ? holding : projects;
    const found = projects.find(({ id }) => id === chosen) ?? (holding.length === 1 ? holding[0] : choices.find(({ name }) => name.toLowerCase() === here.toLowerCase()));
    return { id: found?.id ?? '', choices: choices.map(({ id, name }) => ({ id, name })), repository: String(target?.repository ?? repositories[0] ?? '') };
  }

  /** Keeps a ticket as the person's own work and opens its branch here. The demo keeps nothing, so there it only reads the ticket. */
  async #take(ref: TicketRef, project: string): Promise<TakenTicket> {
    const message = firstMessageOf(await readTicket(this.#unfold, ref, this.#standing)), { view } = this.#connection;
    if (view.phase === 'ready' && view.demo) return { workItemId: '', path: '', said: 'This is the demo, so Unfold keeps nothing of it.', message };
    const workItemId = await takeTicket(this.#unfold, ref, project);
    const looked = this.#lookAgain();
    const change = await this.#changeOf(workItemId).catch(() => null);
    const said = await this.#open(change).then(opened => opened.said, error => `Its branch is not open here yet. ${messageOf(error)}`);
    const path = change ? (await this.#workspaces.list()).find(({ branch }) => branch === change.branch)?.path ?? '' : '';
    await looked;
    return { workItemId, path, said, message };
  }

  #give(asked: Parameters<typeof giveTicket>[1]): Promise<{ said: string; workItemId: string }> { return this.#andLook(giveTicket(this.#unfold, asked)); }

  /** Answers once the board shows what a person just did. */
  async #andLook<Done>(doing: Promise<Done>): Promise<Done> {
    const done = await doing;
    await this.#lookAgain();
    return done;
  }

  /** Shows an open panel how the answer in a project comes along, until it is there. */
  async #followAnswer(id: string): Promise<void> {
    if (this.#answering.has(id)) return;
    this.#answering.add(id);
    try {
      for (let answering = true; answering && !this.#stopped;) {
        await pause(this.#answerEveryMs, undefined, { ref: false });
        const project = await readProject(this.#unfold, id, this.#standing);
        this.#orca.panels.post('project', this.#address ? scopedProject(spaceKey(this.#address), project) : project);
        answering = project.answering;
      }
    } catch (error) { this.#orca.log(`The answer was not followed: ${messageOf(error)}`); } finally { this.#answering.delete(id); }
  }

  /** The person's id, or '' for somebody who may only look. */
  get #actingAs(): string { return this.#viewer && this.#viewer.role !== 'viewer' ? this.#viewer.id : ''; }

  async #plan(id: string, kind: ActionKind, text: string, questionId: string): Promise<Planned> {
    const detail = await this.#detail(id);
    if (kind === 'run-here') return { ...this.#computer.runPlan(this.#unfold, detail, this.#actingAs), confirm: confirms[kind] };
    if (kind === 'stop-here') return { ...this.#computer.stopPlan(this.#unfold, detail), confirm: confirms[kind] };
    if (kind === 'to-cluster') return { ...this.#computer.clusterPlan(this.#unfold, detail), confirm: confirms[kind] };
    const plan = planned(detail, kind, text, questionId);
    return kind === 'do-myself' ? this.#openingAfter(plan) : plan;
  }

  /** A start for agents. With \`here\` the building step starts on this computer as soon as Ploeg has it ready. */
  async #startPlan(input: StartInput): Promise<Planned> {
    const plan = plannedStart(await this.#options(), input);
    return !input.here ? plan : { ...plan, perform: async (...agreed) => {
      const done = await plan.perform(...agreed);
      await this.#computer.expect(this.#unfold, String(done.result.workItem.id), input.title.trim());
      return done;
    } };
  }

  /** Work the person takes on themselves, with its branch opened here right after. The work is theirs also when Orca cannot open it. Orca starts the panel again in a new workspace, so that hears here what to show. */
  #openingAfter({ message, perform }: WorkPlan, started = false): Planned {
    return { message: `${message} The branch opens here in a worktree of its own.`, confirm: confirms['do-myself'], perform: async (...agreed) => {
      const done = await perform(...agreed), id = String(done.result.workItem.id);
      const opened = await this.#changeOf(id).then(change => this.#open(change)).then(({ said }) => said, error => `It is not open here yet. ${messageOf(error)}`);
      const owner = this.#parent ?? this;
      owner.#asked = { view: 'work', id: this.#address ? scoped(spaceKey(this.#address), id) : id, started, at: Date.now() };
      return { ...done, said: `Work Item ${id} is yours. ${opened}` };
    } };
  }

  #propose(plan: Planned, tone: Tone): Preview {
    const at = Date.now();
    for (const [token, { expires }] of this.#plans) if (expires < at) this.#plans.delete(token);
    const token = randomUUID();
    this.#plans.set(token, { plan, expires: at + agreedForMs, commandId: randomUUID(), confirmation: confirmationFor([plan.message, plan.firstMessage].filter(Boolean).join('\n\n')) });
    return { token, message: plan.message, firstMessage: plan.firstMessage ?? '', confirm: plan.confirm, tone };
  }

  #confirm(token: string): Promise<{ said: string; id: string }> {
    const pending = this.#plans.get(token);
    if (!pending || pending.expires < Date.now()) throw new Error('This confirmation is too old. Look at the change again; nothing was sent.');
    return pending.done ??= this.#perform(pending).catch(error => { pending.done = undefined; throw error; });
  }

  async #perform({ plan, commandId, confirmation }: Pending): Promise<{ said: string; id: string }> {
    const unfold = this.#unfold;
    const { said, result } = await plan.perform((path, body, agreed) => unfold.post(path, body, agreed), confirmation, commandId);
    void this.#lookAgain();
    return { said, id: String(result.workItem?.id ?? '') };
  }

  /** What to open for a Work Item, as Unfold's own button opens it, or null while there is nothing to open. */
  async #changeOf(id: string): Promise<Change | null> {
    const { work } = await this.#unfold.get(`/api/cockpits/work-items/${id}`).catch(error => { throw error instanceof UnfoldError && error.code === 'not_found' ? new Error(tooOldToOpen) : error; });
    return work;
  }

  #open(change: Change | null, agent = ''): Promise<Opened> {
    if (change) this.#opened.set(change.branch, change.workItem.id);
    return this.#workspaces.open(change, agent);
  }

  async #openFromUnfold(change: Change): Promise<string> {
    const { workspace } = await this.#open(change);
    void this.#show('work', change.workItem.id).catch(error => this.#orca.log(`The panel did not open: ${messageOf(error)}`));
    return workspace;
  }

  async #openWork(id: string): Promise<Opened> { return this.#open(await this.#changeOf(id)); }

  async #agentPlan(id: string): Promise<Planned> {
    const change = await this.#changeOf(id);
    if (!change) throw new Error('No agent pushed a branch for this Work Item yet.');
    return this.#agentStart(change);
  }

  async #agentStart(change: Change): Promise<Planned> {
    const agent = String(await this.#orca.settings.get('agent') || 'claude');
    return { message: `Start ${agent} on ${change.branch}, on this computer and your own account, with the text below as its first message?`, firstMessage: change.prompt, confirm: `Start ${agent}`, perform: async () => ({ said: (await this.#open(change, agent)).said, result: {} }) };
  }

  async #nameWorkItem(event: Json, next: (event?: Json) => unknown): Promise<unknown> {
    if (!event.workspaceId || this.#spaces.size) return next(event);
    const workspace = (await this.#workspaces.list()).find(entry => [entry.id, entry.launchId].includes(event.workspaceId));
    const id = workspace && (this.#opened.get(workspace.branch) ?? (this.#read ? itemOn(this.#read, workspace.branch)?.id : undefined) ?? workItemOf(workspace.path));
    return next(id ? { ...event, env: { ...event.env, UNFOLD_WORK_ITEM: String(id) } } : event);
  }

  async #ask(view: 'board' | 'start'): Promise<string> {
    await this.ready;
    return this.#show(view);
  }

  async #show(view: Asked['view'], id = ''): Promise<string> {
    if (this.#parent) return this.#parent.#show(view, scoped(spaceKey(this.#address), id));
    this.#asked = { view, id, started: false, at: Date.now() };
    this.#publish();
    const command = process.env.ORCA_CLI_COMMAND || 'orca';
    const { result } = JSON.parse(await this.#run(command, ['plugin', 'list', '--json']));
    const own = (result.plugins as Json[]).find(plugin => /\.unfold$/.test(plugin.pluginKey) && plugin.status === 'running');
    if (own) await this.#run(command, ['plugin', 'open', own.pluginKey, '--panel', 'unfold']);
    return this.#status().tooltip;
  }
}

let running: UnfoldPlugin | undefined;

/** Orca calls this once when it starts the worker. */
export default function activate(orca: OrcaHost): void { running = new UnfoldPlugin(orca); }

/** Orca calls this before it stops the worker. */
export function deactivate(): void { running?.stop(); }
