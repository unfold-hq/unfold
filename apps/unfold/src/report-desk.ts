import type { PloegClient } from './ploeg.ts';
import type { ReportContext, ReportImpact, ReportKind, ReportProgress } from './reports.ts';
import type { Store, StoredReport, StoredReportDesk, StoredReportNote, StoredReportWork } from './store.ts';
import type { User } from './types.ts';
import { ReportError } from './report-error.ts';
import type { WaitingReport } from './notify/report-notices.ts';

const maxAnswer = 4000;
const inboxLimit = 100;
const workLimit = 50;
const workGapMs = 30_000;
const quietMs = 14 * 24 * 3_600_000;

/** What Ploeg says about the Work Item a report became: its state and the pull request that carries it, when there is one. */
export type ReportWorkState = { state: string; fix?: StoredReportWork['fix'] };
/**
 * How Unfold reads the Work Item a report became: `seenBy` as one person, which refuses a Work Item they cannot see, and
 * `follow` with the installation's own credential, or as `user` where Ploeg offers no delivery facts.
 */
export type ReportWorkReader = { seenBy(user: User, id: string): Promise<ReportWorkState>; follow(id: string, user?: User): Promise<ReportWorkState | undefined> };
/** What the navigation and Now show an administrator about the reports no tracker took. */
export type DeskCounts = { waiting: number; total: number; next: { id: string; title: string; reporter: string; mine: boolean; impact?: ReportImpact; waitingSince: string }[] };
/** A Work Item someone started from a report. */
export type StartedWork = { id: string } & ReportWorkState;
/** What Unfold keeps about a report no tracker took: who opened it, the work it became, how it ended, and what people wrote. */
export type DeskState = { desk: StoredReportDesk; notes: StoredReportNote[] };
/** What someone at the desk, or the reporter, does with a report: answer it, close it as done or declined, or open it again. */
export type DeskAnswer = { text?: unknown; outcome?: unknown };
/** One report as the Reports page shows it to an administrator: who reported it, what they said and marked, and what was done with it. */
export type DeskReport = {
  id: string; title: string; status: StoredReport['status']; kind: ReportKind; impact?: ReportImpact; createdAt: string; reporter: string; mine: boolean;
  happened: string; expected: string; page: { route?: string; workItemId?: number; marked: string[]; pointedAt?: string }; screenshot: boolean;
  stage: ReportProgress['stage']; words: string; waiting: boolean; waitingSince?: string; seenBy?: string; refusal?: string;
  work?: { id: string; state: string; ended: boolean; startedBy: string; fix?: StoredReportWork['fix'] }; outcome?: StoredReportDesk['outcome']; closedAt?: string;
  notes: { author: string; text: string; at: string; fromReporter: boolean }[];
};

/** The Work Item a report became as people read it, with whether that work is over. */
export const reportWork = ({ id, state, startedBy, fix, ...rest }: StoredReportWork): NonNullable<DeskReport['work']> => ({ id, state, ended: over({ id, state, startedBy, fix, ...rest }), startedBy, ...(fix ? { fix } : {}) });

const byReporter = (report: StoredReport, note: StoredReportNote): boolean => note.userId === report.userId;
const lastAt = (notes: StoredReportNote[]): string => notes.at(-1)?.at ?? '';
const ended = (work: StoredReportWork): boolean => work.state === 'done' || work.fix?.merged === true;
const over = (work: StoredReportWork): boolean => ended(work) || work.state === 'withdrawn';
const closedByTime = ({ desk, notes }: DeskState): boolean => Boolean(desk.closedAt && desk.work && ended(desk.work) && lastAt(notes) <= desk.work.changedAt && Date.parse(desk.closedAt) - Date.parse(desk.work.changedAt) >= quietMs);

/** Whether a report is answered in Unfold itself, because no tracker holds it. */
export const keptInUnfold = (report: Pick<StoredReport, 'status'>): boolean => report.status === 'kept' || report.status === 'failed';

/**
 * Since when someone has to act on a report, or undefined when nobody does. A report waits from the first thing its
 * reporter wrote that nobody answered yet, by a word or by starting work, and again when that work stops without a
 * result. Asking once more does not make it younger.
 */
export function waitsSince(report: StoredReport, { desk, notes }: DeskState): string | undefined {
  if (!keptInUnfold(report) || desk.outcome) return undefined;
  const answered = [lastAt(notes.filter(note => !byReporter(report, note))), desk.work?.startedAt ?? ''].sort().at(-1)!;
  const unanswered = [report.createdAt, ...notes.filter(note => byReporter(report, note)).map(note => note.at)].find(at => at > answered);
  return unanswered ?? (desk.work?.state === 'withdrawn' && desk.work.changedAt > answered ? desk.work.changedAt : undefined);
}

