import { randomUUID } from 'node:crypto';
import { ownBranchCommand } from '../shared/public/core/checkout.js';
import { ownWorkOf, ownWorkRefusal, ownWorkStage, ownWorkWords, pullRequestNumberIn, turnSentence } from '../shared/public/core/own-work.js';
import { startRequestId } from '../shared/public/core/start-request.js';
import { quoted } from '../shared/src/action-text.js';
import { handBackPlan, ownPullRequestPlan, ownWorkPlan, ownWorkStartPlan, WorkRefused } from '../shared/src/work-plans.js';
import { taskReference } from './work.mjs';

/** What the demo says instead of keeping a person's own work. */
export const demoKeepsNone = 'The demo keeps no work you do yourself.';

const refused = (code, message = ownWorkRefusal(code)) => { throw new WorkRefused(code, `${message} Nothing was changed.`); };
const running = new Set(['queued', 'leased', 'active']);
const same = (one, other) => String(one).toLowerCase() === String(other).toLowerCase();

/** Takes on a Work Item no agent works on. What stands in the way is said before the person agrees to anything. */
export function takeOnPlan({ item }, _said, demo) {
  const own = ownWorkOf(item);
  if (demo) refused('ploeg_demo', demoKeepsNone);
  if (own?.mine) refused('own_work_already', `You do Work Item ${item.id} yourself already, on branch ${own.branch}.`);
  if (own) refused('another_persons_work');
  if (running.has(item.state)) refused('agents_work_on_it', 'Agents work on this Work Item or are about to. Take control with `/takeover` first, or stop it with `/stop`.');
  if (item.state === 'awaiting_review') refused('awaits_review');
  return ownWorkStartPlan({ named: quoted(item), body: { workItemId: String(item.id) } }, demo);
}

/** Has an agent read the person's pull request: the one Ploeg found by its branch, or the one they name. */
export function reviewPlan(detail, said, demo) { return ownWorkPlan(detail, 'review', said ? named(said) : null, demo); }

/** Says which pull request holds the person's own work. */
export function pullRequestPlan(detail, said, demo) { return ownPullRequestPlan(detail, named(said), demo); }

/** Says that the person's own work is done without a pull request. */
export function finishPlan(detail, _said, demo) { return ownWorkPlan(detail, 'finish', null, demo); }

/** Gives a Work Item to the agents: the person's own work, or one they took control of. */
export function toAgentsPlan(detail, said, demo) {
  if (!ownWorkOf(detail.item)?.mine) return handBackPlan(detail, said, demo);
  if (said) refused('own_work_note', 'Agents get no note with work you did yourself. Write it on the pull request and send `/handback` without one.');
  return ownWorkPlan(detail, 'hand_over', null, demo);
}

function named(said) { return pullRequestNumberIn(said) || refused('invalid_pull_request'); }

function targetOf({ targets, target }, place, open) {
  if (place) return targets.find(({ key, repository }) => same(key, place) || same(repository, place));
  return targets.find(({ repository }) => open.some(name => same(name, repository))) ?? targets.find(({ key }) => key === target);
}

/**
 * The work a person takes on themselves from the words they wrote, a tracker task or a title with a brief, or one
 * sentence that says what is missing. `titleOfTask` reads a task's title.
 */
export async function ownStartOf(options, words, open, titleOfTask) {
  if (options.message) return options.message;
  if (!words.title) return 'Give the work a title.';
  const repositories = options.targets.map(({ repository }) => repository).join(', ');
  const target = targetOf(options, words.place, open);
  if (words.place && !target) return `You cannot work in "${words.place}" here. Name one of: ${repositories}.`;
  const team = words.team || options.team;
  if (!options.teams.includes(team)) return `Choose one of your Teams: ${options.teams.join(', ')}.`;
  const task = taskReference(words.title);
  if (!task && !target) return `Say in which repository you work: ${repositories}.`;
  const title = task ? await titleOfTask(task) : words.title;
  const { message, perform } = ownWorkStartPlan(task
    ? { named: `task ${task.source}/${task.id} "${title}"`, body: { task, ...(words.team ? { team } : {}), ...(words.place ? { target: target.key } : {}) } }
    : { named: `"${title}" in ${target.repository}${target.baseBranch ? ` at ${target.baseBranch}` : ''}`, body: { title, ...(words.brief && words.brief !== title ? { brief: words.brief } : {}), team, target: target.key } }, false);
  const requestId = startRequestId(title, randomUUID());
  return { message, perform: (send, confirmation) => perform(send, confirmation, requestId) };
}

/** The form that asks what a person does themselves and where. It has at most four fields, which is all Orca shows. */
export function ownStartForm(options, words, open) {
  const suggested = targetOf(options, words.place, open)?.repository;
  const choices = names => names.map(name => ({ const: name, title: name }));
  const properties = {
    title: { type: 'string', title: 'What you do', description: 'One line. It names the Work Item and your branch. Or a tracker task, such as board/42.', minLength: 1, maxLength: 200, ...(words.title ? { default: words.title } : {}) },
    brief: { type: 'string', title: 'Brief (optional)', description: 'What somebody who reads your change should know.', maxLength: 20_000, ...(words.brief && words.brief !== words.title ? { default: words.brief } : {}) },
    place: { type: 'string', title: 'Where', description: 'The repository you work in.', oneOf: choices(options.targets.map(({ repository }) => repository)), ...(suggested ? { default: suggested } : {}) },
    ...(options.teams.length > 1 ? { team: { type: 'string', title: 'Team', description: 'Whose agents read your pull request when you ask for that.', oneOf: choices(options.teams), default: options.team } } : {}),
  };
  return { type: 'object', properties, required: ['title', 'place'] };
}

/** How a chat calls the state of a Work Item somebody does themselves, or '' for work of agents. */
export const ownStateOf = item => ownWorkWords(item)?.chip ?? '';

/** What the person does next with their own work, with the commands of this chat, or '' when it is not theirs. */
export function ownNext(item) {
  const own = ownWorkOf(item), stage = ownWorkStage(item);
  if (!own?.mine) return '';
  const base = item.target?.baseBranch;
  return {
    working: [`Work on branch \`${own.branch}\`, push it and open a pull request${base ? ` against \`${base}\`` : ''}. Unfold finds it by its branch; name it with \`/pr 57\` when it comes from another one.`, base ? `\n\nIn your clone:\n\n\`\`\`sh\n${ownBranchCommand(own.branch, base)}\n\`\`\`\n\n` : ' ', 'Send `/done` when it needed no pull request, or `/handback` to let agents finish it.'].join(''),
    open: `Merging your pull request finishes the work.${own.canReview ? ' Send `/review` to have an agent read it first.' : ''}`,
    reading: 'An agent reads your pull request. Its findings come as a comment there.',
    turn: `${turnSentence(item)} Read the findings on your pull request and push to the same branch.${own.canReview ? ' Then send `/review` to have it read again,' : ' Then merge it,'} or \`/handback\` to let agents finish it.`,
  }[stage];
}
