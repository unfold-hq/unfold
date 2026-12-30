import { compactCount, compactDuration, count, duration, plural, workingDuration } from './format.js';
import { ciState, playState } from './states.js';

const notReported = 'Not reported';
const notReportedYet = 'Not reported yet';
const inReview = Object.freeze({ key: 'in_review', label: 'In review', tone: 'review', glyph: 'pull-request' });
const approvals = { merged_by: 'Merged the pull request', approver: 'Approved the pull request' };

const known = value => typeof value === 'number' && Number.isFinite(value);
const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : null;
const text = value => typeof value === 'string' ? value.trim() : '';
const list = value => Array.isArray(value) ? value : [];
const sum = (entries, key) => entries.reduce((total, entry) => total + entry[key], 0);
const liveUsage = card => known(card.live?.runSeconds) ? card.live : null;
const pullRequests = card => list(card.plays).filter(play => play && known(play.number)).slice().sort((a, b) => a.number - b.number);

function tokenFigure(card) {
  if (card.demo) return { value: 'None', detail: 'Demo · no model calls', known: false };
  const live = liveUsage(card);
  const source = live ?? card.totals ?? {};
  const parts = [known(source.inputTokens) ? `${compactCount(source.inputTokens)} in` : '', known(source.outputTokens) ? `${compactCount(source.outputTokens)} out` : ''].filter(Boolean);
  if (!parts.length) return { value: live ? notReportedYet : notReported, detail: '', known: false };
  const detail = [live ? 'So far, while a Run is running' : '', source.usageComplete === false ? 'Some Runs did not report usage' : ''].filter(Boolean).join(' · ');
  return { value: parts.join(' · '), detail, known: true };
}

function runTimeFigure(card) {
  const live = card.demo ? null : liveUsage(card);
  if (live) return { value: duration(live.runSeconds), known: true, live: true };
  return known(card.totals?.runSeconds) ? { value: duration(card.totals.runSeconds), known: true, live: false } : { value: notReported, known: false, live: false };
}

function changeFigure(all) {
  if (!all.length) return { known: false, value: 'No pull request yet' };
  const measured = all.filter(play => known(play.additions) && known(play.deletions));
  if (!measured.length) return { known: false, value: notReported };
  const files = measured.filter(play => known(play.changedFiles));
  return {
    known: true, partial: measured.length < all.length, addText: `+${count(sum(measured, 'additions'))}`, delText: `−${count(sum(measured, 'deletions'))}`,
    filesText: files.length ? plural(sum(files, 'changedFiles'), 'file') : '',
  };
}

function pullRequestFigure(all) {
  const latest = all.at(-1);
  if (!latest) return null;
  const ci = latest.ci?.state;
  return { number: latest.number, url: text(latest.url), state: latest.state ? playState(latest.state) : inReview, ci: ciState(ci && ci !== 'unknown' ? ci : '') };
}

function agentRoles(card) {
  return list(card.roles).filter(member => text(member?.role)).map(member => known(member.runs) ? `${member.role} ×${member.runs}` : member.role).join(' · ');
}

function approvalFigure(card) {
  const name = text(card.steward?.name);
  return name ? { name, detail: approvals[card.steward.source] ?? '' } : null;
}

const figure = (key, label, value, { working = '', detail = '' } = {}) => ({ key, label, value, working, detail });
const time = (key, label, seconds, working, detail = '') => figure(key, label, compactDuration(seconds), { working: known(working) ? workingDuration(working) : '', detail });
const spanTime = (key, label, span, runningWord = 'so far') => known(span?.seconds) ? time(key, label, span.seconds, span.workingSeconds, span.running ? runningWord : '') : null;

function feedbackFigure(all, now) {
  const seconds = all.find(play => object(play.timeline))?.timeline.toFirstFeedbackSeconds;
  if (known(seconds)) return time('firstFeedback', 'First feedback', seconds);
  const open = all.filter(play => play.state !== 'merged' && play.state !== 'closed' && object(play.timeline)).at(-1);
  const ready = Date.parse(open?.timeline.readyAt ?? '');
  if (!open || open.timeline.firstFeedbackAt || !Number.isFinite(ready)) return null;
  return figure('firstFeedback', 'First feedback', `waiting ${compactDuration(Math.max(0, (now - ready) / 1000))}`, { detail: `since ready on #${open.number}` });
}

function productionFigure(flow) {
  const reached = object(flow.timeToProduction);
  if (!known(reached?.seconds)) return null;
  return time('timeToProduction', 'To production', reached.seconds, reached.workingSeconds, `merge → ${reached.environment && reached.environment !== 'production' ? reached.environment : 'live'}`);
}

function estimateFigure(flow) {
  if (!known(flow.estimateSeconds)) return null;
  const actual = flow.cycleTime?.workingSeconds;
  return figure('estimate', 'Estimate', workingDuration(flow.estimateSeconds), { detail: known(actual) ? `actual ${workingDuration(actual)}${flow.cycleTime.running ? ' so far' : ''}` : '' });
}

function flowFigures(card, all, now) {
  const flow = object(card.flow) ?? {};
  const lead = spanTime('leadTime', 'Lead time', flow.leadTime);
  const cycle = spanTime('cycleTime', 'Cycle time', flow.cycleTime);
  const start = flow.timeToStart?.running ? spanTime('timeToStart', 'Time to start', flow.timeToStart, 'waiting to start') : null;
  const blocked = known(flow.blockedSeconds) && flow.blockedSeconds > 0 ? time('blocked', 'Blocked', flow.blockedSeconds, flow.blockedWorkingSeconds) : null;
  const feedback = feedbackFigure(all, now);
  const merge = all.findLast(play => play.state === 'merged')?.timeline?.openToMergeSeconds;
  const byState = {
    drafting: [start ?? cycle, lead, blocked, estimateFigure(flow)],
    in_review: [feedback, cycle, blocked],
    merged: [lead ?? cycle, feedback, productionFigure(flow), known(merge) ? time('openToMerge', 'Open → merge', merge) : null],
  };
  return (byState[text(card.state) || 'drafting'] ?? [cycle, feedback, lead]).filter(Boolean).slice(0, 4);
}

/**
 * The figures of a Work Item that come from its delivery facts, written for the page: tokens, run time, the Roles that
 * ran, the latest pull request, the size of the change over all pull requests, the person who approved it and at most
 * four flow figures that fit its state. While a Run is running, tokens and run time are Ploeg's reading so far. A
 * figure Ploeg left out reads "Not reported" or is left out, and is never zero.
 * @param {object} card The answer of `GET /api/ploeg/work-items/:id/card`.
 * @param {{ now?: number }} [options] `now` is the clock in milliseconds.
 */
export function deliveryFigures(card, { now = Date.now() } = {}) {
  const all = pullRequests(card);
  return { tokens: tokenFigure(card), runTime: runTimeFigure(card), roles: agentRoles(card), pullRequest: pullRequestFigure(all), change: changeFigure(all), approval: approvalFigure(card), flow: flowFigures(card, all, now) };
}