/** What the marks on the screenshot point at, one line for each. A report from before marks had numbers kept them in one line. */
export const markedOn = ({ marks, element }: ReportContext): string[] => marks ?? (element ? [element] : []);

/** `marked`, and beside it the retired `pointedAt` that says the same in one line, until the minor after the stable release that warns about it. */
export function pointedOut(context: ReportContext): { marked: string[]; pointedAt?: string } {
  const marked = markedOn(context);
  return { marked, ...(marked.length ? { pointedAt: marked.join('; ') } : {}) };
}

function workWords(work: StoredReportWork): Pick<ReportProgress, 'stage' | 'words'> {
  if (work.fix?.merged) return { stage: 'fix-merged', words: 'Merged. Is it there now?' };
  if (work.state === 'done') return { stage: 'fix-merged', words: 'Finished. Is it there now?' };
  if (work.state === 'awaiting_review') return { stage: 'fix-coming', words: 'Waits for a review' };
  if (work.state === 'needs_human' || work.state === 'stale') return { stage: 'fix-coming', words: 'The agents need a person' };
  if (work.state === 'withdrawn') return { stage: 'looking', words: 'The work was stopped' };
  return { stage: 'fix-coming', words: work.state === 'leased' ? 'An agent works on it' : 'Waits for an agent' };
}

/**
 * Where a report no tracker took stands, in words for its reporter, or for someone who `administers` this Unfold and so
 * is the one it waits for. `changedAt` is the latest thing worth telling the reporter: an answer, that it became work,
 * that the work ended, or that someone closed the report. A report Unfold closed because nobody wrote for two weeks is
 * no news.
 */
export function deskProgress(report: StoredReport, state: DeskState, administers = false): ReportProgress {
  const { desk, notes } = state;
  const answers = notes.filter(note => !byReporter(report, note));
  const work = desk.work;
  const news = [lastAt(answers), closedByTime(state) ? undefined : desk.closedAt, work?.startedAt, work && over(work) ? work.changedAt : undefined].filter((value): value is string => Boolean(value)).sort().at(-1);
  const progress = (stage: ReportProgress['stage'], words: string): ReportProgress => ({ stage, words, ...(news ? { changedAt: news } : {}) });
  if (desk.outcome === 'done') return progress('fixed', 'Done');
  if (desk.outcome === 'declined') return progress('not-planned', 'Will not happen');
  const said = lastAt(notes);
  if (work && !(said > work.changedAt && over(work))) {
    const { stage, words } = workWords(work);
    return progress(stage, words);
  }
  if (answers.length && lastAt(answers) === said) return progress('replied', `${answers.at(-1)!.author} answered`);
  if (answers.length || work) return progress('looking', 'Waits for an answer');
  if (desk.openedName) return progress('looking', `Seen by ${desk.openedName}`);
  const waits = administers ? 'Waits for an answer' : 'Waits for an administrator';
  if (report.status === 'failed') return progress('not-filed', `The tracker refused it. ${waits}`);
  return progress('kept', waits);
}

/** Where a report in a tracker stands once it became work: as Ploeg tells it, for as long as the ticket says no more than that somebody has it. */
export function ticketProgress(progress: ReportProgress, work?: StoredReportWork): ReportProgress {
  if (!work || work.state === 'withdrawn' || (progress.stage !== 'got-it' && progress.stage !== 'looking')) return progress;
  if (ended(work)) return { ...progress, stage: 'fix-merged', words: work.fix?.merged ? 'Fix merged' : 'The work is finished' };
  return { ...progress, ...workWords(work) };
}

type PloegReads = Pick<PloegClient, 'isDemo' | 'factsSupported' | 'workItemFacts' | 'detail'>;

/** Reads Work Items for reports: as the person sees one, and with Ploeg's delivery facts to follow one nobody is looking at. */
export function reportWorkReader(ploeg: PloegReads): ReportWorkReader {
  const seenBy = async (user: User, id: string): Promise<ReportWorkState> => {
    const { item } = await ploeg.detail(user, id, true);
    const pull = item.pullRequest;
    return { state: item.state, ...(pull ? { fix: { number: String(pull.number ?? ''), url: pull.url, merged: Boolean(pull.mergedAt) } } : {}) };
  };
  const follow = async (id: string, user?: User): Promise<ReportWorkState | undefined> => {
    if (ploeg.isDemo || !await ploeg.factsSupported()) return user && seenBy(user, id);
    const facts = await ploeg.workItemFacts(id, true);
    const pull = facts.pullRequests.slice().sort((a, b) => Number(b.state === 'merged') - Number(a.state === 'merged') || b.number - a.number)[0];
    return { state: facts.workItem.state, ...(pull ? { fix: { number: String(pull.number), url: pull.url, merged: pull.state === 'merged' } } : {}) };
  };
  return { seenBy, follow };
}

