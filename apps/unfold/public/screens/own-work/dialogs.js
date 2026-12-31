import { button, callout, dialogFrame, field, skeleton, stack, toggle } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { ownWorkSendable, ownWorkWhere } from '../../core/own-work-start.js';

const leave = button({ label: 'Cancel', action: 'close-dialog' });
const send = (label, icon, rest = {}) => button({ label, icon, type: 'submit', variant: 'primary', id: 'own-work-submit', ...rest });
const answerPlace = '<div id="own-work-failure" role="alert"></div>';

function whereFields(options, from, draft) {
  const { team, target } = ownWorkWhere(options, from, draft);
  const repositories = options.targets.map(entry => ({ value: entry.key, label: entry.baseBranch ? `${entry.repository} at ${entry.baseBranch}` : entry.repository }));
  return stack([
    options.teams.length > 1 ? field({ id: 'own-work-team', name: 'team', label: 'Team', type: 'select', options: options.teams, value: team, hint: 'Whose Work Item it is, and whose agents read your pull request or go on with it when you ask.' }) : '',
    field({ id: 'own-work-target', name: 'target', label: 'Repository', type: 'select', options: target ? repositories : [{ value: '', label: 'Choose a repository' }, ...repositories], value: target, hint: 'Where you push your branch.' }),
  ]);
}

/** The Team and repository part of the dialog: nothing for a Work Item, which has both, and a choice otherwise. */
export function ownWorkPlace({ from, options, error = '', draft }) {
  if (from.kind === 'item') return '';
  if (error) return callout({ tone: 'danger', title: 'Could not ask Ploeg', body: `<p>${escape(error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'own-work-retry' }) });
  if (!options) return skeleton({ rows: 2 });
  if (options.message) return callout({ title: 'You cannot take this on yet', body: `<p>${escape(options.message)}</p>`, actions: button({ label: 'Open Connections', href: '#settings/connections', size: 'sm' }) });
  return whereFields(options, from, draft);
}

const branchHint = from => from.branch ? `Leave it empty to go on with ${from.branch}.` : 'Leave it empty for a name made from the title.';

/**
 * The "I'll do this myself" dialog. `model` is `{ from, options, error, draft, busy }`; `options` is what
 * `GET /api/ploeg/own-work/options` answers and stays null for a Work Item, which has its Team and repository.
 * @param {{ from: import('../../core/own-work-start.js').OwnWorkFrom, options?: any, error?: string, draft: import('../../core/own-work-start.js').OwnWorkDraft, busy?: boolean }} model
 */
export function ownWorkStartMarkup(model) {
  const { from, draft, busy = false } = model;
  return dialogFrame({
    form: 'own-work-start', title: 'Do this yourself', subtitleHtml: `<span data-private>${escape(from.title)}</span>`,
    body: [
      '<p>No agent starts and nothing is spent. Work in your own app, on the branch below. Open a pull request when you want: Ploeg finds it by itself.</p>',
      `<div id="own-work-place">${ownWorkPlace(model)}</div>`,
      field({ id: 'own-work-branch', name: 'branch', label: 'Branch', maxlength: 200, autocomplete: 'off', spellcheck: false, value: draft.branch, hint: branchHint(from), attrs: { autocapitalize: 'off' } }),
      toggle({ id: 'own-work-read', name: 'reviewWhenOpened', label: 'Have Ploeg read my pull request when I open it', checked: draft.reviewWhenOpened, hint: 'You get its findings as a comment. That uses the Team’s model budget. You can also ask for it later.' }),
      answerPlace,
    ],
    actions: [leave, send(busy ? 'Taking it on…' : 'Take it on', 'user', { busy, disabled: busy || !ownWorkSendable(model) })],
  });
}

const failureTitles = { 'own-work-start': 'Not taken on', 'own-work-name': 'Ploeg does not follow it', 'own-work-hand-over': 'Not handed over' };

/**
 * Why a dialog of own work did not do what was asked, above its buttons.
 * @param {string} form
 * @param {string} message
 */
export const ownWorkFailure = (form, message) => callout({ tone: 'danger', title: failureTitles[form], body: `<p>${escape(message)}</p>` });

/**
 * The dialog that names the pull request of own work, for one Ploeg did not find by its branch.
 * @param {{ id: string, ownWork: { pullRequest: { number: number } | null } }} item
 */
export function ownWorkNameMarkup(item) {
  return dialogFrame({
    form: 'own-work-name', data: { id: item.id }, title: item.ownWork.pullRequest ? 'Use another pull request' : 'Name the pull request',
    body: [
      '<p>Ploeg finds the pull request of your branch by itself. Name it here when it comes from another branch.</p>',
      field({ id: 'own-work-number', name: 'number', label: 'Pull request number', type: 'number', inputmode: 'numeric', min: 1, step: 1, required: true, autocomplete: 'off', width: 'sm' }),
      answerPlace,
    ],
    actions: [leave, send('Use this one', 'pull-request')],
  });
}

const handOverSentence = ({ team, ownWork: own }) => own.pullRequest
  ? `${escape(`The agents of Team ${team} go on from what you pushed to `)}<code data-private>${escape(own.branch)}</code>${escape(' and push to that same branch. Push your last commits first. They spend from the Team’s model budget.')}`
  : escape(`The agents of Team ${team} start on a branch of their own. To have them go on from your commits, open a pull request first. They spend from the Team’s model budget.`);

/**
 * The dialog that asks before agents go on with own work, because they spend and push to the person's branch.
 * @param {{ id: string, team: string, ownWork: { branch: string } }} item
 */
export function ownWorkHandOverMarkup(item) {
  return dialogFrame({
    form: 'own-work-hand-over', data: { id: item.id }, title: 'Let agents finish it?', body: [`<p>${handOverSentence(item)}</p>`, answerPlace],
    actions: [leave, send('Let agents finish it', 'bot')],
  });
}
