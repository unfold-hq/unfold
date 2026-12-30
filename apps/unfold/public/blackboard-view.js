import { escape } from './core/dom.js';
import { icon } from './core/icons.js';
import * as ui from './core/ui.js';
import { markdown } from './core/markdown.js';
import { verdict as verdictMeta } from './core/states.js';
import { money } from './core/format.js';
import { answerLimit, answeredBy, askingPart, noteLimit, optionAnswer, reviewDisagreements, takesNotes, workItemFindings } from './core/blackboard.js';

const findingsClip = 1200;

const jump = (id, label) => `<button type="button" class="button ghost xs work-jump" data-action="work-run" data-id="${escape(id)}">${escape(label)}${icon('arrow')}</button>`;
const namesAPerson = /(?:er|or|ist)$/i;
const asker = question => question.beforeStart ? 'Ploeg' : question.role ? `The ${question.role}${namesAPerson.test(question.role) ? '' : ' agent'}` : 'An agent';
const clip = (value, max) => { const body = String(value ?? '').trim(); return body.length > max ? `${body.slice(0, max - 1)}…` : body; };


const whole = value => `<p data-private>${escape(value)}</p>`;

function optionList(options, choose) {
  const card = (option, index) => {
    const advice = option.advised ? `<p class="work-option-advice">${icon('check')}<span>${escape('The agent advises this')}</span></p>` : '';
    const pick = choose ? ui.button({ label: 'Choose this', variant: option.advised ? 'primary' : 'secondary', action: 'work-choose', id: `work-choose-${index}`, data: { id: String(index) }, ariaLabel: `Choose this, answer ${index + 1}` }) : '';
    return `<li class="work-option"${option.advised ? ' data-advised' : ''}>${advice}<p class="work-option-answer" data-private>${escape(option.answer)}</p>${option.consequence ? `<p class="work-option-consequence" data-private>${escape(option.consequence)}</p>` : ''}${pick}</li>`;
  };
  return `<ul class="work-options" aria-label="${escape('The answers to choose from')}">${options.map(card).join('')}</ul>`;
}

function earlierMarkup(entries, canUse) {
  return entries.slice(0, 2).map((entry, index) => {
    const where = entry.workItemId ? `Answered earlier on <a href="#work/${encodeURIComponent(entry.workItemId)}">${escape(`Work Item ${entry.workItemId}`)}</a>, for the same change` : escape('Answered earlier on this Work Item');
    const { ask } = askingPart(entry.text);
    return `<div class="work-earlier"><p class="work-earlier-lead">${icon('check')}<span>${where}${entry.at ? ` · ${ui.timeAgo(entry.at)}` : ''}</span></p><p class="meta" data-private>${escape(clip(ask, 320))}</p><p class="work-earlier-answer" data-private>${escape(entry.answer)}</p>${canUse ? ui.button({ label: 'Use this answer', size: 'sm', action: 'work-answer-use', id: `work-answer-use-${index}`, data: { say: entry.answer } }) : ''}</div>`;
  }).join('');
}

function ownAnswer(question, detailId, resumes) {
  const name = escape(answerField(question));
  return `<form data-form="work-answer" data-id="${escape(detailId)}" class="work-own-answer" novalidate><label class="field-label" for="work-answer-inline">Your answer</label><textarea id="work-answer-inline" name="${name}" rows="3" maxlength="${answerLimit}" required></textarea><p class="field-error" data-error-for="${name}" hidden></p><div class="work-decision-actions">${ui.button({ label: question.beforeStart ? 'Answer and start' : 'Send answer', icon: 'send', variant: 'primary', type: 'submit', value: resumes ? 'resume' : 'restart' })}</div></form>`;
}

/**
 * The question a stopped Work Item waits on, at the top of its decision box, for a person who may not read code: who
 * asks, what they ask in large type, the answers to choose from with what follows from each, and what answering costs.
 * What the agent wrote around it is folded. A question without options has a field for the answer, with what people
 * answered earlier about this change (`earlier`) ready to use. `chosen` is the option that goes out within a few
 * seconds, with Undo. Several questions are answered together in the Answer dialog. `because` is what the agent wrote
 * about why it stopped, when that says more than the question; `commentsIn` names the tracker whose comments Ploeg
 * reads as an answer, or is empty.
 */
