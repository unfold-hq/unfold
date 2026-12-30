import { escape } from '../../core/dom.js';
import { trackerName } from '../../core/trackers.js';
import { icon } from '../../core/icons.js';
import { plural, duration } from '../../core/format.js';
import * as ui from '../../core/ui.js';
import { failureNote, runFailure, displayState, closeReasonLabel, withdrawnReason } from '../../core/states.js';
import { heldByTracker } from '../../core/terms.js';
import { revertLink, undoOffer } from '../../core/undo.js';
import { correctButton } from '../../core/correction.js';
import { finishedByItsPerson, whoDoesIt } from '../../core/own-work.js';
import { filmBeingMade } from '../../core/change-proof.js';
import { answeredAlerts, strayingRuns } from '../../core/off-course.js';
import { othersFirst, placeAdvice, placeReason, placeWord } from '../../core/queue-line.js';
import { busyWith, roleWaitOf } from '../../core/role-wait.js';
import { slowStartAdvice, slowStartSeconds, waitingRuns, workerWait } from '../../core/slow-start.js';
import { blockersOf } from '../../core/blockers.js';
import { budgetAdvice, budgetSentence } from '../../core/budget-wait.js';
import { noteAction } from '../../blackboard-view.js';
import { waitsForForge } from '../../core/connection-words.js';
import { newestFirst, amount, latestShift, betweenRuns, workItemLink, viewerOf } from './records.js';
import { linkButton, trackerTarget, quote, whatYouCanDo } from './buttons.js';

function slowStartNote(detail, now) {
  const wait = othersFirst(detail.item) ? null : workerWait(detail, now);
  return wait !== null && wait > slowStartSeconds ? `No worker has picked this up for ${duration(wait)}. ${slowStartAdvice()}` : '';
}

const repeatedFailures = 3;

function failedStarts(detail) {
  const finished = detail.runs.filter(run => run.state === 'finished').sort(newestFirst);
  const next = waitingRuns(detail)[0] ?? (betweenRuns(detail) ? finished[0] : null);
  if (!next) return { count: 0, note: '' };
  const tried = finished.filter(run => run.shiftId === next.shiftId && run.round === next.round && run.role === next.role);
  const failed = tried.filter(run => runFailure(run)?.infra);
  if (!failed.length || failed[0] !== tried[0]) return { count: 0, note: '' };
  return { count: failed.length, note: `${failed.length === 1 ? 'The last attempt failed' : `${failed.length} attempts failed`}. ${failureNote(runFailure(failed[0]))}` };
}

function failedAttempts(detail) {
  const finished = detail.runs.filter(run => run.state === 'finished').sort(newestFirst);
  const other = finished.findIndex(run => !runFailure(run)?.infra);
  const count = Math.max(other < 0 ? finished.length : other, 0);
  if (!count || !(detail.item.infraFailures > 0)) return { count: 0, note: '', waitsForPerson: false };
  const failure = runFailure(finished[0]);
  return { count, waitsForPerson: Boolean(failure.waitsForPerson), note: `${count === 1 ? 'The last attempt failed' : `The last ${count} attempts failed`}. ${failureNote(failure)}` };
}

function blockerList(blockers) {
  const rows = blockers.map(blocker => {
    const title = escape(blocker.title || blocker.externalId);
    return `<li class="work-evidence" data-tone="neutral"><span class="work-evidence-icon" aria-hidden="true">${icon('clock')}</span><div class="work-evidence-main"><p class="work-evidence-title">${blocker.workItemId ? `<a href="#work/${escape(blocker.workItemId)}">${title}</a>` : title}</p></div></li>`;
  }).join('');
  return rows ? `<ul class="work-evidence-list">${rows}</ul>` : '';
}

export function unfundedSentence(detail) {
  return blockersOf(detail.item).length || detail.runs.some(run => run.state === 'running') ? '' : budgetSentence(detail.item);
}

function budgetBox(detail, model) {
  const { item } = detail;
  const sentence = unfundedSentence(detail);
  if (!sentence) return '';
  const body = `<div class="work-decision-part"><p class="work-decision-sentence">${escape(sentence)}</p></div>${whatYouCanDo(`<p>${escape(budgetAdvice(item))}</p>`)}${noteAction(item, { canWrite: Boolean(model.canWrite), correct: correctButton(detail, viewerOf(model), { size: 'md', busy: Boolean(model.writeBusy) }) })}`;
  return ui.card({ id: 'work-decision', region: true, title: 'Waiting for budget', icon: 'clock', tone: 'attention', level: 3, body });
}

function workingAgents(detail) {
  const agents = detail.runs.filter(run => run.state === 'running').map(run => `The ${run.role || 'coding'} agent works${run.round ? ` in Round ${run.round}` : ''}.`);
  return agents.join(' ') || 'An agent is working on it.';
}

