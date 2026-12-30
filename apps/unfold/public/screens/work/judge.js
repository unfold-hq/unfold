import { button, checks, columns, disclosure, factChecks, message, messageList, note, pictures, row, rows, section, stack } from '../../components/index.js';
import { contextSize } from '../../core/context-files.js';
import { escape } from '../../core/dom.js';
import { plural, timeHtml } from '../../core/format.js';
import { markdown } from '../../core/markdown.js';
import { undeliveredWork } from '../../core/reasons.js';
import { accountParts, writerAccount } from '../../core/writer-account.js';
import { latestShift } from './records.js';

const longTask = 700;
const prose = text => text ? `<div class="prose" data-private>${markdown(text, { baseLevel: 4 })}</div>` : '';
const provenIs = Object.freeze({ proven: true, open: false });
const conditionWords = Object.freeze({ proven: 'proven', claimed: 'said, not proven', running: 'being checked', open: 'not proven' });

function conditions({ text: task, conditions: all, proofsReported }, unnamed) {
  const list = all.filter(({ text }) => !unnamed || unnamed.includes(text));
  if (!list.length) return '';
  const words = ({ text, state, proofs, note: said }) => [text, proofsReported ? [conditionWords[state], ...proofs, said].filter(Boolean).join(' · ') : ''].filter(Boolean).join(': ');
  const drawn = proofsReported ? factChecks(list.map(condition => ({ ok: provenIs[condition.state] ?? null, text: words(condition) }))) : `<div class="prose" data-private><ul>${list.map(({ text }) => `<li>${escape(text)}</li>`).join('')}</ul></div>`;
  const hint = list.length < all.length ? 'The pull request does not name these in the same words. Check them while you look.' : 'No agent proved these one by one. Check them while you look.';
  if (!proofsReported && list.every(({ text }) => task.includes(text))) return note({ text: hint });
  return section({ title: 'Done when', level: 4, body: stack([drawn, proofsReported ? '' : note({ text: hint })], { gap: 'sm' }) });
}

/** What people asked for after the task was written, newest first, with who said it and whether an agent has read it. */
export function addedLater(notes, { viewer, now }) {
  if (!notes.length) return '';
  const said = notes.map(({ by, name, at, text, waiting }) => message({
    own: Boolean(by) && by === viewer?.id, who: by && by === viewer?.id ? 'You' : name || 'Someone outside Unfold', time: timeHtml(at, { now }), text,
    extra: waiting ? note({ text: 'No agent has read it yet.' }) : '',
  }));
  const rule = notes.length === 1 ? 'Agents get this with the task. Where the two differ, this counts.' : 'Agents get this with the task. Where they differ, the newest words count.';
  return section({ id: 'work-asked-later', title: 'Added later', level: 4, description: rule, body: messageList(said) });
}

const pictureUrl = (workItemId, file) => `/api/ploeg/work-items/${encodeURIComponent(workItemId)}/context/${encodeURIComponent(file.id)}/picture`;

/** The marked-up screenshots a Work Item started from, right under the text that says the marks show it. */
const askedPictures = ({ id, task }) => pictures((task.files ?? []).filter(file => file.picture).map(file => ({
  src: pictureUrl(id, file), alt: 'The screenshot this task is about, with the marks drawn on it', caption: 'The agents have this picture too.', opens: 'Open the marked-up screenshot at full size',
})));

/** The other files people added for the agents, each with who added it and what the agents should take from it. */
function addedFiles({ files = [], filesError = '' }, now) {
  if (filesError) return note({ text: `The files people added could not be read. ${filesError}` });
  const others = files.filter(file => !file.picture);
  if (!others.length) return '';
  return section({ id: 'work-files', title: 'Files the agents get', level: 4, body: rows(others.map(file => row({
    icon: 'file', title: file.name, text: file.note, time: timeHtml(file.addedAt, { now }),
    meta: [contextSize(file.bytes), file.files > 1 ? plural(file.files, 'file') : '', file.addedBy ? `added by ${file.addedBy}` : '', file.phase === 'while_steering' ? 'came while an agent worked, so the next one read it' : ''].filter(Boolean).map(escape),
  }))) });
}