export function questionMarkup(question, { canAnswer = false, demo = false, others = [], resume = null, because = '', commentsIn = '', earlier = [], chosen = null, detailId = '' } = {}) {
  if (!question) return '';
  const lead = question.beforeStart === 'too_big' ? 'Ploeg suggests a split' : question.typed ? `${asker(question)} asks you` : `What ${asker(question).toLowerCase()} needs from you`;
  const all = [question, ...others];
  const several = others.length > 0;
  const resumes = Boolean(resume) && Boolean(question.id) && resume.readyAfter(all.map(entry => entry.id));
  const single = canAnswer && !several;
  const parts = all.map(entry => ({ entry, ...askingPart(entry.text) }));
  const asked = ({ entry, ask }, index) => `<div class="work-question-part">${several ? `<p class="overline">${escape(`Question ${index + 1} of ${all.length}`)}</p>` : ''}<p class="work-question-ask"${ask.length > 320 ? ' data-long' : ''} data-private>${escape(ask)}</p>${entry.options && !chosen ? optionList(entry.options, single) : ''}</div>`;
  const shortWhy = because && because.length <= 240;
  const why = shortWhy ? `<p class="work-question-why" data-private>${escape(because)}</p>` : '';
  const written = parts.flatMap(({ entry, whole: complete }) => [complete ? '' : entry.text, entry.background ?? '']).concat(shortWhy ? '' : because).filter(Boolean);
  const jumps = question.runId ? jump(question.runId, 'Show this Run') : '';
  const fold = written.length ? ui.disclosure({ summary: 'Read what the agent wrote', plain: true, id: `work-question-written-${question.id || question.runId || 'start'}`, body: `<div class="work-question-written">${written.map(whole).join('')}${jumps}</div>` }) : jumps;
  if (chosen && canAnswer) {
    return `<div class="work-question" id="work-question">${parts.map(asked).join('')}<div class="work-chosen" role="status"><p class="work-option-answer" data-private>${escape(chosen.answer)}</p><p>${escape('Your answer goes out in 10 seconds. Then the agents go on.')}</p>${ui.button({ label: 'Undo', icon: 'undo', action: 'work-choose-undo', id: 'work-choose-undo' })}</div></div>`;
  }
  const own = question.options ? ui.button({ label: 'Write your own answer', variant: 'ghost', action: 'work-answer-own' }) : ownAnswer(question, detailId, resumes);
  const answer = several ? `<div class="work-decision-actions">${ui.button({ label: 'Answer all', icon: 'send', variant: 'primary', action: 'work-answer-own' })}</div>` : own;
  const restart = resumes && !several && !question.options ? ui.button({ label: 'Start over with your answer', variant: 'ghost', action: 'work-answer-own' }) : '';
  const goesOn = resumes ? `the work goes on where it stopped, for at most ${money(resume.poolUsd)}` : question.beforeStart ? 'the work starts, from the Team’s budget' : 'the agents start again, from the Team’s budget';
  const cost = demo ? 'In the demo nothing is stored, nothing restarts and nothing is spent.' : `Nothing happens until you ${question.options && !several ? 'choose' : 'answer'}. After that ${goesOn}.`;
  const viewer = `Only a member who may restart work can answer here.${commentsIn ? ` You can still answer in a comment in ${commentsIn}.` : ''}`;
  return `<div class="work-question" id="work-question"><p class="overline work-question-lead">${icon('help-circle')}<span>${escape(lead)}</span></p>${parts.map(asked).join('')}${why}${earlierMarkup(earlier, single)}${canAnswer ? answer : ''}<div class="work-question-more">${fold}${canAnswer ? restart : ''}</div><p class="meta">${escape(canAnswer ? cost : viewer)}</p></div>`;
}

/**
 * The answered questions of a Work Item that did not continue after its answer, at the top of its decision box: each
 * question with the stored answer and who gave it, and that nothing runs until a person resumes it.
 */
export function answeredMarkup(questions) {
  if (!questions.length) return '';
  const several = questions.length > 1;
  const quotes = questions.map(question => `<blockquote class="work-quote work-question-text"><p data-private>${escape(`“${clip(question.text, 600)}”`)}</p><p data-private>${escape(`Answer: ${question.answer}`)}</p><footer class="meta">${escape(`${asker(question)}${question.round ? ` · Round ${question.round}` : ''}${question.answeredBy && question.answeredBy !== 'person' ? ` · answered by ${question.answeredBy}` : ''}`)}</footer></blockquote>`).join('');
  return `<div class="work-question" data-tone="attention"><p class="overline work-question-lead">${icon('check')}<span>${escape(several ? 'Your answers are stored' : 'Your answer is stored')}</span></p>${quotes}<p class="meta">${escape(`Ploeg has ${several ? 'every answer' : 'the answer'}, but the work did not continue. Nothing runs until a person resumes it.`)}</p></div>`;
}

