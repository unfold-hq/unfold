import { escape, safeUrl } from '../../core/dom.js';
import * as format from '../../core/format.js';
import { note } from '../../components/index.js';
import { waitingGroup, retryCaution } from '../../core/reasons.js';
import { siblingRequest } from '../../core/change-request.js';
import { workItemRef } from '../work/records.js';
import { taskChip } from '../../core/trackers.js';
import { blockerNames } from '../../core/blockers.js';
import { budgetSentence } from '../../core/budget-wait.js';
import { placeReason, placeWord } from '../../core/queue-line.js';
import { roleWaitSentence } from '../../core/role-wait.js';
import { trackerReference } from '../../core/terms.js';
import { ownWorkOf, ownWorkWords } from '../../core/own-work.js';
import { amount, moment } from './reading.js';

/** A key as the part of an element id. */
export const domKey = key => key.replace(/[^A-Za-z0-9_-]/g, '-');

const origins = { split: 'Split from', clarify: 'Clarifies', discovered: 'Found while working on' };
const kinds = { split: 'Split from other work.', clarify: 'Asks to clarify other work.', discovered: 'Found along the way.' };

/** The pull request or tracker link that `o` opens for a waiting Work Item, or null. */
export function openTarget(entry) {
  const pr = entry?.state === 'awaiting_review' ? safeUrl(entry.pullRequestUrl) : safeUrl(ownWorkOf(entry)?.pullRequest?.url);
  if (pr) return { href: pr, label: 'pull request' };
  const tracker = safeUrl(entry?.url);
  return tracker ? { href: tracker, label: 'task' } : null;
}

/** The repository a Work Item changes, with its base branch when that is known; '' without one. */
export function repository(target) {
  if (!target?.repo) return '';
  const full = target.owner ? `${target.owner}/${target.repo}` : target.repo;
  return escape(target.baseBranch ? `${full}, on ${target.baseBranch}` : full);
}

export function reference(entry) {
  if (trackerReference(entry)) return taskChip(entry, { link: false });
  return entry.externalId || entry.provider === 'ploeg' ? escape(workItemRef(entry)) : '';
}

export function origin(entry) {
  if (entry.sourceTitle) return `${origins[entry.createdKind] || 'From'} “${entry.sourceTitle}”.`;
  return kinds[entry.createdKind] || '';
}

const quote = text => `<span data-private>${escape(`“${text}”`)}</span>`;

/** Somebody's own words after who said them, as one sentence; '' without words. */
export const quoted = (who, text) => text ? `<p>${escape(who)}: ${quote(text)}</p>` : '';

const questionClip = 180;

function asker(question) {
  const who = question.beforeStart ? 'Ploeg' : question.role ? `The ${question.role}` : 'An agent';
  return `${who} ${question.beforeStart === 'too_big' ? 'suggests' : question.typed ? 'asks' : 'needs'}`;
}

/** The question a Work Item waits on, cut to what fits a row. */
export function questionText({ question }) {
  const shown = question.text.length > questionClip ? `${question.text.slice(0, questionClip - 1)}…` : question.text;
  return `${escape(asker(question))}: ${quote(shown)}`;
}

/** The whole question for the open row, '' when the row already shows it. */
export const wholeQuestion = ({ question }) => question.text.length > questionClip ? `<p>${quote(question.text)}</p>` : '';

const besideRows = {
  after: { lead: 'Goes in after', tail: '', glyph: 'alert', why: one => `${one ? 'It conflicts' : 'They conflict'} with this one. Merge ${one ? 'it' : 'them'} first; then this one has to be brought up to date.` },
  before: { lead: 'Goes in before', tail: '', glyph: 'branch', why: one => `${one ? 'It conflicts' : 'They conflict'} with this one. Once this one is in, the ${one ? 'other has' : 'others have'} to be brought up to date.` },
  unknown: { lead: 'Changes the same file as', tail: '', glyph: 'branch', why: one => `Merge one, and the ${one ? 'other' : 'others'} may conflict with it or no longer be needed.` },
  fits: { lead: 'Fits with', tail: ' in the same file', glyph: 'check', why: one => `Ploeg merged them on trial: ${one ? 'both' : 'they all'} go in in any order.` },
};

