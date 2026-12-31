import { ownBranchCommand, shellQuote } from './checkout.js';
import { ownWorkOf } from './own-work.js';
import { informationOnly, latestReportLine, openQuestionsLine, plainText } from './work-brief.js';

export { shellQuote };

const amount = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** The branch Ploeg's work on a Work Item lives on: its latest attempt's branch, or '' when no attempt opened one. */
export function workItemBranch(detail) {
  const shifts = [detail.item?.latestShift, ...(detail.shifts ?? [])].filter(Boolean);
  return shifts.find(shift => shift.branch)?.branch ?? '';
}

/**
 * The first prompt for a person who takes a Work Item over in their own Claude Code: its title, what the latest Run
 * reported, and the questions that still wait for a person. Tracker and agent text, so it is marked as such.
 */
export function takeOverBrief(detail) {
  const own = ownWorkOf(detail.item);
  if (own) return [
    `I do Unfold Work Item ${detail.item.id} myself: ${plainText(detail.item.title, 200)}.`,
    latestReportLine(detail),
    openQuestionsLine(detail),
    `${informationOnly} ${own.pullRequest ? 'Read the branch and the pull request, then tell me what is left.' : 'Read the task and the code it touches, then tell me how you would do it before you change anything.'}`,
  ].filter(Boolean).join('\n');
  return [
    `I am taking over Unfold Work Item ${detail.item.id} from Ploeg: ${plainText(detail.item.title, 200)}.`,
    latestReportLine(detail) || 'No Run has reported yet.',
    openQuestionsLine(detail),
    `${informationOnly} Read the branch and the pull request, then tell me where it stands and what you would do next.`,
  ].filter(Boolean).join('\n');
}

/**
 * The command that continues a Work Item in the person's own Claude Code: fetch and switch to its branch, then start
 * Claude Code with `UNFOLD_WORK_ITEM` set so the plugin links the session, and the brief as the first prompt. Without a
 * branch it only starts the linked session. Work a person does themselves continues on their branch, which is made
 * from the base branch while it is not on the forge yet.
 */
export function takeOverCommand(detail) {
  const own = ownWorkOf(detail.item);
  const base = detail.item.target?.baseBranch;
  if (own && !own.pullRequest && base) return `${ownBranchCommand(own.branch, base)} && ${linkedStart(detail)}`;
  const branch = own?.branch ?? workItemBranch(detail);
  return branch ? `git fetch origin ${shellQuote(branch)} && git switch ${shellQuote(branch)} && ${linkedStart(detail)}` : linkedStart(detail);
}

const linkedStart = detail => `UNFOLD_WORK_ITEM=${shellQuote(detail.item.id)} claude ${shellQuote(takeOverBrief(detail))}`;

/** A linked session's API-price estimate: the higher of what the metrics store says now and what Unfold recorded, or null when neither is known. */
export function sessionEstimate(session) {
  const values = [session.telemetry?.costUsd, session.recordedUsage?.costUsd].filter(amount);
  return values.length ? Math.max(...values) : null;
}

/**
 * A Work Item's cost by source, never added together: what Ploeg metered over every attempt, and the API-price estimates
 * of the linked sessions whose telemetry the viewer may see, live or as Unfold recorded it. `untracked` counts linked sessions of harnesses that send no cost (only Claude Code
 * does), `hidden` Claude Code sessions whose cost only their owner or an administrator sees, and `unknown` those whose
 * telemetry had no cost.
 */
export function workCost(detail, linked) {
  const shifts = (detail.shifts?.length ? detail.shifts : [detail.item?.latestShift]).filter(Boolean);
  const spent = shifts.map(shift => shift.spentUsd).filter(amount);
  const ploegUsd = spent.length ? spent.reduce((sum, value) => sum + value, 0) : null;
  const all = linked?.sessions ?? [];
  const sessions = all.filter(session => (session.harness ?? 'claude-code') === 'claude-code');
  const seen = sessions.filter(session => session.telemetry || session.recordedUsage);
  const priced = seen.filter(session => sessionEstimate(session) !== null);
  const sessionsUsd = priced.length ? priced.reduce((sum, session) => sum + sessionEstimate(session), 0) : null;
  return { ploegUsd, sessionsUsd, sessions: all.length, priced: priced.length, untracked: all.length - sessions.length, hidden: sessions.length - seen.length, unknown: seen.length - priced.length };
}
