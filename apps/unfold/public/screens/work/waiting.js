import { row, rows, timeAt } from '../../components/index.js';
import { blockersOf } from '../../core/blockers.js';
import { budgetAdvice, budgetSentence } from '../../core/budget-wait.js';
import { waitsForForge } from '../../core/connection-words.js';
import { escape } from '../../core/dom.js';
import { duration, plural } from '../../core/format.js';
import { othersFirst, placeAdvice, placeReason, placeWord } from '../../core/queue-line.js';
import { busyWith, roleWaitOf } from '../../core/role-wait.js';
import { slowStartAdvice, slowStartSeconds, waitingRuns, workerWait } from '../../core/slow-start.js';
import { failureNote, runFailure } from '../../core/states.js';
import { heldByTracker } from '../../core/terms.js';
import { trackerName } from '../../core/trackers.js';
import { amount, betweenRuns, newestFirst, workItemLink } from './records.js';

const repeatedFailures = 3;
const together = sentences => sentences.filter(Boolean).join(' ');

function slowStartNote(detail, now) {
  const wait = othersFirst(detail.item) ? null : workerWait(detail, now);
  return wait !== null && wait > slowStartSeconds ? `No worker has picked this up for ${duration(wait)}. ${slowStartAdvice()}` : '';
}

const finishedRuns = detail => detail.runs.filter(run => run.state === 'finished').sort(newestFirst);

function failedStarts(detail) {
  const finished = finishedRuns(detail);
  const next = waitingRuns(detail)[0] ?? (betweenRuns(detail) ? finished[0] : null);
  if (!next) return { count: 0, note: '' };
  const tried = finished.filter(run => run.shiftId === next.shiftId && run.round === next.round && run.role === next.role);
  const failed = tried.filter(run => runFailure(run)?.infra);
  if (!failed.length || failed[0] !== tried[0]) return { count: 0, note: '' };
  return { count: failed.length, note: `${failed.length === 1 ? 'The last attempt failed' : `${failed.length} attempts failed`}. ${failureNote(runFailure(failed[0]))}` };
}

function failedAttempts(detail) {
  const finished = finishedRuns(detail);
  const other = finished.findIndex(run => !runFailure(run)?.infra);
  const count = Math.max(other < 0 ? finished.length : other, 0);
  if (!count || !(detail.item.infraFailures > 0)) return { count: 0, note: '', waitsForPerson: false };
  const failure = runFailure(finished[0]);
  return { count, waitsForPerson: Boolean(failure.waitsForPerson), note: `${count === 1 ? 'The last attempt failed' : `The last ${count} attempts failed`}. ${failureNote(failure)}` };
}

/** Why a Work Item waits for budget, or '' while something else holds it or an agent works. */
export function unfundedSentence(detail) {
  return blockersOf(detail.item).length || detail.runs.some(run => run.state === 'running') ? '' : budgetSentence(detail.item);
}

const waitsForBudget = (detail, sentence) => ({ head: 'Waiting for budget', tone: 'attention', subHtml: escape(together([sentence, budgetAdvice(detail.item)])) });

const waitsForConnection = (forge, { canCancel }) => ({
  head: `Waiting for ${forge}`, tone: 'attention',
  subHtml: escape(`No agent works on this until ${forge} is connected again. You do not have to start it again after that.${canCancel ? ' Cancel the Work Item if it is no longer needed.' : ''}`),
});

const blockerRows = blockers => rows(blockers.map(({ title, externalId, workItemId }) => row({ icon: 'clock', title: title || externalId, href: workItemId ? `#work/${workItemId}` : undefined })), { label: 'What has to be done first', framed: true });

function waitsForTasks(item, blockers) {
  const tracker = trackerName(item.provider) || 'the tracker';
  return {
    head: 'Waiting for another task', tone: 'neutral', extra: blockerRows(blockers),
    subHtml: escape(`It starts when ${blockers.length === 1 ? 'this task is' : 'these tasks are'} done in ${tracker}. To start it sooner, remove the dependency there; Ploeg reads it again within a few minutes.`),
  };
}

function waitsToStart(detail, now) {
  const { item } = detail;
  const tracker = trackerName(item.provider);
  const slow = slowStartNote(detail, now);
  const failed = failedAttempts(detail);
  const alarming = Boolean(slow) || failed.waitsForPerson || failed.count >= repeatedFailures;
  const retries = item.nextEligibleAt && Date.parse(item.nextEligibleAt) > now ? `Ploeg tries this again after ${timeAt(item.nextEligibleAt)}.` : '';
  const place = placeWord(item);
  const why = item.state === 'ingested' ? 'Ploeg recorded the task and has not queued it yet.' : place ? '' : `It starts when a worker of the Team is free.${heldByTracker(item) ? ' The tracker sets its priority.' : ''}`;
  const lost = failed.note || (amount(item.infraFailures) && item.infraFailures > 0 ? `${plural(item.infraFailures, 'infrastructure failure')} so far. These do not count against the agent’s attempts.` : '');
  const sooner = retries && failed.count && heldByTracker(item) ? `To start it at once after the repair, take the task off the Team in ${tracker || 'its tracker'} and assign it again.` : '';
  const priority = place ? placeAdvice(item) : heldByTracker(item) ? 'To change its priority, change it in the tracker; Unfold never re-ranks work.' : '';
  return {
    tone: alarming ? 'attention' : 'neutral',
    subHtml: together([
      retries || escape(why),
      retries ? '' : placeReason(item, workItemLink),
      escape(together([lost, slow || (failed.waitsForPerson ? 'Tell whoever manages the model gateway, if that is not you.' : alarming ? '' : 'Nothing is needed now.'), sooner, priority])),
    ]),
  };
}

function waitsForWorker(detail, now) {
  const waiting = waitingRuns(detail);
  if (!waiting.length && !betweenRuns(detail)) return null;
  const slow = slowStartNote(detail, now);
  const starts = failedStarts(detail);
  const behind = waiting.length ? roleWaitOf(detail.item) : null;
  const words = together([starts.note, slow]);
  return {
    ...(behind ? { subHtml: together([`The Team’s ${escape(behind.role)} works on ${busyWith(behind, workItemLink)} first. Ploeg starts this by itself after that.`, escape(words)]) } : { more: escape(words) }),
    ...(slow || starts.count >= repeatedFailures ? { tone: 'attention' } : {}),
  };
}

/**
 * What a Work Item that nobody works on waits for, for the sentence at the top of its page: `head` and `tone` where they
 * differ from the live sentence, `subHtml` in place of its second line or `more` after it, and `extra` below it. Null
 * when it waits for nothing.
 * @param {object} detail
 * @param {{ now: number, canCancel?: boolean }} model
 * @returns {{ head?: string, tone?: string, subHtml?: string, more?: string, extra?: string }|null}
 */
export function waitsFor(detail, model) {
  const { item } = detail;
  const unfunded = unfundedSentence(detail);
  if (unfunded) return waitsForBudget(detail, unfunded);
  const forge = waitsForForge(detail);
  if (forge) return waitsForConnection(forge, model);
  if (item.state === 'leased') return waitsForWorker(detail, model.now);
  if (item.state !== 'queued' && item.state !== 'ingested') return null;
  const blockers = blockersOf(item);
  return blockers.length ? waitsForTasks(item, blockers) : waitsToStart(detail, model.now);
}
