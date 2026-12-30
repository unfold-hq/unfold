import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerNote, answeredBy, answeredNotResumed, askingPart, detailQuestions, disagreementSummary, earlierAnswers, optionAnswer, resumeOffer, reviewDisagreements, waitingQuestion, waitingQuestions, workItemFindings, writeError } from '../public/core/blackboard.js';
import { detailReason, listReason } from '../public/core/reasons.js';
import { closeReasonLabel } from '../public/core/states.js';
import { detailMarkup } from '../public/screens/work/detail.js';
import { ploegReview } from '../public/screens/work/review.js';
import { disagreementsPart, findingsPart } from '../public/screens/work/findings.js';

import { setTrackers } from '../public/core/trackers.js';
import { ploegDemo } from '../src/ploeg-demo.ts';
import { detail as parseDetail } from '../src/ploeg.ts';
import { trackerDisplay } from '../src/tracker-display.ts';
import { answerDialogMarkup, questionTitle, resumeDialogMarkup } from '../public/screens/work/question.js';
import { nowPage } from '../public/screens/now/page.js';
import { byId, elements, words } from './markup-support.mjs';

const at = '2026-10-18T10:00:00Z';
const demoDetail = id => ({ ...structuredClone(ploegDemo.details[id]), demo: true, fetchedAt: at });
const model = (extra = {}) => ({ lane: 'needs_human', team: '', loading: false, refreshing: false, loadingMore: false, detailId: null, detail: null, detailError: null, listHref: '#work', canCancel: true, cancelBusy: false, cancelResult: null, briefOpen: false, sessions: [], userId: 'u1', now: Date.parse(at), ...extra });
const reader = (id, verdict, extra = {}) => ({ id, workItemId: '50', shiftId: '7', team: 'delivery', role: 'reviewer', round: 2, writes: false, state: 'finished', verdict, findings: `Findings of ${id}`, ...extra });
const question = (extra = {}) => ({ id: 'q43-1', shiftId: '15', runId: '43', role: 'implementer', round: 3, to: 'person', text: 'Must the API answer 422 or is 400 fine?', answer: null, answeredBy: null, waitingForPerson: true, ...extra });
function asking(extra = {}) {
  const detail = demoDetail('109');
  detail.shifts[0].closeReason = 'question_for_person';
  detail.questions = [question({ id: 'q41-1', runId: '41', round: 1, waitingForPerson: false, answer: 'Yes', answeredBy: 'person' }), question(extra)];
  return detail;
}

test('a question_for_person Shift reads “Question for you”, and the waiting question is the one Ploeg marks', () => {
  const detail = asking();
  const reason = detailReason(detail);
  assert.equal(reason.code, 'person_question');
  assert.equal(reason.chip, 'Question for you');
  assert.equal(reason.requeue, '', 'answering restarts the work, so no tracker step is added');
  assert.equal(listReason({ state: 'needs_human', latestShift: { closeReason: 'question_for_person', closedAt: at } }).chip, 'Question for you');
  assert.equal(closeReasonLabel('question_for_person'), 'An agent asked a person a question');
  assert.deepEqual({ ...waitingQuestion(detail, reason), at: null }, { id: 'q43-1', text: 'Must the API answer 422 or is 400 fine?', typed: true, runId: '43', role: 'implementer', round: 3, at: null });
  const none = asking({ waitingForPerson: false, answer: 'Use 422', answeredBy: 'person' });
  assert.notEqual(waitingQuestion(none, detailReason(none))?.id, 'q43-1', 'an answered question no longer waits');
  const toReviewer = asking({ to: 'reviewer' });
  assert.notEqual(waitingQuestion(toReviewer, detailReason(toReviewer))?.id, 'q43-1', 'a question to the reviewer is answered inside the Shift');
  assert.equal(waitingQuestion({ ...detail, item: { ...detail.item, state: 'queued' } }, reason), null, 'only a needs_human item waits on a question');
});

test('the page points at tracker comments only where Ploeg reads them as the answer', () => {
  setTrackers(trackerDisplay());
  const page = (provider, canWrite) => detailMarkup({ ...asking(), item: { ...asking().item, provider } }, model({ detailId: '109', canWrite }));
  assert.match(page('clickup', true), /You can also answer in a comment in ClickUp and assign the task to the Team again there\./);
  assert.match(page('clickup', false), /You can still answer in a comment in ClickUp\./);
  for (const provider of ['vikunja', 'ploeg', 'manual']) for (const canWrite of [true, false]) assert.doesNotMatch(page(provider, canWrite), /You can also answer|You can still answer/, provider);
  setTrackers([]);
});

