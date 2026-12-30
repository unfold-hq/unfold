import { button, composer, copyLine, note, section, stack, timeAgo } from '../../components/index.js';
import { changeRequest } from '../../core/change-request.js';
import { escape } from '../../core/dom.js';
import { dateTime, time } from '../../core/format.js';
import { correcting } from '../../core/correction.js';
import { ownStepOf } from '../../core/own-computer.js';
import { finishedByItsPerson, ownWorkOf, ownWorkStage, ownWorkWords, turnSentence, whoDoesIt } from '../../core/own-work.js';
import { handBackOffer, takeOverCommands, takeOverOf, takeOverWords } from '../../core/take-over.js';
import { commitLine } from './parts.js';
import { viewerOf } from './records.js';

/** The button that opens the "I do this myself" dialog for a Work Item. */
export const ownWorkButton = (item, options = {}) => button({ label: 'I’ll do this myself', icon: 'user', size: 'sm', action: 'own-work-open', data: { id: item.id }, ...options });

const failed = text => text ? `<p class="field-error" role="alert">${escape(text)}</p>` : '';

const reads = own => own.canReview ? 'Ploeg can read it for you: the findings come as a comment on the pull request, and the film and the result per requirement are made too. That uses the Team’s model budget.' : 'This Team has nobody who reads a pull request.';

function ownWorkSentence(item, own, approved) {
  const stage = ownWorkStage(item);
  if (stage === 'working') return own.mine
    ? `No agent works on this. Push the branch and open a pull request: Ploeg finds it by itself${own.reviewWhenOpened ? ' and reads it once it is no draft' : ''}.`
    : 'No agent works on this and nobody waits for you. To go on without them, assign the task to Ploeg or cancel the Work Item.';
  if (stage === 'reading' && approved) return 'Ploeg’s reader approved it. CI still has to finish on this pull request.';
  if (stage === 'reading') return own.mine ? 'The findings come as a comment on the pull request. No agent changes your branch.' : 'No agent changes their branch.';
  if (stage === 'turn') return own.mine ? 'Push to the same branch, then have it read again. Or merge it as it is: that finishes the Work Item.' : 'Nobody waits for you.';
  if (approved) return own.mine ? 'Ploeg’s reader approved it. Merging finishes the Work Item.' : 'Ploeg’s reader approved it. Look at the change yourself before you merge.';
  return own.mine ? `Merging finishes the Work Item. ${reads(own)}` : 'No agent made this change. Look at it and merge it, or ask for changes on the pull request.';
}

function ownWorkCommands(item, own, busy) {
  const stage = ownWorkStage(item);
  if (!own.mine || stage === 'reading') return { actions: '', more: '' };
  const command = (name, options) => button({ size: 'sm', action: 'own-work-command', data: { id: item.id, command: name }, disabled: busy, ...options });
  const other = (action, options) => button({ size: 'sm', action, data: { id: item.id }, disabled: busy, ...options });
  return {
    actions: own.canReview && ['open', 'turn'].includes(stage) ? command('review', { label: own.reviewRequestedAt ? 'Have it read again' : 'Have Ploeg read it', icon: 'eye', size: 'md', busy }) : '',
    more: [
      other('own-work-name', { label: stage === 'working' ? 'Name the pull request' : 'Use another pull request', icon: 'pull-request' }),
      other('own-work-hand-over', { label: 'Let agents finish it', icon: 'bot' }),
      stage === 'open' ? '' : command('finish', { label: 'It is done', icon: 'check' }),
    ].join(''),
  };
}

/**
 * Where a Work Item stands that a person does themselves, for `standing`: whose turn it is, the branch, and for that
 * person what they can ask of Ploeg. Null when nobody does it. `approved` says that Ploeg's reader approved the pull
 * request, and `failure` is the last refusal in this browser.
 * @param {{ item: any }} detail
 * @param {{ busy?: boolean, failure?: string, approved?: boolean }} [options]
 */
