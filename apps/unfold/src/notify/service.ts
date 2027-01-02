import type { Store } from '../store.ts';
import type { User } from '../types.ts';
import type { PloegEvent } from '../ploeg.ts';
import type { WorkItemFacts } from '../cards/facts.ts';
import type { TaskTarget } from '../tasks.ts';
import { accountDisabled } from '../identity/accounts.ts';
import { ploegEventType } from '../outbound/catalogue.ts';
import { ChannelRegistry, NtfyChannel, WebPushChannel, type NotificationChannel, type SendOutcome, type Transport } from './channels.ts';
import { SlackChannel, type SlackPermissions } from './slack.ts';
import { backMessage, isAway, parseAway } from './away.ts';
import { morningOf } from './mornings.ts';
import { NotifyError, followsHandedOff, followsReports, parsePreferences, quietUntil, refuse, type Preferences } from './preferences.ts';
import { defaultBudgetThresholds, webPushSettings, type NotificationSettings } from './settings.ts';
import { NotifyStore, noticeJob, type OutboxEntry, type ShownNotice } from './store.ts';
import { PlatformWatch, problemText, reliefText, silentChannelOf, unreadPlatform, type NoticeStanding, type PlatformReading } from './platform.ts';
import { silentChannels, silentForAll, type OwnSilence, type OwnSilentChannel } from './arrival.ts';
import { JobWorker, type JobOutcome } from '../jobs/worker.ts';
import { alertRule } from '../../public/core/course-alert.js';
import { readyProjectMessage, type NotifyProjects } from './project-notices.ts';
import { isUnanswered, preparedStartMessage, type NotifyPreparedStarts } from './prepared-notices.ts';
import { endedReadingMessage, isUnseen, type NotifyReadings } from './refinement-notices.ts';
import { blockedReportMessage, isLate, lateAfterMs, lateReportsMessage, ownReportMessage, type NotifyReports } from './report-notices.ts';
import { correctionFailedMessage, handedOffMessage, moreStoppedMessage, offCourseMessage, permissionMessage, platformMessage, sharedStop, summaryMessage, testMessage, traceable, triggers, waitingStates, withLookFirst, withSharedStop, workItemMessage, type NotificationMessage, type NoticeSubject, type NoticeWorkItem, type TriggerId } from './triggers.ts';
import { inPersonsHands, ownWorkMessage } from './own-work.ts';
import { lateWorkMessage, reminderDue, type WaitingWork } from './late-work.ts';
import { weekDue, weekMessage, type WeekReading } from './week.ts';

export { NotifyError };

/** The waits after each failed attempt, in milliseconds. After the last one the notice is given up. */
export const retrySchedule: readonly number[] = [30_000, 120_000, 600_000, 1_800_000, 7_200_000, 21_600_000];
/** A notice older than this is given up instead of sent late. */
export const maxNoticeAgeMs = 86_400_000;
/** A notice sent sooner than this after it was queued is not checked again. */
export const recheckAfterMs = 60_000;
/** The most notices from one person's quiet hours that are sent one by one; more become one summary. */
export const maxSeparateAfterQuiet = 2;
/** How long finished notices are kept for the person's recent list. */
export const retentionDays = 14;
const ploegCursor = 'ploeg-events';
const publicPrefix = '/api/notifications/channels/';
const permissionCursor = 'linked-permissions';
const offCourseCursor = 'course-alerts';
const clockSkewMs = 10_000;
const failedCorrectionMs = 60 * 60_000;
const lateReportsCursor = 'late-reports';
const serverTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const movedOn = new Set(['run.finished', 'work_item.approved', 'work_item.handed_off', 'work_item.done']);

/** What the notifier needs from Ploeg's operator API, in the consumer's scope. */
export type NotifyPloeg = {
  followEvents(after: string): Promise<{ events: PloegEvent[]; lastCursor: string; more: boolean }>;
  latestEvents(before?: string): Promise<{ lastCursor: string }>;
  workItemFacts(id: string, fresh?: boolean): Promise<WorkItemFacts>;
};

/** The options of {@link Notifications}. */
export type NotificationsOptions = {
  settings?: NotificationSettings;
  /** The tool-permission answers a chat channel may give for a session's owner. */
  permissions?: SlackPermissions;
  /**
   * The people who handed this Work Item off before `before`, through any channel. Absent, nobody gets notices about
   * work they handed off.
   */
  handedOffBy?: (workItem: { id: string; team: string; provider: string; externalId: string }, before: string) => string[];
  /** The title of the first thing to look at in a Work Item's pull request, for a person who may read it; undefined when nothing stands out. */
  lookFirst?: (user: User, workItemId: string) => Promise<string | undefined>;
  /** The priority a Work Item's task has in its tracker, as Ploeg ranks it (higher is more urgent), read as a person who may read it. */
  priority?: (user: User, workItemId: string) => Promise<number>;
  /** The id of the person who does a Work Item themselves, as `user` may read it, or undefined when nobody does or it could not be read. */
  doneBy?: (user: User, workItemId: string) => Promise<string | undefined>;
  /** Whether a person may read a Work Item of `team` with `target`: its Team in their scope and its owner within their reach. */
  canRead: (user: User, team: string, target: TaskTarget | null) => boolean;
  /** The Teams a person reads, each with who else reads it, to say who hears about its work while they are away. */
  teams?: (user: User) => Promise<{ team: string; reads: (person: User) => boolean }[]>;
  /** Whether a person reads no Team at all, so no Work Item can reach them. */
  readsNoTeam?: (user: User) => boolean;
  ploeg?: NotifyPloeg;
  /** Which project waits for its next step. Absent, nobody hears that their project is ready. */
  projects?: NotifyProjects;
  /** Reads the platform as an administrator sees it. Absent, nobody gets notices about the platform. */
  platform?: (user: User) => Promise<PlatformReading>;
  /** The reports that wait for an administrator, and the news about a person's own. Absent, nobody gets notices about reports. */
  reports?: NotifyReports;
  /** The starts AI clients prepared that wait for their person. Absent, nobody gets notices about them. */
  preparedStarts?: NotifyPreparedStarts;
  /** The prototypes people had read, and their Stories written, that ended unseen. Absent, nobody gets notices about them. */
  readings?: NotifyReadings;
  /** Counts a notice that arrived, once per person whatever the number of channels. Absent, nothing is counted and links carry no moment. */
  arrived?: (user: User, trigger: TriggerId) => void;
  /** What the past seven days brought and what waits now, as a person reads it. Absent, nobody gets the Monday summary. */
  week?: (user: User) => Promise<WeekReading>;
  /** The work that waits for a person, as a person reads it. Absent, nobody is told again of work that keeps waiting. */
  waiting?: (user: User) => Promise<WaitingWork[]>;
  baseUrl?: string;
  demo?: boolean;
  /** Channels to register instead of ntfy, Web Push and Slack from `settings`. */
  channels?: NotificationChannel[];
  transport?: Transport;
  clock?: () => number;
  /** The application's job worker; the service makes its own over the same store when absent. */
  jobs?: JobWorker;
};

/** The moments at which work waits for a person, as the person who is told chose them. */
export const workMoments = ['question', 'needs_you', 'review'] as const satisfies readonly TriggerId[];
export type WorkMoment = typeof workMoments[number];
/** Who hears that work waits: `you` for the reader, the names of the `others`, the moments that reach nobody for some of the work, and whether this installation can reach the reader at all. */
export type WorkAudience = { you: boolean; others: string[]; untold: WorkMoment[]; possible: boolean };
/** Who hears that work of a Team waits while the reader is away: the names of the `others`, and the moments that then reach nobody. */
export type TeamCover = { team: string; others: string[]; untold: WorkMoment[] };

