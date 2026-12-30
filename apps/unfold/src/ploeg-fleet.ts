import type { AppConfig, User } from './types.ts';
import { PloegClient, PloegError, activeOrder, summaryTotals, unsettledTotals, waitingOrder, type PloegDetail, type PloegNow, type PloegNowItem, type PloegSummary, type PloegTeam } from './ploeg.ts';
import type { PloegLink } from './ploegs.ts';
import type { PloegSettings } from './ploeg-settings.ts';
import { joinAgents, type AgentsWork } from './agent-work.ts';
import { ticketStarts } from './ticket-starts.ts';
import { placeOf } from './ploeg-ids.ts';
import { joinPages, readPloegCursor, writePloegCursor, type PloegCursor } from './ploeg-cursor.ts';
import type { PersonProof } from './person-proof.ts';
import type { PloegAttribution } from './ploeg-attribution.ts';

/** One connected Ploeg, with the client this fleet asks it through. */
type PloegMember = { id: string; name: string; place: number; client: PloegClient; monitor: PloegLink['monitor'] };
/** The proof that a person asks, for one Ploeg, and what that Ploeg refused for want of it. */
export type PloegProof = { proof?: PersonProof; attribution?: PloegAttribution };

type Client = PloegClient;
type Method = { [Name in keyof Client]: Client[Name] extends (...args: any[]) => Promise<unknown> ? Name : never }[keyof Client];
type Answer<Name extends Method> = Awaited<ReturnType<Client[Name]>>;

/** What a person asks of one Work Item goes to the Ploeg that has it: the position of its id among the arguments. */
export const byWorkItem = {
  detail: 1, valueStream: 1, runLogs: 1, runTranscript: 1, runSteps: 1, card: 1, decide: 1, note: 1, answerQuestion: 1, requeue: 1, takeOver: 1, chooseVersion: 1, takeAnswer: 1,
  ownWorkCommand: 1, claimClientRun: 1, listContext: 1, addContext: 1, admitAsk: 1, finishAsk: 1, askSpend: 1,
  workItemFacts: 0, changeProofFile: 0, followTranscript: 0, followWorkItem: 0, followTask: 0,
} as const satisfies Partial<Record<Method, number>>;
/** What is asked with a Work Item in hand: how to find its id in the argument at that position. */
export const byRecord = {
  personNotes: { at: 0, id: (detail: Pick<PloegDetail, 'item'>) => detail.item.id },
  waitingBeside: { at: 1, id: (detail: Pick<PloegDetail, 'item'>) => detail.item.id },
  reviewFacts: { at: 0, id: (row: PloegNowItem) => row.id },
} as const satisfies Partial<Record<Method, { at: number; id: (value: any) => string }>>;
/** What concerns one Team goes to the Ploeg that has that Team: the position of its name. */
export const byTeam = { items: 1, lane: 1, askAllowance: 1, admitChat: 1, finishChat: 1, chatRecord: 1, chatAllowance: 1 } as const satisfies Partial<Record<Method, number>>;
/** What starts work names the Team in the argument at that position. */
export const byAdmission = { admitWorkItem: 1, admitPrepare: 1, startOwnWork: 1 } as const satisfies Partial<Record<Method, number>>;

const newest = (a: string, b: string): number => b.localeCompare(a);
const unavailable = (error: unknown): boolean => error instanceof PloegError && error.status >= 500 && error.code !== 'ploeg_feature_missing';
const notConnected = () => new PloegError(404, 'ploeg_not_found', 'This work is in a Ploeg that is no longer connected to Unfold.');
const badCursor = () => new PloegError(400, 'ploeg_filter', 'Choose a valid page cursor.');
/** Each repository once, with every Ploeg that has it. */
function oncePerKey<Entry extends { key: string; ploegs?: string[] }>(entries: Entry[]): Entry[] {
  const found = new Map<string, Entry>();
  for (const entry of entries) {
    const held = found.get(entry.key);
    found.set(entry.key, held ? { ...held, ploegs: [...held.ploegs ?? [], ...entry.ploegs ?? []] } : entry);
  }
  return [...found.values()];
}
const connecting = ['tracker-connections', 'forge-connections', 'connection-apps', 'tracker-bindings', 'targets'] as const;