function sameFilesLine({ sameFiles = [], pullRequestUrl = '' }) {
  const order = Object.keys(besideRows).find(key => sameFiles.some(change => (change.order ?? 'unknown') === key));
  if (!order) return '';
  const those = sameFiles.filter(change => (change.order ?? 'unknown') === order);
  const { lead, tail, glyph, why } = besideRows[order];
  const names = those.map(change => {
    const request = siblingRequest(change.url || pullRequestUrl, change.number).name;
    return change.title ? `${quote(change.title)} (${escape(request)})` : escape(request);
  });
  return note({ icon: glyph, html: `${lead} ${format.listed(names)}${tail}. ${escape(why(those.length === 1))}` });
}

/** What the agent says it changed and did not finish, and which other pull requests change the same files. */
export function changeLines(entry) {
  if (entry.closeReason === 'nothing_changed') return quoted('The agent says, and nobody checked it', entry.change);
  if (waitingGroup(entry) !== 'review') return '';
  return `${quoted('The agent says', entry.change)}${entry.notDone ? note({ icon: 'alert', html: `Not done: <span data-private>${escape(entry.notDone)}</span>` }) : ''}${sameFilesLine(entry)}`;
}

export const lastFailureOf = (entry, context) => context.lastFailure?.get(String(entry.id)) ?? null;

export function lastRunLine(entry, context) {
  const last = lastFailureOf(entry, context);
  if (!last || entry.question?.text) return '';
  const where = [last.role, last.round ? `Round ${last.round}` : ''].filter(Boolean).join(', ');
  const times = last.count > 1 ? `, ${last.count} failed Runs lately` : '';
  return note({ icon: 'x-circle', html: `${escape(`Last Run: ${last.label}${where ? ` (${where})` : ''}${times}.`)}${last.text ? ` <span data-private>${escape(last.text)}</span>` : ''}` });
}

export function infraLine(entry, context, reason) {
  if (entry.question?.text || !context.retryHere || !reason?.requeue || waitingGroup(entry) !== 'needs') return '';
  const caution = retryCaution(reason, lastFailureOf(entry, context));
  return caution ? note({ icon: 'info', text: caution }) : '';
}

export function samePullRequestLine(entry) {
  const others = entry.samePullRequest ?? [];
  if (!others.length) return '';
  return note({ icon: 'pull-request', text: `Newest work on this pull request. Earlier: Work ${others.length === 1 ? 'Item' : 'Items'} ${format.listed(others.map(other => `#${other.id}`))}.` });
}

export function leftoverLine(entry, context) {
  const run = context.leftover?.get(String(entry.id));
  if (!run) return '';
  const started = moment(run.startedAt);
  const shift = entry.latestShift;
  const held = shift && !shift.closedAt && amount(shift.reservedUsd) && shift.reservedUsd > 0 ? shift.reservedUsd : null;
  const who = [escape(run.role), started === null ? '' : `started ${format.timeHtml(started, { now: context.now })}`].filter(Boolean).join(', ');
  const hold = held === null ? 'It holds this Work Item’s budget' : `It holds ${escape(format.money(held))} of this Work Item’s budget`;
  return note({ icon: 'alert', html: `Run ${escape(run.id)}${who ? ` (${who})` : ''} is still marked running: Ploeg did not close it when it stopped this Work Item. ${hold} until the Work Item runs again or is cancelled.` });
}

const inFlightWords = { ingested: 'Received', leased: 'Between Runs' };

/**
 * What a Work Item in flight without a running Run waits for, as one or two sentences. `explainsBudget` holds the rows
 * that say how a Team's budget stands.
 * @param {object} entry
 * @param {{ explainsBudget?: Set<string> }} [context]
 * @returns {string}
 */
export function queuedWords(entry, { explainsBudget } = {}) {
  const blockedBy = blockerNames(entry);
  const unfunded = blockedBy ? '' : budgetSentence(entry);
  const own = ownWorkOf(entry);
  if (unfunded) return `Waiting for budget.${explainsBudget?.has(String(entry.id)) ? ` ${unfunded}` : ''}`;
  if (own) return `${ownWorkWords(entry).chip}.`;
  if (blockedBy) return `Waiting for ${blockedBy}.`;
  const place = placeWord(entry);
  if (place) return `${place}. ${placeReason(entry)}`;
  return roleWaitSentence(entry) || `${inFlightWords[entry.state] ?? 'Waiting for a worker'}.`;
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
