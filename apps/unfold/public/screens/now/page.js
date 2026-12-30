import { escape } from '../../core/dom.js';
import * as format from '../../core/format.js';
import { note, page, rows, section, skeleton, stack, standing } from '../../components/index.js';
import { sortOut } from '../../core/snoozes.js';
import { answeredAlerts, offCourseRuns } from '../../core/off-course.js';
import { waitingLinked } from '../../core/linked-waiting.js';
import { takeable } from '../../core/start-queue.js';
import { startBody } from './up-next.js';
import { practiceOffer } from './beginning.js';
import { failures, loopCounts, splitRunning, staleCount, stateTruncated, unsnoozed, visibleNow, waitingStates } from './reading.js';
import { awayBanner, errorState, failureMarkup, showNew, staleBanner, unsettledBanner } from './trouble.js';
import { quietFolds } from './snoozed.js';
import { waitingList, waitingThings } from './waiting.js';
import { alsoRows, ownRows } from './also.js';
import { calmLine, workRows } from './at-work.js';
import { endedBody, endedRuns } from './ended.js';
import { first } from './rows.js';

const list = value => Array.isArray(value) ? value : [];
const headId = 'now-head';

function headline(needYou, { capped, also }) {
  if (needYou === null) return 'Unfold cannot tell what waits for you';
  if (!needYou) return also ? 'No agent waits for you' : 'Nothing waits for you';
  return `${format.count(needYou)}${capped ? '+' : ''} ${needYou === 1 && !capped ? 'thing waits' : 'things wait'} for you`;
}

const fold = (context, { id, title, about, body }) => section({ fold: true, id, title, note: escape(about), open: context.sections.has(id), body });

function nextFold(start, context) {
  if (!start?.sources.length) return '';
  const tasks = takeable(start.queue).length;
  const known = start.queue ? tasks ? `${format.plural(tasks, 'task')} agents can take` : 'no task agents can take' : start.error ? 'could not be read' : '';
  return fold(context, { id: 'now-next', title: 'Up next', about: start.room?.full && tasks ? `${known}, once you have decided on what waits` : known, body: startBody(start) });
}

function endedFold(recent, hidden, context) {
  const title = 'Finished lately';
  if (context.errors.recent) return fold(context, { id: 'now-ended', title, about: 'could not be read', body: errorState('recent', 'Could not load finished Runs', context.errors.recent) });
  const runs = endedRuns(recent, hidden);
  return runs.length ? fold(context, { id: 'now-ended', title, about: format.plural(runs.length, 'Work Item'), body: endedBody(runs, context) }) : '';
}

function workSection(work, errors) {
  const failed = errors.running ? errorState('running', 'Could not load what is running', errors.running) : '';
  const shown = first(work.rows);
  const listed = shown.length ? rows(shown, { label: 'At work', framed: true }) : '';
  const all = work.rows.length > shown.length ? note({ html: `<a href="#work">See all ${format.count(work.rows.length)} in Work</a>` }) : '';
  return failed || listed ? section({ id: 'now-work', title: 'At work', body: stack([failed, listed, all]) }) : '';
}

/**
 * Whether something waits or runs that Ploeg's own answer does not hold: a linked agent session, prepared work, a report,
 * a hand-off or own work. The beginning of a new installation is shown only while there is none of it.
 * @param {object} input `state.now`.
 * @param {Parameters<typeof nowPage>[1]} [options]
 * @param {number} [now]
 * @returns {boolean}
 */
export function hasOtherWork(input, options = {}, now = Date.now()) {
  if (!input?.data) return false;
  return [offCourseRuns(input.data, answeredAlerts), waitingLinked(options.linked, now), options.prepared, options.handed, input.data.own].some(found => list(found).length > 0) || Boolean(options.reports?.waiting);
}