/**
 * Every Ploeg Unfold is connected to, asked as if they were one (system ADR-0074). A request about a Work Item or a
 * Team goes to the Ploeg that has it, and a list that spans Teams joins what each Ploeg answers. A Ploeg that cannot
 * be reached or read leaves its part out of a list, and refuses only what is asked of it alone. With one Ploeg it
 * passes everything on, and with none it is the client without a connection, or the demo.
 */
export class PloegFleet extends PloegClient {
  private readonly links: () => readonly PloegLink[];
  private readonly configOf: (link: PloegLink) => AppConfig;
  private readonly built = new WeakMap<PloegLink, PloegMember>();
  private proofOf: ((link: PloegLink) => PloegProof) | undefined;
  private nameOfPerson: ((id: string) => string | undefined) | undefined;
  private readonly teamsHeld = new Map<string, readonly string[]>();
  private readonly owners = new Map<string, string>();
  constructor(config: AppConfig, links: () => readonly PloegLink[], adapt: (settings: PloegSettings) => PloegSettings = settings => settings) {
    super({ ...config, ploeg: config.ploeg?.demo ? config.ploeg : undefined });
    this.links = links; this.configOf = link => ({ ...config, ploeg: adapt(link.settings) });
  }
  private members(): PloegMember[] { return this.links().map(link => this.built.get(link) ?? this.build(link)); }
  private build(link: PloegLink): PloegMember {
    const { id, name, place, monitor, token } = link;
    const client = new PloegClient(this.configOf(link), monitor, { place, token, elsewhere: team => this.teamElsewhere(id, team) });
    if (this.proofOf) { const { proof, attribution } = this.proofOf(link); client.usePersonProof(proof, attribution); }
    if (this.nameOfPerson) client.usePeople(this.nameOfPerson);
    const member = { id, name, place, client, monitor };
    this.built.set(link, member);
    return member;
  }
  /** Whether a Ploeg answered when Unfold last looked, and Unfold can work with it. */
  private answers(member: PloegMember): boolean { return !member.monitor.silence && member.monitor.status.state !== 'incompatible'; }

  /** Whether a Team of this name belongs to another Ploeg than `id`: the first one connected that has it keeps it. */
  private teamElsewhere(id: string, team: string): boolean {
    const home = this.homeOf(team);
    return home !== undefined && home.id !== id;
  }
  private homeOf(team: string): PloegMember | undefined { return this.members().find(member => this.teamsHeld.get(member.id)?.includes(team)); }
  /** The Teams of this Ploeg that are left out because an earlier one has a Team of the same name. */
  hiddenTeams(id: string): string[] { return (this.teamsHeld.get(id) ?? []).filter(team => this.teamElsewhere(id, team)); }