function asked(view, { viewer, unnamed }) {
  const { text, conditions: list } = view.brief;
  const words = text ? prose(text) : note({ text: list.length ? 'The task says only when it is done.' : 'The task has no description. The agents had only its title.' });
  return stack([
    text.length > longTask ? disclosure({ summary: 'Read the whole task', plain: true, id: `work-task-${view.id}`, body: words }) : words,
    askedPictures(view), addedFiles(view.task, view.live.now), conditions(view.brief, unnamed), addedLater(view.task.notes ?? [], { viewer, now: view.live.now }),
  ]);
}

function caveatOf(account, { answered, undelivered }) {
  if (undelivered) return 'The agent says this, but the change was never handed in.';
  if (answered) return 'The agent’s own answer. Nobody checked it.';
  return `Written by the ${account.role || 'agent'} itself${account.earlierShift ? ' in an earlier attempt' : ''}. Compare it with the change.`;
}

/** Whether the agent changed nothing and answered the task instead, so its words are what a person has to judge. */
export function answersTask(detail) {
  const account = writerAccount(detail);
  return Boolean(account) && !account.earlierShift && latestShift(detail)?.closeReason === 'nothing_changed';
}

/** The writer's account: what changed, what was wrong before and the part for developers folded, and whose words they are. */
function delivered(detail) {
  const account = writerAccount(detail);
  if (!account) return '';
  const { id } = detail.item;
  const problem = accountParts(account.problem);
  const solution = accountParts(account.solution);
  const answered = answersTask(detail);
  const undelivered = undeliveredWork((detail.runs || []).find(run => String(run.id) === String(account.runId)))?.kind;
  const technical = [problem.developers, solution.developers].filter(Boolean).join('\n\n');
  return section({ title: answered ? 'Answer' : 'Delivered', level: 3, body: stack([
    prose(solution.plain) || note({ text: 'The agent did not say what it changed.' }),
    problem.plain && !answered ? disclosure({ summary: 'What was wrong before', plain: true, id: `work-why-${id}`, body: prose(problem.plain) }) : '',
    technical ? disclosure({ summary: 'For developers', plain: true, id: `work-developers-${id}`, body: prose(technical) }) : '',
    note({ text: caveatOf(account, { answered, undelivered }) }),
  ]) });
}

const proofCheck = ({ key, about, answer, tone, evidence, runId }) => ({
  about, answer, tone, evidence: escape(evidence ?? ''),
  actions: runId ? button({ label: key === 'reviewer' ? 'Read it' : 'Show in the log', size: 'sm', variant: 'ghost', action: 'work-run', data: { id: runId } }) : '',
});

/**
 * What was asked beside what was delivered, and what speaks for and against it: the answer to "is this good?".
 * @param {object} view A `workView` result.
 * @param {object} detail
 * @param {object} options
 * @param {object[]} [options.proof] `reviewProof` rows, for a change that waits for a person or went in.
 * @param {string} [options.shown] HTML: the film, the pictures and the result per criterion.
 * @param {string[]|null} [options.unnamed] The conditions of the task the shown criteria do not name; null lists them all.
 * @param {string} [options.look] HTML: where to look first and the words that change.
 * @param {string} [options.findings] HTML: what agent reviewers found.
 * @param {{ id?: string }|null} [options.viewer]
 * @returns {string}
 */
export function judgePart(view, detail, { proof = [], shown = '', unnamed = null, look = '', findings = '', viewer = null }) {
  const task = asked(view, { viewer, unnamed });
  const done = delivered(detail);
  return section({ id: 'work-proof', title: answersTask(detail) ? 'Does this answer it?' : !proof.length ? 'The task' : view.live.landed ? 'What went in' : 'Is it good?', body: stack([
    proof.length ? checks(proof.map(proofCheck), { label: 'What speaks for and against it' }) : '',
    done ? columns([section({ title: 'Asked', level: 3, body: task }), done], { min: 'lg' }) : task,
    shown, look, findings,
  ], { gap: 'lg' }) });
}
