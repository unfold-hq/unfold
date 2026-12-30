import { checkoutCommand, checkoutLink, checkoutTarget, checkoutableBranch, shellQuote, updateCommand, worktreeFolder } from './checkout.js';
import { ownWorkOf } from './own-work.js';
import { accountParts, writerAccount } from './writer-account.js';
import { informationOnly, latestReportLine, openQuestionsLine, plainText } from './work-brief.js';

/**
 * @typedef {{ number: number, url: string, provider: 'github' | 'gitlab' | 'forgejo' }} OpenPullRequest
 * @typedef {{ workItem: { id: string, title: string, url: string }, repository: { url: string, slug: string, forge: string }, branch: string, baseBranch: string, branchExists: boolean, pullRequest: OpenPullRequest | null, prompt: string }} WorkToOpen
 * Everything an app on a person's computer needs to open a Work Item. `branchExists` is false for a branch the person starts; `repository.url` is '' when no address names the forge, and `repository.forge` is the kind of forge Ploeg names.
 */

const pullRequestPaths = /** @type {const} */ ([
  ['gitlab', /^(\/.+?)(?:\/-)?\/merge_requests\/(\d+)$/],
  ['forgejo', /^(\/.+)\/pulls\/(\d+)$/],
  ['github', /^(\/.+)\/pull\/(\d+)$/],
]);

/** Where a pull request is, read from its address: its number, its forge and the address of its repository. Null for any other address. */
export function pullRequestAt(address) {
  let url;
  try { url = new URL(address); } catch { return null; }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
  const path = url.pathname.replace(/\/+$/, '');
  for (const [provider, pattern] of pullRequestPaths) {
    const found = pattern.exec(path);
    if (found) return { number: Number(found[2]), url: `${url.origin}${path}`, provider, repositoryUrl: `${url.origin}${found[1]}` };
  }
  return null;
}

const startableStates = new Set(['needs_human', 'stale']);
const trackerReference = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+$/;

function words(title) {
  return String(title ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '');
}

/** The branch a person starts for a Work Item no agent pushed one for. It names the tracker task when `reference` has the form trackers link on, such as `VIK-624`. */
export function ownBranch(item, reference = '') {
  const task = trackerReference.test(reference) && reference.length <= 60 ? reference.toLowerCase() : `work-item-${item.id}`;
  return ['own/', task, words(item.title) && `-${words(item.title)}`].filter(Boolean).join('');
}

const nextStep = branchExists => branchExists
  ? 'Read the branch and its pull request, then tell me where it stands and what you would do next.'
  : 'Read the code it touches, then tell me how you would do it before you change anything.';

function deliveryOf({ item }) {
  const own = ownWorkOf(item);
  if (!own?.mine || own.pullRequest) return '';
  return `Once I agree, do it on ${own.branch}, push that branch and open a pull request${item.target.baseBranch ? ` against ${item.target.baseBranch}` : ''}. Unfold finds it by its branch.`;
}

/** The answer an agent gave in place of a change, for whoever goes on from it; '' for work with a change. */
function answerLine(detail) {
  const closed = (detail.shifts?.[0] ?? detail.item.latestShift)?.closeReason;
  const { solution = '' } = closed === 'nothing_changed' ? writerAccount(detail) ?? {} : {};
  return solution && `The agent changed nothing and answered: ${plainText(accountParts(solution).plain, 1500)}`;
}

/** Claude Code takes at most 5,000 characters from a link, and the branch still has to be named after the prompt. */
const promptLimit = 4600;

function promptFor(detail, { taskUrl, pullRequest, branchExists }) {
  const before = [`This is Unfold Work Item ${detail.item.id}: ${plainText(detail.item.title, 200)}.`, taskUrl && `Task: ${taskUrl}`, pullRequest && `Pull request: ${pullRequest.url}`];
  const after = [answerLine(detail) || latestReportLine(detail), openQuestionsLine(detail), [informationOnly, nextStep(branchExists), deliveryOf(detail)].filter(Boolean).join(' ')];
  const written = parts => parts.filter(Boolean).join('\n\n');
  const room = promptLimit - written([...before, ...after]).length - 4;
  return written([...before, plainText(detail.item.descriptionMarkdown || detail.item.description, Math.max(0, room)), ...after]);
}

function branchToOpen(detail, card) {
  const pushed = checkoutTarget(detail, card);
  const own = ownWorkOf(detail.item);
  if (!own) return pushed && { branch: pushed.branch, exists: true, pullRequestUrl: detail.item.pullRequest?.url || (detail.checkpoints ?? []).find(entry => entry.prUrl)?.prUrl };
  return { branch: own.branch, exists: Boolean(own.pullRequest) || own.branch === pushed?.branch, pullRequestUrl: own.pullRequest?.url };
}