export function ownWorkStanding({ item }, { busy = false, failure = '', approved = false } = {}) {
  const own = ownWorkOf(item);
  if (!own) return null;
  const { tone, chip, stage } = ownWorkWords(item);
  const pull = own.pullRequest;
  const facts = `${own.mine ? 'You started' : `${escape(own.name)} started`} ${timeAgo(own.startedAt)}${pull ? ` on <a href="${escape(pull.url)}" target="_blank" rel="noopener noreferrer">${escape(changeRequest(pull.url, pull.number).title)}<span class="sr-only"> (opens in a new tab)</span></a>` : ''}.`;
  return {
    head: stage === 'turn' ? turnSentence(item).replace(/\.$/, '') : approved && stage === 'reading' ? 'Approved by Ploeg’s reader' : chip,
    tone, subHtml: `${escape(ownWorkSentence(item, own, approved))} ${facts}`,
    extra: stack([copyLine({ label: own.mine ? 'Your branch' : 'Their branch', text: own.branch }), failed(failure)], { gap: 'sm' }),
    ...ownWorkCommands(item, own, busy),
  };
}

/** One line for a Work Item somebody did themselves and that ended or went to the agents since; '' otherwise. */
export function ownWorkHistory(item) {
  const own = item?.ownWork;
  if (!own || ownWorkOf(item)) return '';
  if (own.handedOverAt) return note({ html: `${escape(`${whoDoesIt(own)} worked on this ${own.mine ? 'yourself' : 'themselves'} first. Agents took over`)} ${timeAgo(own.handedOverAt)}.` });
  return finishedByItsPerson(item) ? note({ text: `${whoDoesIt(own)} did this ${own.mine ? 'yourself' : 'themselves'}.` }) : '';
}

const step = role => `the ${role || 'building'} step`;
const giveToAgent = (id, busy) => button({ label: 'Give it to the agent', icon: 'bot', action: 'work-own-give', data: { id }, disabled: busy });

const handedTask = ({ work }) => stack([
  copyLine({ label: 'The task for your agent', text: work.prompt, multiline: true }),
  note({ text: 'Paste it in the agent you use. It pushes the branch and opens no pull request: Ploeg does that when you hand it in.' }),
  copyLine({ label: 'Branch', text: work.branch }),
  note({ text: work.branchExists ? 'Go on where the branch stands now.' : `Start it from ${work.ref}.` }),
], { gap: 'sm' });

const pluginCommand = id => stack([
  copyLine({ label: 'Or let the Unfold plugin do it, in Claude Code in a clone of the repository', text: `/unfold:work ${id}` }),
  note({ text: 'It takes the step, starts your agent and hands in the result.' }),
], { gap: 'sm' });

/**
 * Where a Work Item stands whose next step a person does on their own computer, for `standing`: Take it and the task for
 * their agent while it waits for them, Hand in once they have it, and a way to give it to the agent. Others read whom it
 * waits for. Null when no step is anybody's own.
 * @param {object} detail A `GET /api/ploeg/work-items/<id>` response.
 * @param {{ userId?: string, userRole?: string, own?: { busy?: boolean, task?: object|null, error?: string }|null }} model
 */
export function ownComputerStanding(detail, { userId, userRole, own = null } = {}) {
  const { item } = detail;
  const acts = Boolean(userId) && userRole !== 'viewer';
  const held = ownStepOf(detail, acts ? userId : '');
  if (!held) return null;
  const { mine, person } = held;
  const busy = Boolean(own?.busy);
  const error = failed(own?.error);
  const who = person || 'A person';
  if (held.state === 'waiting' && !mine) return { head: 'Waits for its person', tone: 'neutral', subHtml: escape(held.message || `${who} does ${step(held.role)} on their own computer.`), more: acts && !person ? giveToAgent(item.id, busy) : '', extra: error };
  if (held.state === 'waiting') return {
    head: 'Your turn, on your own computer', tone: 'attention', extra: stack([pluginCommand(item.id), error]),
    subHtml: escape(`You chose to do ${step(held.role)} on your own computer, with your own agent and subscription. Take it, and Unfold gives you the task and the branch.`),
    actions: button({ label: 'Take it', icon: 'play', variant: 'primary', action: 'work-own-take', data: { id: item.id }, busy }), more: giveToAgent(item.id, busy),
  };
  const since = held.startedAt ? ` since ${dateTime(held.startedAt)}` : '';
  if (!mine) return { head: 'On a person’s own computer', tone: 'live', live: true, subHtml: escape(`${who} has ${step(held.role)}${since}. It goes on when they hand it in.`), extra: error };
  return {
    head: 'On your own computer', tone: 'attention',
    subHtml: escape(`You have ${step(held.role)}${since}. When the branch is pushed, hand it in: Ploeg opens the pull request and the next step starts.`),
    actions: `${button({ label: 'Hand in', icon: 'send', variant: 'primary', action: 'work-own-hand-in', data: { id: item.id, run: held.runId }, busy })}${own?.task ? '' : button({ label: 'Show the task', icon: 'file', action: 'work-own-take', data: { id: item.id }, busy })}`,
    more: giveToAgent(item.id, busy), extra: stack([own?.task ? handedTask(own.task) : '', error]),
  };
}