  private get several(): boolean { return this.members().length > 1; }
  override get isConnected(): boolean { return this.members().length > 0; }
  /** Whether nothing is connected and this is no demo either: whoever follows work then finds none, and hears of it once a Ploeg joins. */
  private get idle(): boolean { return !this.isConnected && !this.isDemo; }
  override follows(workItemId: string): boolean {
    const holder = this.members().find(member => member.place === placeOf(workItemId));
    return !holder || this.answers(holder);
  }
  /** The only Ploeg, asked as it is, when `cursor` is one it gave itself; a cursor from when there were several is taken apart first. */
  private alone(cursor?: string): PloegClient | undefined {
    const [only, ...others] = this.members();
    return only && !others.length && only.place === 0 && !cursor?.includes(':') ? only.client : undefined;
  }
  private async learnTeams(): Promise<void> {
    if (!this.several) return;
    await Promise.all(this.members().filter(member => this.answers(member)).map(async member => {
      try { this.teamsHeld.set(member.id, await member.client.teamNames()); }
      catch (error) { if (!(error instanceof PloegError)) throw error; }
    }));
  }
  private named(member: PloegMember, error: unknown): unknown {
    return this.several && unavailable(error) && error instanceof PloegError ? Object.assign(error, { message: `${member.name}: ${error.message}` }) : error;
  }
  /** Says which Ploeg does not know a repository, because the Team decides which one is asked. */
  private outside(member: PloegMember, team: string, error: unknown): unknown {
    return this.several && error instanceof PloegError && error.code === 'unknown_target' ? new PloegError(error.status, error.code, `Team ${team} is in ${member.name}, which does not have this repository. Choose another Team or another repository.`) : error;
  }
  private async of<T>(member: PloegMember, ask: (client: Client) => Promise<T>): Promise<T> {
    try { return await ask(member.client); } catch (error) { throw this.named(member, error); }
  }
  private holderOfWork(id: string): PloegMember {
    const members = this.members();
    const place = placeOf(String(id));
    const holder = place === undefined ? members[0] : members.find(member => member.place === place);
    if (!holder) throw notConnected();
    return holder;
  }
  private async holderOfTeam(team: string): Promise<PloegMember> {
    const members = this.members();
    if (members.length === 1) return members[0]!;
    if (!this.homeOf(team)) await this.learnTeams();
    const home = this.homeOf(team);
    if (home) return home;
    const away = members.filter(member => !this.answers(member));
    if (away.length) throw new PloegError(503, 'ploeg_unavailable', `No Ploeg that answers has the Team ${team}. ${away.map(member => member.name).join(' and ')} ${away.length > 1 ? 'do' : 'does'} not answer.`);
    return members[0]!;
  }
  /** Asks every Ploeg that answers. It fails only when none did. */
  private async everywhere<T>(ask: (client: Client, member: PloegMember) => Promise<T>, asked: readonly PloegMember[] = this.members()): Promise<{ member: PloegMember; value: T }[]> {
    await this.learnTeams();
    for (const member of asked) if (member.monitor.silence) member.monitor.lookAgain();
    const awake = asked.filter(member => this.answers(member));
    const answers = await Promise.allSettled((awake.length ? awake : asked).map(async member => {
      try { return { member, value: await ask(member.client, member) }; }
      catch (error) {
        if (unavailable(error)) member.monitor.lookAgain();
        throw this.named(member, error);
      }
    }));
    const read = answers.flatMap(answer => answer.status === 'fulfilled' ? [answer.value] : []);
    if (read.length) return read;
    const refused = answers.flatMap(answer => answer.status === 'rejected' ? [answer.reason] : []);
    throw refused.find(unavailable) ?? refused[0] ?? badCursor();
  }
  private async joined<T>(ask: (client: Client, member: PloegMember) => Promise<T>, join: (values: [T, ...T[]]) => T): Promise<T> {
    const [first, ...rest] = (await this.everywhere(ask)).map(entry => entry.value);
    return rest.length ? join([first!, ...rest]) : first!;
  }
  /** One page of a list that spans Ploegs, from the cursor the page before it gave. */
  private async page<T, Row extends { id: string }>(cursor: string | undefined, ask: (client: Client, cursor: string | undefined) => Promise<T>, read: (page: T) => { rows: Row[]; next: string | null }, at: (row: Row) => string | null): Promise<{ pages: T[]; rows: Row[]; next: string | null }> {
    const asked = this.cursor(cursor);
    const going = this.members().filter(member => asked.get(member.place) !== null);
    const found = await this.everywhere((client, member) => ask(client, asked.get(member.place) ?? undefined), going);
    return { pages: found.map(entry => entry.value), ...joinPages(found.map(({ member, value }) => ({ place: member.place, ...read(value) })), asked, at) };
  }
  private cursor(cursor: string | undefined): PloegCursor {
    const read = readPloegCursor(cursor);
    if (!read) throw badCursor();
    return read;
  }

