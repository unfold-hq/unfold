import { badge, button, callout, cluster, composer, dialogFrame, disclosure, field, message, messageList, note, row, rows, stack, timeAgo } from '../../components/index.js';
import { answerLimit, askingPart, optionAnswer } from '../../core/blackboard.js';
import { escape } from '../../core/dom.js';
import { money } from '../../core/format.js';
import { runJump } from './parts.js';

const namesAPerson = /(?:er|or|ist)$/i;
const asker = question => question.beforeStart ? 'Ploeg' : question.role ? `The ${question.role}${namesAPerson.test(question.role) ? '' : ' agent'}` : 'An agent';
const inRound = question => `${asker(question)}${question.round ? ` · Round ${question.round}` : ''}`;

/** The form field name of the answer to `question`: one per question id, or `answer` for a question without one. */
export function answerField(question) {
  return question.id ? `answer:${question.id}` : 'answer';
}

/** Who asks, as the title of the part that holds the question. */
export function questionTitle(question) {
  if (question.beforeStart === 'too_big') return 'Ploeg suggests a split';
  return question.typed ? `${asker(question)} asks you` : `What ${asker(question).toLowerCase()} needs from you`;
}

function optionRows(options, choose) {
  return rows(options.map(({ answer, consequence, advised }, index) => row({
    title: answer, text: consequence, badge: advised ? badge({ label: 'The agent advises this', glyph: 'check' }) : '',
    controls: choose ? button({ label: 'Choose this', variant: advised ? 'primary' : 'secondary', size: 'sm', action: 'work-choose', id: `work-choose-${index}`, data: { id: String(index) }, ariaLabel: `Choose this, answer ${index + 1}` }) : '',
  })), { label: 'The answers to choose from', framed: true });
}

function earlierRows(entries, canUse) {
  if (!entries.length) return '';
  return rows(entries.slice(0, 2).map((entry, index) => row({
    icon: 'check', title: entry.answer, text: askingPart(entry.text).ask,
    meta: [entry.workItemId ? `Answered on <a href="#work/${encodeURIComponent(entry.workItemId)}">${escape(`Work Item ${entry.workItemId}`)}</a>, for the same change` : 'Answered on this Work Item', entry.at ? timeAgo(entry.at) : ''],
    controls: canUse ? button({ label: 'Use this answer', size: 'sm', action: 'work-answer-use', id: `work-answer-use-${index}`, data: { say: entry.answer } }) : '',
  })), { label: 'Answered earlier', framed: true });
}

function ownAnswer(question, detailId, resumes) {
  return composer({
    form: 'work-answer', data: { id: detailId }, id: 'work-answer-inline', name: answerField(question), label: 'Your answer', placeholder: 'Your answer', rows: 3, maxlength: answerLimit,
    actions: button({ label: question.beforeStart ? 'Answer and start' : 'Send answer', icon: 'send', variant: 'primary', type: 'submit', value: resumes ? 'resume' : 'restart' }),
  });
}

const asked = (parts, { choose, chosen }) => parts.map(({ entry, ask }, index) => stack([
  parts.length > 1 ? note({ text: `Question ${index + 1} of ${parts.length}` }) : '',
  `<p class="work-question-ask"${ask.length > 320 ? ' data-long' : ''} data-private>${escape(ask)}</p>`,
  entry.options && !chosen ? optionRows(entry.options, choose) : '',
])).join('');

function whatWasWritten(question, parts, because) {
  const written = parts.flatMap(({ entry, whole }) => [whole ? '' : entry.text, entry.background ?? '']).concat(because).filter(Boolean);
  const jump = question.runId ? runJump({ id: question.runId }) : '';
  if (!written.length) return jump;
  return disclosure({ summary: 'Read what the agent wrote', plain: true, id: `work-question-written-${question.id || question.runId || 'start'}`, body: stack([`<div class="prose" data-private>${written.map(text => `<p>${escape(text)}</p>`).join('')}</div>`, cluster([jump])]) });
}

const answerChosen = chosen => callout({
  tone: 'live', icon: 'send', title: 'Your answer goes out in 10 seconds. Then the agents go on.', body: `<p data-private>${escape(chosen.answer)}</p>`,
  actions: button({ label: 'Undo', icon: 'undo', action: 'work-choose-undo', id: 'work-choose-undo' }),
});