/** The Resume dialog of a Work Item whose questions are all answered: what resuming costs, and Ploeg's refusal when it came. */
export function resumeDialogMarkup(detail, resume, { demo = false, busy = false, error = '' } = {}) {
  const failure = error ? `<div role="alert">${ui.callout({ tone: 'danger', title: 'Ploeg did not resume it', body: `<p>${escape(error)}</p>` })}</div>` : '';
  const body = demo ? 'This is the demo: nothing resumes and nothing is spent.' : `Ploeg reopens Round ${resume.fromRound} on the same branch and keeps the Rounds before it. Its Runs read your answer. This Round: up to ${money(resume.roundCapUsd)}, in total up to ${money(resume.poolUsd)}.`;
  return `<form data-form="work-resume" data-id="${escape(detail.item.id)}" class="work-answer-dialog" novalidate aria-labelledby="confirm-title"><header class="dialog-header"><h2 id="confirm-title">${escape(`Resume Round ${resume.fromRound}?`)}</h2>${ui.iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body">${failure}<p>${escape(body)}</p></div><footer class="dialog-footer">${ui.button({ label: 'Cancel', action: 'close-dialog' })}${ui.button({ label: demo ? 'Resume (demo)' : `Resume Round ${resume.fromRound}`, variant: 'primary', type: 'submit', disabled: busy || demo })}</footer></form>`;
}

/** The form field name of the answer to `question`: one per question id, or `answer` for a question without one. */
export function answerField(question) {
  return question.id ? `answer:${question.id}` : 'answer';
}

const offered = (question, field) => question.options ? `<div class="work-answer-offers" role="group" aria-label="${escape('Answers the agent offers')}">${question.options.map(option => ui.button({ label: option.answer, size: 'sm', action: 'work-answer-use', data: { say: optionAnswer(option), for: field } })).join('')}</div>` : '';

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
  const starts = list.some(question => question.beforeStart);
  const said = filled?.say ? list.findIndex((question, index) => filled.question ? question.id === filled.question : index === 0) : -1;
  const fields = list.map((question, index) => {
    const id = `work-answer-text-${index}`;
    const quote = `<blockquote class="work-quote"><p data-private>${escape(`${several ? `Question ${index + 1}: ` : ''}“${question.text}”`)}</p><footer class="meta">${escape(`${asker(question)}${question.round ? ` · Round ${question.round}` : ''}`)}</footer></blockquote>`;
    return `${quote}<div class="field"><label class="field-label" for="${id}">${escape(several ? `Your answer to question ${index + 1}` : 'Your answer')}</label><textarea id="${id}" name="${escape(answerField(question))}" rows="4" maxlength="${answerLimit}" required aria-describedby="work-answer-hint">${index === said ? escape(`\n${filled.say}`) : ''}</textarea>${offered(question, id)}<p class="field-error" data-error-for="${escape(answerField(question))}" hidden></p></div>`;
  }).join('');
  const hint = `<p class="field-hint" id="work-answer-hint">${escape(`Say what the agent should do, as you would to a colleague. At most ${answerLimit} characters${several ? ' each. The work goes on once every question has an answer' : ''}. It is stored under your name.`)}</p>`;
  const came = said === -1 || filled.earlier ? '' : ui.callout({ tone: 'accent', title: 'This answer came with the link you opened', body: `<p>${escape('Read it and change what you want. Nothing is sent before you press the button below.')}</p>` });
  const ids = list.map(question => question.id).filter(Boolean);
  const canResume = Boolean(resume) && ids.length === list.length && resume.readyAfter(ids);
  const restartCost = `It spends from the Team’s budget${budget ? `, up to ${budget} like the last attempt` : ''}.`;
  let effect;
  let actions;
  if (demo) {
    effect = ui.callout({ tone: 'neutral', title: 'Not available in the demo', body: `<p>${escape('Nothing runs here, so nothing is stored or restarted. In a live workbench this sends your answer to Ploeg and continues the Work Item.')}</p>` });
    actions = ui.button({ label: 'Answer (demo)', variant: 'primary', type: 'submit', disabled: true });
  } else if (canResume) {
    effect = ui.callout({ tone: 'neutral', title: 'The work goes on where it stopped', body: `<p>${escape(`The agents read your answer and continue on the same branch. That costs at most ${money(resume.poolUsd)}, of which ${money(resume.roundCapUsd)} in this Round.`)}</p><p class="meta">${escape(`Starting over begins again with the first agent instead. ${restartCost}`)}</p>` });
    actions = `${ui.button({ label: 'Answer and start over', type: 'submit', value: 'restart' })}${ui.button({ label: 'Send answer', variant: 'primary', type: 'submit', value: 'resume' })}`;
  } else if (starts) {
    effect = ui.callout({ tone: 'attention', title: 'This starts the work', body: `<p>${escape('Every agent reads the question and your answer. Starting spends from the Team’s budget.')}</p>` });
    actions = ui.button({ label: 'Answer and start', variant: 'primary', type: 'submit', value: 'restart' });
  } else {
    effect = ui.callout({ tone: 'attention', title: 'The agents start again', body: `<p>${escape(`They read the question and your answer. ${restartCost}`)}</p>` });
    actions = ui.button({ label: 'Answer and restart', variant: 'primary', type: 'submit', value: 'restart' });
  }
  return `<form data-form="work-answer" data-id="${escape(detail.item.id)}" class="work-answer-dialog" novalidate><header class="dialog-header"><h2 id="confirm-title">${escape(several ? `Answer the agent’s ${list.length} questions` : starts ? 'Answer Ploeg' : 'Answer the agent')}</h2>${ui.iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body">${came}${fields}${hint}${effect}</div><footer class="dialog-footer">${ui.button({ label: 'Cancel', action: 'close-dialog' })}${actions}</footer></form>`;
}