type Recipient = { user: User; preferences: Preferences; channels: Set<string> };
const reasonOf = (facts: WorkItemFacts | undefined) => facts?.shifts.at(-1)?.closeReason ?? '';
/** An agent asked a person (Ploeg ADR-0121), or Ploeg asked before the first Run (Ploeg ADR-0123). */
const asksAQuestion = (event: PloegEvent, facts: WorkItemFacts | undefined) => reasonOf(facts).startsWith('question_for_person') || String(event.detail.reason ?? '').startsWith('premise check: ');

const maxTakeBackTries = 20;
/** How long the work that stops after the first on the same shared cause is told in one notice. */
const sameStopMs = 60 * 60_000;
const restOfStop = ':more';
/** Whether what a notice says can be over later, so that it is taken back: something waits, or an agent is off course now. */
const canEnd = ({ trigger, workItemId, runId, subject, project }: NotificationMessage): boolean => Boolean(runId || subject || project || (workItemId && waitingStates[trigger]));

/** Whether the person still wants notices of this kind: those about work they handed off or what they reported have their own choice. */
const wants = (preferences: Preferences, { about }: NotificationMessage): boolean => about === 'handed_off' ? followsHandedOff(preferences) : about === 'own_report' ? followsReports(preferences) : true;

/**
 * Tells people that something waits for them, over the channels they chose. It reads Ploeg's audit events, the
 * Linked Session permission requests and the reports people made, queues one notice per person,
 * channel, target and trigger occurrence in a durable outbox, and delivers it outside the person's quiet hours,
 * retrying with backoff. It also tells who handed work off, and who chose it, when a running agent goes off course.
 * The person who handed a Work Item off gets one notice per transition, when it starts needing a person or its pull
 * request becomes ready, in place of the general notice for that event. Administrators who asked for it are told when
 * agents stop starting or a connection breaks, and when it works again. A notice that waited, for quiet hours or a
 * retry, is sent only while it is still true, and several from one night become one summary. In the demo it follows
 * nothing and sends nothing.
 */
export class Notifications {
  readonly store: NotifyStore;
  readonly registry = new ChannelRegistry();
  private readonly options: NotificationsOptions;
  private readonly clock: () => number;
  private readonly thresholds: readonly number[];
  private readonly jobs: JobWorker;
  private readonly watch: PlatformWatch;
  private timers: NodeJS.Timeout[] = [];
  private readonly pending = new Set<Promise<unknown>>();
  private busy = { follow: false, platform: false, mornings: false, over: false };
  private readonly moved = new Set<string>();
  private readAll = false;
  private stopped = false;

  constructor(store: Store, options: NotificationsOptions) {
    this.store = new NotifyStore(store);
    this.options = options;
    this.clock = options.clock ?? Date.now;
    this.watch = new PlatformWatch(this.store);
    this.thresholds = options.settings?.budgetThresholds ?? defaultBudgetThresholds;
    const channels = options.channels ?? [
      new NtfyChannel(this.store, options.settings?.ntfy, options.transport),
      new WebPushChannel(this.store, options.demo ? undefined : webPushSettings(options.settings, options.baseUrl), options.transport, process.env, this.clock),
      new SlackChannel(this.store, options.settings?.slack, { permissions: options.permissions, clock: this.clock }),
    ];
    for (const channel of channels) this.registry.register(channel);
    this.jobs = options.jobs ?? new JobWorker(this.store.jobs, { clock: this.clock });
    this.jobs.register<{ noticeId: number }>({
      kind: noticeJob, leaseMs: 120_000, retainMs: retentionDays * 86_400_000,
      run: async job => {
        if (this.options.demo) return { later: this.clock() + 3_600_000 };
        const notice = this.store.notice(job.payload.noticeId);
        return notice && notice.state === 'pending' ? this.attempt(notice, this.clock()) : { done: true };
      },
    });
  }

  private now(): string { return new Date(this.clock()).toISOString(); }
  private log(event: string, fields: Record<string, unknown>): void { console.error(JSON.stringify({ level: 'warn', event, ...fields })); }

  /**
   * Starts the sources every 15 seconds and the platform watch every minute, and prunes finished notices hourly. Notices are delivered by the application's
   * job worker; a service that made its own worker drains it every 5 seconds. Does nothing in the demo.
   */
  start(): void {
    if (this.options.demo) return;
    const every = (ms: number, work: () => Promise<unknown>) => {
      const run = () => {
        if (this.stopped) return;
        const task = work().catch(error => this.log('notify.loop_failed', { message: String(error?.message ?? error).slice(0, 200) }));
        this.pending.add(task);
        void task.finally(() => this.pending.delete(task));
      };
      this.timers.push(setInterval(run, ms).unref());
    };
    if (!this.options.jobs) every(5_000, () => this.dispatch());
    every(15_000, () => this.collect());
    every(60_000, () => this.watchPlatform());
    every(300_000, () => this.collectMornings());
    every(3_600_000, async () => this.store.prune(new Date(this.clock() - retentionDays * 86_400_000).toISOString()));
  }
  /** Stops the loops. A send in flight finishes; a notice not yet settled is sent again after the next start. */
  async stop(): Promise<void> {
    this.stopped = true;
    if (!this.options.jobs) this.jobs.stop();
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
    await Promise.allSettled(this.pending);
  }

  /** One round of every source and then of delivery; public so a test can drive it. */
  async tick(): Promise<void> { await this.collect(); await this.watchPlatform(); await this.collectMornings(); await this.dispatch(); }

  /** Reads every source once. Idle while nobody chose a trigger, and always in the demo. */
  async collect(): Promise<void> {
    if (this.options.demo) return;
    await this.collectPermissions();
    await this.collectOffCourse();
    await this.collectFailedCorrections();
    await this.collectReports();
    await this.collectPreparedStarts();
    await this.collectReadings();
    await this.followPloeg();
    await this.collectOver();
  }

  /** The channels a person may use now: the configured ones. */
  private async usable(user: User): Promise<Set<string>> {
    const usable = new Set<string>();
    for (const channel of this.registry.list()) {
      if (!channel.available()) continue;
      usable.add(channel.id);
    }
    return usable;
  }

  /** The person as the workbench knows them now, or undefined once their account is off: nobody hears about work they may no longer see. */
  private userOf(userId: string): User | undefined {
    const stored = accountDisabled(this.store.store.db, userId) ? undefined : this.store.store.getUser(userId);
    return stored ? { id: stored.id, name: stored.name, role: stored.role, ...(stored.memberships ? { memberships: stored.memberships } : {}) } : undefined;
  }

  private async recipients(want: TriggerId, filter: (user: User) => boolean): Promise<Recipient[]> {
    const found: Recipient[] = [];
    for (const { userId, preferences } of this.listening()) {
      if (!preferences.triggers.includes(want)) continue;
      const user = this.userOf(userId);
      if (!user) continue;
      if (!filter(user)) continue;
      found.push({ user, preferences, channels: await this.usable(user) });
    }
    return found;
  }

  /** Queues `message` for each recipient on each chosen, available channel and each of its targets, once per `key`. */
  private queue(recipients: Recipient[], key: string, message: NotificationMessage): number {
    const at = this.now();
    let queued = 0;
    for (const { user, preferences, channels } of recipients) {
      for (const id of preferences.channels) {
        if (!channels.has(id)) continue;
        for (const target of this.store.targets(user.id, id)) if (this.store.enqueue(user.id, id, target.id, key, message, at)) queued++;
      }
    }
    return queued;
  }