  /** Sends each change made for a person with the proof that `proofOf` has for the Ploeg it goes to. */
  useProofs(proofOf: (link: PloegLink) => PloegProof): void {
    this.proofOf = proofOf;
    for (const link of this.links()) { const { proof, attribution } = proofOf(link); this.built.get(link)?.client.usePersonProof(proof, attribution); }
  }
  override usePeople(nameOf: (id: string) => string | undefined): void { super.usePeople(nameOf); this.nameOfPerson = nameOf; for (const { client } of this.members()) client.usePeople(nameOf); }
  override addressFor(workItemId: string): string | undefined { return this.members().length ? this.holderOfWork(workItemId).client.addressFor(workItemId) : super.addressFor(workItemId); }
  override computerRelayFor(workItemId: string): string | undefined { return this.members().length ? this.holderOfWork(workItemId).client.computerRelayFor(workItemId) : super.computerRelayFor(workItemId); }
  override runsOnComputers(team: string): boolean { return this.members().length ? (this.homeOf(team) ?? this.members()[0]!).client.runsOnComputers(team) : super.runsOnComputers(team); }
  override readRowsAgain(): void { super.readRowsAgain(); for (const { client } of this.members()) client.readRowsAgain(); }
  override allows(user: User, team: string): boolean { return this.members().length ? this.members().some(({ client }) => client.allows(user, team)) : super.allows(user, team); }
  override readsNoTeam(user: User): boolean { return this.members().length ? this.members().every(({ client }) => client.readsNoTeam(user)) : super.readsNoTeam(user); }
  override refuseWhenIncompatible(): void {
    const members = this.members();
    if (!members.length) return super.refuseWhenIncompatible();
    const refusals = members.flatMap(({ client }) => { try { client.refuseWhenIncompatible(); return []; } catch (error) { return [error]; } });
    if (refusals.length === members.length) throw refusals[0];
  }