/** The Leave a note action for queued or running work, or '' when the person may not write or Ploeg would refuse. */
export function noteAction(item, { canWrite = false, correct = '' } = {}) {
  if (!canWrite || !takesNotes(item)) return '';
  return `<div class="work-decision-part work-note-action"><p>${escape('Know something the agents should? Leave them a note. The next Run is briefed with it, and the Run working now can read it before it finishes.')}${correct ? escape(' Going the wrong way? Correct it: the agent stops, keeps its work, and a fresh one goes on with your words.') : ''}</p><div class="work-decision-actions">${ui.button({ label: 'Leave a note', icon: 'send', variant: 'secondary', action: 'work-note-open' })}${correct}</div></div>`;
}

/** The Leave a note dialog. A note costs nothing by itself. */
export function noteDialogMarkup(detail, { demo = false } = {}) {
  const field = `<div class="field"><label class="field-label" for="work-note-text">Note</label><textarea id="work-note-text" name="text" rows="5" maxlength="${noteLimit}" required aria-describedby="work-note-hint"></textarea><p class="field-hint" id="work-note-hint">${escape(`A decision, a fact or a correction. At most ${noteLimit} characters.`)}</p><p class="field-error" data-error-for="text" hidden></p></div>`;
  const effect = `<p>${escape(demo ? 'The demo stores no notes; Unfold says so when you send one.' : 'Ploeg briefs the next Run of this Work Item with it and records you as the author. The Run working now can read it before it finishes. The note costs nothing by itself.')}</p>`;
  return `<form data-form="work-note" data-id="${escape(detail.item.id)}" class="work-note-dialog" novalidate><header class="dialog-header"><h2 id="confirm-title">${escape('Leave a note for the agents')}</h2>${ui.iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body">${effect}${field}</div><footer class="dialog-footer">${ui.button({ label: 'Cancel', action: 'close-dialog' })}${ui.button({ label: 'Leave note', variant: 'primary', type: 'submit' })}</footer></form>`;
}