test('the decision box offers Answer once, and says why the agent stopped when that adds something', () => {
  const box = (detail, canWrite = true) => { const page = detailMarkup(detail, model({ detailId: '109', canWrite })); return page.slice(page.indexOf('id="work-decision"'), page.indexOf('</section>', page.indexOf('id="work-decision"'))); };
  const stopped = asking();
  stopped.runs = stopped.runs.map(run => run.id === '43' ? { ...run, stuckReason: 'The task names no status for an invalid quantity.' } : run);
  const shown = box(stopped);
  assert.equal(shown.split('data-form="work-answer"').length - 1, 1);
  assert.doesNotMatch(shown, /data-action="work-answer-open"/);
  assert.match(shown, /The implementer asks you[^]*Must the API answer 422[^]*The task names no status for an invalid quantity\./);
  assert.doesNotMatch(shown, /Answer it here/);
  const same = asking();
  same.runs = same.runs.map(run => run.id === '43' ? { ...run, stuckReason: 'Must the API answer 422 or is 400 fine?' } : run);
  assert.doesNotMatch(box(same), /work-question-why/, 'the question is not said twice');
  assert.doesNotMatch(box(stopped, false), /Answer it here|data-form="work-answer"|data-action="work-answer/, 'who cannot answer is not told to answer');
});

test('work that only Ploeg holds is never sent to a tracker', () => {
  const page = (provider, canWrite) => detailMarkup({ ...demoDetail('109'), item: { ...demoDetail('109').item, provider, externalId: 'run-9-3', url: '' } }, model({ detailId: '109', canWrite }));
  assert.match(page('vikunja', true), /also starts it again/);
  for (const provider of ['ploeg', 'manual']) for (const canWrite of [true, false]) assert.doesNotMatch(page(provider, canWrite), /its tracker|assign the task to the Team again|class="work-find"/, provider);
});

const checked = (verdict, asked, extra = {}) => {
  const detail = { ...demoDetail('109'), demo: false, shifts: [], runs: [], events: [{ id: '1', at, actor: 'ploegd', action: 'work_item.needs_human', workItemId: '109', team: 'delivery', detail: { reason: `premise check: ${verdict}: ${asked}` } }] };
  detail.item = { ...detail.item, latestShift: null, pullRequest: null, premiseCheck: { verdict, question: asked, reason: 'the task names no day', checkedAt: at }, ...extra };
  return detail;
};

test('what Ploeg asks before the first Run is a question in Unfold too, and the answer carries it', () => {
  const detail = checked('ask', 'Which day do we close early?');
  const reason = detailReason(detail);
  assert.deepEqual([reason.code, reason.chip, reason.headline, reason.requeue], ['start_question', 'Question for you', null, '']);
  const asked = waitingQuestion(detail, reason);
  assert.deepEqual([asked.id, asked.text, asked.typed, asked.beforeStart], ['', 'Which day do we close early?', true, 'ask']);
  assert.match(answerNote(asked, 'Friday.'), /^Before the work started, Ploeg asked a question, and a person answered\.\n\nQuestion: “Which day do we close early\?”\n\nAnswer: Friday\.$/);
  const page = detailMarkup(detail, model({ detailId: '109', canWrite: true }));
  assert.match(page, /Ploeg asks you/);
  assert.match(page, /No agent has run and nothing was spent\./);
  assert.match(page, /data-action="work-answer-open"/);
  assert.doesNotMatch(page.split('Show the raw events')[0], /the agent raised|restarts the Work Item|premise check:/);
  const dialog = answerDialogMarkup(detail, [asked]);
  assert.match(dialog, /Answer Ploeg[^]*Starting spends from the Team’s budget\.[^]*Answer and start/);
});

test('an answer that came with a link fills the field of its question, as text, and says where it came from', () => {
  const detail = checked('ask', 'Which day do we close early?');
  const questions = [{ id: 'q1-1', text: 'Which day?', role: 'builder', round: 1 }, { id: 'q1-2', text: 'Which hour?', role: 'builder', round: 1 }];
  const fields = filled => [...answerDialogMarkup(detail, questions, { filled }).matchAll(/<textarea[^>]*>([^]*?)<\/textarea>/g)].map(([, text]) => text);
  assert.deepEqual(fields({ say: 'At 5 </textarea><b>', question: 'q1-2' }), ['', 'At 5 &lt;/textarea&gt;&lt;b&gt;']);
  assert.deepEqual(fields({ say: 'Friday', question: '' }), ['Friday', '']);
  assert.match(answerDialogMarkup(detail, questions, { filled: { say: 'Friday', question: '' } }), /This answer came with the link you opened/);
  for (const filled of [null, { say: '', question: '' }, { say: 'Friday', question: 'q1-9' }]) {
    assert.deepEqual(fields(filled), ['', '']);
    assert.doesNotMatch(answerDialogMarkup(detail, questions, { filled }), /came with the link/);
  }
});

test('a task Ploeg finds too big shows the suggested split, and a person says how to go on', () => {
  const detail = checked('too_big', 'First the export, then the import.');
  const reason = detailReason(detail);
  assert.deepEqual([reason.code, reason.chip], ['start_too_big', 'Too big for one go']);
  assert.match(detailMarkup(detail, model({ detailId: '109', canWrite: true })), /Ploeg suggests a split[^]*First the export, then the import\.</);
  assert.match(answerNote(waitingQuestion(detail, reason), 'Only the export.'), /suggested a split, and a person answered\.\n\nSuggested split: “First the export/);
});

test('the question before the start is over once an attempt started or the work waits for nobody', () => {
  const started = checked('ask', 'Which day?', { latestShift: { closeReason: 'pool_exhausted', closedAt: at } });
  assert.notEqual(listReason(started.item).code, 'start_question');
  assert.equal(waitingQuestion(checked('ask', 'Which day?', { state: 'queued' }), null), null);
  assert.notEqual(listReason(checked('proceed', '').item).code, 'start_question');
});

test('without Ploeg’s questions list the close message, and on an older ploegd the stuck reason, stand in for the question', () => {
  const message = demoDetail('109');
  message.shifts[0].closeReason = 'question_for_person';
  message.events.unshift({ id: '9999', at, actor: 'ploegd', action: 'work_item.needs_human', workItemId: '109', team: message.item.team, detail: { reason: 'The implementer asks: must the API answer 422?' } });
  const fromMessage = waitingQuestion(message, detailReason(message));
  assert.equal(fromMessage.id, '', 'no id, so the answer travels as a restart note');
  assert.equal(fromMessage.typed, true);
  assert.match(fromMessage.text, /must the API answer 422/);
  const stuck = demoDetail('111');
  const fallback = waitingQuestion(stuck, detailReason(stuck));
  assert.deepEqual([fallback.id, fallback.typed, fallback.runId, fallback.role], ['', false, '28', 'builder']);
  assert.match(fallback.text, /stops at 2023/);
  assert.equal(waitingQuestion(demoDetail('109'), detailReason(demoDetail('109'))), null, 'a reviewer that ran out of fix Rounds asks nothing');
});

test('a question that has its answer is not asked again: the box shows the answer and offers to resume', () => {
  const detail = { ...asking({ waitingForPerson: false, answer: 'Use 422.', answeredBy: 'person' }), demo: false };
  detail.resume = { shiftId: '15', askedRound: 3, fromRound: 3, roundCapUsd: 0.4, poolUsd: 2.25, ready: true, waitingQuestionIds: [] };
  detail.events.unshift({ id: '9999', at, actor: 'ploegd', action: 'work_item.needs_human', workItemId: '109', team: detail.item.team, detail: { reason: 'Question q43-1 from implementer: Must the API answer 422? Answer each question by its id, then resume the Work Item' } });
  assert.equal(waitingQuestion(detail, detailReason(detail)), null, 'the close message does not stand in for an answered question');
  assert.deepEqual(answeredNotResumed(detail).map(entry => entry.answer), ['Yes', 'Use 422.']);
  const page = detailMarkup(detail, model({ detailId: '109', canWrite: true }));
  assert.match(words(page), /The agent’s question has an answer, but the work has not continued\..* Must the API answer 422 or is 400 fine\? Your answer Use 422\./);
  assert.match(page, /the work did not continue/);
  assert.match(page, /data-action="work-resume"[^]*Resume Round 3/);
  assert.match(page, /up to US\$\s0,40 for this Round, in total up to US\$\s2,25/);
  assert.match(page, /data-action="work-retry"/, 'starting over stays possible');
  assert.doesNotMatch(page, /data-action="work-answer-open"/);
  assert.doesNotMatch(page.slice(page.indexOf('id="work-decision"'), page.indexOf('What you can do')), /Answer each question by its id/);
  const viewer = detailMarkup(detail, model({ detailId: '109', canWrite: false }));
  assert.doesNotMatch(viewer, /data-action="work-resume"|data-action="work-retry"/);
  const noOffer = detailMarkup({ ...detail, resume: null }, model({ detailId: '109', canWrite: true }));
  assert.doesNotMatch(noOffer, /data-action="work-resume"/);
  assert.match(noOffer, /Start it again\. Its next Runs read your answer\./);
  assert.match(byId(noOffer, 'work-standing'), /data-action="work-retry"/);
  const partly = asking();
  assert.deepEqual(answeredNotResumed(partly), [], 'one question still waits');
  assert.deepEqual(answeredNotResumed({ ...detail, item: { ...detail.item, state: 'queued' } }), []);
  assert.deepEqual(answeredNotResumed({ ...detail, shifts: [{ ...detail.shifts[0], id: '99' }, ...detail.shifts] }), [], 'an earlier attempt’s answers are not this stop');
});

test('the Resume dialog names the cost, keeps Ploeg’s refusal in view and does nothing in the demo', () => {
  const detail = { ...asking(), demo: false };
  const resume = { fromRound: 3, roundCapUsd: 0.4, poolUsd: 2.25 };
  assert.match(resumeDialogMarkup(detail, resume), /Resume Round 3\?[^]*This Round: up to US\$\s0,40, in total up to US\$\s2,25\./);
  assert.match(resumeDialogMarkup(detail, resume, { error: 'Too expensive.' }), /role="alert"[^]*Ploeg did not resume it[^]*Too expensive\./);
  assert.match(resumeDialogMarkup(detail, resume, { demo: true }), /nothing resumes and nothing is spent[^]*disabled/);
});

test('questions, findings and disagreements are read defensively: absent lists and unreadable entries show nothing', () => {
  assert.deepEqual(detailQuestions({}), []);
  assert.deepEqual(detailQuestions({ questions: [question({ to: 'boss' }), question({ text: '' }), question({ id: '' }), 'junk', question()] }).map(entry => entry.id), ['q43-1']);
  assert.deepEqual(workItemFindings({}), []);
  assert.deepEqual(workItemFindings({ findings: [{ id: 'f1-1', title: '' }, { id: 'f1-2', title: 'Kept', answer: { status: 'ignored' }, unanswered: true }] }).map(entry => [entry.id, entry.answer, entry.unanswered]), [['f1-2', null, true]]);
  assert.equal(findingsPart({ item: { id: '1' } }), '');
});

test('a finding the writer disagreed with says when the reviewer approved after that answer, unless it was raised again', () => {
  const finding = (extra = {}) => ({ id: 'f1-1', shiftId: '7', runId: '3', role: 'reviewer', round: 3, lastRaisedRound: 3, severity: 'blocking', title: 'A test fails', answer: { status: 'disagree', reason: 'Every test passes.', runId: '4', role: 'builder', round: 4 }, ...extra });
  const page = (runs, extra) => findingsPart({ item: { id: '50' }, runs, findings: [finding(extra)] });
  const approved = reader('5', 'approve', { round: 5 });
  assert.match(words(page([approved])), /The reviewer approved after this answer, in Round 5\. Disagrees · builder, Round 4/);
  assert.doesNotMatch(page([approved]), /data-tone/, 'what is settled asks for no attention');
  const open = [
    page([]), page([approved], { lastRaisedRound: 5 }), page([{ ...approved, shadow: true }]), page([{ ...approved, state: 'running' }]), page([{ ...approved, shiftId: '6' }]),
    page([approved, reader('6', 'request_changes', { round: 5, role: 'security' })]), page([reader('2', 'approve', { round: 2 })]),
  ];
  for (const markup of open) { assert.match(markup, /data-tone="attention"/); assert.doesNotMatch(markup, /approved after/); }
  assert.doesNotMatch(page([approved], { answer: { status: 'deferred', reason: 'Later.', runId: '4', role: 'builder', round: 4 } }), /approved after/, 'what still has to be done stays as it is');
});

test('an answer without a question id becomes one restart note that quotes the question and fits Ploeg’s note limit', () => {
  const note = answerNote({ text: 'q'.repeat(5000), role: 'builder', round: 2 }, `  ${'a'.repeat(2000)}  `);
  assert(note.length <= 4096, `${note.length}`);
  assert.match(note, /^A person answered the question the builder asked in Round 2\.\n\nQuestion: “q+…”\n\nAnswer: a{2000}$/);
  assert.equal(writeError('  ', 2000, 'Type your answer.'), 'Type your answer.');
  assert.equal(writeError('x'.repeat(2001), 2000, ''), 'Keep it to at most 2000 characters.');
  assert.equal(writeError('fine', 2000, ''), '');
});

test('Ploeg’s reviewDisagreements win; an older ploegd’s Runs are compared as the review loop combines verdicts', () => {
  const runs = [reader('1', 'approve'), reader('2', 'approve', { shadow: true, role: 'second' })];
  assert.deepEqual(reviewDisagreements(runs), [], 'the shadow agrees');
  const [reported] = reviewDisagreements(runs, [{ shiftId: '7', round: 2, shadowRunId: '2', shadowRole: 'second', primaryVerdict: 'approve', shadowVerdict: 'none' }]);
  assert.deepEqual([reported.acting, reported.shadows[0].verdict, reported.shadows[0].role, reported.reviewers.map(run => run.id)], ['approve', 'none', 'second', ['1']], 'Ploeg compared what the Runs alone would not show');
  assert.deepEqual(reviewDisagreements(runs, [{ shiftId: '7', round: 2, shadowRunId: '2', primaryVerdict: 'approve', shadowVerdict: 'approve' }, { shiftId: 'x' }]), [], 'equal or unreadable entries are dropped');
  assert.deepEqual(reviewDisagreements(runs, []), [], 'an empty list from Ploeg means no disagreement, even if the Runs differ');
  const [found] = reviewDisagreements([reader('1', 'approve'), reader('3', 'request_changes', { role: 'security' }), reader('2', 'approve', { shadow: true })]);
  assert.equal(found.acting, 'request_changes', 'any acting request_changes wins');
  assert.deepEqual(reviewDisagreements([reader('1', 'approve'), reader('2', '', { shadow: true }), reader('4', 'request_changes', { shadow: true, state: 'running' })]), [], 'only finished Runs with a verdict count');
  assert.deepEqual(disagreementSummary(ploegDemo.details['109'].runs, ploegDemo.details['109'].reviewDisagreements), { round: 4, acting: 'request_changes', shadow: 'approve' });
  assert.deepEqual(disagreementSummary(ploegDemo.details['109'].runs), { round: 4, acting: 'request_changes', shadow: 'approve' }, 'the same from the Runs alone');
});

test('a shadow reviewer never gives the Work Item’s verdict, findings or last reader', () => {
  const runs = [reader('14', 'request_changes', { shadow: true, findings: 'Shadow worry' }), reader('13', 'approve'), { ...reader('12', ''), role: 'builder', writes: true, round: 1, outcome: 'pr_opened', links: [] }];
  const detail = { item: { id: '50', team: 'delivery', state: 'awaiting_review', latestShift: { id: '7' } }, shifts: [{ id: '7', round: 2 }], runs, checkpoints: [], events: [], truncated: {} };
  const review = ploegReview(detail);
  assert.equal(review.verdict, 'approve');
  assert.equal(review.lastReader.id, '13');
  assert.deepEqual(review.findings.map(finding => finding.runId), ['13']);
  assert.equal(review.runs.find(run => run.id === '14').shadow, true);
});

test('acting reviewers stopped before a verdict share one row, and the shadow’s findings stay folded', () => {
  const stopped = ['21', '22', '23'].map(id => reader(id, 'none', { findings: '' }));
  const runs = [...stopped, reader('24', 'approve', { shadow: true, role: 'shadow-reviewer', findings: 'Looks right' })];
  const detail = { item: { id: '50', latestShift: { id: '7' } }, shifts: [{ id: '7' }], runs, reviewDisagreements: [{ shiftId: '7', round: 2, shadowRunId: '24', primaryVerdict: 'none', shadowVerdict: 'approve' }] };
  const html = disagreementsPart(detail);
  assert.match(html, /Only the shadow reviewer has a verdict/);
  const [acting, shadow, ...rest] = elements(elements(html, 'ul')[0], 'li');
  assert.deepEqual(rest, [], 'three verdictless acting Runs read as one row');
  assert.match(acting, /No verdict[^]*3 Runs[^]*data-id="23"[^]*Show the latest/);
  assert.match(words(shadow), /^shadow-reviewer Agent approved A second model beside it\. It only records what it would have said\./);
  assert.match(elements(shadow, 'details')[0], /Looks right/);
});

test('the findings list acting findings with answers, flags unanswered ones first, and folds shadow findings away', () => {
  const detail = demoDetail('109');
  detail.findings[2].unanswered = true;
  const html = findingsPart(detail);
  assert.match(words(byId(html, 'work-findings')), /1 finding was not answered.* The API answers 400, but the task asks for 422\. Not answered Blocking reviewer, Round 4 .*A quantity of 0 is still accepted\. Fixed · implementer, Round 3 Blocking src\/cart\/quantity\.ts:14/);
  assert.match(html, /Shadow reviewer findings \(1, recorded, never briefed\)[^]*Recorded only/);
  assert.deepEqual(answeredBy(detail, { id: '43' }).map(entry => entry.id), ['f42-1', 'f42-2']);
});

test('fixed findings are folded and counted, and what is still open stays in sight', () => {
  const detail = demoDetail('109');
  const answered = (id, status) => ({ ...detail.findings[0], id, title: `Finding ${id}`, shadow: false, unanswered: false, answer: { status, reason: '', runId: '43', role: 'implementer', round: 3 } });
  const outsideFold = html => html.replace(/<details[^]*?<\/details>/g, '');
  const mixed = findingsPart({ ...detail, findings: [answered('a', 'fixed'), answered('b', 'disagree'), answered('c', 'fixed')] });
  assert.match(outsideFold(mixed), /Finding b/);
  assert.doesNotMatch(outsideFold(mixed), /Finding [ac]/);
  assert.match(mixed, /<details[^>]*id="work-findings-fixed-[^>]*><summary[^]*The agent says it fixed 2 of 3[^]*Finding a[^]*Finding c/);
  const done = findingsPart({ ...detail, findings: [answered('a', 'fixed'), answered('c', 'fixed')] });
  assert.match(done, /The agent says it fixed 2 of 2/);
  assert.doesNotMatch(outsideFold(done), /Finding|<ul/);
});

test('the Work Item page shows the question with an Answer action, both verdicts and the findings', () => {
  const stuck = detailMarkup(demoDetail('111'), model({ detailId: '111', canWrite: true }));
  assert.match(stuck, /What the builder needs from you<[^]*every source in the repository stops at 2023[^]*data-form="work-answer"/);
  assert.match(byId(stuck, 'work-standing'), /class="button primary"[^>]*data-action="work-answer-open"/, 'answering is the primary next step');
  assert.equal(stuck.match(/data-action="work-answer-open"/g).length, 1, 'the top of the page leads to the question, which has the field itself');
  const viewer = detailMarkup(demoDetail('111'), model({ detailId: '111' }));
  assert.doesNotMatch(viewer, /data-action="work-answer-open"/, 'a viewer cannot restart work');
  assert.match(viewer, /Only a member who may restart work can answer here/);
  const typed = detailMarkup(asking(), model({ detailId: '109', canWrite: true }));
  assert.match(typed, /The implementer asks you<[^]*Must the API answer 422 or is 400 fine\?/);
  assert.match(questionTitle({ ...waitingQuestion(asking(), detailReason(asking())), role: 'tests', round: 1 }), /The tests agent asks you$/, 'a Role that names no person reads as an agent');
  const split = detailMarkup(demoDetail('109'), model({ detailId: '109', canWrite: true }));
  assert.match(words(byId(split, 'work-disagreements')), /^Reviewers disagree .*Ploeg followed the acting reviewer: agent asked for changes\. reviewer Agent asked for changes Its verdict counts\. .*second-reviewer Agent approved A second model beside it\./);
  assert.match(split, /id="work-findings"/);
  assert.match(split, /Answers to the reviewer’s findings/, 'the writer’s Run lists what it answered');
  assert.match(split, /A shadow reviewer: Ploeg records its verdict and findings and never acts on them\./);
  assert.doesNotMatch(detailMarkup(demoDetail('111'), model({ detailId: '111' })), /id="work-disagreements"|id="work-findings"/);
});

test('the answer and note dialogs say what they do and cost, from what Ploeg reports, and the note action shows only for queued and running work', () => {
  const detail = asking();
  const typed = waitingQuestion(detail, detailReason(detail));
  const live = answerDialogMarkup({ ...detail, demo: false }, [typed], { budget: 'US$ 3.00' });
  assert.match(live, /data-form="work-answer"[^]*It is stored under your name[^]*The agents start again[^]*up to US\$ 3\.00 like the last attempt[^]*Answer and restart/);
  assert.doesNotMatch(live, /Round 1/, 'the dialog does not promise where the restart begins');
  const long = `${'Which of these should it be? '.repeat(30)}(c) a person points at the exact list.`;
  assert.match(answerDialogMarkup(detail, [{ ...typed, text: long }]), /\(c\) a person points at the exact list\./, 'the dialog shows the whole question, also its last option');
  const stuck = demoDetail('111');
  assert.match(answerDialogMarkup({ ...stuck, demo: false }, waitingQuestion(stuck, detailReason(stuck))), /The agents start again/);
  assert.match(answerDialogMarkup(detail, [typed], { demo: true }), /Nothing runs in the demo[^]*disabled/);
});

test('a note is offered on the page of queued and running work, to who may write, with who reads it', () => {
  const talk = (state, canWrite) => byId(detailMarkup({ ...demoDetail('101'), item: { ...demoDetail('101').item, state } }, model({ detailId: '101', lane: state, canWrite, canAddContext: canWrite })), 'work-talk');
  for (const state of ['queued', 'leased', 'active']) assert.match(talk(state, true), /data-form="work-note"[^]*The next agent starts with this, and the one at work can read it before it finishes\./, state);
  assert.doesNotMatch(talk('queued', false), /work-note/);
  assert.doesNotMatch(byId(detailMarkup(demoDetail('111'), model({ detailId: '111', canWrite: true })), 'work-talk'), /work-note/, 'stopped work waits for an answer, not for a note');
});

const onNow = (waiting, openRow = null) => nowPage({ data: { demo: false, teams: ['research'], fetchedAt: at, errors: {}, waiting, refused: [], active: [], running: [], recent: [], offCourse: [], runningTruncated: false, recentTruncated: false, truncatedStates: [] }, error: null, summary: { data: null, error: null } }, { snoozes: [], openRow }, Date.parse(at));

test('a row ready for review opens on the agent’s own words about what changed, and only there', () => {
  const row = { id: '112', team: 'research', state: 'awaiting_review', title: 'Kortingscode', url: '', createdAt: at, updatedAt: at, provider: 'demo', externalId: 'DEMO-12', target: null, closeReason: null, latestShift: null, spentUsd: null, pullRequestUrl: 'https://forge.example.com/demo/checkout/pulls/12', change: 'NEW <b>15</b> percent off.' };
  assert.match(words(onNow([row], 'w-112')), /The agent says: “NEW <b>15<\/b> percent off\.”/);
  assert.match(onNow([row], 'w-112'), /NEW &lt;b&gt;15/);
  assert.doesNotMatch(onNow([{ ...row, change: '' }], 'w-112'), /The agent says/);
  const unfinished = [{ ...row, notDone: 'an <i>invoice</i> number.' }];
  assert.match(words(onNow(unfinished)), /the agent did not finish everything\./, 'the closed row says it too');
  assert.match(onNow(unfinished, 'w-112'), /Not done: <span data-private>an &lt;i&gt;invoice&lt;\/i&gt; number\.</);
  assert.doesNotMatch(onNow([{ ...row, state: 'needs_human' }], 'w-112'), /The agent says/);
});

test('Now shows the question a row waits on with an Answer link, and says when the agent reviewers disagree', () => {
  const row = { id: '111', team: 'research', state: 'needs_human', title: 'Size the market', url: '', createdAt: at, updatedAt: at, provider: 'demo', externalId: 'DEMO-11', target: null, closeReason: 'question_for_person', latestShift: { round: 2, closeReason: 'question_for_person', budgetUsd: 3, spentUsd: 0, reservedUsd: 0, closedAt: at }, spentUsd: 0, pullRequestUrl: '', question: { id: 'q28-1', text: 'Are 2023 figures acceptable?', typed: true, role: 'builder', round: 2, runId: '28' }, disagreement: { round: 4, acting: 'request_changes', shadow: 'approve' } };
  const html = onNow([row]);
  assert.match(words(html), /The builder asks: “Are 2023 figures acceptable\?”/);
  assert.match(html, /href="#work\/111\?answer=open" id="now-answer-111"/);
  assert.match(onNow([{ ...row, state: 'awaiting_review', closeReason: null, question: undefined }]), /The agent reviewers disagree about it\./);
});

test('Unfold’s Ploeg client keeps shadow and stream A’s detail lists, and drops what it cannot read', () => {
  const base = demoDetail('109');
  const raw = {
    schemaVersion: '1.0', item: base.item, shifts: base.shifts, checkpoints: base.checkpoints, events: base.events, truncated: base.truncated,
    runs: base.runs.map(run => run.id === '44' ? { ...run, shadow: 'yes' } : run),
    findings: [{ id: 'f42-1', shiftId: '15', runId: '42', role: 'reviewer', round: 2, lastRaisedRound: 2, shadow: false, severity: 'loud', title: 'Zero accepted', answer: { status: 'fixed', runId: '43', role: 'implementer', round: 3 }, unanswered: false }, { id: 'f42-2', runId: '42', round: 2, title: 'x', answer: { status: 'nope', runId: '43' }, unanswered: true }, { id: 'bad' }],
    questions: [{ id: 'q43-1', shiftId: '15', runId: '43', role: 'implementer', round: 3, to: 'person', text: 'Which status?', answer: null, answeredBy: null, waitingForPerson: true }, { id: 'q43-2', runId: '43', to: 'everyone', text: 'x' }],
    reviewDisagreements: [{ shiftId: '15', round: 4, shadowRunId: '55', shadowRole: 'second-reviewer', primaryVerdict: 'request_changes', shadowVerdict: 'approve' }, { shiftId: '15', round: 4, shadowRunId: '55', primaryVerdict: 'maybe', shadowVerdict: 'approve' }],
  };
  const parsed = parseDetail(raw);
  assert.deepEqual(parsed.findings.map(entry => [entry.id, entry.severity, entry.answer?.status ?? null, entry.unanswered]), [['f42-1', undefined, 'fixed', false], ['f42-2', undefined, null, true]]);
  assert.deepEqual(parsed.questions.map(entry => [entry.id, entry.waitingForPerson]), [['q43-1', true]]);
  assert.deepEqual(parsed.reviewDisagreements.map(entry => entry.shadowRunId), ['55']);
  assert.equal('shadow' in parsed.runs.find(run => run.id === '44'), false, 'only a literal true marks a shadow');
  assert.equal(parsed.runs.find(run => run.id === '55').shadow, true);
  const older = parseDetail({ schemaVersion: '1.0', item: base.item, shifts: base.shifts, runs: base.runs, checkpoints: base.checkpoints, events: base.events, truncated: base.truncated });
  assert.equal('findings' in older || 'questions' in older || 'reviewDisagreements' in older, false, 'an older ploegd’s detail carries none of the lists');
});

test('when Ploeg offers to resume, answering every question of the Round resumes it, worded from Ploeg’s numbers', () => {
  const detail = asking();
  detail.questions.push(question({ id: 'q43-2', text: 'And for a quantity of zero?' }));
  detail.resume = { shiftId: '15', askedRound: 3, fromRound: 3, roundCapUsd: 0.4, poolUsd: 2.25, ready: false, waitingQuestionIds: ['q43-1', 'q43-2'] };
  const offer = resumeOffer(detail);
  assert.equal(offer.readyAfter(['q43-1']), false, 'one question of the Round still waits');
  assert.equal(offer.readyAfter(['q43-1', 'q43-2']), true);
  assert.equal(resumeOffer({ resume: null }), null);
  assert.equal(resumeOffer({ resume: { fromRound: 0 } }), null);
  const questions = waitingQuestions(detail);
  assert.deepEqual(questions.map(entry => entry.id), ['q43-1', 'q43-2']);
  const html = answerDialogMarkup({ ...detail, demo: false }, questions, { budget: 'US$ 3,00', resume: offer });
  assert.match(html, /Answer the agent’s 2 questions/);
  assert.match(html, /name="answer:q43-1"[^]*name="answer:q43-2"/);
  assert.match(html, /The agents read your answer and continue on the same branch\. That costs at most US\$\s2,25, of which US\$\s0,40 in this Round\./);
  assert.match(html, /Starting over begins again with the first agent instead\. It spends from the Team’s budget, up to US\$ 3,00 like the last attempt\./);
  assert.match(html, /value="restart"[^]*Answer and start over[^]*value="resume"[^]*Send answer/, 'resuming is the main action, starting over the secondary one');
  const partial = answerDialogMarkup({ ...detail, demo: false }, questions.slice(0, 1), { resume: offer });
  assert.doesNotMatch(partial, /value="resume"/, 'no resume while another question of the Round would still wait');
  const older = answerDialogMarkup({ ...detail, demo: false }, questions, { budget: 'US$ 3,00' });
  assert.doesNotMatch(older, /value="resume"|continue on the same branch/, 'an older ploegd offers no resume');
  const page = detailMarkup({ ...detail, demo: false }, model({ detailId: '109', canWrite: true }));
  assert.match(page, /Question 1 of 2[^]*Question 2 of 2[^]*Answer all/);
  assert.match(words(page), /Question 1 of 2 Must the API answer 422 or is 400 fine\? Question 2 of 2 And for a quantity of zero\?/);
  assert.match(words(html), /Question 1 · The implementer · Round 3 Must the API answer 422 or is 400 fine\? .*Question 2 · The implementer · Round 3 And for a quantity of zero\?/, 'the page and the dialog number the questions alike');
  assert.doesNotMatch(answerDialogMarkup({ ...detail, demo: false }, questions.slice(0, 1)), /Question 1/, 'a single question needs no number');
  assert.match(page, /Nothing happens until you answer\. After that the work goes on where it stopped, for at most US\$\s2,25\./);
});

test('the git output of a failed clone is never the question a Work Item waits on', () => {
  const stuck = demoDetail('111');
  Object.assign(stuck.runs.find(run => run.id === '28'), { summary: 'git clone failed', stuckReason: 'Cloning into \'/work\'...\nfatal: unable to access \'https://forge.test/acme/unfold.git/\': Could not resolve host: forge.test' });
  const reason = detailReason(stuck);
  assert.equal(reason.variant, 'clone_failed');
  assert.equal(waitingQuestion(stuck, reason), null);
  assert.equal(waitingQuestion(stuck, { ...reason, variant: null })?.typed, false, 'only the clone variant drops the stand-in question');
});

test('a point nobody answered is settled once a later review of the change approved without raising it again', () => {
  const raised = { id: 'f1-1', shiftId: '1', runId: '1', role: 'tests', round: 1, lastRaisedRound: 1, shadow: false, severity: 'blocking', title: 'Which day is the last one?', answer: null, unanswered: true };
  const step = (round, writes, verdict = '') => ({ id: String(round), shiftId: '1', role: writes ? 'builder' : 'reviewer', round, writes, state: 'finished', verdict });
  const card = (runs, finding = raised) => findingsPart({ item: { id: '7' }, findings: [finding], runs });
  const settled = card([step(1, false, 'request_changes'), step(2, true), step(3, false, 'approve')]);
  assert.match(words(settled), /The reviewer approved in Round 3 without raising it again\. Not answered Blocking/);
  assert.doesNotMatch(settled, /not answered by the writer that came after it|data-tone="(attention|danger)"/);
  for (const runs of [[step(1, false, 'request_changes'), step(2, true)], [step(1, false, 'request_changes'), step(2, true), step(3, false, 'request_changes')], [step(1, false, 'request_changes'), step(2, false, 'approve')]]) {
    assert.match(card(runs), /1 finding was not answered by the writer that came after it\./, 'without an approval of a change it stays open');
  }
  assert.match(card([step(2, true), step(3, false, 'approve')], { ...raised, lastRaisedRound: 3 }), /1 finding was not answered/, 'raised again in the Round that approved');
});

test('a finding of an earlier attempt folds away once a later attempt was approved, and never reads as waiting for a writer who will not come', () => {
  const raised = (id, extra = {}) => ({ id, shiftId: '21', runId: '1', role: 'tests', round: 1, lastRaisedRound: 1, shadow: false, severity: 'blocking', title: `Finding ${id}`, answer: null, unanswered: false, ...extra });
  const review = (shiftId, round, verdict, extra = {}) => ({ id: `${shiftId}-${round}`, shiftId, role: 'reviewer', round, writes: false, state: 'finished', verdict, ...extra });
  const closed = id => ({ id, closedAt: '2026-12-25T04:00:00Z' });
  const card = (runs, findings, shifts) => findingsPart({ item: { id: '16' }, findings, runs, shifts });
  const outsideFold = html => html.replace(/<details[^]*?<\/details>/g, '');
  const shifts = [closed('21'), closed('26')];

  const settled = card([review('21', 1, 'request_changes'), review('26', 3, 'approve')], [raised('a'), raised('b', { unanswered: true }), raised('c', { shiftId: '26', lastRaisedRound: 3 })], shifts);
  assert.match(settled, /<details[^>]*id="work-findings-earlier-16"[^>]*><summary[^]*2 raised in an earlier attempt; a later one was approved[^]*Finding b[^]*Finding a/);
  assert.match(words(outsideFold(settled)), /Finding c The reviewer approved with this remark Blocking/);
  assert.doesNotMatch(settled, /Waiting for the writer|not answered by the writer|data-tone="(danger|attention)"/);

  const later = [review('26', 3, 'request_changes'), review('26', 3, 'approve', { shadow: true }), review('26', 3, 'approve', { state: 'running' })];
  for (const run of later) assert.match(words(outsideFold(card([review('21', 1, 'request_changes'), run], [raised('a')], shifts))), /Finding a No answer recorded/, 'only an approval by the acting reviewers of a later attempt settles it');
  assert.match(card([review('26', 2, 'approve'), review('26', 3, 'request_changes')], [raised('a')], shifts), /No answer recorded/, 'the last review of the newest attempt counts');
  assert.match(card([review('20', 3, 'approve')], [raised('a')], shifts), /No answer recorded/, 'an approval from before it settles nothing');
  assert.match(card([review('21', 1, 'request_changes')], [raised('a')], [{ id: '21', closedAt: null }]), /Waiting for the writer/);
});

const offers = [{ answer: 'Only <b>teams</b>', consequence: 'Nothing changes for users.', advised: true }, { answer: 'Every list', consequence: 'Status filters move too.' }];
const decisionBox = html => html.slice(html.indexOf('id="work-decision"'), html.indexOf('</section>', html.indexOf('id="work-decision"')));

test('a question with options is a choice: each answer with what follows from it, the advised one first in weight', () => {
  const detail = asking({ text: 'Which filters?', options: offers, background: 'FilterField::isListValued()' });
  const box = decisionBox(detailMarkup({ ...detail, demo: false }, model({ detailId: '109', canWrite: true })));
  assert.match(words(box), /Which filters\? Only <b>teams<\/b> The agent advises this Nothing changes for users\. Choose this Every list Status filters move too\. Choose this/);
  assert.match(box, /Only &lt;b&gt;teams&lt;\/b&gt;[^]*class="button primary sm"[^>]*data-action="work-choose" data-id="0"[^]*class="button secondary sm"[^>]*data-action="work-choose" data-id="1"/);
  assert.match(box, /Write your own answer/);
  assert.match(box, /<details class="disclosure plain"[^>]*><summary>[^]*Read what the agent wrote[^]*FilterField::isListValued\(\)/, 'the technical part is folded');
  assert.match(box, /Nothing happens until you choose\./);
  assert.doesNotMatch(box, /data-form="work-answer"|Answered earlier/);
  const viewer = decisionBox(detailMarkup(detail, model({ detailId: '109' })));
  assert.match(viewer, /Every list/);
  assert.doesNotMatch(viewer, /data-action="work-choose"/);
  const chosen = { question: 'q43-1', answer: 'Every list' };
  const sent = decisionBox(detailMarkup(detail, model({ detailId: '109', canWrite: true, chosen })));
  assert.match(sent, /Your answer goes out in 10 seconds[^]*Every list[^]*data-action="work-choose-undo"/);
  assert.doesNotMatch(sent, /data-action="work-choose"/);
  assert.equal(optionAnswer(offers[1]), 'Every list\n\nStatus filters move too.');
  assert.match(answerDialogMarkup(detail, waitingQuestions(detail)), /data-action="work-answer-use" data-say="Every list/);
});

test('one option, or options Unfold cannot read, leave a question to answer in words', () => {
  for (const options of [[offers[0]], 'both', [{ consequence: 'x' }, null]]) assert.equal(detailQuestions(asking({ options })).at(-1).options, undefined);
});

test('a long question shows what it asks, and the rest stays readable below it', () => {
  const written = `The merge kept \`isListValued()\` for every field. ${'The other branch narrowed it. '.repeat(8)}Must the filter work for every choice field (so also Priority and Status), or only for teams? Should I go on?`;
  assert.deepEqual(askingPart(written), { ask: 'Must the filter work for every choice field, or only for teams? Should I go on?', whole: false });
  assert.deepEqual(askingPart('Is 400 fine (or 422)?'), { ask: 'Is 400 fine (or 422)?', whole: true });
  const statement = 'It stops here. '.repeat(30).trim();
  assert.deepEqual(askingPart(statement), { ask: statement, whole: true });
  const box = decisionBox(detailMarkup(asking({ text: written }), model({ detailId: '109', canWrite: true })));
  assert.match(box, /<p>Must the filter work for every choice field, or only for teams\?[^]*Read what the agent wrote[^]*The merge kept[^]*so also Priority and Status/);
});

test('what people answered earlier about the same change is ready to use, with where it was said', () => {
  const detail = asking();
  detail.earlierAnswers = [{ workItemId: '16', questionId: 'q53-1', text: 'Every choice field?', answer: 'Only teams.', answeredAt: '2026-10-15T10:00:00Z' }, { workItemId: '16', text: 'No answer' }];
  assert.deepEqual(earlierAnswers(detail).map(entry => [entry.workItemId, entry.answer]), [['', 'Yes'], ['16', 'Only teams.']]);
  const box = decisionBox(detailMarkup(detail, model({ detailId: '109', canWrite: true })));
  assert.match(box, /Only teams\.[^]*Answered on <a href="#work\/16">Work Item 16<\/a>, for the same change[^]*data-action="work-answer-use"[^>]*data-say="Only teams\."/);
  assert.deepEqual(earlierAnswers({}), []);
});

test('the client keeps the options, background and earlier answers Ploeg sends, and drops what it cannot read', () => {
  const base = structuredClone(ploegDemo.details['109']);
  const raw = { schemaVersion: '1.0', item: base.item, shifts: base.shifts, runs: base.runs, checkpoints: base.checkpoints, events: base.events, truncated: base.truncated };
  assert.equal(parseDetail(raw).earlierAnswers, undefined);
  raw.questions = [{ ...question(), options: [...offers, { answer: 7 }], background: 'a.go' }, { ...question({ id: 'q43-2' }), options: [offers[0]] }];
  raw.earlierAnswers = [{ workItemId: '16', questionId: 'q53-1', text: 'Every field?', answer: 'Only teams.', answeredAt: 'yesterday' }, { workItemId: 'x' }];
  const read = parseDetail(raw);
  assert.deepEqual(read.questions[0].options, [offers[0], { ...offers[1], advised: false }]);
  assert.equal(read.questions[0].background, 'a.go');
  assert.equal('options' in read.questions[1], false);
  assert.deepEqual(read.earlierAnswers, [{ workItemId: '16', questionId: 'q53-1', text: 'Every field?', answer: 'Only teams.', answeredAt: null }]);
});