  override async teamNames(): Promise<string[]> { return this.members().length ? this.joined(client => client.teamNames(), lists => [...new Set(lists.flat())]) : super.teamNames(); }
  override async teams(user: User, fresh = false): Promise<PloegTeam[]> { return (await this.routing(user, fresh)).teams; }
  override async routing(user: User, fresh = false): Promise<Answer<'routing'>> {
    if (!this.members().length) return super.routing(user, fresh);
    const several = this.several;
    return this.joined(async (client, { id, name }) => {
      const read = await client.routing(user, fresh);
      const placed = (team: PloegTeam): PloegTeam => several ? { ...team, ploeg: { id, name } } : team;
      return { ...read, teams: read.teams.map(placed), all: read.all.map(placed) };
    }, reads => ({ teams: reads.flatMap(read => read.teams), all: reads.flatMap(read => read.all), reported: reads.some(read => read.reported) }));
  }
  override async overview(user: User, selectedTeam?: string, fresh = false): Promise<Answer<'overview'>> {
    if (!this.several) return this.members()[0]?.client.overview(user, selectedTeam, fresh) ?? super.overview(user, selectedTeam, fresh);
    let teams: PloegTeam[];
    try { teams = await this.teams(user, fresh); } catch (error) { if (!unavailable(error)) throw error; return this.members()[0]!.client.overview(user, selectedTeam, fresh); }
    const selected = selectedTeam ?? teams[0]?.id;
    const holder = selected === undefined ? this.members()[0]! : await this.holderOfTeam(selected);
    return { ...await holder.client.overview(user, selected, fresh), teams };
  }
  override async trackerItems(user: User, provider: string, externalId: string, fresh = false, scoped = true): Promise<Answer<'trackerItems'>> {
    if (!this.members().length) return super.trackerItems(user, provider, externalId, fresh, scoped);
    return this.joined(client => client.trackerItems(user, provider, externalId, fresh, scoped), found => found.some(read => read.supported) ? { items: found.flatMap(read => read.items), supported: true } : found[0]);
  }
  override async trackerTasks(user: User, since: string | undefined, fresh = false): Promise<Answer<'trackerTasks'>> {
    if (!this.members().length) return super.trackerTasks(user, since, fresh);
    return this.joined(client => client.trackerTasks(user, since, fresh), lists => lists.flat().sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
  }
  override async agents(user: User, window: string, team: string | undefined, fresh = false): Promise<AgentsWork> {
    if (!this.members().length) return super.agents(user, window, team, fresh);
    if (team !== undefined) return this.of(await this.holderOfTeam(team), client => client.agents(user, window, team, fresh));
    return this.joined(client => client.agents(user, window, undefined, fresh), joinAgents);
  }
  override async summary(user: User, window: string, fresh = false): Promise<PloegSummary> {
    if (!this.members().length) return super.summary(user, window, fresh);
    return this.joined(client => client.summary(user, window, fresh), read => {
      const teams = read.flatMap(entry => entry.teams);
      const unsettled = read.flatMap(entry => entry.unsettled ? [entry.unsettled] : []);
      return { ...read[0], teams, totals: summaryTotals(teams), generatedAt: read.map(entry => entry.generatedAt).sort()[0]!, unsettled: unsettled.length ? unsettledTotals(unsettled.flatMap(entry => entry.accounts)) : null, unsettledError: read.find(entry => entry.unsettledError)?.unsettledError ?? null };
    });
  }
  override async runs(user: User, filter: Parameters<Client['runs']>[1], fresh = false): Promise<Answer<'runs'>> {
    if (!this.members().length) return super.runs(user, filter, fresh);
    const alone = this.alone(filter.before);
    if (alone) return alone.runs(user, filter, fresh);
    if (filter.team) return this.of(await this.holderOfTeam(filter.team), client => client.runs(user, filter, fresh));
    const { pages, rows, next } = await this.page(filter.before, (client, before) => client.runs(user, { ...filter, before, ...(before ? { until: undefined } : {}) }, fresh), page => ({ rows: page.runs, next: page.nextBefore }), run => run.startedAt);
    return { ...pages[0]!, runs: rows, nextBefore: next };
  }
  override async runsBetween(user: User, since: number, until: number, options: Parameters<Client['runsBetween']>[3] = {}): Promise<Answer<'runsBetween'>> {
    if (!this.members().length) return super.runsBetween(user, since, until, options);
    return this.joined(client => client.runsBetween(user, since, until, options), read => ({ runs: read.flatMap(entry => entry.runs).sort((a, b) => newest(a.startedAt ?? '', b.startedAt ?? '')), truncated: read.some(entry => entry.truncated) }));
  }
  override async events(user: User, filter: Parameters<Client['events']>[1], fresh = false): Promise<Answer<'events'>> {
    if (!this.members().length) return super.events(user, filter, fresh);
    const alone = this.alone(filter.after ?? filter.before);
    if (alone) return alone.events(user, filter, fresh);
    if (filter.team) return this.of(await this.holderOfTeam(filter.team), client => client.events(user, filter, fresh));
    if (filter.after !== undefined) return this.eventsAfter(user, filter, fresh);
    const { pages, rows, next } = await this.page(filter.before, (client, before) => client.events(user, { ...filter, before, ...(before ? { until: undefined } : {}) }, fresh), page => ({ rows: page.events, next: page.nextCursor }), event => event.at);
    return { ...pages[0]!, events: rows, nextCursor: next };
  }
  private async eventsAfter(user: User, filter: Parameters<Client['events']>[1], fresh: boolean): Promise<Answer<'events'>> {
    const asked = this.cursor(filter.after);
    const found = await this.everywhere((client, { place }) => client.events(user, { ...filter, after: asked.get(place) ?? '0' }, fresh));
    const more = found.some(({ value }) => value.nextCursor !== null);
    const next = new Map(asked);
    for (const { member, value } of found) { const last = value.nextCursor ?? value.events.at(-1)?.id; if (last) next.set(member.place, last); }
    return { ...found[0]!.value, events: found.flatMap(({ value }) => value.events).sort((a, b) => a.at.localeCompare(b.at)), nextCursor: more ? writePloegCursor(next) : null };
  }
  /** Follows each Ploeg from its own cursor. One that joined since, starts at what it holds now, so nobody hears of its past. */
  override async followEvents(after: string): Promise<Answer<'followEvents'>> {
    if (this.idle) return { events: [], lastCursor: after, more: false };
    if (!this.members().length) return super.followEvents(after);
    const alone = after ? this.alone(after) : undefined;
    if (alone) return alone.followEvents(after);
    const asked = this.cursor(after);
    const found = await this.everywhere(async (client, { place }) => {
      const from = asked.get(place);
      return from ? client.followEvents(from) : { events: [], lastCursor: (await client.latestEvents()).lastCursor, more: false };
    });
    const next = new Map(asked);
    for (const { member, value } of found) next.set(member.place, value.lastCursor);
    return { events: found.flatMap(({ value }) => value.events).sort((a, b) => a.at.localeCompare(b.at)), lastCursor: writePloegCursor(next) ?? '', more: found.some(({ value }) => value.more) };
  }
  override async latestEvents(before?: string): Promise<Answer<'latestEvents'>> {
    if (this.idle) return { events: [], lastCursor: '', nextCursor: null };
    if (!this.members().length) return super.latestEvents(before);
    const alone = this.alone(before);
    if (alone) return alone.latestEvents(before);
    const asked = this.cursor(before);
    const going = this.members().filter(member => asked.get(member.place) !== null);
    const found = await this.everywhere((client, { place }) => client.latestEvents(asked.get(place) ?? undefined), going);
    const next = new Map(asked);
    for (const { member, value } of found) next.set(member.place, value.nextCursor);
    return { events: found.flatMap(({ value }) => value.events).sort((a, b) => newest(a.at, b.at)), lastCursor: writePloegCursor(new Map(found.map(({ member, value }) => [member.place, value.lastCursor]))) ?? '', nextCursor: writePloegCursor(next) };
  }
  override async followRunning(pages?: number): Promise<Answer<'followRunning'>> {
    if (this.idle) return [];
    return this.members().length ? this.joined(client => client.followRunning(pages), lists => lists.flat()) : super.followRunning(pages);
  }
  override async proposed(user: User, fresh = false): Promise<Answer<'proposed'>> {
    if (!this.members().length) return super.proposed(user, fresh);
    return this.joined(client => client.proposed(user, fresh), read => {
      const items = read.flatMap(entry => entry.items).sort((a, b) => newest(a.createdAt, b.createdAt));
      return { ...read[0], items: items.slice(0, 50), truncated: items.length > 50 || read.some(entry => entry.truncated) };
    });
  }
  override async now(user: User, fresh = false): Promise<PloegNow> {
    if (!this.members().length) return super.now(user, fresh);
    return this.joined(client => client.now(user, fresh), read => {
      const all = <Key extends 'waiting' | 'own' | 'active' | 'refused' | 'running' | 'recent' | 'teams' | 'truncatedStates'>(key: Key) => read.flatMap(entry => entry[key] as PloegNow[Key][number][]) as PloegNow[Key];
      return {
        ...read[0], teams: all('teams'), waiting: all('waiting').sort(waitingOrder), own: all('own'), active: all('active').sort(activeOrder), refused: all('refused').sort((a, b) => newest(a.refusedAt, b.refusedAt)),
        running: all('running').sort((a, b) => newest(a.startedAt ?? '', b.startedAt ?? '')), recent: all('recent').sort((a, b) => newest(a.finishedAt ?? '', b.finishedAt ?? '')),
        runningTruncated: read.some(entry => entry.runningTruncated), recentTruncated: read.some(entry => entry.recentTruncated), truncatedStates: [...new Set(all('truncatedStates'))], errors: Object.assign({}, ...read.map(entry => entry.errors)),
      };
    });
  }
  override async ticketStarts(user: User, now?: Date): Promise<Answer<'ticketStarts'>> {
    if (!this.members().length) return super.ticketStarts(user, now);
    return this.joined(client => client.ticketStarts(user, now), read => ticketStarts(read.flatMap(entry => entry?.teams ?? [])));
  }
  override async connections(user: User, fresh = false): Promise<Answer<'connections'>> {
    if (!this.members().length) return super.connections(user, fresh);
    const several = this.several;
    return this.joined(async (client, { id }) => {
      const read = await client.connections(user, fresh);
      return several ? { ...read, repositories: read.repositories.map(repository => ({ ...repository, ploegs: [id] })) } : read;
    }, read => {
      const served = read.filter(entry => entry.supported);
      if (!served.length) return read[0];
      const [first, ...others] = served as [Answer<'connections'>, ...Answer<'connections'>[]];
      return {
        ...first, checkedAt: served.map(entry => entry.checkedAt).filter(at => at !== null).sort()[0] ?? null, boards: served.flatMap(entry => entry.boards),
        repositories: oncePerKey(served.flatMap(entry => entry.repositories)),
        unrouted: first.unrouted.filter(source => others.every(entry => entry.unrouted.some(other => other.id === source.id))),
      };
    });
  }
  override async routes(): Promise<Answer<'routes'>> { return this.members().length ? this.joined(client => client.routes(), lists => lists.flat()) : super.routes(); }
  override async refusals(user: User, fresh = false): Promise<Answer<'refusals'>> {
    return this.members().length ? this.joined(client => client.refusals(user, fresh), lists => lists.flat().sort((a, b) => newest(a.refusedAt, b.refusedAt))) : super.refusals(user, fresh);
  }
  override async waitingOnPeople(user: User): Promise<Answer<'waitingOnPeople'>> { return this.members().length ? this.joined(client => client.waitingOnPeople(user), lists => lists.flat()) : super.waitingOnPeople(user); }
  override async factsSupported(fresh = false): Promise<boolean> { return this.members().length ? this.joined(client => client.factsSupported(fresh), read => read.some(Boolean)) : super.factsSupported(fresh); }
  override async factsPage(query: Parameters<Client['factsPage']>[0], fresh = false): Promise<Answer<'factsPage'>> {
    if (!this.members().length) return super.factsPage(query, fresh);
    const alone = this.alone(query.before);
    if (alone) return alone.factsPage(query, fresh);
    if (query.team) return this.of(await this.holderOfTeam(query.team), client => client.factsPage(query, fresh));
    const asked = this.cursor(query.before);
    const going = this.members().filter(member => asked.get(member.place) !== null);
    const found = await this.everywhere((client, { place }) => client.factsPage({ ...query, before: asked.get(place) ?? undefined }, fresh), going);
    const next = new Map(asked);
    for (const { member, value } of found) next.set(member.place, value.nextBefore);
    return { facts: found.flatMap(({ value }) => value.facts), nextBefore: writePloegCursor(next) };
  }
  override async reachableWorkItems(user: User, ids: readonly string[]): Promise<Set<string>> {
    if (!this.several) return this.members()[0]?.client.reachableWorkItems(user, ids) ?? super.reachableWorkItems(user, ids);
    const read = await Promise.all(this.members().map(async ({ client, place }) => {
      const own = ids.filter(id => placeOf(id) === place);
      return own.length ? [...await client.reachableWorkItems(user, own)] : [];
    }));
    return new Set(read.flat());
  }

  /** Whether the Ploeg that would take a new connection serves an onboarding step. */
  override async serves(user: User, route: string, fresh = false): Promise<Answer<'serves'>> { return this.members()[0]?.client.serves(user, route, fresh) ?? super.serves(user, route, fresh); }
  override async operatorCall(user: User, path: string, options: Parameters<Client['operatorCall']>[2] = {}): Promise<Answer<'operatorCall'>> {
    if (!this.several) return this.members()[0]?.client.operatorCall(user, path, options) ?? super.operatorCall(user, path, options);
    const [route = '', query = ''] = path.split('?', 2);
    const [root = '', key] = route.split('/').map(decodeURIComponent);
    const body = options.body && typeof options.body === 'object' ? options.body as Record<string, unknown> : {};
    const read = options.method === undefined || options.method === 'GET';
    if (read && key === undefined && ((connecting as readonly string[]).includes(root) || root === 'claude-routines')) return this.connectionList(user, root, new URLSearchParams(query), options);
    const holder = await this.holderOfCall(user, root, key, body);
    const answer = await this.of(holder, client => client.operatorCall(user, path, options));
    this.learnOwners(holder, root, answer);
    return answer;
  }
  private async holderOfCall(user: User, root: string, key: string | undefined, body: Record<string, unknown>): Promise<PloegMember> {
    const first = this.members()[0]!;
    if (root === 'work-items' && key) return this.holderOfWork(key);
    if ((root === 'teams' || root === 'claude-routines') && key) return this.holderOfTeam(key);
    if (typeof body.team === 'string') return this.holderOfTeam(body.team);
    const owned = root === 'connection-flows' ? typeof body.state === 'string' ? `flow ${body.state}` : typeof body.connection === 'string' ? `connection ${body.connection}` : ''
      : root === 'targets' ? key ? `target ${key}` : typeof body.connection === 'string' ? `connection ${body.connection}` : '' : key ? `connection ${key}` : '';
    if (!owned) return first;
    if (!this.owners.has(owned) && !owned.startsWith('flow ')) await Promise.all((root === 'targets' && key ? ['targets'] : ['tracker-connections', 'forge-connections']).map(list => this.connectionList(user, list, new URLSearchParams(list === 'targets' ? {} : { limit: '200' }), {}).catch(() => undefined)));
    return this.members().find(member => member.id === this.owners.get(owned)) ?? first;
  }
  private learnOwners(holder: PloegMember, root: string, answer: Record<string, unknown> | null): void {
    const own = (kind: string, value: unknown) => { if (typeof value === 'string' && value && !this.owners.has(`${kind} ${value}`)) this.owners.set(`${kind} ${value}`, holder.id); };
    const entries = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value : value ? [value] : []).filter(entry => entry && typeof entry === 'object') as Record<string, unknown>[];
    if (root === 'connection-flows') for (const flow of entries(answer?.flow)) own('flow', flow.state);
    if (root !== 'targets') for (const connection of [...entries(answer?.connections), ...entries(answer?.items), ...entries(answer?.connection)]) own('connection', connection.id);
    else for (const target of [...entries(answer?.targets), ...entries(answer?.target)]) own('target', target.key);
  }
  private async connectionList(user: User, root: string, query: URLSearchParams, options: Parameters<Client['operatorCall']>[2]): Promise<Record<string, unknown> | null> {
    const asked = this.cursor(query.get('after') ?? undefined);
    const going = this.members().filter(member => asked.get(member.place) !== null);
    const found = await this.everywhere(async (client, { place }) => {
      const own = new URLSearchParams(query);
      const after = asked.get(place);
      if (after) own.set('after', after); else own.delete('after');
      return client.operatorCall(user, `${root}${own.size ? `?${own}` : ''}`, options);
    }, going);
    const next = new Map(asked);
    const lists: Record<string, unknown[]> = {};
    for (const { member, value } of found.toSorted((a, b) => a.member.place - b.member.place)) {
      this.learnOwners(member, root, value);
      const cursor = value?.nextCursor ?? value?.next ?? value?.after;
      next.set(member.place, typeof cursor === 'string' ? cursor : null);
      for (const [field, held] of Object.entries(value ?? {})) if (Array.isArray(held)) (lists[field] ??= []).push(...(field === 'targets' && this.several ? held.map(target => ({ ...target, ploegs: [member.id] })) : held));
    }
    const once = (entries: unknown[]) => { if (root === 'targets') return oncePerKey(entries as { key: string }[]); const seen = new Set<unknown>(); return entries.filter(entry => { const key = (entry as { id?: unknown } | null)?.id; return key === undefined || (!seen.has(key) && Boolean(seen.add(key))); }); };
    return { ...found[0]!.value, ...Object.fromEntries(Object.entries(lists).map(([field, entries]) => [field, once(entries)])), nextCursor: writePloegCursor(next), next: undefined, after: undefined };
  }