const shortReason = 240;

/**
 * The question a stopped Work Item waits on, for a person who may not read code: what the agent asks in large type, the
 * answers to choose from with what follows from each, and what answering costs. What the agent wrote around it is
 * folded. A question without options has a field for the answer, with what people answered earlier about this change
 * (`earlier`) ready to use. `chosen` is the option that goes out within a few seconds, with Undo. Several questions are
 * answered together in the Answer dialog. `because` is what the agent wrote about why it stopped, when that says more
 * than the question; `commentsIn` names the tracker whose comments Ploeg reads as an answer, or is empty.
 */
export function questionPart(question, { canAnswer = false, demo = false, others = [], resume = null, because = '', commentsIn = '', earlier = [], chosen = null, detailId = '' } = {}) {
  if (!question) return '';
  const all = [question, ...others];
  const several = others.length > 0;
  const resumes = Boolean(resume) && Boolean(question.id) && resume.readyAfter(all.map(entry => entry.id));
  const single = canAnswer && !several;
  const parts = all.map(entry => ({ entry, ...askingPart(entry.text) }));
  const words = asked(parts, { choose: single, chosen });
  if (chosen && canAnswer) return `<div id="work-question" role="status">${stack([words, answerChosen(chosen)])}</div>`;
  const brief = because && because.length <= shortReason;
  const answer = several ? cluster([button({ label: 'Answer all', icon: 'send', variant: 'primary', action: 'work-answer-own' })])
    : question.options ? cluster([button({ label: 'Write your own answer', variant: 'ghost', action: 'work-answer-own' })])
    : ownAnswer(question, detailId, resumes);
  const restart = resumes && !several && !question.options ? button({ label: 'Start over with your answer', variant: 'ghost', size: 'sm', action: 'work-answer-own' }) : '';
  const goesOn = resumes ? `the work goes on where it stopped, for at most ${money(resume.poolUsd)}` : question.beforeStart ? 'the work starts, from the Team’s budget' : 'the agents start again, from the Team’s budget';
  const cost = demo ? 'In the demo nothing is stored, nothing restarts and nothing is spent.' : `Nothing happens until you ${question.options && !several ? 'choose' : 'answer'}. After that ${goesOn}.`;
  const viewer = `Only a member who may restart work can answer here.${commentsIn ? ` You can still answer in a comment in ${commentsIn}.` : ''}`;
  return `<div id="work-question">${stack([
    words, brief ? `<p data-private>${escape(because)}</p>` : '', earlierRows(earlier, single), canAnswer ? answer : '',
    note({ text: canAnswer ? cost : viewer }), whatWasWritten(question, parts, brief ? '' : because), canAnswer ? cluster([restart]) : '',
  ])}</div>`;
}

/**
 * The answered questions of a Work Item that did not continue after its answer: each question with the stored answer and
 * who gave it, and that nothing runs until a person resumes it.
 */
export function answeredPart(questions) {
  if (!questions.length) return '';
  return stack([
    messageList(questions.flatMap(question => [
      message({ who: inRound(question), text: question.text }),
      message({ own: true, who: question.answeredBy && question.answeredBy !== 'person' ? question.answeredBy : 'Your answer', text: question.answer }),
    ])),
    note({ text: `Ploeg has ${questions.length > 1 ? 'every answer' : 'the answer'}, but the work did not continue. Nothing runs until a person resumes it.` }),
  ]);
}

const cancel = button({ label: 'Cancel', action: 'close-dialog' });

/** The Resume dialog of a Work Item whose questions are all answered: what resuming costs, and Ploeg's refusal when it came. */
export function resumeDialogMarkup(detail, resume, { demo = false, busy = false, error = '' } = {}) {
  const body = demo ? 'This is the demo: nothing resumes and nothing is spent.' : `Ploeg reopens Round ${resume.fromRound} on the same branch and keeps the Rounds before it. Its Runs read your answer. This Round: up to ${money(resume.roundCapUsd)}, in total up to ${money(resume.poolUsd)}.`;
  return dialogFrame({
    form: 'work-resume', data: { id: detail.item.id }, title: `Resume Round ${resume.fromRound}?`,
    body: [error ? `<div role="alert">${callout({ tone: 'danger', title: 'Ploeg did not resume it', body: `<p>${escape(error)}</p>` })}</div>` : '', `<p>${escape(body)}</p>`],
    actions: [cancel, button({ label: demo ? 'Resume (demo)' : `Resume Round ${resume.fromRound}`, variant: 'primary', type: 'submit', disabled: busy || demo })],
  });
}