  /**
   * Queues the notice that a Work Item needs a person. When what stopped it stops other work of the Team as well, such as
   * a spent shared budget, a person gets the first in full and one notice for all that follow within the hour, instead of
   * one for every Work Item in the queue.
   */
  private queueStopped(recipients: Recipient[], event: PloegEvent, facts: WorkItemFacts | undefined, key: string, message: NotificationMessage): number {
    const reason = reasonOf(facts);
    const cause = message.trigger === 'needs_you' ? sharedStop(reason) : undefined;
    if (!cause) return this.queue(recipients, key, message);
    const team = facts?.workItem.team ?? event.team;
    const group = `stopped:${reason}:${team}:`;
    const own = `${group}${event.id}`;
    const since = new Date(this.clock() - sameStopMs).toISOString();
    return recipients.reduce((queued, recipient) => {
      const first = this.store.firstOf(recipient.user.id, group, restOfStop, since);
      if (first === own) return queued;
      return queued + (first === undefined ? this.queue([recipient], own, withSharedStop(message, cause)) : this.queue([recipient], `${first}${restOfStop}`, moreStoppedMessage(cause, team, `stopped-${reason}-${team}`, message.about === 'handed_off' ? 'handed_off' : undefined, this.options.baseUrl)));
    }, 0);
  }

  private readersOf(facts: WorkItemFacts | undefined, team: string): (user: User) => boolean {
    return user => this.options.canRead(user, facts?.workItem.team ?? team, (facts?.workItem.target ?? null) as TaskTarget | null);
  }

  private async factsFor(id: string, cache: Map<string, WorkItemFacts | undefined>): Promise<WorkItemFacts | undefined> {
    if (cache.has(id)) return cache.get(id);
    let facts: WorkItemFacts | undefined;
    try { facts = await this.options.ploeg!.workItemFacts(id, true); }
    catch (error: any) { if (![400, 404].includes(error?.status) && error?.code !== 'ploeg_unsupported') throw error; }
    cache.set(id, facts);
    return facts;
  }

  /** The budget share a Work Item's latest open Shift crossed, the highest configured one, or `undefined`. */
  private crossedShare(facts: WorkItemFacts | undefined): { shiftId: string; share: number } | undefined {
    const shift = facts?.shifts.filter(entry => entry.budgetUsd > 0).at(-1);
    if (!shift) return undefined;
    const used = (shift.spentUsd + shift.reservedUsd) / shift.budgetUsd;
    const share = [...this.thresholds].reverse().find(entry => used >= entry);
    return share === undefined ? undefined : { shiftId: shift.id, share };
  }

  /** The subscribers who are not away: whoever is hears nothing until their first day back. */
  private listening(): { userId: string; preferences: Preferences }[] { return this.store.subscribers().filter(({ preferences }) => !isAway(preferences.away, this.clock())); }

  /** The subscribers who handed this Work Item off and still want notices about it and may read it. */
  private async handers(event: Pick<PloegEvent, 'workItemId' | 'at'>, facts: WorkItemFacts | undefined, readers: (user: User) => boolean): Promise<Recipient[]> {
    const item = facts?.workItem;
    if (!item || !this.options.handedOffBy) return [];
    const ids = new Set(this.options.handedOffBy({ id: event.workItemId, team: item.team, provider: item.provider, externalId: item.externalId }, event.at));
    const found: Recipient[] = [];
    for (const { userId, preferences } of this.listening()) {
      if (!ids.has(userId) || !followsHandedOff(preferences)) continue;
      const user = this.userOf(userId);
      if (!user || !readers(user)) continue;
      found.push({ user, preferences, channels: await this.usable(user) });
    }
    return found;
  }

  /** The person who does this Work Item themselves, when they want to hear about what waits for them. */
  private async itsPerson(workItemId: string, readers: (user: User) => boolean): Promise<Recipient[]> {
    const listening = this.listening().map(({ userId, preferences }) => ({ user: this.userOf(userId), preferences })).filter((entry): entry is { user: User; preferences: Preferences } => Boolean(entry.user && readers(entry.user)));
    const [reader] = listening;
    if (!reader || !this.options.doneBy) return [];
    const by = await this.options.doneBy(reader.user, workItemId).catch(error => { this.log('notify.own_work_failed', { workItem: workItemId, message: String(error?.message ?? error).slice(0, 200) }); return undefined; });
    const person = listening.find(({ user, preferences }) => user.id === by && (preferences.triggers.includes('needs_you') || followsHandedOff(preferences)));
    return person ? [{ ...person, channels: await this.usable(person.user) }] : [];
  }

  private async ranked(item: NoticeWorkItem, recipients: readonly Recipient[]): Promise<NoticeWorkItem> {
    if (!recipients.length || !this.options.priority) return item;
    const priority = await this.options.priority(recipients[0].user, item.id).catch(error => { this.log('notify.priority_failed', { workItem: item.id, message: String(error?.message ?? error).slice(0, 200) }); return 0; });
    return { ...item, priority };
  }

  private async hint(recipients: readonly Recipient[], workItemId: string): Promise<string | undefined> {
    if (!recipients.length || !this.options.lookFirst) return undefined;
    return this.options.lookFirst(recipients[0].user, workItemId).catch(error => { this.log('notify.look_first_failed', { workItem: workItemId, message: String(error?.message ?? error).slice(0, 200) }); return undefined; });
  }

  private async fromPloeg(event: PloegEvent, cache: Map<string, WorkItemFacts | undefined>): Promise<number> {
    const subscribers = this.store.subscribers();
    const wanted = new Set(subscribers.flatMap(entry => entry.preferences.triggers));
    const type = ploegEventType(event);
    const outcome = type === 'run.finished';
    const parked = type === 'work_item.needs_you';
    const review = type === 'work_item.ready_for_review';
    const following = Boolean(this.options.handedOffBy) && subscribers.some(entry => followsHandedOff(entry.preferences));
    if (following && type && movedOn.has(type)) this.store.clearHandedTransition(event.workItemId);
    const ready = following && type === 'work_item.done' ? this.options.projects?.readyAfter(event.workItemId) : null;
    if (ready) {
      const facts = await this.factsFor(event.workItemId, cache);
      return this.queue(await this.handers(event, facts, this.readersOf(facts, event.team)), `ready:${event.workItemId}`, readyProjectMessage(ready, this.options.baseUrl));
    }
    const handed = following && (parked || review);
    if (parked && this.beingCorrected(event)) return 0;
    if (!(outcome && wanted.has('budget')) && !(parked && (wanted.has('needs_you') || wanted.has('question'))) && !(review && wanted.has('review')) && !handed) return 0;
    const facts = await this.factsFor(event.workItemId, cache);
    const item = noticeItem(event.workItemId, facts);
    const readers = this.readersOf(facts, event.team);
    if (outcome) {
      const crossed = this.crossedShare(facts);
      if (!crossed) return 0;
      const message = workItemMessage('budget', item, this.options.baseUrl, crossed.share);
      return this.queue(await this.recipients('budget', readers), `budget:${crossed.shiftId}:${crossed.share}`, message);
    }
    const theirs = facts && (parked || review) && inPersonsHands(facts) ? await this.itsPerson(event.workItemId, readers) : [];
    if (parked && inPersonsHands(facts)) return this.queue(theirs, `own_work:ploeg-${event.id}`, ownWorkMessage('needs_you', event, facts!, item, this.options.baseUrl));
    const trigger = review ? 'review' : event.action === 'work_item.needs_human' && asksAQuestion(event, facts) ? 'question' : 'needs_you';
    let queued = theirs.length ? this.queue(theirs, `own_work:ploeg-${event.id}`, ownWorkMessage('review', event, facts!, item, this.options.baseUrl)) : 0;
    const covered = new Set<string>(theirs.map(({ user }) => user.id));
    if (handed) {
      const kind = review ? 'review' : 'needs_you';
      const repeat = this.store.handedTransition(event.workItemId) === kind;
      if (!repeat) this.store.setHandedTransition(event.workItemId, kind, event.id, this.now());
      const handers = (await this.handers(event, facts, readers)).filter(recipient => !covered.has(recipient.user.id));
      for (const recipient of handers) covered.add(recipient.user.id);
      if (!repeat) queued += this.queueStopped(handers, event, facts, `handed:${event.workItemId}:${kind}:ploeg-${event.id}`, withLookFirst(handedOffMessage(trigger, await this.ranked(item, handers), this.options.baseUrl), review ? await this.hint(handers, event.workItemId) : undefined));
    }
    if (!wanted.has(trigger)) return queued;
    const others = (await this.recipients(trigger, readers)).filter(recipient => !covered.has(recipient.user.id));
    return queued + this.queueStopped(others, event, facts, `${trigger}:ploeg-${event.id}`, withLookFirst(workItemMessage(trigger, await this.ranked(item, others), this.options.baseUrl), review ? await this.hint(others, event.workItemId) : undefined));
  }

