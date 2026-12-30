import { escape, safeUrl } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import * as format from '../../core/format.js';
import { waitingGroup, retryCaution } from '../../core/reasons.js';
import { siblingRequest } from '../../core/change-request.js';
import { workItemRef } from '../work/records.js';
import { taskChip } from '../../core/trackers.js';
import { blockerNames } from '../../core/blockers.js';
import { budgetSentence } from '../../core/budget-wait.js';
import { placeWord } from '../../core/queue-line.js';
import { roleWaitOf, roleWaitSentence } from '../../core/role-wait.js';
import { trackerReference } from '../../core/terms.js';
import { ownWorkOf, ownWorkWords } from '../../core/own-work.js';
import { amount, moment } from './reading.js';

const origins = { split: 'Split from', clarify: 'Clarifies', discovered: 'Found while working on' };
const kinds = { split: 'Split from other work.', clarify: 'Asks to clarify other work.', discovered: 'Found along the way.' };

export function joinDots(parts) {
  const shown = parts.filter(part => part && (typeof part === 'string' || part.html));
  if (!shown.length) return '';
  const item = part => typeof part === 'string' ? `<span>${part}</span>` : `<span class="${part.class}">${part.html}</span>`;
  return `<span class="now-facts"><span class="now-facts-list">${shown.map(item).join('')}</span></span>`;
}

/** The pull request or tracker link that `o` opens for a waiting Work Item, or null. */
export function openTarget(entry) {
  const pr = entry?.state === 'awaiting_review' ? safeUrl(entry.pullRequestUrl) : safeUrl(ownWorkOf(entry)?.pullRequest?.url);
  if (pr) return { href: pr, label: 'pull request' };
  const tracker = safeUrl(entry?.url);
  return tracker ? { href: tracker, label: 'task' } : null;
}

export function repository(target) {
  if (!target?.repo) return null;
  const full = target.owner ? `${target.owner}/${target.repo}` : target.repo;
  const title = target.baseBranch ? `${full}, base branch ${target.baseBranch}` : full;
  return { class: 'now-repo', html: `${icon('branch')}<span title="${escape(title)}">${escape(full)}</span>` };
}

export function reference(entry) {
  if (trackerReference(entry)) return `<span class="now-ref">${taskChip(entry, { link: false })}</span>`;
  return entry.externalId || entry.provider === 'ploeg' ? `<span class="now-ref">${escape(workItemRef(entry))}</span>` : '';
}

export function origin(entry) {
  if (entry.sourceTitle) return `${origins[entry.createdKind] || 'From'} “${entry.sourceTitle}”.`;
  return kinds[entry.createdKind] || '';
}

const questionClip = 180;

export function questionLine(entry) {
  const question = entry.question;
  if (!question?.text) return '';
  const who = question.beforeStart ? 'Ploeg' : question.role ? `The ${question.role}` : 'An agent';
  const shown = question.text.length > questionClip ? `${question.text.slice(0, questionClip - 1)}…` : question.text;
  return `<span class="now-why now-question" title="${escape(`${who} ${question.beforeStart === 'too_big' ? 'suggests' : question.typed ? 'asks' : 'needs'}: “${question.text}”`)}">${icon('help-circle')}<span data-private>${escape(`“${shown}”`)}</span></span>`;
}

const agentWords = (text, title) => text ? `<span class="now-why now-change" title="${title}"><span class="sr-only">The agent says: </span><span data-private>${escape(`“${text}”`)}</span></span>` : '';

const besideRows = {
  after: { lead: 'Goes in after', tail: '', glyph: 'alert', title: one => `${one ? 'It conflicts' : 'They conflict'} with this one. Merge ${one ? 'it' : 'them'} first; then this one has to be brought up to date.` },
  before: { lead: 'Goes in before', tail: '', glyph: 'branch', title: one => `${one ? 'It conflicts' : 'They conflict'} with this one. Once this one is in, the ${one ? 'other has' : 'others have'} to be brought up to date.` },
  unknown: { lead: 'Changes the same file as', tail: '', glyph: 'branch', title: one => `Merge one, and the ${one ? 'other' : 'others'} may conflict with it or no longer be needed.` },
  fits: { lead: 'Fits with', tail: ' in the same file', glyph: 'check', title: one => `Ploeg merged them on trial: ${one ? 'both' : 'they all'} go in in any order.` },
};

function sameFilesRow({ sameFiles = [], pullRequestUrl = '' }) {
  const order = Object.keys(besideRows).find(key => sameFiles.some(change => (change.order ?? 'unknown') === key));
  if (!order) return '';
  const those = sameFiles.filter(change => (change.order ?? 'unknown') === order);
  const row = besideRows[order];
  const others = those.length - 1;
  const request = ({ url, number }) => siblingRequest(url || pullRequestUrl, number).name;
  const names = those.map(change => change.title ? `“${change.title}”` : request(change));
  const title = `${row.title(!others)} Same files: ${those.map((change, index) => change.title ? `${names[index]} (${request(change)})` : names[index]).join(', ')}.`;
  return `<span class="now-why now-same-files" data-order="${order}" title="${escape(title)}">${icon(row.glyph)}<span>${row.lead} <span data-private>${escape(names[0])}</span>${others ? ` and ${format.plural(others, 'other')}` : ''}${row.tail}</span></span>`;
}