/**
 * Unfold's own list of the reports no tracker took: kept because none is set up, or refused for good. The people who
 * administer Unfold read, answer and close them, and start work on them; the reporter follows and answers from Report a
 * problem.
 */
export class ReportDesk {
  private readonly store: Store;
  private readonly now: () => Date;
  private readonly readWork: ReportWorkReader | undefined;
  private readonly askedAt = new Map<string, number>();

  constructor(store: Store, now: () => Date, readWork?: ReportWorkReader) {
    this.store = store;
    this.now = now;
    this.readWork = readWork;
  }

  /** What Unfold keeps about one report. */
  state(id: string): DeskState {
    return { desk: this.store.reportDesk(id), notes: this.store.reportNotes(id) };
  }

  private waitingOf(reports: StoredReport[]): { report: StoredReport; since: string }[] {
    return reports.flatMap(report => { const since = waitsSince(report, this.state(report.id)); return since ? [{ report, since }] : []; }).sort((a, b) => a.since.localeCompare(b.since));
  }

  /** The reports somebody still has to act on, the longest wait first, as the notifier reads them. */
  waiting(): WaitingReport[] {
    return this.waitingOf(this.store.keptReports(inboxLimit)).map(({ report, since }) => ({ id: report.id, title: report.title, reporterId: report.userId, since, blocks: report.body.impact === 'blocks' }));
  }

  /** How many reports no tracker took there are, how many wait for someone, and the three that wait longest. */
  counts(user: User): DeskCounts {
    const reports = this.store.keptReports(inboxLimit);
    const waiting = this.waitingOf(reports);
    return {
      waiting: waiting.length, total: reports.length,
      next: waiting.slice(0, 3).map(({ report, since }) => ({ id: report.id, title: report.title, reporter: this.reporter(report), mine: report.userId === user.id, ...(report.body.impact ? { impact: report.body.impact as ReportImpact } : {}), waitingSince: since })),
    };
  }

  /** Who made a report, by name. */
  reporter(report: StoredReport): string { return this.store.getUser(report.userId)?.name ?? 'Someone who left'; }

  /** The reports no tracker took: the longest waiting first, then the rest, newest first. */
  inbox(user: User): DeskReport[] {
    const reports = this.store.keptReports(inboxLimit).map(report => this.view(user, report));
    return reports.sort((a, b) => Number(b.waiting) - Number(a.waiting) || (a.waiting && b.waiting ? a.waitingSince!.localeCompare(b.waitingSince!) : 0));
  }

  /** One report as the Reports page shows it. */
  view(user: User, report: StoredReport): DeskReport {
    const state = this.state(report.id);
    const { desk, notes } = state;
    const context = report.body.context as ReportContext;
    const { route, workItemId } = context;
    const since = waitsSince(report, state);
    const { stage, words } = deskProgress(report, state, user.role === 'admin');
    return {
      id: report.id, title: report.title, status: report.status, kind: report.body.kind as ReportKind, ...(report.body.impact ? { impact: report.body.impact as ReportImpact } : {}),
      createdAt: report.createdAt, reporter: this.reporter(report), mine: report.userId === user.id,
      happened: String(report.body.happened ?? ''), expected: String(report.body.expected ?? ''),
      page: { ...(route ? { route } : {}), ...(workItemId !== undefined ? { workItemId } : {}), ...pointedOut(context) },
      screenshot: this.store.hasReportFile(report.id, 'screenshot.png'), stage, words, waiting: Boolean(since), ...(since ? { waitingSince: since } : {}),
      ...(desk.openedName ? { seenBy: desk.openedName } : {}), ...(report.status === 'failed' && report.lastError ? { refusal: report.lastError } : {}),
      ...(desk.work ? { work: reportWork(desk.work) } : {}),
      ...(desk.outcome ? { outcome: desk.outcome, closedAt: desk.closedAt } : {}),
      notes: notes.map(note => ({ author: note.author, text: note.text, at: note.at, fromReporter: byReporter(report, note) })),
    };
  }