  /**
   * Follows Ploeg's audit events from its own stored cursor and classifies them with the outbound event catalogue's
   * {@link ploegEventType}. The first read starts at Ploeg's newest event, so no history is sent; a failed read moves
   * nothing, and a replayed event queues nothing new because each notice is keyed by it.
   */
  async followPloeg(): Promise<number> {
    const ploeg = this.options.ploeg;
    if (!ploeg || this.busy.follow || !this.store.subscribers().length) return 0;
    this.busy.follow = true;
    let queued = 0;
    try {
      let cursor = this.store.cursor(ploegCursor);
      if (cursor === undefined) { this.store.setCursor(ploegCursor, (await ploeg.latestEvents()).lastCursor, this.now()); return 0; }
      for (let page = 0; page < 10 && !this.stopped; page++) {
        const read = await ploeg.followEvents(cursor);
        const cache = new Map<string, WorkItemFacts | undefined>();
        for (const event of read.events) { queued += await this.fromPloeg(event, cache); this.moved.add(event.workItemId); }
        cursor = read.lastCursor;
        this.store.setCursor(ploegCursor, cursor, this.now());
        if (!read.more) break;
      }
    } finally { this.busy.follow = false; }
    return queued;
  }

  private rowsAfter(table: string, cursorName: string, columns: string): { rowid: number; [key: string]: unknown }[] {
    if (!this.store.hasTable(table)) return [];
    const cursor = this.store.cursor(cursorName);
    if (cursor === undefined) {
      const last = (this.store.db.prepare(`SELECT COALESCE(MAX(rowid),0) AS last FROM ${table}`).get() as { last: number }).last;
      this.store.setCursor(cursorName, String(last), this.now());
      return [];
    }
    const rows = this.store.db.prepare(`SELECT rowid, ${columns} FROM ${table} WHERE rowid>? ORDER BY rowid LIMIT 200`).all(Number(cursor)) as { rowid: number }[];
    if (rows.length) this.store.setCursor(cursorName, String(rows.at(-1)!.rowid), this.now());
    return rows;
  }

  /** Queues a `question` notice to the owner of each Linked Session that asked for a tool permission since the last read. */
  async collectPermissions(): Promise<number> {
    let queued = 0;
    for (const row of this.rowsAfter('linked_session_permissions', permissionCursor, 'id, session_id, state, body')) {
      if (row.state !== 'pending') continue;
      const ownerId = String(JSON.parse(String(row.body)).ownerId ?? '');
      queued += this.queue(await this.recipients('question', user => user.id === ownerId), `question:permission-${row.id}`, permissionMessage(String(row.session_id), this.options.baseUrl, String(row.id)));
    }
    return queued;
  }

  /**
   * Queues an `off_course` notice for each Run that went off course since the last read, to the person who handed its
   * Work Item off and to everybody who chose it and may read it. One Run calls once, whatever else goes wrong with it,
   * and once more when it crosses a tripwire. An alert that ended before this read sends nothing, and one whose Work Item
   * Ploeg could not show is read again as long as it stands.
   */
  async collectOffCourse(): Promise<number> {
    const rows = this.rowsAfter('course_alerts', offCourseCursor, 'id, run_id, work_item_id, team, problem, raised_at, ended_at');
    if (!this.options.ploeg) return 0;
    let queued = 0;
    let unread: number | undefined;
    const cache = new Map<string, WorkItemFacts | undefined>();
    for (const row of rows) {
      const [run, problem] = [String(row.run_id), String(row.problem)];
      if (row.ended_at !== null || (problem !== 'tripwire' && this.calledBefore(run, row.rowid))) continue;
      const id = String(row.work_item_id);
      let facts: WorkItemFacts | undefined;
      try { facts = await this.factsFor(id, cache); }
      catch (error: any) { unread ??= row.rowid; this.log('notify.off_course_unread', { workItem: id, message: String(error?.message ?? error).slice(0, 200) }); continue; }
      const readers = this.readersOf(facts, String(row.team));
      const handers = this.store.subscribers().some(entry => followsHandedOff(entry.preferences)) ? await this.handers({ workItemId: id, at: String(row.raised_at) }, facts, readers) : [];
      const told = new Set(handers.map(recipient => recipient.user.id));
      const others = (await this.recipients('off_course', readers)).filter(recipient => !told.has(recipient.user.id));
      const message = (handedOff: boolean) => offCourseMessage(noticeItem(id, facts), run, alertRule(problem)?.title ?? 'Went off course', handedOff, this.options.baseUrl);
      queued += this.queue(handers, `off_course:${row.id}`, message(true)) + this.queue(others, `off_course:${row.id}`, message(false));
    }
    if (unread !== undefined) this.store.setCursor(offCourseCursor, String(unread - 1), this.now());
    return queued;
  }

  private calledBefore(runId: string, rowid: number): boolean {
    return this.store.db.prepare('SELECT 1 FROM course_alerts WHERE run_id=? AND rowid<? LIMIT 1').get(runId, rowid) !== undefined;
  }

  /**
   * Whether this Work Item stopped only to pass a correction on (Unfold ADR 0083): Ploeg parks it for a moment as work
   * that needs a person, and Unfold hands it back. A correction that fails after all has its own notice.
   */
  private beingCorrected({ workItemId, at }: PloegEvent): boolean {
    if (!this.store.hasTable('run_corrections')) return false;
    const around = (ms: number) => new Date(Date.parse(at) + ms).toISOString();
    return this.store.db.prepare('SELECT 1 FROM run_corrections WHERE work_item_id=? AND requested_at<=? AND (settled_at IS NULL OR settled_at>=?) LIMIT 1').get(workItemId, around(clockSkewMs), around(-clockSkewMs)) !== undefined;
  }

  /** Queues one notice to whoever corrected a running agent when their words did not reach it. */
  async collectFailedCorrections(): Promise<number> {
    if (!this.options.ploeg || !this.store.hasTable('run_corrections')) return 0;
    const since = new Date(Date.parse(this.now()) - failedCorrectionMs).toISOString();
    const rows = this.store.db.prepare("SELECT id, work_item_id, team, user_id FROM run_corrections WHERE state='failed' AND settled_at>=?").all(since) as { id: string; work_item_id: string; team: string; user_id: string }[];
    let queued = 0;
    const cache = new Map<string, WorkItemFacts | undefined>();
    for (const row of rows) {
      const facts = await this.factsFor(row.work_item_id, cache);
      const readers = this.readersOf(facts, row.team);
      const corrector = await this.recipients('needs_you', user => user.id === row.user_id && readers(user));
      queued += this.queue(corrector, `correction:${row.id}`, correctionFailedMessage(noticeItem(row.work_item_id, facts), this.options.baseUrl));
    }
    return queued;
  }