function side(runs, { shadow }) {
  const [latest] = runs;
  const meta = verdictMeta(latest.verdict);
  const findings = String(latest.findings ?? '').trim();
  const who = `${shadow ? 'shadow · recorded, never acts' : 'acts'}${runs.length > 1 ? ` · ${runs.length} Runs` : ''}`;
  const fold = findings ? `<details class="work-disagree-fold"><summary>${escape('Findings')}</summary><div data-private class="prose work-disagree-findings">${markdown(clip(findings, findingsClip), { baseLevel: 5 })}</div></details>` : '';
  const link = latest.id ? jump(latest.id, runs.length > 1 ? 'Show the latest' : 'Show this Run') : '';
  return `<li class="work-disagree-side"${shadow ? ' data-shadow' : ''}><p class="work-disagree-who"><strong>${escape(latest.role || 'Reviewer')}</strong> <span class="meta">${escape(who)}</span></p>${ui.badge({ tone: meta.tone, glyph: meta.glyph, label: meta.short || meta.label, size: 'sm' })}${link}${fold}</li>`;
}

function sameVerdictWithoutFindings(runs) {
  const groups = new Map();
  const kept = [];
  for (const run of runs) {
    if (String(run.findings ?? '').trim()) { kept.push([run]); continue; }
    const key = `${run.role || ''}:${run.verdict || ''}`;
    if (!groups.has(key)) { groups.set(key, []); kept.push(groups.get(key)); }
    groups.get(key).push(run);
  }
  return kept;
}

/**
 * The Reviewers disagree card: per Round where a shadow reviewer's verdict differs from the acting reviewers', one
 * row per side with its verdict and its findings folded. Acting Runs with the same verdict and no findings, such as
 * reviewers that infrastructure stopped before they could judge, share one row. Ploeg followed the acting side; the
 * card says so. '' without a disagreement.
 */
export function disagreementsMarkup(detail) {
  const rounds = reviewDisagreements(detail?.runs, detail?.reviewDisagreements);
  if (!rounds.length) return '';
  const current = detail.shifts?.[0]?.id ?? detail.item?.latestShift?.id ?? null;
  const entries = rounds.slice(0, 3).map(entry => {
    const acting = verdictMeta(entry.acting);
    const label = `${current && entry.shiftId && String(entry.shiftId) !== String(current) ? 'Earlier attempt · ' : ''}Round ${entry.round}`;
    const reviewers = entry.reviewers.length ? entry.reviewers : [{ id: '', role: 'Acting reviewers', verdict: entry.acting, findings: '' }];
    const sides = [...sameVerdictWithoutFindings(reviewers).map(runs => side(runs, { shadow: false })), ...entry.shadows.map(run => side([run], { shadow: true }))].join('');
    return `<li class="work-disagree"><p class="meta work-disagree-round">${escape(label)}</p><ul class="work-disagree-sides">${sides}</ul><p class="meta">${escape(`Ploeg followed the acting reviewer: ${(acting.short || acting.label).toLowerCase()}. A shadow reviewer only records what it would have said.`)}</p></li>`;
  }).join('');
  const more = rounds.length > 3 ? `<p class="meta">${escape(`${rounds.length - 3} earlier ${rounds.length - 3 === 1 ? 'Round disagrees' : 'Rounds disagree'} too; see the Runs.`)}</p>` : '';
  const onlyShadow = rounds[0].acting === 'none';
  const lead = onlyShadow ? 'The acting reviewer reached no verdict; a second reviewer model did.' : 'A second reviewer model read the same pull request and came to another verdict. Read both before you trust either.';
  const body = `<p class="meta">${escape(lead)}</p><ul class="work-disagree-list">${entries}</ul>${more}`;
  return ui.card({ id: 'work-disagreements', region: true, title: onlyShadow ? 'Only the shadow reviewer has a verdict' : 'Reviewers disagree', icon: 'eye', tone: 'attention', level: 3, body });
}

const letGo = entry => (entry.unanswered || entry.answer?.status === 'disagree') && entry.approvedRound !== null;
const passed = entry => !entry.shadow && entry.answer?.status !== 'fixed' && !letGo(entry) && entry.end === 'later';
const remark = entry => !entry.shadow && !entry.answer && !entry.unanswered && entry.end === 'with';

function unansweredStatus(entry) {
  if (entry.shadow) return 'Recorded only';
  if (passed(entry)) return 'Raised in an earlier attempt';
  if (remark(entry)) return 'The reviewer approved with this remark';
  if (entry.unanswered) return 'Not answered';
  return entry.end === 'waiting' ? 'Waiting for the writer' : 'No answer recorded';
}

