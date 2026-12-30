import type { Core } from './core.js';
import type { PloegNow, PloegNowItem } from './ploeg-types.js';
import type { describeRun, nowGroup } from './now.js';

/** The Now rules this module reads, passed in so it loads without the rest of the extension. */
export type NowRules = { nowGroup: typeof nowGroup; describeRun: typeof describeRun };

/** What a button or link opens: one Work Item, or Now. */
export type Target = { kind: 'workItem'; id: string; title: string } | { kind: 'now' };

/** How many things wait on the person, and the first of each kind, as Now lists them. */
export type Waiting = { needs: number; review: number; firstNeeds?: Target; firstReview?: Target };

/** What was spent today as far as the extension reads it: settled by Runs that finished today plus observed so far in running Runs. */
export type TodaySpend = { status: 'demo' } | { status: 'unknown' } | { status: 'amount'; settledUsd: number; observedUsd: number; partial: boolean };

export type Severity = 'info' | 'warning';

/** The notice above the chat input: what it says, how serious it is, and the one button it offers. */
export type Notice = { severity: Severity; message: string; description: string | undefined; action: { label: string; target: Target } };

function itemTarget(item: PloegNowItem): Target {
  return { kind: 'workItem', id: item.id, title: item.title || `Work Item ${item.id}` };
}

/** Counts what needs the person and what is ready for their review. */
export function waitingOn(rules: NowRules, now: PloegNow | undefined): Waiting {
  const items = now?.waiting ?? [];
  const needs = items.filter(item => rules.nowGroup(item) === 'needs');
  const review = items.filter(item => rules.nowGroup(item) === 'review');
  return { needs: needs.length, review: review.length, ...(needs[0] ? { firstNeeds: itemTarget(needs[0]) } : {}), ...(review[0] ? { firstReview: itemTarget(review[0]) } : {}) };
}

const isAmount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function startOfDay(at: Date): number {
  return new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();
}

/** Today's spend from the Runs Ploeg's Now lists. A demo spends nothing; a list Ploeg cut short, an unread list or a Run without an amount makes the sum a lower bound. */
export function todaySpend(now: PloegNow | undefined, demo: boolean, at = new Date()): TodaySpend {
  if (demo || now?.demo) return { status: 'demo' };
  if (!now) return { status: 'unknown' };
  const start = startOfDay(at);
  const finishedToday = now.recent.filter(run => run.finishedAt && Date.parse(run.finishedAt) >= start);
  const settled = finishedToday.filter(run => isAmount(run.settledUsd));
  const observed = now.running.filter(run => isAmount(run.observedUsd));
  if (!settled.length && !observed.length && (now.errors.recent || now.errors.running)) return { status: 'unknown' };
  const partial = Boolean(now.recentTruncated || now.runningTruncated || now.errors.recent || now.errors.running) || settled.length < finishedToday.length || observed.length < now.running.length;
  return { status: 'amount', settledUsd: settled.reduce((sum, run) => sum + (run.settledUsd ?? 0), 0), observedUsd: observed.reduce((sum, run) => sum + (run.observedUsd ?? 0), 0), partial };
}

/** The few words for today's spend, such as `US$ 4,10 today`, or '' when it is not known. */
export function spendWords(core: Core, spend: TodaySpend): string {
  if (spend.status === 'demo') return 'demo, no spend';
  if (spend.status === 'unknown') return '';
  return `${spend.partial ? 'at least ' : ''}${core.money(spend.settledUsd + spend.observedUsd)} today`;
}

export function needsWords(count: number): string { return `${count} need${count === 1 ? 's' : ''} you`; }
export function reviewWords(count: number): string { return `${count} ready for review`; }

const demoDescription = 'Demo workbench: illustrative records, no model calls or spend.';

function actionFor(target: Target, review: boolean): { label: string; target: Target } {
  if (target.kind === 'now') return { label: 'Open Now', target };
  return { label: review ? 'Review Work Item' : 'Open Work Item', target };
}

/** The notice above the chat input, or undefined when nothing waits. Needing the person warns, and only reviews inform. The button opens the one thing that waits, or Now when there are several. */
export function whatWaitsNotice(waiting: Waiting, demo: boolean): Notice | undefined {
  const parts = [waiting.needs ? needsWords(waiting.needs) : '', waiting.review ? reviewWords(waiting.review) : ''].filter(Boolean);
  if (!parts.length) return undefined;
  const only = waiting.needs + waiting.review === 1 ? waiting.firstNeeds ?? waiting.firstReview : undefined;
  return { severity: waiting.needs ? 'warning' : 'info', message: parts.join(' · '), description: demo ? demoDescription : undefined, action: actionFor(only ?? { kind: 'now' }, Boolean(only && waiting.review === 1)) };
}

