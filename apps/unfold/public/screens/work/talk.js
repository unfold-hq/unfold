import { button } from '../../core/ui.js';
import { icon } from '../../core/icons.js';
import { noteLimit } from '../../core/blackboard.js';
import { cx, escape, usd } from '../../live/parts.js';

function noteForm(view, id) {
  const field = escape(`${id}-note-text`);
  return `<form class="${cx('lv-intent-form', 'is-steer')}" data-form="work-note" data-id="${escape(view.id)}" novalidate><p class="lv-intent-reach lv-tone-live">${icon('eye')}<span>The agents read this</span></p><label class="lv-intent-hint" for="${field}">The next Run starts with your note, and the one working now can read it before it finishes.</label><textarea class="lv-intent-text" id="${field}" name="text" rows="2" maxlength="${noteLimit}" required placeholder="Tell the agents what to change"></textarea><p class="field-error" data-error-for="text" hidden></p><div class="lv-intent-foot"><span class="lv-intent-cost">A note costs nothing by itself.</span>${button({ label: 'Leave note', variant: 'primary', size: 'sm', type: 'submit' })}</div></form>`;
}

/**
 * The intent bar: one place to talk to the work, with three modes chosen by radio buttons that work without script.
 * Steer reaches the agents (only for a Work Item started in Unfold, through its session), Ask never does and is
 * answered from the record when it can be, Add context attaches a file the next Run reads. Each mode says who reads
 * the message and what it costs before it is sent.
 * @param {object} view A `workView` result.
 * @param {{ id?: string, mode?: 'steer'|'ask'|'context' }} [options]
 * @returns {string}
 */
export function intentBar(view, { id = `lv-intent-${view.id}`, mode } = {}) {
  const chosen = mode ?? (view.canSteer || view.canNote ? 'steer' : 'ask');
  const allowance = view.allowance ? `${usd(Math.max(0, view.allowance.remainingUsd))} of ${usd(view.allowance.limitUsd)} Ask Allowance left` : 'Paid from your Team’s Ask Allowance when the record cannot answer it';
  const radio = (value, label) => `<label class="lv-intent-mode"><input class="${cx('lv-intent-radio', `is-${value}`)}" type="radio" id="${escape(id)}-mode-${value}" name="${escape(id)}-mode" value="${value}"${chosen === value ? ' checked' : ''}><span>${escape(label)}</span></label>`;
  const steer = view.canSteer
    ? `<form class="${cx('lv-intent-form', 'is-steer')}" data-form="work-steer" data-id="${escape(view.id)}" data-session="${escape(view.session.id)}" novalidate><p class="lv-intent-reach lv-tone-live">${icon('eye')}<span>The agents read this</span></p><label class="lv-intent-hint" for="${escape(`${id}-steer-text`)}">The agent working now reads this mid-task if its agent tool supports that. Otherwise the next Run picks it up.</label><textarea class="lv-intent-text" id="${escape(`${id}-steer-text`)}" name="text" rows="2" maxlength="16000" required placeholder="Tell the agents what to change"></textarea><div class="lv-intent-foot"><span class="lv-intent-cost">No charge of its own; the Run spends from the Shift Budget.</span>${button({ label: 'Steer', variant: 'primary', size: 'sm', type: 'submit' })}</div></form>`
    : view.canNote ? noteForm(view, id)
    : `<div class="${cx('lv-intent-form', 'is-steer', 'is-off')}"><p class="lv-intent-reach">${icon('info')}<span>Steering is not open here</span></p><p class="lv-intent-hint">${escape(view.steerReason)}</p></div>`;
  const ask = view.canAsk
    ? `<form class="${cx('lv-intent-form', 'is-ask')}" data-form="work-ask" data-id="${escape(view.id)}" novalidate><p class="lv-intent-reach lv-tone-review">${icon('eye-off')}<span>The agents do not see this</span></p><label class="lv-intent-hint" for="${escape(`${id}-ask-text`)}">Answered from the record when it can be. It never changes the work.</label><textarea class="lv-intent-text" id="${escape(`${id}-ask-text`)}" name="question" rows="2" maxlength="2000" required placeholder="Why did it stop? What has it cost?"></textarea><p class="field-error" data-error-for="question" hidden></p><div class="lv-intent-foot"><span class="lv-intent-cost">${escape(allowance)}</span>${button({ label: 'Ask', variant: 'primary', size: 'sm', type: 'submit' })}</div></form>`
    : `<div class="${cx('lv-intent-form', 'is-ask', 'is-off')}"><p class="lv-intent-reach">${icon('info')}<span>Asks are not open here</span></p><p class="lv-intent-hint">Unfold could not load the Asks for this Work Item.</p></div>`;
  const contextOff = view.canAddContext === false;
  const contextHint = view.closed ? 'This Work Item is closed, so it takes no more context.' : contextOff ? 'Your role reads this Work Item; a developer adds context.' : 'A file or an archive with a note. Ploeg keeps it with the Work Item and the agents read it as evidence, not as instructions.';
  const context = `<div class="${cx('lv-intent-form', 'is-context', contextOff ? 'is-off' : '')}"><p class="lv-intent-reach lv-tone-attention">${icon('folder')}<span>Every Role reads this from its next Run</span></p><p class="lv-intent-hint">${escape(contextHint)}</p><div class="lv-intent-foot"><span class="lv-intent-cost">At most 20 MiB</span>${button({ label: 'Choose a file', icon: 'plus', size: 'sm', action: 'work-context-add', disabled: contextOff })}</div></div>`;
  return `<section class="lv-intent" aria-labelledby="${escape(id)}-title"><h2 class="sr-only" id="${escape(id)}-title">Talk to this work</h2><fieldset class="lv-intent-modes"><legend class="sr-only">What your message does</legend>${radio('steer', 'Steer')}${radio('ask', 'Ask')}${radio('context', 'Add context')}</fieldset>${steer}${ask}${context}</section>`;
}