function findingLine(entry) {
  const settledSince = letGo(entry) || passed(entry) || remark(entry);
  const tone = settledSince ? 'neutral' : entry.answer ? entry.answer.meta.tone : entry.unanswered ? 'danger' : 'neutral';
  const glyph = settledSince ? 'check-circle' : entry.answer ? entry.answer.meta.glyph : entry.unanswered ? 'x-circle' : 'circle-dashed';
  const status = entry.answer ? `${entry.answer.meta.label}${entry.answer.role ? ` · ${entry.answer.role}${entry.answer.round ? `, Round ${entry.answer.round}` : ''}` : ''}` : unansweredStatus(entry);
  const facts = [entry.severity?.label, entry.place, `${entry.role || 'reviewer'}${entry.lastRaisedRound ? `, Round ${entry.lastRaisedRound}` : ''}`].filter(Boolean).join(' · ');
  const reason = entry.answer?.reason ? `<p data-private>${escape(entry.answer.reason)}</p>` : '';
  const settled = letGo(entry) ? `<p class="meta">${escape(entry.answer ? `The reviewer approved after this answer, in Round ${entry.approvedRound}.` : `The reviewer approved in Round ${entry.approvedRound} without raising it again.`)}</p>` : '';
  return `<li class="work-check" data-tone="${tone}"><span class="work-check-icon" aria-hidden="true">${icon(glyph)}</span><div class="work-check-main"><p class="work-check-title" data-private>${escape(clip(entry.title, 300))}</p><p class="meta">${escape(`${status} · ${facts}`)}</p>${reason}${settled}</div></li>`;
}

/**
 * The Findings card: every finding a reviewer raised by id with the writer's answer, findings left unanswered first.
 * Fixed findings sit in a closed fold, and so do those of an earlier attempt once a later one was approved, so what is
 * still open and the live view below stay in sight.
 * A shadow reviewer's findings sit in a closed fold, because Ploeg never briefs or answers them. '' when Ploeg sent
 * no findings, which is every ploegd before ADR-0121.
 */
export function findingsMarkup(detail) {
  const all = workItemFindings(detail);
  if (!all.length) return '';
  const acting = all.filter(entry => !entry.shadow);
  const order = entry => letGo(entry) ? 2 : entry.unanswered ? 0 : !entry.answer ? 1 : entry.answer.status === 'disagree' ? 2 : 3;
  const sorted = [...acting].sort((a, b) => order(a) - order(b));
  const missing = acting.filter(entry => entry.unanswered && !letGo(entry) && !passed(entry)).length;
  const lead = missing ? `<p>${escape(`${missing} ${missing === 1 ? 'finding was' : 'findings were'} not answered by the writer that came after it.`)}</p>` : '';
  const isFixed = entry => !entry.unanswered && entry.answer?.status === 'fixed';
  const open = sorted.filter(entry => !isFixed(entry) && !passed(entry));
  const earlier = sorted.filter(passed);
  const fixed = sorted.filter(isFixed);
  const lines = entries => `<ul class="work-checklist">${entries.map(findingLine).join('')}</ul>`;
  const settled = fixed.length ? ui.disclosure({ summary: `The agent says it fixed ${fixed.length} of ${acting.length}`, plain: true, id: `work-findings-fixed-${detail.item.id}`, body: lines(fixed) }) : '';
  const since = earlier.length ? ui.disclosure({ summary: `${earlier.length} raised in an earlier attempt; a later one was approved`, plain: true, id: `work-findings-earlier-${detail.item.id}`, body: lines(earlier) }) : '';
  const list = sorted.length ? `${open.length ? lines(open) : ''}${settled}${since}` : `<p class="meta">${escape('Only the shadow reviewer raised findings.')}</p>`;
  const shadows = all.filter(entry => entry.shadow);
  const fold = shadows.length ? ui.disclosure({ summary: `Shadow reviewer findings (${shadows.length}, recorded, never briefed)`, plain: true, id: `work-findings-shadow-${detail.item.id}`, body: lines(shadows) }) : '';
  return ui.card({ id: 'work-findings', region: true, title: 'Reviewer findings', icon: 'list', tone: missing ? 'attention' : undefined, level: 3, body: `${lead}${list}${fold}` });
}

/** A writing Run's answers to the findings it was handed, for its Run body. '' when Ploeg reported none. */
export function findingAnswersMarkup(run, detail) {
  const answers = answeredBy(detail, run);
  if (!answers.length) return '';
  return `<div class="work-finding-answers"><h4 class="overline">${escape('Answers to the reviewer’s findings')}</h4><ul class="work-checklist">${answers.map(findingLine).join('')}</ul></div>`;
}