const offered = (question, target) => question.options ? cluster(question.options.map(option => button({ label: option.answer, size: 'sm', action: 'work-answer-use', data: { say: optionAnswer(option), for: target } })), { gap: 'sm' }) : '';

function sending(list, { demo, budget, resume }) {
  const ids = list.map(question => question.id).filter(Boolean);
  const canResume = Boolean(resume) && ids.length === list.length && resume.readyAfter(ids);
  const restartCost = `It spends from the Team’s budget${budget ? `, up to ${budget} like the last attempt` : ''}.`;
  const send = (label, value, options) => button({ label, variant: 'primary', type: 'submit', value, ...options });
  if (demo) return { effect: 'Nothing runs in the demo, so nothing is stored or restarted. In a live workbench this sends your answer to Ploeg and continues the Work Item.', actions: [send('Answer (demo)', 'restart', { disabled: true })] };
  if (canResume) return {
    effect: `The agents read your answer and continue on the same branch. That costs at most ${money(resume.poolUsd)}, of which ${money(resume.roundCapUsd)} in this Round. Starting over begins again with the first agent instead. ${restartCost}`,
    actions: [send('Answer and start over', 'restart', { variant: 'secondary' }), send('Send answer', 'resume')],
  };
  if (list.some(question => question.beforeStart)) return { effect: 'Every agent reads the question and your answer. Starting spends from the Team’s budget.', actions: [send('Answer and start', 'restart')] };
  return { effect: `The agents start again. They read the question and your answer. ${restartCost}`, actions: [send('Answer and restart', 'restart')] };
}

/**
 * The Answer dialog: every question the Work Item waits on, each with its own answer field, and what sending does and
 * costs in Ploeg's own numbers. When Ploeg offers to resume the Round that asked and these answers are all it waits
 * for, resuming is the main action, with the most it costs from `resume`, and starting over
 * is the secondary one with its own cost line. Without an offer (an older ploegd, or a question without an id) the
 * only action starts the Work Item over. `filled` is the answer a link carried (`say`) and the id of the question it
 * is for; it fills that question's field, or the first one's without an id.
 */
export function answerDialogMarkup(detail, questions, { demo = false, budget = '', resume = null, filled = null } = {}) {
  const list = (Array.isArray(questions) ? questions : [questions]).filter(Boolean);
  const several = list.length > 1;
  const said = filled?.say ? list.findIndex((question, index) => filled.question ? question.id === filled.question : index === 0) : -1;
  const { effect, actions } = sending(list, { demo, budget, resume });
  const fields = list.map((question, index) => {
    const id = `work-answer-text-${index}`;
    return stack([
      messageList([message({ who: `${several ? `Question ${index + 1} · ` : ''}${inRound(question)}`, text: question.text })]),
      field({
        id, name: answerField(question), type: 'textarea', rows: 4, maxlength: answerLimit, required: true, value: index === said ? filled.say : '',
        label: several ? `Your answer to question ${index + 1}` : 'Your answer', hint: index === 0 ? `Say what the agent should do, as you would to a colleague. At most ${answerLimit} characters${several ? ' each. The work goes on once every question has an answer' : ''}. It is stored under your name.` : '',
      }),
      offered(question, id),
    ]);
  });
  return dialogFrame({
    form: 'work-answer', data: { id: detail.item.id }, title: several ? `Answer the agent’s ${list.length} questions` : list.some(question => question.beforeStart) ? 'Answer Ploeg' : 'Answer the agent',
    body: [said === -1 || filled.earlier ? '' : callout({ tone: 'accent', title: 'This answer came with the link you opened', body: '<p>Read it and change what you want. Nothing is sent before you press the button below.</p>' }), ...fields, `<p>${escape(effect)}</p>`],
    actions: [cancel, ...actions],
  });
}