export function changeRow(entry) {
  if (entry.closeReason === 'nothing_changed') return agentWords(entry.change, escape('The agent’s own answer: nobody checked it.'));
  if (waitingGroup(entry) !== 'review') return '';
  const title = escape('The agent’s own account of its change: check it against the pull request.');
  const change = agentWords(entry.change, title) + sameFilesRow(entry);
  return entry.notDone ? `${change}<span class="now-why now-change now-not-done" title="${title}">${icon('alert')}<span><strong>Not done:</strong> <span data-private>${escape(entry.notDone)}</span></span></span>` : change;
}

export const lastFailureOf = (entry, context) => context.lastFailure?.get(String(entry.id)) ?? null;

export function lastRunLine(entry, context) {
  const last = context.lastFailure?.get(String(entry.id));
  if (!last || entry.question?.text) return '';
  const where = [last.role, last.round ? `Round ${last.round}` : ''].filter(Boolean).join(', ');
  const times = last.count > 1 ? ` · ${last.count} failed Runs lately` : '';
  const line = `<span class="now-why now-last-run">${icon('x-circle')}<span>Last Run: ${escape(last.label)}${where ? ` (${escape(where)})` : ''}${escape(times)}</span></span>`;
  const why = last.text ? `<span class="now-why now-wrap now-fail-why" data-private>${escape(last.text)}</span>` : '';
  return `${line}${why}`;
}

export function infraLine(entry, context, reason) {
  if (entry.question?.text || !context.retryHere || !reason?.requeue || waitingGroup(entry) !== 'needs') return '';
  const caution = retryCaution(reason, lastFailureOf(entry, context));
  return caution ? `<span class="now-why now-wrap now-infra-note">${escape(caution)}</span>` : '';
}

export function samePullRequestLine(entry) {
  const others = entry.samePullRequest ?? [];
  if (!others.length) return '';
  const names = new Intl.ListFormat('en').format(others.map(other => `#${other.id}`));
  return `<span class="now-why now-same-pull-request">${icon('pull-request')}<span>${escape(`Newest work on this pull request. Earlier: Work ${others.length === 1 ? 'Item' : 'Items'} ${names}.`)}</span></span>`;
}

export function leftoverLine(entry, context) {
  const run = context.leftover?.get(String(entry.id));
  if (!run) return '';
  const started = moment(run.startedAt);
  const shift = entry.latestShift;
  const held = shift && !shift.closedAt && amount(shift.reservedUsd) && shift.reservedUsd > 0 ? shift.reservedUsd : null;
  const who = [run.role, started === null ? '' : `started ${format.timeHtml(started, { now: context.now })}`].filter(Boolean).join(', ');
  const hold = held === null ? 'It holds this Work Item’s budget' : `It holds ${escape(format.money(held))} of this Work Item’s budget`;
  return `<span class="now-why now-leftover-run">${icon('alert')}<span>Run ${escape(run.id)}${who ? ` (${who})` : ''} is still marked running: Ploeg did not close it when it stopped this Work Item. ${hold} until the Work Item runs again or is cancelled.</span></span>`;
}

/**
 * What a Work Item in flight without a running Run waits for: `what` in a few words and `why` as a sentence, '' when the
 * words say it all.
 */
export function queuedWords(entry, context = {}) {
  const leased = entry.state === 'leased';
  const blockedBy = blockerNames(entry);
  const unfunded = blockedBy ? '' : budgetSentence(entry);
  const place = placeWord(entry);
  const behind = blockedBy || unfunded || place ? null : roleWaitOf(entry);
  const what = unfunded ? 'Waiting for budget' : ownWorkOf(entry) ? ownWorkWords(entry).chip : behind ? `Waiting for the ${behind.role}` : leased ? 'Between Runs' : entry.state === 'ingested' ? 'Received' : blockedBy ? `Waiting for ${blockedBy}` : place || 'Waiting for a worker';
  return { what, place, why: context.explainsBudget?.has(String(entry.id)) ? unfunded : behind ? roleWaitSentence(entry) : '' };
}

/** The first row with each explanation of a Team that waits for budget, so that no Team reads the same one twice. */
export function budgetExplainers(rows) {
  const first = new Map();
  for (const entry of rows) {
    const explanation = blockerNames(entry) ? '' : budgetSentence(entry);
    if (explanation && !first.has(`${entry.team} ${explanation}`)) first.set(`${entry.team} ${explanation}`, String(entry.id));
  }
  return new Set(first.values());
}