/** Everything the page reads from `state.now`, once: the lists without what the person put off, and what each row looks up. */
function readNow(input, options, now) {
  const quiet = sortOut(input.data, options.snoozes, now);
  const { working, leftover } = splitRunning(input.data);
  const errors = input.data.errors || {};
  const data = { ...quiet.data, errors, waiting: list(quiet.data.waiting), refused: list(quiet.data.refused), running: working, active: list(quiet.data.active), recent: list(quiet.data.recent) };
  const offCourse = offCourseRuns(data, answeredAlerts);
  const runs = errors.recent ? [] : data.recent;
  const handedBy = new Map(list(options.handed).filter(entry => entry.workItem?.id).map(entry => [String(entry.workItem.id), entry]));
  const putOff = quiet.snoozed.filter(({ kind }) => kind === 'work').map(({ entry }) => entry);
  const taken = new Set([...(errors.waiting ? [] : data.waiting), ...putOff].flatMap(entry => [entry, ...list(entry.samePullRequest)]).map(entry => String(entry.id)).concat(offCourse.map(run => String(run.workItemId))));
  const context = { ...options, demo: Boolean(data.demo), now, runs, errors, handedBy, taken, retryHere: options.retryHere !== false, lastFailure: failures(runs), leftover: unsnoozed(leftover, quiet), snoozable: Array.isArray(options.snoozes), sections: options.sections ?? new Set(), openRow: options.openRow ?? null };
  return { quiet, errors, data, offCourse, context, state: { ...input, data } };
}

/**
 * Renders Now as one calm page. It says how many things wait for the person, the same
 * number as the Now badge (`loopCounts`), and lists them once each: a sentence that says what is needed, one button, and
 * the rest behind the arrow of the row. Then what agents have in hand, with nothing to do for the person; and folded, the
 * tasks that could start next and the work that ended. It shows no money. New rows stay behind a button while the page is open.
 * @param {object} input `state.now` plus `shown` (the ids on screen, see `visibleNow`) and `summary` ({ data, error } of the 24-hour summary).
 * @param {{ start?: Parameters<typeof startBody>[0] | null, pending?: object[], handed?: object[], linked?: object[], permissions?: object[], prepared?: object[] | null, reports?: object | null, unfinished?: object | null, newcomer?: boolean, mayStart?: boolean, retryHere?: boolean, retryTogether?: boolean, canCancel?: boolean, sessions?: object[], grafanaUrl?: string, snoozes?: object[], snoozeOpen?: string | null, openRow?: string | null, showAll?: boolean, sections?: Set<string> }} [options]
 *   `start` is what `startBody` takes, `pending` the hand-offs made here that can be taken back, `handed` the rows of
 *   `GET /api/handoffs`, `openRow` the key of the row that stands open and `sections` the folds the person left open.
 *   `newcomer` offers the practice round to somebody who opens Now for the first time.
 * @param {number} [now]
 * @returns {string}
 */
export function nowPage(input, options = {}, now = Date.now()) {
  if (!input?.data) return input?.error ? page(failureMarkup(input.error)) : page([skeleton({ rows: 1, variant: 'text' }), skeleton({ rows: 5 })]);
  const { quiet, errors, data, offCourse, context, state } = readNow(input, options, now);
  const { data: visible, held } = visibleNow(data, input.shown ?? null);
  const { needYou } = loopCounts(state);
  const stale = errors.waiting ? 0 : staleCount(state);
  const things = waitingThings({ waiting: errors.waiting ? [] : visible.waiting, refused: errors.refused ? [] : data.refused, offCourse }, context);
  const also = alsoRows(options, context);
  const own = ownRows(data.own, context);
  const work = workRows({ running: errors.running ? [] : data.running, active: data.active }, options, context);
  return page([
    staleBanner(state, now),
    awayBanner(data),
    standing({ id: headId, head: headline(needYou, { capped: waitingStates.some(name => stateTruncated(data, name)), also: also.length }), sub: errors.running ? 'Unfold cannot tell which agents are at work.' : calmLine(work, needYou === 0) }),
    options.newcomer ? practiceOffer : '',
    errors.waiting ? errorState('waiting', 'Could not load what waits on you', errors.waiting) : '',
    errors.refused ? errorState('refused', 'Could not load tasks Ploeg could not start', errors.refused) : '',
    held.waiting ? showNew(format.plural(held.waiting, 'new Work Item')) : '',
    things.length || stale ? waitingList(things, context, { stale, label: 'What waits for you' }) : '',
    also.length ? section({ id: 'now-also', title: 'Also for you', body: rows(also, { label: 'Also for you', framed: true }) }) : '',
    own.length ? section({ id: 'now-own', title: 'You’re on it', description: 'Work you do yourself. No agent is on it.', body: rows(own, { label: 'Your own work', framed: true }) }) : '',
    workSection(work, errors),
    nextFold(options.start, context),
    endedFold(data.recent, work.ids, context),
    ...quietFolds(quiet, context),
    unsettledBanner(state, now),
  ]);
}