  /**
   * Reads the platform once as each administrator who asked to be told, and queues what is news to them: a problem
   * that lasted, and later that it is over. Each notice names only what that administrator's own reading shows. A
   * problem nobody could be told, for want of a channel with a target, stays due. The notice that something works
   * again goes only where the problem's notice arrived, and a problem that ended before its notice left, such as
   * during quiet hours, tells nobody. That a channel carries nothing is told on the other channels only.
   */
  async watchPlatform(): Promise<number> {
    const read = this.options.platform;
    if (this.options.demo || !read || this.busy.platform) return 0;
    this.busy.platform = true;
    let queued = 0;
    try {
      const views: { recipient: Recipient; reading: PlatformReading }[] = [];
      for (const recipient of await this.recipients('platform', user => user.role === 'admin')) {
        views.push({ recipient, reading: await read(recipient.user).catch((error: Error) => { this.log('notify.platform_unread', { message: String(error?.message ?? error).slice(0, 200) }); return unreadPlatform; }) });
      }
      if (!views.length) return 0;
      const readings = views.map(view => view.reading);
      const now = this.clock();
      for (const news of this.watch.observe(readings, now)) {
        let told = 0;
        for (const { recipient, reading } of views) {
          const own = news.problems.filter(problem => reading.problems.some(entry => entry.id === problem.id));
          const silent = own.map(silentChannelOf);
          const channels = new Set([...recipient.channels].filter(id => !silent.includes(id)));
          if (own.length) told += this.queue([{ ...recipient, channels }], news.key, platformMessage(problemText(own), news.key, this.options.baseUrl));
        }
        if (told) this.watch.told(news, now);
        queued += told;
      }
      for (const relief of this.watch.settle(readings, now)) {
        if (relief.all) this.store.dropWaiting(relief.toldIn, 'over', this.now());
        for (const { recipient, reading } of views) {
          const own = relief.ended.filter(entry => entry.problem.again && reading.verdict(entry.problem.id) === 'works');
          if (!own.length) continue;
          const message = platformMessage(reliefText(own), relief.toldIn, this.options.baseUrl, true);
          for (const { channel, targetId } of this.store.arrived(recipient.user.id, relief.toldIn)) {
            if (this.store.enqueue(recipient.user.id, channel, targetId, `${relief.toldIn}:over:${own.map(entry => entry.problem.id).join(',')}`, message, this.now())) queued++;
          }
        }
      }
    } finally { this.busy.platform = false; }
    return queued;
  }

  /**
   * Queues what comes in the morning for everybody who chose it: work that waits longer than a day, from nine on every
   * working day, and the summary of the past week, from eight on Monday. The hour is that of a person's quiet hours, or
   * this server's without them. What cannot be read is tried again until that day is over.
   */
  async collectMornings(): Promise<number> {
    if (this.options.demo || this.busy.mornings) return 0;
    this.busy.mornings = true;
    try {
      await this.welcomeBack();
      const late = await this.eachMorning('late_work', reminderDue, this.options.waiting, (work, date) => lateWorkMessage(work, date, this.clock(), this.options.baseUrl));
      return late + await this.eachMorning('week', weekDue, this.options.week, (reading, monday) => weekMessage(reading, monday, this.options.baseUrl));
    } finally { this.busy.mornings = false; }
  }

  /** Tells everybody whose time away is over what waits now, once, and ends that time. What cannot be read is tried again until that day is over. */
  private async welcomeBack(): Promise<void> {
    for (const { userId, preferences } of this.store.away()) {
      const { until, timeZone } = preferences.away!;
      if (isAway(preferences.away, this.clock())) continue;
      const user = this.userOf(userId);
      const sameDay = morningOf(this.clock(), timeZone, 0)!.date === until;
      if (user && preferences.channels.length) {
        const work = await (this.options.waiting?.(user) ?? Promise.resolve([])).catch((error: Error) => { this.log('notify.back_unread', { message: String(error?.message ?? error).slice(0, 200) }); return null; });
        if (!work && sameDay) continue;
        const news = followsReports(preferences) ? this.options.reports?.news(user).length ?? 0 : 0;
        if (work) this.queue([{ user, preferences, channels: await this.usable(user) }], `back:${until}`, backMessage(work, news, until, this.clock(), this.options.baseUrl));
        this.store.setCursor(`late_work:${userId}`, until, this.now());
      }
      this.endAway(userId);
    }
  }

  private endAway(userId: string): void {
    const { away: _over, ...preferences } = this.store.preferences(userId);
    this.store.setPreferences(userId, preferences, this.now());
  }

  private async eachMorning<Reading>(trigger: 'late_work' | 'week', due: (at: number, timeZone: string) => string | null, read: ((user: User) => Promise<Reading>) | undefined, message: (reading: Reading, date: string) => NotificationMessage | null): Promise<number> {
    if (!read) return 0;
    let queued = 0;
    for (const recipient of await this.recipients(trigger, () => true)) {
      const date = due(this.clock(), recipient.preferences.quietHours?.timeZone ?? serverTimeZone);
      const cursor = `${trigger}:${recipient.user.id}`;
      if (!date || this.store.cursor(cursor) === date) continue;
      const reading = await read(recipient.user).catch((error: Error) => { this.log(`notify.${trigger}_unread`, { message: String(error?.message ?? error).slice(0, 200) }); return null; });
      if (!reading) continue;
      const notice = message(reading, date);
      if (notice) queued += this.queue([recipient], `${trigger}:${date}`, notice);
      this.store.setCursor(cursor, date, this.now());
    }
    return queued;
  }

  /** How notices fare for everybody: the channels that carry nothing, unless that is one person's own address, and those that work. */
  standing(): NoticeStanding {
    const labels = new Map(this.registry.list().map(channel => [channel.id, channel.label]));
    const silent = silentChannels(this.store.untold()).filter(entry => labels.has(entry.channel) && silentForAll(entry));
    const chosen = silent.length ? this.store.subscribers().filter(entry => this.userOf(entry.userId)) : [];
    return {
      silent: silent.map(entry => ({ ...entry, label: labels.get(entry.channel)!, people: Math.max(entry.people, chosen.filter(({ preferences }) => preferences.channels.includes(entry.channel)).length) })),
      arriving: this.store.arriving(),
    };
  }

  private carries(userId: string, channel: string): boolean {
    return this.store.targets(userId, channel).length > 0 && !silentChannels(this.store.untold(userId)).some(entry => entry.channel === channel);
  }

  /** The channels `user` counts on that carry nothing to them; undefined while each one works, for somebody who asked for no notices, and in the demo. */
  async silence(user: User): Promise<OwnSilence | undefined> {
    const chosen = this.store.subscribers().find(entry => entry.userId === user.id)?.preferences.channels ?? [];
    if (this.options.demo || !chosen.length) return undefined;
    const usable = await this.usable(user);
    const own = new Map(silentChannels(this.store.untold(user.id)).map(entry => [entry.channel, entry]));
    const everybody = new Set(this.standing().silent.map(entry => entry.channel));
    const channels = chosen.flatMap((id): OwnSilentChannel[] => {
      const label = this.registry.get(id)?.label ?? id;
      const untried = { id, label, since: null, waiting: 0, lost: 0 };
      if (!usable.has(id)) return [{ ...untried, reason: 'channel_off', everybody: true }];
      if (!this.store.targets(user.id, id).length) return [{ ...untried, reason: 'no_target', everybody: false }];
      const silent = own.get(id);
      return silent ? [{ id, label, reason: silent.reason, since: silent.since, waiting: silent.waiting, lost: silent.lost, everybody: everybody.has(id) }] : [];
    });
    if (!channels.length) return undefined;
    return { all: channels.length === chosen.length, another: [...usable].some(id => !everybody.has(id) && !channels.some(channel => channel.id === id)), channels };
  }