/**
 * What an app opens for a Work Item: the branch somebody works on themselves, the branch an agent pushed, or, while no
 * agent is on it and none pushed one, a new branch for the person. Null for a demo, for work without a repository, and while agents have yet to push.
 * @param {any} detail
 * @param {{ card?: any, reference?: string, address?: string }} [options] `card` holds the delivery facts the page has, `reference` the tracker's own name for the task and `address` the Work Item's page.
 * @returns {WorkToOpen | null}
 */
export function workToOpen(detail, { card = null, reference = '', address = '' } = {}) {
  const item = detail?.item;
  const target = item?.target;
  if (!target?.owner || !target.repo || detail.demo || card?.demo) return null;
  const known = branchToOpen(detail, card);
  if (!known && !startableStates.has(item.state)) return null;
  const at = known?.pullRequestUrl ? pullRequestAt(known.pullRequestUrl) : null;
  const pullRequest = at && { number: at.number, url: at.url, provider: at.provider };
  const branchExists = known?.exists ?? false;
  return {
    workItem: { id: String(item.id), title: plainText(item.title, 200), url: address },
    repository: { url: at?.repositoryUrl ?? '', slug: `${target.owner}/${target.repo}`, forge: String(target.forge ?? '') },
    branch: known?.branch ?? ownBranch(item, reference),
    baseBranch: String(target.baseBranch ?? ''),
    branchExists,
    pullRequest,
    prompt: promptFor(detail, { taskUrl: item.url, pullRequest, branchExists }),
  };
}

function orcaProject({ url, slug }) {
  if (!url) return '';
  const { host, pathname } = new URL(url);
  return host === 'github.com' ? `github:${slug}` : `git:${host}${pathname}`;
}

/** The command that opens the work in Orca from a terminal on the person's computer. Without the repository's address it goes by the folder it runs in. */
export function orcaCommand(work) {
  const project = orcaProject(work.repository);
  const base = work.branchExists ? `origin/${work.branch}` : work.baseBranch && `origin/${work.baseBranch}`;
  const options = [
    ['project', project], ['name', `work-item-${work.workItem.id}`], ['branch', work.branch], ['base-branch', base],
  ].filter(([, value]) => value).map(([name, value]) => `--${name} ${/^[A-Za-z0-9._:/-]+$/.test(value) ? value : shellQuote(value)}`);
  return ['orca worktree create', ...options, '--no-parent --activate'].join(' ');
}

const branchToWorkOn = work => work.branchExists ? `Switch to the branch ${work.branch} first.` : `Work on a new branch ${work.branch}${work.baseBranch ? `, made from ${work.baseBranch}` : ''}.`;

const t3CodePlace = work => work.pullRequest
  ? 'It asks first, then adds a worktree for the branch of the pull request.'
  : `${work.repository.url ? `It opens in your project for ${work.repository.slug}` : `Choose ${work.repository.slug} as the project there`}, and the prompt names the branch.`;

/**
 * The link that opens the T3 Code app with the prompt as a draft: on the branch of the pull request when there is one,
 * else with the branch named in the prompt. It is the app's own scheme and not a link to T3 Code's website, so the
 * text of the task stays on the person's computer.
 */
export function t3CodeLink(work) {
  const at = work.pullRequest ? { pr: work.pullRequest.url } : work.repository.url ? { repo: work.repository.url } : {};
  const prompt = work.pullRequest ? work.prompt : `${work.prompt}\n\n${branchToWorkOn(work)}`;
  return `t3code://new?${Object.entries({ ...at, prompt }).map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('&')}`;
}

const link = (address, fields) => `${address}?${Object.entries(fields).map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('&')}`;

/** Whether Claude Code finds the clone of the repository by itself: it knows the clones it was used in by their GitHub name. */
export const claudeFindsClone = ({ repository }) => repository.forge === 'github' || /^https:\/\/github\.com\//.test(repository.url);

const claudePrompt = work => `${work.prompt}\n\n${claudeFindsClone(work) ? '' : `Work in my clone of ${work.repository.slug}. `}${branchToWorkOn(work)}`;

/** The link that opens Claude Code in a terminal on the person's computer, in their clone when it can find it, with the prompt typed and not sent. */
export const claudeCodeLink = work => link('claude-cli://open', { ...(claudeFindsClone(work) ? { repo: work.repository.slug } : {}), q: claudePrompt(work) });