  /** The name of the Ploeg that has this work, when there is more than one to tell apart. */
  nameFor(id: string): string | undefined { return this.several ? this.members().find(member => member.place === placeOf(id))?.name : undefined; }

  static {
    type Refused = (fleet: PloegFleet, member: PloegMember, args: unknown[], error: unknown) => unknown;
    const routed = (name: string, holder: (fleet: PloegFleet, args: unknown[]) => PloegMember | Promise<PloegMember>, refused: Refused = (_, __, ___, error) => error) => {
      const alone = PloegClient.prototype[name as Method] as (...args: unknown[]) => Promise<unknown>;
      Object.defineProperty(PloegFleet.prototype, name, {
        configurable: true, writable: true,
        async value(this: PloegFleet, ...args: unknown[]) {
          if (!this.members().length) return alone.apply(this, args);
          const member = await holder(this, args);
          return this.of(member, client => (client[name as Method] as (...args: unknown[]) => Promise<unknown>).apply(client, args)).catch(error => { throw refused(this, member, args, error); });
        },
      });
    };
    for (const [name, at] of Object.entries(byWorkItem)) routed(name, (fleet, args) => fleet.holderOfWork(String(args[at])));
    for (const [name, { at, id }] of Object.entries(byRecord)) routed(name, (fleet, args) => fleet.holderOfWork(id(args[at] as never)));
    for (const [name, at] of Object.entries(byTeam)) routed(name, (fleet, args) => fleet.holderOfTeam(String(args[at])));
    for (const [name, at] of Object.entries(byAdmission)) {
      const teamOf = (args: unknown[]) => (args[at] as { team: string }).team;
      routed(name, (fleet, args) => fleet.holderOfTeam(teamOf(args)), (fleet, member, args, error) => fleet.outside(member, teamOf(args), error));
    }
  }
}