  /** The channels that carry notices to `userId` now, by the name people know them by: chosen, usable, with an address and not silent. */
  async reachedOn(userId: string): Promise<string[]> {
    const user = this.userOf(userId);
    const chosen = this.store.subscribers().find(entry => entry.userId === userId)?.preferences.channels ?? [];
    if (this.options.demo || !user || !chosen.length) return [];
    const usable = await this.usable(user);
    return this.registry.list().filter(channel => chosen.includes(channel.id) && usable.has(channel.id) && this.carries(userId, channel.id)).map(channel => channel.label);
  }

  /**
   * How many administrators a notice about the platform reaches now, whether `user` is one of them, and whether this
   * installation offers them a channel; undefined for anyone but an administrator, and in the demo.
   */
  async platformAudience(user: User): Promise<{ told: number; you: boolean; possible: boolean } | undefined> {
    if (this.options.demo || !this.options.platform || user.role !== 'admin') return undefined;
    const told = await this.reached('platform', entry => entry.role === 'admin');
    return { told: told.length, you: told.some(entry => entry.id === user.id), possible: (await this.usable(user)).size > 0 };
  }

  /** Everybody a notice of `want` reaches now: they chose the trigger, and a channel they set up carries what is sent. */
  private async reached(want: TriggerId, filter: (user: User) => boolean): Promise<User[]> {
    const chosen = await this.recipients(want, filter);
    return chosen.filter(({ user, preferences, channels }) => preferences.channels.some(id => channels.has(id) && this.carries(user.id, id))).map(entry => entry.user);
  }

  /**
   * Who hears that work waits for a person, for work that several groups of people can see: each entry of `readers` says
   * who sees one part of it. Undefined where `user` has no notifications, and in the demo. Somebody who only hears about
   * work they handed off is not counted.
   */
  async workAudience(user: User, readers: readonly ((person: User) => boolean)[]): Promise<WorkAudience | undefined> {
    if (this.options.demo || !this.options.ploeg || !readers.length) return undefined;
    const told = new Map<string, string>();
    const untold: WorkMoment[] = [];
    for (const moment of workMoments) {
      const people = await this.reached(moment, person => readers.some(reads => reads(person)));
      for (const person of people) told.set(person.id, person.name);
      if (readers.some(reads => !people.some(reads))) untold.push(moment);
    }
    const you = told.delete(user.id);
    return { you, others: [...told.values()].sort((one, other) => one.localeCompare(other)), untold, possible: (await this.usable(user)).size > 0 };
  }

  /**
   * Queues the notices about reports. Administrators who chose the moment hear at once when somebody is stuck, and at
   * most once a day that reports wait longer than a day; never about their own. A reporter hears what they have not
   * seen yet about their own report. News from before a person turned notices on is left out.
   */
  async collectReports(): Promise<number> {
    const { reports, baseUrl } = this.options;
    if (!reports || !this.store.subscribers().length) return 0;
    const now = this.clock();
    let queued = 0;
    const waiting = reports.waiting();
    const administrators = waiting.length ? await this.recipients('report', user => user.role === 'admin') : [];
    for (const report of waiting) {
      if (report.blocks && this.isRecent(report.since)) queued += this.queue(administrators.filter(({ user }) => user.id !== report.reporterId), `report:${report.id}:${report.since}`, blockedReportMessage(report, baseUrl));
    }
    const late = waiting.filter(report => isLate(report, now)).sort((a, b) => a.since.localeCompare(b.since));
    const told = Date.parse(this.store.cursor(lateReportsCursor) ?? '') || 0;
    if (administrators.length && now - told >= lateAfterMs && late.some(report => Date.parse(report.since) + lateAfterMs > told)) {
      for (const recipient of administrators) {
        const others = late.filter(report => report.reporterId !== recipient.user.id);
        if (others.length) queued += this.queue([recipient], `late-reports:${this.now()}`, lateReportsMessage(others, baseUrl));
      }
      this.store.setCursor(lateReportsCursor, this.now(), this.now());
    }
    for (const { userId, preferences } of this.listening()) {
      const user = followsReports(preferences) ? this.userOf(userId) : undefined;
      const news = user ? reports.news(user).filter(entry => this.isRecent(entry.at)) : [];
      if (!user || !news.length) continue;
      const recipient = { user, preferences, channels: await this.usable(user) };
      for (const entry of news) queued += this.queue([recipient], `own-report:${entry.id}:${entry.kind}:${entry.at}`, ownReportMessage(entry, baseUrl));
    }
    return queued;
  }

  private isRecent(at: string): boolean { return this.clock() - Date.parse(at) < maxNoticeAgeMs; }

  /** Queues the notices `of` a person about what they started themselves, each once per `key`, under their choice about work they started or handed off. */
  private async tellStarters(of: (user: User) => { key: string; message: NotificationMessage }[]): Promise<number> {
    let queued = 0;
    for (const { userId, preferences } of this.listening()) {
      const user = followsHandedOff(preferences) ? this.userOf(userId) : undefined;
      const notices = user ? of(user) : [];
      if (!user || !notices.length) continue;
      const recipient = { user, preferences, channels: await this.usable(user) };
      for (const { key, message } of notices) queued += this.queue([recipient], key, message);
    }
    return queued;
  }

  /** Queues one notice for each start an AI client prepared that its person left unanswered. */
  async collectPreparedStarts(): Promise<number> {
    const { preparedStarts, baseUrl } = this.options;
    if (!preparedStarts) return 0;
    return this.tellStarters(user => preparedStarts.waiting(user.id).filter(start => isUnanswered(start, this.clock()) && this.isRecent(start.preparedAt)).map(start => ({ key: `prepared-start:${start.id}:${start.preparedAt}`, message: preparedStartMessage(start, baseUrl) })));
  }

  /** Queues one notice for each prototype somebody had read, or whose Stories they had written, that ended while they looked at something else. */
  async collectReadings(): Promise<number> {
    const { readings, baseUrl } = this.options;
    if (!readings) return 0;
    return this.tellStarters(user => readings.unseen(user).filter(reading => isUnseen(reading, this.clock()) && this.isRecent(reading.at)).map(reading => ({ key: `refinement:${reading.id}:${reading.at}`, message: endedReadingMessage(reading, baseUrl) })));
  }

  /** Who hears that work of each Team `user` reads waits while they are away. Undefined for a viewer, who may be a client and is not shown colleagues, and in the demo. */
  private async cover(user: User): Promise<TeamCover[] | undefined> {
    if (this.options.demo || user.role === 'viewer' || !this.options.teams) return undefined;
    const teams = await this.options.teams(user).catch(() => null);
    if (!teams) return undefined;
    const covers = await Promise.all(teams.map(async ({ team, reads }): Promise<TeamCover[]> => {
      const audience = await this.workAudience(user, [person => person.id !== user.id && reads(person)]);
      return audience ? [{ team, others: audience.others, untold: audience.untold }] : [];
    }));
    return covers.flat();
  }

  /** The first day back of a person who is away now. */
  awayUntil(user: User): string | undefined {
    const { away } = this.store.preferences(user.id);
    return isAway(away, this.clock()) ? away!.until : undefined;
  }

