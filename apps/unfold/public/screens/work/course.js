import { button, callout, message, messageList, note, stack } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { time } from '../../core/format.js';
import { canCorrect, correcting } from '../../core/correction.js';
import { answeredAlerts, lasting, strayingRuns, tellMe, toNobody, toldSentence } from '../../core/off-course.js';
import { takeControlOffer, takeOverOf } from '../../core/take-over.js';
import { canStop, viewerOf } from './records.js';

const sentence = text => text ? `${text}${/[.!?]$/.test(text) ? '' : '.'}` : '';
const small = text => `${text.charAt(0).toLowerCase()}${text.slice(1)}`;

/** The button that opens the correction, or '' when the viewer cannot correct the agent now. */
export function correctButton(detail, viewer, { label = 'Correct it', variant = 'secondary', size = 'md', busy = false } = {}) {
  return canCorrect(detail, viewer) ? button({ label, icon: 'send', variant, size, action: 'work-correct-open', disabled: busy, data: { id: detail.item.id } }) : '';
}

/** The button that stops the agent at a safe point so that a person goes on, or '' when the viewer cannot. */
export function takeControlButton(detail, model) {
  if (model.takeOverResult || !takeControlOffer(detail, viewerOf(model))?.enabled) return '';
  return button({ label: 'Take control', icon: 'pause-circle', size: 'sm', action: 'work-take-control', disabled: Boolean(model.takeOverBusy), data: { id: detail.item.id } });
}

function straying({ told, problems: [first, ...rest] }, now) {
  const also = rest.length ? `Also: ${rest.map(alert => alert.title.toLowerCase()).join('; ')}.` : '';
  return {
    head: `The agent ${small(first.title)}`,
    subHtml: `For ${lasting(first, now)} now. ${escape([sentence(first.reason), first.ask, also].filter(Boolean).join(' '))}`,
    extra: stack([
      first.wrote ? messageList([message({ who: 'It wrote', text: first.wrote })]) : '',
      told ? note({ html: `${escape(toldSentence(told))}${toNobody(told) ? ` ${tellMe}` : ''}` }) : '',
    ], { gap: 'sm' }),
  };
}

const seeRun = runId => button({ label: 'See what it does', icon: 'eye', action: 'work-run', data: { id: runId } });
const itIsFine = (workItemId, runId, size) => button({ label: 'It is fine', icon: 'check', size, action: 'work-course-fine', data: { id: workItemId, run: runId } });

/**
 * Where a Work Item stands whose running agent went off course, for `standing`: what is wrong, for how long, the measured
 * fact or the agent's own words, what to do, who was told, and the ways to do it. Null while every agent is on course.
 * @param {object} detail
 * @param {object} model
 */
export function offCourseStanding(detail, model) {
  if (correcting(detail)) return null;
  const [run] = strayingRuns(model.course?.data?.runs, answeredAlerts);
  if (!run) return null;
  const { item } = detail;
  const correct = correctButton(detail, viewerOf(model), { variant: 'primary', busy: Boolean(model.writeBusy) });
  const cancel = run.problems[0].problem === 'already_done' && model.canCancel && canStop(detail) ? button({ label: 'Cancel this work', icon: 'x-circle', action: 'work-cancel', disabled: Boolean(model.cancelBusy), data: { id: item.id } }) : '';
  return { ...straying(run, model.now), tone: 'danger', actions: `${correct}${cancel}${seeRun(run.runId)}`, more: itIsFine(item.id, run.runId, 'sm') };
}

/** The other agents of a Work Item that went off course at the same time, each as a notice. */
export function alsoOffCourse(detail, model) {
  if (correcting(detail)) return '';
  return strayingRuns(model.course?.data?.runs, answeredAlerts).slice(1).map(run => {
    const { head, subHtml, extra } = straying(run, model.now);
    return callout({ tone: 'danger', title: head, body: `<p>${subHtml}</p>${extra}`, actions: [seeRun(run.runId), itIsFine(detail.item.id, run.runId, 'sm')] });
  }).join('');
}

const quoted = text => messageList([message({ own: true, text })]);
const withTheTask = (detail, correction) => (detail.personNotes ?? []).some(entry => entry.by === correction.by && entry.text === correction.note.trim());
const followedBy = (detail, correction) => (detail.shifts ?? []).filter(shift => Date.parse(shift.openedAt) >= Date.parse(correction.requestedAt)).length;

/** Where a Work Item stands whose agent stops to go on with a person's words, for `standing`; null otherwise. */
export function correctionStanding(detail, viewer) {
  if (!correcting(detail)) return null;
  const { correction } = detail;
  return {
    head: `The agent stops to go on with ${correction.by === viewer?.id ? 'your' : `${correction.name}’s`} words`, tone: 'live', live: true,
    subHtml: escape(`Asked at ${time(correction.requestedAt)}. It finishes the step it is on first, usually within two minutes. You can close this page.`),
    extra: quoted(correction.note),
  };
}

/**
 * What became of the newest correction of a Work Item: passed on while the attempt that got it is the newest, or not
 * passed on and why. Empty when there is nothing to say any more.
 * @param {object} detail
 * @param {{ viewer: { id?: string, role?: string } | null, busy?: boolean }} options
 * @returns {string}
 */
export function correctionNotice(detail, { viewer, busy = false }) {
  const correction = detail?.correction;
  if (!correction || correcting(detail)) return '';
  if (correction.state === 'sent') {
    if (followedBy(detail, correction) > 1) return '';
    const known = withTheTask(detail, correction);
    return note({ text: `${correction.by === viewer?.id ? 'You' : correction.name} corrected the agent at ${time(correction.requestedAt)}. A fresh one went on at ${time(correction.settledAt)}, from the same branch${known ? '. The words stand with the task.' : `, with: “${correction.note}”`}` });
  }
  if (followedBy(detail, correction)) return '';
  const next = takeOverOf(detail)?.state === 'taken_over' ? 'The agent did stop. Hand the work back yourself to let it go on, and say it there.' : 'Send it again if it still matters.';
  return callout({ tone: 'attention', title: 'The correction did not reach the agent', body: `<p>${escape(correction.reason)} ${escape(next)}</p>${quoted(correction.note)}`, actions: correctButton(detail, viewer, { label: 'Send it again', busy }) });
}