/** The command a target runs, with its arguments, as the Now rows and the notice button use them. */
export function targetCommand(target: Target): { command: string; arguments: unknown[] } {
  if (target.kind === 'workItem') return { command: 'unfold.openWorkItem', arguments: [{ id: target.id, title: target.title }] };
  return { command: 'unfold.now.focus', arguments: [] };
}

/** The commands a Now summary line may run from its links. */
export const glanceCommands = ['unfold.openWorkItem', 'unfold.openNow'] as const;

/** Escapes text for Markdown, so a title cannot add links, emphasis or HTML. */
export function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_{}[\]()#+\-.!<>|~&$]/g, match => `\\${match}`);
}

function commandLink(text: string, target: Target): string {
  const { command, arguments: args } = targetCommand(target);
  return `[${escapeMarkdown(text)}](command:${command}${args.length ? `?${encodeURIComponent(JSON.stringify(args))}` : ''})`;
}

function groupLink(text: string, count: number, first: Target | undefined): string {
  return count === 1 && first ? commandLink(text, first) : `[${escapeMarkdown(text)}](command:unfold.openNow)`;
}

/** The Markdown line at the top of Now, such as `3 ready for review · 2 need you · US$ 4,10 today`, followed by the line Now already shows. A count links to its one Work Item, or to the full Now page when there are several. */
export function glanceMessage(core: Core, waiting: Waiting, spend: TodaySpend, existing: string): string {
  const parts = [
    waiting.review ? groupLink(reviewWords(waiting.review), waiting.review, waiting.firstReview) : '',
    waiting.needs ? groupLink(needsWords(waiting.needs), waiting.needs, waiting.firstNeeds) : '',
    !waiting.review && !waiting.needs ? 'Nothing waits on you' : '',
    escapeMarkdown(spendWords(core, spend)),
  ].filter(Boolean);
  return [parts.join(' · '), existing ? escapeMarkdown(existing) : ''].filter(Boolean).join('\n\n');
}

/** The Markdown label of a Now row: the title in bold when the row needs the person or waits for their review, as written otherwise. A tree label renders only emphasis that wraps the whole string and shows everything inside it literally, so the title is not escaped. */
export function decisiveLabel(title: string, decisive: boolean): string {
  return decisive ? `**${title}**` : title;
}

/** The status bar hover, read when it opens: what waits, each running Run with its Role, time and cost so far, and today's spend. */
export function statusHover(core: Core, rules: NowRules, now: PloegNow | undefined, options: { demo: boolean; origin: string; at?: number }): string {
  const at = options.at ?? Date.now();
  const waiting = waitingOn(rules, now);
  const demo = options.demo || Boolean(now?.demo);
  const counts = [waiting.review ? reviewWords(waiting.review) : '', waiting.needs ? needsWords(waiting.needs) : ''].filter(Boolean).join(' · ') || 'Nothing waits on you';
  const running = (now?.running ?? []).map(run => { const text = rules.describeRun(core, run, demo, at); return `- **${escapeMarkdown(text.label)}**: ${escapeMarkdown(text.description)}`; });
  const spend = spendWords(core, todaySpend(now, demo, new Date(at)));
  return [
    `**${escapeMarkdown(counts)}**`,
    running.length ? `Running now:\n\n${running.join('\n')}` : 'Nothing runs now.',
    spend ? `Spend: ${escapeMarkdown(spend)}${demo ? '' : ' (settled by Runs that finished today, plus observed so far in running Runs)'}` : 'Spend today: not reported.',
    escapeMarkdown(`${options.origin}${demo ? ' · demo workbench, no model calls or spend' : ''}`),
  ].join('\n\n');
}

/** What the chat status menu shows for Unfold: how many things need the person and today's spend, then what is ready for review. */
export function chatStatus(core: Core, waiting: Waiting, spend: TodaySpend, demo: boolean): { description: string; detail: string | undefined; tooltip: string } {
  const spent = spendWords(core, spend);
  const description = [waiting.needs ? needsWords(waiting.needs) : 'Nothing needs you', spent].filter(Boolean).join(' · ');
  const detail = waiting.review ? reviewWords(waiting.review) : undefined;
  return { description, detail, tooltip: demo ? demoDescription : 'Spend today is settled by Runs that finished today, plus what running Runs observed so far.' };
}