  /** Whether what a notice says is still so: the Work Item still waits, the tool permission is still open, the Run is still off course, the report still waits or has news its reporter has not seen, the prepared start still waits for its person, the person has not looked at the prototype since, or the project still waits for its next step. What cannot be read counts as so. */
  private async stillTrue({ message: { trigger, workItemId, runId, subject, project }, userId }: Pick<OutboxEntry, 'message' | 'userId'>, stateOf = (id: string) => this.stateOf(id)): Promise<boolean> {
    if (runId) return !this.store.hasTable('course_alerts') || this.store.db.prepare('SELECT 1 FROM course_alerts WHERE run_id=? AND ended_at IS NULL LIMIT 1').get(runId) !== undefined;
    if (subject?.kind === 'permission') return !this.store.hasTable('linked_session_permissions') || (this.store.db.prepare('SELECT state FROM linked_session_permissions WHERE id=?').get(subject.requestId) as { state: string } | undefined)?.state === 'pending';
    if (subject?.kind === 'prepared-start') return this.options.preparedStarts?.waiting(userId).some(start => start.id === subject.id) ?? true;
    if (subject?.kind === 'refinement') return this.readingStands(subject, userId);
    if (subject) return this.reportStands(subject, userId);
    if (project) return this.options.projects?.waits(project) ?? true;
    const states = waitingStates[trigger];
    if (!workItemId || !states || !this.options.ploeg) return true;
    const state = await stateOf(workItemId);
    return state === undefined || states.includes(state);
  }
  private async stateOf(workItemId: string): Promise<string | undefined> { return this.options.ploeg?.workItemFacts(workItemId, true).then(facts => facts.workItem.state, () => undefined); }

  /**
   * Takes back what people's devices still show although it is over: a colleague answered the question, the pull request
   * was merged, the agent is back on course. Work Items are read again only when Ploeg reports an event about them, and
   * once after a start. A channel that cannot be reached is tried again, {@link maxTakeBackTries} times.
   */
  async collectOver(): Promise<number> {
    if (this.busy.over) return 0;
    this.busy.over = true;
    let taken = 0;
    try {
      const shown = this.store.shown();
      const moved = new Set(this.moved);
      const all = !this.readAll;
      this.moved.clear();
      this.readAll = true;
      const states = new Map<string, Promise<string | undefined>>();
      const readState = async (id: string) => { const state = await this.stateOf(id); if (state === undefined) this.moved.add(id); return state; };
      const stateOf = (id: string) => { const state = states.get(id) ?? readState(id); states.set(id, state); return state; };
      const stands = async (message: NotificationMessage, userId: string) => Boolean(message.workItemId && !message.runId && !all && !moved.has(message.workItemId)) || this.stillTrue({ message, userId }, stateOf);
      for (const notice of shown) {
        if (this.stopped) break;
        if (!notice.overAt) {
          const left: number[] = [];
          for (const id of notice.noticeIds) if (await stands(this.store.notice(id)?.message ?? notice.message, notice.userId)) left.push(id);
          if (left.length < notice.noticeIds.length) this.store.stillShown(notice.id, left, this.now());
          if (left.length) continue;
        }
        taken += Number(await this.takeBack(notice));
      }
    } finally { this.busy.over = false; }
    return taken;
  }

  /** A notice that was just shown takes the place of what the target showed about the same Work Items, and is checked once more: the Work Item may have moved on while it was sent. */
  private remember(messages: readonly NotificationMessage[], targetId: string, at: string): void {
    for (const { trigger, workItemId, runId } of messages) if (workItemId && !runId && waitingStates[trigger]) { this.store.supersede(targetId, workItemId, at); this.moved.add(workItemId); }
  }

  private async takeBack(notice: ShownNotice): Promise<boolean> {
    const channel = this.registry.get(notice.channel);
    const target = this.store.target(notice.targetId);
    if (channel && target && !channel.takeBack) return false;
    const outcome: SendOutcome = channel?.takeBack && target ? await channel.takeBack(notice.receipt, notice.message, target).catch(() => ({ kind: 'retry' as const, reason: 'send_failed' })) : { kind: 'gone', reason: 'target_removed' };
    if (outcome.kind === 'retry' && notice.tries + 1 < maxTakeBackTries) { this.store.missedTakeBack(notice.id); return false; }
    this.store.forgetShown(notice.targetId, [notice.receipt]);
    return outcome.kind === 'delivered';
  }

  private readingStands(subject: Extract<NoticeSubject, { kind: 'refinement' }>, userId: string): boolean {
    const { readings } = this.options, user = this.userOf(userId);
    return !readings || Boolean(user) && readings.unseen(user!).some(({ id, at }) => id === subject.id && at === subject.at);
  }

  private reportStands(subject: Exclude<NoticeSubject, { kind: 'permission' | 'prepared-start' | 'refinement' }>, userId: string): boolean {
    const { reports } = this.options;
    if (!reports) return true;
    if (subject.kind === 'report') return reports.waiting().some(report => report.id === subject.id);
    if (subject.kind === 'late-reports') return reports.waiting().some(report => report.reporterId !== userId && isLate(report, this.clock()));
    const user = this.userOf(userId);
    return Boolean(user) && reports.news(user!).some(entry => entry.id === subject.id && entry.kind === subject.news);
  }

  /**
   * The notices to send with `entry`, `entry` included while it is still true: only itself for a notice that did not
   * wait, and every notice for the same target from the same quiet hours for one that did. Drops those that are no
   * longer true or that a newer one about the same Work Item says again.
   */
  private async stillWaiting(entry: OutboxEntry, preferences: Preferences, at: number): Promise<OutboxEntry[]> {
    if (entry.message.trigger === 'test' || entry.message.trigger === 'platform' || at - Date.parse(entry.createdAt) < recheckAfterMs) return [entry];
    const wasHeld = (notice: OutboxEntry) => notice.attempts === 0 && notice.nextAt > notice.createdAt;
    const fromQuiet = (notice: OutboxEntry) => notice.message.trigger !== 'test' && notice.message.trigger !== 'platform' && (wasHeld(notice) || quietUntil(preferences.quietHours, Date.parse(notice.createdAt)) !== null);
    const wanted = (notice: OutboxEntry) => wants(preferences, notice.message);
    const subjectOf = ({ message }: OutboxEntry) => message.workItemId ?? (message.subject?.kind === 'permission' ? message.subject.requestId : message.tag);
    const held = fromQuiet(entry) ? this.store.waiting(entry.targetId).filter(notice => fromQuiet(notice) && wanted(notice)) : [entry];
    const newest = new Map(held.map(notice => [subjectOf(notice), notice.id]));
    const waiting: OutboxEntry[] = [];
    for (const notice of held) {
      if (newest.get(subjectOf(notice)) === notice.id && await this.stillTrue(notice)) waiting.push(notice);
      else this.store.settle(notice.id, 'dropped', new Date(at).toISOString(), { lastError: 'moved_on' });
    }
    return waiting;
  }