/** The link that opens a new Claude Code session in the Claude app, where the person chooses the folder. */
export const claudeAppLink = work => link('claude://code/new', { q: claudePrompt(work) });

/** The command that starts a new branch for the person in a worktree beside their clone; '' when the base branch is unknown. */
export function startBranchCommand(work) {
  const folder = worktreeFolder(work.repository.slug.split('/').at(-1), work.branch);
  if (!folder || !checkoutableBranch(work.baseBranch)) return '';
  return `git fetch origin ${work.baseBranch} && git worktree add --no-track -b ${work.branch} ../${folder} origin/${work.baseBranch} && cd ../${folder}`;
}

/** The commands for a terminal in a clone of the repository, each with what it is for. */
export function terminalCommands(work) {
  const clone = work.repository.slug.split('/').at(-1);
  const commands = work.branchExists
    ? [
      { purpose: `In your clone of ${work.repository.slug}, to add a worktree beside it:`, command: checkoutCommand(work.branch, 'origin', clone) },
      { purpose: 'Checked it out before? This gets what the agent changed since and keeps your own commits:', command: updateCommand(work.branch, 'origin', clone) },
    ]
    : [{ purpose: `In your clone of ${work.repository.slug}, to start the branch in a worktree beside it:`, command: startBranchCommand(work) }];
  return commands.filter(entry => entry.command);
}

/**
 * @typedef {{ id: string, name: string, title?: string, offers: (work: WorkToOpen) => boolean, needs: (work: WorkToOpen) => string, listens?: boolean, links?: (work: WorkToOpen, origin: string) => { label: string, href: string }[], command?: (work: WorkToOpen) => string }} OpenInApp
 * An app a Work Item opens in, in its own way. With `listens`, the app asks Unfold what to open and gets a button per computer it listens on; `links` are addresses the browser hands to the app; `command` is for a terminal. `title` names more than one app that answers to the same id.
 */

/** @type {readonly OpenInApp[]} */
export const openInApps = Object.freeze([
  {
    id: 'claude-code', name: 'Claude Code',
    offers: () => true,
    needs: work => `The task and what the agents did stand ready as a prompt. Nothing is sent until you press Enter. ${claudeFindsClone(work) ? `The terminal opens in your clone of ${work.repository.slug}` : 'The terminal opens in your home folder'}; in the Claude app you choose the folder.`,
    links: work => [{ label: 'Open in the terminal', href: claudeCodeLink(work) }, { label: 'Open in the Claude app', href: claudeAppLink(work) }],
  },
  {
    id: 'orca', name: 'Orca', title: 'Unfold Desktop or Orca', listens: true,
    offers: () => true,
    needs: work => `Needs ${work.repository.slug} as a project there.`,
    command: orcaCommand,
  },
  {
    id: 't3-code', name: 'T3 Code',
    offers: () => true,
    needs: work => `Needs the T3 Code app on this computer. It shows the prompt as a draft and sends nothing until you do. ${t3CodePlace(work)}`,
    links: work => [{ label: 'Open in T3 Code', href: t3CodeLink(work) }],
  },
  {
    id: 'vscode', name: 'VS Code',
    offers: work => work.branchExists,
    needs: work => `Needs the Unfold extension, connected to this workbench, and a clone of ${work.repository.slug} open in VS Code. It asks first, then adds a worktree for the branch beside that clone and opens it in a new window. Your clone stays on its branch.`,
    links: (work, origin) => [{ label: 'Open in VS Code', href: checkoutLink(work.workItem.id, origin) }],
  },
]);

/** The name of an app that opens Work Items, or its id for one this Unfold does not know. */
export const openInAppName = id => openInApps.find(app => app.id === id)?.name ?? id;

/**
 * What the person reads after a press: how the app on their computer answered, or why Unfold refused.
 * @param {{ app: string, machine: string }} at
 * @param {{ state: 'opened' | 'failed' | 'collected' | 'waiting' | 'refused', message: string, workspace: string }} outcome
 */
export function openingNews({ machine }, { state, message, workspace }) {
  const where = `The app on ${machine}`;
  if (state === 'opened') return { tone: 'success', text: `Opened on ${machine}${workspace ? `, workspace ${workspace}` : ''}.` };
  if (state === 'collected') return { tone: 'success', text: `${where} is opening it. A large repository takes longer; look there.` };
  if (state === 'refused') return { tone: 'danger', text: message };
  if (state === 'failed') return { tone: 'danger', text: `${where} could not open it${message ? `: ${message}` : '.'}` };
  return { tone: 'attention', text: `${where} did not answer. Check that it is still open, or open it another way.` };
}