function forgeWaitBox(detail, model, forge) {
  const cancel = model.canCancel ? ' Cancel the Work Item if it is no longer needed.' : '';
  const body = `<div class="work-decision-part"><p class="work-decision-sentence">${escape(`No agent works on this until ${forge} is connected again.`)}</p></div>${whatYouCanDo(`<p>${escape(`You do not have to start this again once ${forge} works.${cancel}`)}</p>`)}${noteAction(detail.item, { canWrite: Boolean(model.canWrite) })}`;
  return ui.card({ id: 'work-decision', region: true, title: `Waiting for ${forge}`, icon: 'clock', tone: 'attention', level: 3, body });
}

function statusBox(detail, model) {
  const item = detail.item;
  const unfunded = budgetBox(detail, model);
  if (unfunded) return unfunded;
  const forge = waitsForForge(detail);
  if (forge) return forgeWaitBox(detail, model, forge);
  const slow = slowStartNote(detail, model.now);
  const shift = latestShift(detail);
  const running = detail.runs.filter(run => run.state !== 'finished');
  if (item.state === 'leased') {
    const waiting = waitingRuns(detail).length > 0;
    const between = betweenRuns(detail);
    const starts = failedStarts(detail);
    const alarming = Boolean(slow) || starts.count >= repeatedFailures;
    const settled = !waiting && !between && !alarming;
    const straying = strayingRuns(model.course?.data?.runs, answeredAlerts).length > 0;
    const behind = waiting ? roleWaitOf(item) : null;
    const state = waiting ? `Round ${running[0].round || shift?.round || 1} is waiting for a worker.` : between && filmBeingMade(model.changeProof) ? 'The agents are done. The film of the change is being made, and then you are asked to review it.' : between ? 'No Run works on this right now. Ploeg opens the next one by itself.' : `${workingAgents(detail)}${settled && !straying ? ' Nothing is needed from you now.' : ''}`;
    const lease = item.lease?.renewedAt ? `<p class="meta">The worker last checked in ${ui.timeAgo(item.lease.renewedAt)}.</p>` : '';
    const steps = [slow || (alarming ? '' : 'Nothing is needed now.'), 'This page refreshes itself while live updates are on.', model.canCancel ? 'Cancel the Work Item to stop its Runs.' : ''].filter(Boolean);
    const advice = settled ? '' : whatYouCanDo(`<p>${escape(steps.join(' '))}</p>`);
    const body = `<div class="work-decision-part"><p class="work-decision-sentence">${behind ? `The Team’s ${escape(behind.role)} works on ${busyWith(behind, workItemLink)} first. Ploeg starts this by itself after that.` : escape(state)}</p>${starts.note ? `<p>${escape(starts.note)}</p>` : ''}${lease}</div>${advice}${noteAction(item, { canWrite: Boolean(model.canWrite), correct: correctButton(detail, viewerOf(model), { size: 'md', busy: Boolean(model.writeBusy) }) })}`;
    return ui.card({ id: 'work-decision', region: true, title: behind ? `Waiting for the ${behind.role}` : waiting ? 'Waiting for a worker' : between ? 'Between Runs' : 'Running now', icon: waiting || between ? 'clock' : 'activity', tone: alarming ? 'attention' : waiting || between ? '' : 'live', level: 3, body });
  }
  if (item.state === 'queued' || item.state === 'ingested') {
    const blockers = blockersOf(item);
    const blocked = blockers.length ? `It starts when ${blockers.length === 1 ? 'this task is' : 'these tasks are'} done in ${trackerName(item.provider) || 'the tracker'}:` : '';
    const failed = failedAttempts(detail);
    const alarming = Boolean(slow) || failed.waitsForPerson || failed.count >= repeatedFailures;
    const retries = !blocked && item.nextEligibleAt && Date.parse(item.nextEligibleAt) > model.now ? `Ploeg tries this again after ${ui.timeAt(item.nextEligibleAt)}.` : '';
    const sooner = retries && failed.count && heldByTracker(item) ? ` To start it at once after the repair, take the task off the Team in ${trackerName(item.provider) || 'its tracker'} and assign it again.` : '';
    const infra = failed.note ? `<p>${escape(failed.note)}</p>` : amount(item.infraFailures) && item.infraFailures > 0 ? `<p>${escape(`${plural(item.infraFailures, 'infrastructure failure')} so far. These do not count against the agent’s attempts.`)}</p>` : '';
    const body = `<div class="work-decision-part"><p class="work-decision-sentence">${retries || escape(item.state === 'ingested' ? 'Ploeg recorded the task and has not queued it yet.' : blocked || (placeWord(item) ? `${placeWord(item)}.` : `It starts when a worker of the Team is free.${heldByTracker(item) ? ' The tracker sets its priority.' : ''}`))}${blocked || retries ? '' : placeReason(item, workItemLink) ? ` ${placeReason(item, workItemLink)}` : ''}</p>${blockerList(blockers)}${infra}</div>${whatYouCanDo(`<p>${escape(blocked ? 'Nothing is needed now. To start it sooner, remove the dependency in the tracker; Ploeg reads it again within a few minutes.' : `${slow || (failed.waitsForPerson ? 'Tell whoever manages the model gateway, if that is not you.' : alarming ? '' : 'Nothing is needed now.')}${sooner}${placeWord(item) ? ` ${placeAdvice(item)}` : heldByTracker(item) ? ' To change its priority, change it in the tracker; Unfold never re-ranks work.' : ''}`.trim())}</p>`)}${noteAction(item, { canWrite: Boolean(model.canWrite), correct: correctButton(detail, viewerOf(model), { size: 'md', busy: Boolean(model.writeBusy) }) })}`;
    return ui.card({ id: 'work-decision', region: true, title: blocked ? 'Waiting for another task' : 'Waiting to start', icon: blocked ? 'clock' : 'circle-dashed', tone: alarming ? 'attention' : '', level: 3, body });
  }
  if (item.state === 'done' && displayState(item, detail.events) === 'rejected') {
    const rejected = detail.events.find(entry => entry.action === 'work_item.rejected');
    const body = `<div class="work-decision-part"><p class="work-decision-sentence">${escape('A person rejected this proposal, so it never ran and spent nothing. Ploeg keeps it as Done.')}</p>${rejected?.detail?.reason ? quote(rejected.detail.reason, rejected.at, 'The reason given') : ''}</div>`;
    return ui.card({ id: 'work-decision', region: true, title: 'Rejected', icon: 'circle-slash', level: 3, body });
  }
  if (displayState(item, detail.events) === 'reverted') {
    const again = heldByTracker(item) ? `take the task off the Team in ${trackerName(item.provider) || 'its tracker'} and assign it again. The agents hear that it was reverted and read the reason on the pull request that did it` : 'start it as new work and say why it was reverted';
    const body = `<div class="work-decision-part"><p class="work-decision-sentence">The pull request was merged, and ${revertLink(detail)} took the change out again.</p></div>${whatYouCanDo(`<p>${escape(`Nothing, if it should stay out. To have it done differently, ${again}.`)}</p>`)}`;
    return ui.card({ id: 'work-decision', region: true, title: 'Reverted', icon: 'undo', level: 3, body });
  }
  if (item.state === 'done') {
    const done = detail.events.find(entry => entry.action === 'work_item.done');
    const sentence = done?.detail?.reason === 'pull request merged' ? 'The pull request was merged.' : shift?.closeReason ? `${closeReasonLabel(shift.closeReason)}.` : finishedByItsPerson(item) ? `${whoDoesIt(item.ownWork)} finished this Work Item.` : 'Ploeg finished this Work Item.';
    return ui.card({ id: 'work-decision', region: true, title: 'Done', icon: 'check-circle', tone: 'success', level: 3, body: `<div class="work-decision-part"><p class="work-decision-sentence">${escape(sentence)}</p>${model.canWrite ? undoOffer(detail) : ''}</div>` });
  }
  if (item.state === 'withdrawn') {
    const event = detail.events.find(entry => entry.action === 'work_item.withdrawn');
    const sentence = withdrawnReason(event?.detail?.reason) || withdrawnReason(shift?.closeReason) || 'A person took the work back.';
    const tracker = trackerTarget(item, model);
    const link = tracker.href ? `<div class="work-decision-actions">${linkButton({ href: tracker.href, label: tracker.label, glyph: 'external', linkOut: 'tracker' })}</div>` : '';
    const body = `<div class="work-decision-part"><p class="work-decision-sentence">${escape(sentence)}</p></div>${whatYouCanDo(`<p>${escape(heldByTracker(item) ? `To start again, assign the task to the Team in ${trackerName(item.provider) || 'its tracker'}.` : 'To do it after all, start new work with the same text.')}</p>${link}`)}`;
    return ui.card({ id: 'work-decision', region: true, title: 'Withdrawn', icon: 'circle-slash', level: 3, body });
  }
  if (item.state === 'proposed') {
    const body = `<div class="work-decision-part"><p class="work-decision-sentence">${escape('An agent proposed this work. Nothing runs until a person approves it.')}</p></div>${whatYouCanDo(`<div class="work-decision-actions">${ui.button({ label: 'Approve or reject it on Proposed', icon: 'proposed', variant: 'primary', href: '#proposed' })}</div>`)}`;
    return ui.card({ id: 'work-decision', region: true, title: 'Waiting for your approval', icon: 'proposed', level: 3, body });
  }
  return '';
}

const explainedInBox = new Set(['queued', 'ingested', 'done', 'withdrawn']);

export function standingBox(detail, model, landed) {
  if (landed) return model.canWrite ? undoOffer(detail) : '';
  if (detail.item.state === 'proposed') return '';
  if (explainedInBox.has(detail.item.state)) return statusBox(detail, model);
  const forge = waitsForForge(detail);
  return budgetBox(detail, model) || (forge ? forgeWaitBox(detail, model, forge) : '');
}