/**
 * Where a Work Item stands whose agent a person stops or stopped to finish the work themselves, for `standing`. Null
 * unless that is so now.
 * @param {object} detail
 * @param {{ userId?: string, userRole?: string }} model
 */
export function takeOverStanding(detail, model) {
  const current = takeOverOf(detail);
  const viewer = viewerOf(model);
  if (current?.state === 'yielding') {
    const mine = current.by === viewer?.id;
    return { head: takeOverWords(current, viewer?.id), tone: 'live', live: true, subHtml: escape(`${mine ? 'You' : current.by} asked at ${time(current.requestedAt)}. The agent finishes the step it is on, at most two minutes for a tool call, then Ploeg commits what it left uncommitted to ${current.branch || 'the Work Item’s branch'} and parks the Work Item for ${mine ? 'you' : current.by}.`) };
  }
  if (current?.state !== 'taken_over' || detail.item.state !== 'needs_human') return null;
  return { head: takeOverWords(current, viewer?.id), tone: 'attention', subHtml: escape(`The Run stopped at a safe point${current.yieldedAt ? ` at ${time(current.yieldedAt)}` : ''}. Nothing runs until it is handed back.`) };
}

function handBackForm(detail, back, busy) {
  const { id } = detail.item;
  return composer({
    form: 'work-hand-back', id: `work-hand-back-note-${id}`, name: 'note', label: 'Note for the next Run (optional)', maxlength: 4096, disabled: !back.enabled,
    placeholder: 'What you changed and what Ploeg should do next', data: { id, ...(back.actFor ? { actFor: back.actFor } : {}) },
    note: back.enabled ? 'Commit and push your changes first. Ploeg resumes the Round that stopped on the same branch, with the budget the attempt had left.' : back.reason,
    actions: button({ label: back.actFor ? `Hand back for ${back.actFor}` : 'Hand back', icon: 'undo', type: 'submit', variant: 'primary', disabled: !back.enabled || busy, busy }),
  });
}

/**
 * How a person goes on with a Work Item they took over: where the work is, the commands that pick it up, and Hand back
 * with an optional note. Empty unless one is parked for a person. `result` is the last answer in this browser, shown when
 * it failed.
 * @param {object} detail
 * @param {{ viewer: { id?: string, role?: string } | null, busy?: boolean, result?: { error?: string } | null }} options
 */
export function takenOverPart(detail, { viewer, busy = false, result = null }) {
  const current = takeOverOf(detail);
  if (current?.state !== 'taken_over') return failed(result?.error);
  const back = handBackOffer(detail, viewer);
  const commands = takeOverCommands(detail);
  const lost = current.pushed === false ? note({ icon: 'alert', text: `The worker could not put the agent’s last changes on the forge${current.detail ? `: ${current.detail}` : '.'}` }) : '';
  return section({
    id: 'work-decision', title: 'Go on with the work',
    body: stack([
      commitLine(current), lost,
      copyLine({ label: 'In Claude Code, in a clone of the repository', text: commands.plugin }),
      commands.git ? copyLine({ label: 'Or with git', text: commands.git }) : '',
      back ? handBackForm(detail, back, busy) : '',
      failed(result?.error),
    ]),
  });
}

const partOfACorrection = ({ correction }, takeOver) => correction?.state === 'sent' && Date.parse(takeOver.requestedAt) >= Date.parse(correction.requestedAt) && Date.parse(takeOver.requestedAt) <= Date.parse(correction.settledAt);

/** One line about a take-over that is over; '' while one is under way, when nobody took over, or when a correction caused it. */
export function takeOverHistory(detail, viewer) {
  const current = takeOverOf(detail);
  if (current?.state === 'handed_back' && !partOfACorrection(detail, current)) return note({ text: `${takeOverWords(current, viewer?.id)}${current.handedBackAt ? ` at ${time(current.handedBackAt)}` : ''}; Ploeg continues on ${current.branch || 'the branch'}.` });
  return current?.state === 'ended' && !correcting(detail) ? note({ text: `${takeOverWords(current, viewer?.id)}: the attempt closed another way first.` }) : '';
}
