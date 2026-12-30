import { escape } from './dom.js';
import { dateTime } from './format.js';
import { button, callout } from './ui.js';

/** The key Ploeg gives the choice to do a step that changes code on one's own computer (Ploeg ADR-0230). */
export const ownComputer = 'own-computer';

/** Whether a Work Item's next step waits for a person who does it on their own computer. */
export function waitsForOwnComputer(item) {
  return item?.state === 'needs_human' && item.waitingForClient?.harness === ownComputer;
}

/** The Run a person took to their own computer and has not handed in yet, or null. */
export function runOnOwnComputer(detail) {
  return (detail?.runs ?? []).find(run => run.state === 'running' && run.harness === ownComputer) ?? null;
}

/** Who took a Run to their own computer, from Ploeg's audit log, or '' when the page does not hold that entry. */
function holderOf(detail, run) {
  const taken = (detail.events ?? []).filter(({ action, detail: said }) => action === 'run.claimed' && said?.harness === ownComputer && said.role === run.role && String(said.round) === String(run.round));
  return taken.sort((one, other) => Date.parse(other.at) - Date.parse(one.at))[0]?.detail.actsFor ?? '';
}

const same = (one, other) => Boolean(one) && String(one) === String(other);
const step = role => `the ${role || 'building'} step`;
const giveToAgent = (id, busy) => button({ label: 'Give it to the agent', icon: 'bot', size: 'sm', variant: 'ghost', action: 'work-own-give', data: { id }, disabled: busy });

/** The task as the person's agent gets it, with the branch it works on. */
function taskMarkup({ work }) {
  const start = work.branchExists ? 'Go on where the branch stands now.' : `Start it from ${work.ref}.`;
  return `<div class="own-task"><p class="field-label">Branch</p><p><code class="mono" data-private>${escape(work.branch)}</code> ${button({ label: 'Copy', icon: 'copy', size: 'sm', action: 'linked-session-copy', data: { text: work.branch } })} <span class="meta">${escape(start)}</span></p><label class="field-label" for="own-task-text">The task for your agent</label><textarea id="own-task-text" class="mono" rows="6" readonly data-private>${escape(work.prompt)}</textarea><p>${button({ label: 'Copy the task', icon: 'copy', size: 'sm', action: 'linked-session-copy', data: { text: work.prompt } })} <span class="meta">${escape('Paste it in the agent you use. It pushes the branch and opens no pull request: Ploeg does that when you hand it in.')}</span></p></div>`;
}

const command = id => `<p class="field-label">Or let the Unfold plugin do it</p><p><code class="mono">${escape(`/unfold:work ${id}`)}</code> ${button({ label: 'Copy', icon: 'copy', size: 'sm', action: 'linked-session-copy', data: { text: `/unfold:work ${id}` } })} <span class="meta">In Claude Code, in a clone of the repository. It takes the step, starts your agent and hands in the result.</span></p>`;

/**
 * The step of a Work Item that a person does on their own computer: Take it and the task for their agent while it waits
 * for them, Hand in once they have it, and a way to give it to the agent. Others read whom it waits for. '' when no
 * step is anybody's own.
 * @param {object} detail A `GET /api/ploeg/work-items/<id>` response.
 * @param {{ userId?: string, userRole?: string, own?: { busy?: boolean, task?: object|null, error?: string }|null }} model
 */
export function ownComputerMarkup(detail, { userId, userRole, own = null } = {}) {
  const { item } = detail, wait = waitsForOwnComputer(item) ? item.waitingForClient : null, run = runOnOwnComputer(detail);
  if (!wait && !run) return '';
  const failed = own?.error ? `<p class="take-over-error" role="alert">${escape(own.error)}</p>` : '';
  const acts = userId && userRole !== 'viewer', busy = Boolean(own?.busy), task = own?.task ? taskMarkup(own.task) : '';
  if (wait && !(acts && same(wait.actsFor, userId))) {
    const give = acts && !wait.actsFor ? `<p>${giveToAgent(item.id, busy)}</p>` : '';
    return `<div class="own-computer" data-state="others"><p>${escape(wait.message || `${wait.actsFor || 'A person'} does ${step(wait.role)} on their own computer.`)}</p>${give}${failed}</div>`;
  }
  if (wait) {
    const take = button({ label: 'Take it', icon: 'play', variant: 'primary', action: 'work-own-take', data: { id: item.id }, busy });
    return `<div class="own-computer" data-state="waiting"><p>${escape(`You chose to do ${step(wait.role)} on your own computer, with your own agent and subscription. Take it, and Unfold gives you the task and the branch.`)}</p><p class="own-computer-actions">${take}${giveToAgent(item.id, busy)}</p>${command(item.id)}${failed}</div>`;
  }
  const holder = holderOf(detail, run), mine = acts && (!holder || same(holder, userId));
  const show = task || !mine ? '' : button({ label: 'Show the task', icon: 'file', size: 'sm', action: 'work-own-take', data: { id: item.id }, busy });
  const handIn = button({ label: 'Hand in', icon: 'send', variant: 'primary', action: 'work-own-hand-in', data: { id: item.id, run: run.id }, busy });
  const since = run.startedAt ? ` since ${dateTime(run.startedAt)}` : '';
  const body = mine
    ? `<p>${escape(`You have ${step(run.role)}${since}. When the branch is pushed, hand it in: Ploeg opens the pull request and the next step starts.`)}</p><p class="own-computer-actions">${handIn}${show}${giveToAgent(item.id, busy)}</p>${task}${failed}`
    : `<p>${escape(`${holder || 'A person'} has ${step(run.role)}${since}. It goes on when they hand it in.`)}</p>`;
  const title = mine ? 'On your own computer' : 'On a person’s own computer';
  return `<section class="own-computer" data-state="taken" aria-label="${title}">${callout({ tone: 'live', icon: 'terminal', title, body })}</section>`;
}
