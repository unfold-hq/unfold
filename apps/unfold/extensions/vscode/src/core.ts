/** A status tone from the browser's design system. Accent blue is not a tone: it is reserved for interaction. */
export type Tone = 'neutral' | 'live' | 'attention' | 'review' | 'success' | 'danger' | 'severe';

/** How one state reads everywhere: a label, a tone and a glyph name from `public/core/states.js`. */
export type StateMeta = { key: string; label: string; tone: Tone; glyph: string; heading?: string; description?: string; live?: boolean; short?: string };

/** Why a Work Item waits on a person, as `public/core/reasons.js` derives it. */
export type Reason = { code: string; chip: string; sentence: string; fix: string; requeue: string; action: string; tone: Tone; glyph: string; headline?: string | null };

/** A Work Item as far as the reason derivation reads it. */
export type ReasonInput = { state: string; provider?: string; url?: string; closeReason?: string | null; attempts?: number; infraFailures?: number; latestShift?: { closeReason?: string; closedAt?: string | null } | null };

/** The browser's shared vocabulary and formatter, loaded from the copies `scripts/sync-core.mjs` ships in `media/core/`. */
export type Core = {
  workItemState(key: string): StateMeta;
  displayState(item: { state?: string; provider?: string; latestShift?: object | null; attempts?: number }, events?: { action: string; id?: string }[]): string;
  runOutcome(key: string | null | undefined): StateMeta | null;
  verdict(key: string | null | undefined): StateMeta;
  failureReason(key: string | null | undefined): (StateMeta & { cause?: string; next?: string; infra?: boolean }) | null;
  playState(key: string): StateMeta;
  ciState(key: string | null | undefined): StateMeta | null;
  humanReview(key: string): StateMeta;
  listReason(item: ReasonInput, options?: { demo?: boolean }): Reason | null;
  detailReason(detail: unknown): (Reason & { variant: string | null; headline: string | null; run: { id: string; role: string; round: number; text: string } | null }) | null;
  money(value: unknown): string;
  moneyExact(value: unknown): string;
  count(value: unknown): string;
  dateTime(value: unknown): string;
  time(value: unknown, options?: { seconds?: boolean }): string;
  relative(value: unknown, now?: number): string;
  duration(seconds: unknown): string;
  notReported: string;
  checkoutTarget(detail: unknown, card?: unknown): CheckoutTarget | null;
  checkoutCommand(branch: string, remote?: string, repo?: string): string;
  worktreeFolder(clone: string, branch: string): string;
  checkoutableBranch(name: unknown): boolean;
  elapsedClock(seconds: number | null | undefined): string;
  agentHostAuthority(address: string): string;
  agentsWindowSessionLink(options: { protocol?: string; session: string; address: string; registered?: boolean }): string;
  waitingQuestions(detail: unknown): WaitingQuestionShape[];
  waitingQuestion(detail: unknown, reason: unknown): WaitingQuestionShape | null;
  answerNote(question: { text: string; role?: string; round?: number | null }, answer: string): string;
  writeError(value: unknown, limit: number, empty: string): string;
  answerLimit: number;
  resumeOffer(detail: unknown): { shiftId: string; askedRound: number; fromRound: number; roundCapUsd: number; poolUsd: number; ready: boolean; waitingQuestionIds: string[]; readyAfter(answered: string[]): boolean } | null;
};

/** A question a stopped Work Item waits on a person for, as `public/core/blackboard.js` reads it. */
export type WaitingQuestionShape = { id: string; text: string; typed: boolean; runId: string; role: string; round: number | null; at: string | null };

/** The branch a Work Item's change is on and the repository it belongs to, as `public/core/checkout.js` reads them. */
export type CheckoutTarget = { branch: string; owner: string; repo: string; baseBranch: string };

/** Loads the shared modules from `base`, a directory URL that holds `states.js`, `format.js`, `reasons.js`, `blackboard.js`, `checkout.js` and `agents-window.js`. */
export async function loadCore(base: string | URL): Promise<Core> {
  const directory = String(base).endsWith('/') ? String(base) : `${base}/`;
  const [states, format, reasons, checkout, agentsWindow, blackboard] = await Promise.all(['states.js', 'format.js', 'reasons.js', 'checkout.js', 'agents-window.js', 'blackboard.js'].map(name => import(new URL(name, directory).href)));
  return {
    workItemState: states.workItemState, displayState: states.displayState, runOutcome: states.runOutcome, verdict: states.verdict, failureReason: states.failureReason,
    playState: states.playState, ciState: states.ciState, humanReview: states.humanReview,
    listReason: reasons.listReason, detailReason: reasons.detailReason,
    money: format.money, moneyExact: format.moneyExact, count: format.count, dateTime: format.dateTime, time: format.time, relative: format.relative, duration: format.duration, elapsedClock: format.elapsedClock, notReported: format.notReported,
    checkoutTarget: checkout.checkoutTarget, checkoutCommand: checkout.checkoutCommand, worktreeFolder: checkout.worktreeFolder, checkoutableBranch: checkout.checkoutableBranch,
    agentHostAuthority: agentsWindow.agentHostAuthority, agentsWindowSessionLink: agentsWindow.agentsWindowSessionLink,
    waitingQuestions: blackboard.waitingQuestions, waitingQuestion: blackboard.waitingQuestion, answerNote: blackboard.answerNote, writeError: blackboard.writeError, answerLimit: blackboard.answerLimit, resumeOffer: blackboard.resumeOffer,
  };
}
