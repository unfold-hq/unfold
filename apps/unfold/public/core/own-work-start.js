import { escape } from './dom.js';
import { button, callout, iconButton, skeleton } from './ui.js';
import { startRequestId } from './start-request.js';

/**
 * @typedef {{ kind: 'item', id: string, title: string, branch?: string } | { kind: 'task', source: string, id: string, title: string } | { kind: 'text', title: string, brief: string, team?: string, target?: string }} OwnWorkFrom
 * What a person takes on: a Work Item agents stopped on, a tracker task, or what they wrote in Start work.
 * @typedef {{ team?: string, target?: string, branch: string, reviewWhenOpened: boolean }} OwnWorkDraft
 */

/** The Team and repository the dialog sends: what the person chose, else what the task or their Start work form says, else the only one there is. */
export function ownWorkWhere(options, from, draft) {
  const known = key => options?.targets.some(target => target.key === key);
  const only = options?.targets.length === 1 ? options.targets[0].key : '';
  const team = [draft.team, from.team, options?.team].find(name => name && options?.teams.includes(name)) ?? options?.teams[0] ?? '';
  return { team, target: [draft.target, from.target, options?.target].find(known) ?? only };
}

const optionsOf = (entries, chosen) => entries.map(([value, label]) => `<option value="${escape(value)}"${value === chosen ? ' selected' : ''}>${escape(label)}</option>`).join('');

function whereFields(options, from, draft) {
  const { team, target } = ownWorkWhere(options, from, draft);
  const teams = options.teams.length > 1 ? `<div class="field"><label class="field-label" for="own-work-team">Team</label><select id="own-work-team" name="team" aria-describedby="own-work-team-hint">${optionsOf(options.teams.map(name => [name, name]), team)}</select><p class="field-hint" id="own-work-team-hint">Whose Work Item it is, and whose agents read your pull request or go on with it when you ask.</p></div>` : '';
  const targets = options.targets.map(entry => [entry.key, entry.baseBranch ? `${entry.repository} at ${entry.baseBranch}` : entry.repository]);
  const choices = target ? targets : [['', 'Choose a repository'], ...targets];
  return `${teams}<div class="field"><label class="field-label" for="own-work-target">Repository</label><select id="own-work-target" name="target" aria-describedby="own-work-target-hint own-work-target-error">${optionsOf(choices, target)}</select><p class="field-hint" id="own-work-target-hint">Where you push your branch.</p><p class="field-error" data-error-for="own-work-target" role="alert" hidden></p></div>`;
}

