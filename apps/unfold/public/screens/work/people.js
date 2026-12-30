import * as ui from '../../core/ui.js';
import { takesNotes } from '../../core/blackboard.js';
import { takeControlOffer, takeOverMarkup, takeOverOf } from '../../core/take-over.js';
import { ownComputerMarkup, runOnOwnComputer } from '../../core/own-computer.js';
import { correctButton, correcting, correctionMarkup } from '../../core/correction.js';
import { ownWorkOf } from '../../core/own-work.js';
import { ownWorkMarkup } from '../../core/own-work-view.js';
import { answeredAlerts, offCourseBox, strayingRuns } from '../../core/off-course.js';
import { canStop, viewerOf } from './records.js';
import { approvedOwnWork } from './review.js';

export const takenOverMarkup = (detail, model) => takeOverMarkup(detail, { viewer: viewerOf(model), busy: Boolean(model.takeOverBusy), result: model.takeOverResult ?? null });

/** Who has the work: the person who does a step on their own computer, or who took the Work Item over, with the way to hand it back. '' while nobody does. */
export const heldByPersonMarkup = (detail, model) => runOnOwnComputer(detail) ? ownComputerMarkup(detail, model) : takeOverOf(detail)?.state && !correcting(detail) && !ownWorkOf(detail.item) ? takenOverMarkup(detail, model) : '';

const thinksItIsDone = model => strayingRuns(model.course?.data?.runs, answeredAlerts)[0]?.problems[0].problem === 'already_done';

export function boxControl(detail, model) {
  if (model.takeOverResult || !takeControlOffer(detail, viewerOf(model))?.enabled) return '';
  return ui.button({ label: 'Take control', icon: 'pause-circle', size: 'sm', action: 'work-take-control', disabled: Boolean(model.takeOverBusy), data: { id: detail.item.id } });
}

export function offCourseMarkup(detail, model) {
  const { item } = detail;
  const viewer = viewerOf(model);
  const correct = correctButton(detail, viewer, { variant: 'primary', busy: Boolean(model.writeBusy) });
  const note = !correct && model.canWrite && takesNotes(item) ? ui.button({ label: 'Leave a note', icon: 'send', size: 'sm', action: 'work-note-open' }) : '';
  const cancel = thinksItIsDone(model) && model.canCancel && canStop(detail) ? ui.button({ label: 'Cancel Work Item', icon: 'x-circle', size: 'sm', action: 'work-cancel', disabled: Boolean(model.cancelBusy), data: { id: item.id } }) : '';
  const box = correcting(detail) ? '' : offCourseBox(model.course?.data?.runs, { workItemId: item.id, now: model.now, answered: answeredAlerts, correct, actions: [note, cancel, boxControl(detail, model)].filter(Boolean) });
  return `${correctionMarkup(detail, { viewer, busy: Boolean(model.writeBusy) })}${box}`;
}

export const ownWorkPart = (detail, model) => ownWorkMarkup(detail, { ...model.ownWork, approved: approvedOwnWork(detail) });