  private async attempt(entry: OutboxEntry, at: number): Promise<JobOutcome> {
    const iso = new Date(at).toISOString();
    if (at - Date.parse(entry.createdAt) > maxNoticeAgeMs) { this.store.settle(entry.id, 'dead', iso, { lastError: 'too_old' }); return { dead: 'too_old' }; }
    const preferences = this.store.preferences(entry.userId);
    const channel = this.registry.get(entry.channel);
    const target = this.store.target(entry.targetId);
    if (!channel || !target || (entry.message.trigger !== 'test' && !preferences.channels.includes(entry.channel)) || !wants(preferences, entry.message)) { this.store.settle(entry.id, 'dropped', iso, { lastError: 'not_chosen' }); return { done: true }; }
    const user = this.userOf(entry.userId);
    if (!user) { this.store.settle(entry.id, 'dropped', iso, { lastError: 'account_off' }); return { done: true }; }
    if (entry.message.trigger !== 'test' && isAway(preferences.away, at)) { this.store.settle(entry.id, 'dropped', iso, { lastError: 'away' }); return { done: true }; }
    if (entry.message.trigger !== 'test') {
      const until = quietUntil(preferences.quietHours, at);
      if (until !== null) { this.store.settle(entry.id, 'pending', iso, { nextAt: new Date(until).toISOString() }); return { later: until }; }
    }
    const together = await this.stillWaiting(entry, preferences, at);
    if (!together.some(notice => notice.id === entry.id)) return { done: true };
    const summarised = together.length > maxSeparateAfterQuiet;
    const message = summarised ? summaryMessage(together.map(notice => notice.message), this.options.baseUrl) : entry.message;
    const outcome: SendOutcome = await channel.send(this.options.arrived ? traceable(message) : message, target).catch((error: Error) => ({ kind: 'retry' as const, reason: String(error?.message ?? 'send_failed').slice(0, 64) }));
    const attempts = entry.attempts + 1;
    if (outcome.kind === 'delivered') {
      const notices = summarised ? together : [entry];
      if (message.trigger !== 'test' && !notices.some(notice => this.store.arrived(user.id, notice.dedupeKey).length)) this.options.arrived?.(user, message.trigger);
      for (const notice of notices) this.store.settle(notice.id, 'delivered', iso, { attempts: notice.attempts + 1, lastError: '' });
      this.remember(notices.map(notice => notice.message), target.id, iso);
      if (outcome.receipt && notices.some(notice => canEnd(notice.message))) this.store.show({ userId: user.id, channel: channel.id, targetId: target.id, receipt: outcome.receipt, message, noticeIds: notices.map(notice => notice.id) }, iso);
      this.store.retryNow(target.id, iso);
      return { done: true };
    }
    if (outcome.kind === 'gone') {
      this.store.settle(entry.id, 'dropped', iso, { attempts, lastError: outcome.reason });
      this.store.deleteTarget(target.id);
      return { done: true };
    }
    if (outcome.kind === 'failed' || attempts > retrySchedule.length) { this.store.settle(entry.id, 'dead', iso, { attempts, lastError: outcome.reason }); return { dead: outcome.reason }; }
    const wait = Math.max(retrySchedule[attempts - 1], (outcome.kind === 'retry' ? outcome.retryAfterMs : undefined) ?? 0);
    this.store.settle(entry.id, 'pending', iso, { attempts, lastError: outcome.reason, nextAt: new Date(at + wait).toISOString() });
    return { retry: outcome.reason, afterMs: wait };
  }

  /** Sends every due notice once, one at a time, through the job queue. Never in the demo. */
  async dispatch(): Promise<number> {
    if (this.options.demo || this.stopped) return 0;
    return this.jobs.drain(noticeJob, 50);
  }

  private async view(user: User): Promise<Record<string, unknown>> {
    const demo = this.options.demo === true;
    const [usable, silence, cover] = await Promise.all([this.usable(user), this.silence(user), this.cover(user)]);
    return {
      demo, triggers: triggers.filter(trigger => !trigger.administrators || user.role === 'admin'), readsNoTeam: this.options.readsNoTeam?.(user) ?? false,
      preferences: this.store.preferences(user.id),
      ...(silence ? { silence } : {}), ...(cover ? { cover } : {}),
      channels: this.registry.list().filter(channel => channel.missing || usable.has(channel.id)).map(channel => ({ id: channel.id, label: channel.label, available: usable.has(channel.id), ...(usable.has(channel.id) ? channel.describe(user.id) : channel.missing ? { missing: channel.missing } : {}) })),
      recent: this.store.recent(user.id, 20).map(entry => ({ id: entry.id, trigger: entry.message.trigger, title: entry.message.title, body: entry.message.body, route: entry.message.route ?? null, channel: entry.channel, state: entry.state, attempts: entry.attempts, createdAt: entry.createdAt, updatedAt: entry.updatedAt, nextAt: entry.nextAt, lastError: entry.lastError })),
    };
  }

  /**
   * Answers `/api/me/notifications` and below for the signed-in person: read and replace their preferences, forget
   * everything, send themselves a test notice, and each channel's own routes under `channels/<id>/`.
   */
  async route(user: User, method: string, path: string, readBody: () => Promise<unknown>): Promise<{ status: number; body: unknown }> {
    const rest = path.slice('/api/me/notifications'.length).split('/').filter(Boolean);
    const at = this.now();
    if (!rest.length && method === 'GET') return { status: 200, body: await this.view(user) };
    if (!rest.length && method === 'PUT') {
      const preferences = parsePreferences(await readBody(), [...await this.usable(user)]);
      for (const id of preferences.channels) this.registry.get(id)!.enable(user.id, at);
      const { away } = this.store.preferences(user.id);
      this.store.setPreferences(user.id, { ...preferences, ...(away ? { away } : {}) }, at);
      this.store.recheck(user.id, at);
      return { status: 200, body: await this.view(user) };
    }
    if (!rest.length && method === 'DELETE') {
      for (const channel of this.registry.list()) channel.forget?.(user.id);
      this.store.forget(user.id);
      return { status: 200, body: await this.view(user) };
    }
    if (rest.length === 1 && rest[0] === 'away' && (method === 'PUT' || method === 'DELETE')) {
      if (method === 'PUT') this.store.setPreferences(user.id, { ...this.store.preferences(user.id), away: parseAway(await readBody(), this.clock()) }, at);
      else this.endAway(user.id);
      return { status: 200, body: await this.view(user) };
    }
    if (rest.length === 1 && rest[0] === 'test' && method === 'POST') {
      if (this.options.demo) return { status: 200, body: { demo: true, queued: 0, message: 'The demo sends no notifications.' } };
      const preferences = this.store.preferences(user.id);
      const queued = this.queue([{ user, preferences, channels: await this.usable(user) }], `test:${at}`, testMessage(this.options.baseUrl));
      return { status: 202, body: { demo: false, queued } };
    }
    if (rest[0] === 'channels' && rest[1]) {
      const channel = this.registry.get(rest[1]);
      if (!channel?.route) return refuse(404, 'not_found', 'Unknown notification channel.');
      const answer = await channel.route(user.id, method, rest.slice(2), readBody, at);
      return { status: answer.status, body: { ...await this.view(user), result: answer.body } };
    }
    return refuse(rest.length ? 404 : 405, rest.length ? 'not_found' : 'method', rest.length ? 'Unknown notifications route.' : 'Unsupported method.');
  }

  /** Whether `path` is a channel's public route, which its provider calls without an Unfold sign-in. */
  handlesPublic(path: string): boolean { return path.startsWith(publicPrefix); }

  /**
   * Answers `/api/notifications/channels/<id>/…`, which a channel's provider calls without an Unfold sign-in, such
   * as Slack's signed interactions. Each channel verifies its provider itself. Not found in the demo.
   */
  async publicRoute(method: string, path: string, headers: Record<string, string | string[] | undefined>, rawBody: Buffer): Promise<{ status: number; body: unknown }> {
    const [id, ...rest] = path.slice(publicPrefix.length).split('/').filter(Boolean);
    const channel = id ? this.registry.get(id) : undefined;
    if (!channel?.publicRoute) return refuse(404, 'not_found', 'Unknown notification channel.');
    if (method !== 'POST') return refuse(405, 'method', 'A channel provider posts to this route.');
    if (this.options.demo || !channel.available()) return refuse(404, 'not_found', 'Unknown notification channel.');
    const allowed = async (userId: string) => {
      const user = this.userOf(userId);
      return Boolean(user) && (await this.usable(user!)).has(channel.id);
    };
    return channel.publicRoute({ method, rest, headers, rawBody, at: this.now() }, { allowed });
  }
}

function noticeItem(id: string, facts: WorkItemFacts | undefined): NoticeWorkItem {
  const item = facts?.workItem;
  return item ? { id, title: item.title, team: item.team, provider: item.provider, externalId: item.externalId, url: item.url, ...(reasonOf(facts) === 'nothing_changed' ? { answered: true as const } : {}) } : { id, title: '' };
}