/** The Team and repository part of the dialog: nothing for a Work Item, which has both, and a choice otherwise. */
export function ownWorkPlace({ from, options, error = '', draft }) {
  if (from.kind === 'item') return '';
  if (error) return callout({ tone: 'danger', title: 'Could not ask Ploeg', body: `<p>${escape(error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'own-work-retry' }) });
  if (!options) return skeleton({ rows: 2 });
  if (options.message) return callout({ tone: 'neutral', title: 'You cannot take this on yet', body: `<p>${escape(options.message)}</p>`, actions: button({ label: 'Open Connections', href: '#settings/connections', size: 'sm' }) });
  return whereFields(options, from, draft);
}

/** Whether the dialog can be sent: a Work Item always, other work once the Team and repositories are read. */
export const ownWorkSendable = ({ from, options }) => from.kind === 'item' || Boolean(options && !options.message);

const branchHint = from => from.branch ? `Leave it empty to go on with ${from.branch}.` : 'Leave it empty for a name made from the title.';

/**
 * The "I'll do this myself" dialog. `model` is `{ from, options, error, draft, busy }`; `options` is what
 * `GET /api/ploeg/own-work/options` answers and stays null for a Work Item, which has its Team and repository.
 * @param {{ from: OwnWorkFrom, options?: any, error?: string, draft: OwnWorkDraft, busy?: boolean }} model
 */
export function ownWorkStartMarkup(model) {
  const { from, draft, busy = false } = model;
  return `<form data-form="own-work-start" class="own-work-dialog" novalidate><header class="dialog-header"><h2 id="confirm-title">Do this yourself</h2>${iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body">
    <p class="own-work-subject" data-private>${escape(from.title)}</p>
    <p class="meta">No agent starts and nothing is spent. Work in your own app, on the branch below. Open a pull request when you want: Ploeg finds it by itself.</p>
    <div id="own-work-place" class="own-work-place">${ownWorkPlace(model)}</div>
    <div class="field"><label class="field-label" for="own-work-branch">Branch</label><input id="own-work-branch" name="branch" class="mono" maxlength="200" autocomplete="off" autocapitalize="off" spellcheck="false" value="${escape(draft.branch)}" aria-describedby="own-work-branch-hint"><p class="field-hint" id="own-work-branch-hint">${escape(branchHint(from))}</p></div>
    <div class="session-choice"><input type="checkbox" id="own-work-read" name="reviewWhenOpened" aria-describedby="own-work-read-hint"${draft.reviewWhenOpened ? ' checked' : ''}><div><label class="field-label" for="own-work-read">Have Ploeg read my pull request when I open it</label><p class="field-hint" id="own-work-read-hint">You get its findings as a comment. That uses the Team’s model budget. You can also ask for it later.</p></div></div>
    <div id="own-work-failure" role="alert"></div>
    </div><footer class="dialog-footer">${button({ label: 'Cancel', action: 'close-dialog' })}${button({ label: busy ? 'Taking it on…' : 'Take it on', icon: 'user', type: 'submit', variant: 'primary', id: 'own-work-submit', busy, disabled: busy || !ownWorkSendable(model) })}</footer></form>`;
}

/**
 * What the dialog sends to `POST /api/ploeg/own-work`.
 * @param {OwnWorkFrom} from
 * @param {OwnWorkDraft} draft
 * @param {{ team: string, target: string }} where
 */
export function ownWorkBody(from, draft, where) {
  const branch = draft.branch.trim();
  const asked = { ...(branch ? { branch } : {}), ...(draft.reviewWhenOpened ? { reviewWhenOpened: true } : {}) };
  if (from.kind === 'item') return { workItemId: from.id, ...asked };
  if (from.kind === 'task') return { task: { source: from.source, id: from.id }, ...where, ...asked };
  return { title: from.title, brief: from.brief, ...where, ...asked };
}

/** The request id of one press of "Take it on", readable like that of started work. */
export const ownWorkRequestId = (from, unique) => startRequestId(from.title, unique);

const failureTitles = { 'own-work-start': 'Not taken on', 'own-work-name': 'Ploeg does not follow it', 'own-work-hand-over': 'Not handed over' };

/**
 * Why a dialog of own work did not do what was asked, above its buttons.
 * @param {string} form
 * @param {string} message
 */
export const ownWorkFailure = (form, message) => callout({ tone: 'danger', title: failureTitles[form], body: `<p>${escape(message)}</p>` });

/** The note after work was taken on, with the branch to work on. */
export const ownWorkStarted = ({ branch }) => `You’re on it. Your branch is ${branch}.`;

/**
 * The dialog that names the pull request of own work, for one Ploeg did not find by its branch.
 * @param {{ id: string, ownWork: { pullRequest: { number: number } | null } }} item
 */
export function ownWorkNameMarkup(item) {
  const current = item.ownWork.pullRequest;
  return `<form data-form="own-work-name" data-id="${escape(item.id)}" class="own-work-dialog" novalidate><header class="dialog-header"><h2 id="confirm-title">${current ? 'Use another pull request' : 'Name the pull request'}</h2>${iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body">
    <p class="meta">Ploeg finds the pull request of your branch by itself. Name it here when it comes from another branch.</p>
    <div class="field"><label class="field-label" for="own-work-number">Pull request number</label><input id="own-work-number" name="number" type="number" inputmode="numeric" min="1" step="1" required autocomplete="off" aria-describedby="own-work-number-error"><p class="field-error" data-error-for="own-work-number" role="alert" hidden></p></div>
    <div id="own-work-failure" role="alert"></div>
    </div><footer class="dialog-footer">${button({ label: 'Cancel', action: 'close-dialog' })}${button({ label: 'Use this one', icon: 'pull-request', type: 'submit', variant: 'primary', id: 'own-work-submit' })}</footer></form>`;
}

const handOverSentence = ({ team, ownWork: own }) => own.pullRequest
  ? `${escape(`The agents of Team ${team} go on from what you pushed to `)}<code class="mono" data-private>${escape(own.branch)}</code>${escape(' and push to that same branch. Push your last commits first. They spend from the Team’s model budget.')}`
  : escape(`The agents of Team ${team} start on a branch of their own. To have them go on from your commits, open a pull request first. They spend from the Team’s model budget.`);

/**
 * The dialog that asks before agents go on with own work, because they spend and push to the person's branch.
 * @param {{ id: string, team: string, ownWork: { branch: string } }} item
 */
export function ownWorkHandOverMarkup(item) {
  return `<form data-form="own-work-hand-over" data-id="${escape(item.id)}" class="own-work-dialog" novalidate><header class="dialog-header"><h2 id="confirm-title">Let agents finish it?</h2>${iconButton({ icon: 'x', label: 'Close', action: 'close-dialog' })}</header><div class="dialog-body">
    <p>${handOverSentence(item)}</p>
    <div id="own-work-failure" role="alert"></div>
    </div><footer class="dialog-footer">${button({ label: 'Cancel', action: 'close-dialog' })}${button({ label: 'Let agents finish it', icon: 'bot', type: 'submit', variant: 'primary', id: 'own-work-submit' })}</footer></form>`;
}