  /** Remembers the first person other than its reporter who opened a report, so the reporter reads who saw it. */
  opened(user: User, report: StoredReport): void {
    const { desk } = this.state(report.id);
    if (desk.openedBy || user.id === report.userId) return;
    this.store.saveReportDesk(report.id, { ...desk, openedAt: this.moment(), openedBy: user.id, openedName: user.name });
  }

  /**
   * Adds an answer, closes the report or opens it again. Declining says why, because the reporter reads it. The reporter
   * can close their own report as done; what they write on a closed one opens it again.
   */
  answer(user: User, report: StoredReport, { text, outcome }: DeskAnswer): void {
    const value = typeof text === 'string' ? text.replace(/\r\n?/g, '\n').trim() : '';
    if (outcome !== undefined && outcome !== 'done' && outcome !== 'declined' && outcome !== 'open') throw new ReportError(422, 'report_outcome_invalid', 'A report ends as done or declined, or is open again.');
    if (!value && outcome === undefined) throw new ReportError(422, 'report_field_missing', 'Write an answer first.');
    if (!value && outcome === 'declined') throw new ReportError(422, 'report_field_missing', 'Say why it will not happen. The reporter reads it.');
    if (value.length > maxAnswer) throw new ReportError(422, 'report_field_too_long', `An answer is at most ${maxAnswer} characters.`);
    const at = this.moment();
    const { desk } = this.state(report.id);
    if (value) this.store.addReportNote(report.id, { userId: user.id, author: user.name, text: value, at });
    const reopens = outcome === 'open' || (outcome === undefined && user.id === report.userId);
    if (outcome === 'done' || outcome === 'declined') this.store.saveReportDesk(report.id, { ...desk, outcome, closedAt: at });
    else if (reopens && desk.outcome) this.store.saveReportDesk(report.id, { ...desk, outcome: undefined, closedAt: undefined });
    if (user.id === report.userId) this.store.markReportSeen(report.id, at);
  }

  /** Reads the Work Item a report became as the person sees it, and refuses one they cannot see. */
  async readable(user: User, workItemId: unknown): Promise<StartedWork> {
    if (typeof workItemId !== 'string' || !/^[1-9][0-9]{0,18}$/.test(workItemId)) throw new ReportError(422, 'report_work_invalid', 'Name the Work Item by its number.');
    if (!this.readWork) throw new ReportError(503, 'ploeg_unconfigured', 'This Unfold has no Ploeg, so a report cannot become work.');
    return { id: workItemId, ...await this.readWork.seenBy(user, workItemId) };
  }

  /** Links a report to the Work Item it became. */
  startedWork(user: User, report: StoredReport, { id, state, fix }: StartedWork): void {
    const at = this.moment();
    const { desk } = this.state(report.id);
    this.store.saveReportDesk(report.id, { ...desk, outcome: undefined, closedAt: undefined, work: { id, state, startedAt: at, changedAt: at, startedBy: user.name, ...(fix ? { fix } : {}) } });
    if (user.id === report.userId) this.store.markReportSeen(report.id, at);
  }

  /** Asks Ploeg again about the Work Items open reports became, each at most every 30 seconds and no longer once it ended. */
  async followWork(user?: User): Promise<void> {
    if (!this.readWork) return;
    const now = this.now().getTime();
    const due = this.store.reportsAtWork(workLimit).filter(({ id, work }) => !ended(work) && now - (this.askedAt.get(id) ?? 0) >= workGapMs);
    await Promise.all(due.map(async ({ id, work }) => {
      this.askedAt.set(id, now);
      const latest = await this.readWork!.follow(work.id, user).catch(() => undefined);
      if (!latest || (latest.state === work.state && latest.fix?.url === work.fix?.url && latest.fix?.merged === work.fix?.merged)) return;
      const { desk } = this.state(id);
      if (desk.work?.id === work.id) this.store.saveReportDesk(id, { ...desk, work: { ...desk.work, state: latest.state, changedAt: this.moment(), fix: latest.fix } });
    }));
  }

  /**
   * Closes a report as done when its work ended two weeks ago and nobody wrote since. The reporter was asked whether it
   * is there now; without this an unanswered question would keep the report and its screenshot for good.
   */
  settleQuiet(): void {
    const before = new Date(this.now().getTime() - quietMs).toISOString();
    for (const { id, work } of this.store.reportsAtWork(workLimit)) {
      if (!ended(work) || work.changedAt > before) continue;
      const { desk, notes } = this.state(id);
      if (lastAt(notes) <= work.changedAt) this.store.saveReportDesk(id, { ...desk, outcome: 'done', closedAt: this.moment() });
    }
  }

  private moment(): string { return this.now().toISOString(); }
}
