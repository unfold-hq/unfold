import { escape } from '../../core/dom.js';
import { money } from '../../core/format.js';
import { repoName } from '../../core/lookup.js';
import { sessionStatus } from '../../core/states.js';
import { button, callout, field, form, section } from '../../components/index.js';

const named = list => list.map(({ id, name }) => ({ value: id, label: name }));
const hidden = (name, value) => `<input type="hidden" name="${name}" value="${escape(value ?? '')}">`;

function fields({ draft, teams, runtimes, placements, maxBudgetUsd }) {
  const team = teams.find(({ id }) => id === draft.teamId) ?? teams[0];
  const placement = draft.placement || placements.find(entry => entry.default)?.id || placements[0]?.id;
  return [
    field({ id: 'task-session-team', label: 'Team', name: 'teamId', type: 'select', value: draft.teamId, options: named(teams), hint: team ? team.roles.map(role => role.name).join(' and ') : '' }),
    field({ id: 'task-budget', label: 'Session budget', name: 'budgetUsd', type: 'money', value: draft.budgetUsd, hint: `At most ${money(maxBudgetUsd)} per session.` }),
    runtimes.length > 1 ? field({ id: 'task-runtime', label: 'Runtime', name: 'runtime', type: 'select', value: draft.runtime, options: named(runtimes) }) : hidden('runtime', runtimes[0]?.id),
    placements.length > 1 ? field({ id: 'task-placement', label: 'Workspace placement', name: 'placement', type: 'select', value: placement, options: named(placements) }) : '',
  ];
}

/**
 * What happened to a session made from this task: the task changed since, it was refused, there is one already, or it
 * goes on with a Work Item.
 * @param {object} task
 * @param {{ changed: boolean, error: string, session?: object }} news
 * @returns {string[]}
 */
export function sessionNotices(task, { changed, error, session }) {
  const target = task.ploeg?.expectedTarget;
  return [
    changed ? callout({ tone: 'attention', title: 'The source task changed', body: '<p>This is its latest version. Read it before you create the session. Your Team and budget are kept.</p>' }) : '',
    error ? `<div role="alert">${callout({ tone: 'danger', title: 'The session was not created', body: `<p>${escape(error)}</p>` })}</div>` : '',
    session ? callout({ icon: 'sessions', title: 'This task already has a session', body: `<p>“${escape(session.title)}”: ${escape(sessionStatus(session).label)}. Importing the same revision again opens it and starts nothing new.</p>`, actions: button({ label: 'Open session', href: `#session/${encodeURIComponent(session.id)}`, size: 'sm' }) }) : '',
    target ? callout({ icon: 'work', title: `Continues Work Item #${task.ploeg.workItemId}`, body: `<p>${escape(target.owner)}/${escape(target.repo)}, branch ${escape(target.baseBranch)}. Start checks the task again and claims this Work Item for your Team.</p>`, actions: button({ label: `Open Work Item #${task.ploeg.workItemId}`, href: `#work/${encodeURIComponent(task.ploeg.workItemId)}`, size: 'sm' }) }) : '',
  ];
}

function refusal(task, { role, shared, owned }) {
  if (shared ? !task.ploeg || Boolean(task.ploegUnavailable) : owned) return { tone: 'attention', title: 'Ploeg cannot take this task yet', words: task.ploegUnavailable?.message || 'This connection needs its registered Ploeg tracker target before you can import work here.' };
  if (role === 'viewer') return { icon: 'eye', title: 'Your account can read tasks', words: 'An operator or administrator imports them as sessions.' };
  if (task.status !== 'open') return { title: 'Only open tasks can be imported', words: task.status === 'closed' ? 'This task is closed. Reopen it in its tracker first.' : 'The tracker does not say whether this task is open.' };
  return null;
}

/**
 * Making a session from a task, or why that cannot be done.
 * @param {object} task
 * @param {{ role: string, shared: boolean, owned: boolean, busy: boolean, draft: object, teams: object[], runtimes: object[], placements: object[], maxBudgetUsd: number }} context `shared`: sessions run through Ploeg; `owned`: Ploeg runs this connection.
 * @returns {string}
 */
export function sessionForm(task, context) {
  if (context.owned && !task.ploeg) return '';
  const refused = refusal(task, context);
  if (refused) return callout({ tone: refused.tone ?? 'neutral', icon: refused.icon, title: refused.title, body: `<p>${escape(refused.words)}</p>` });
  return section({
    id: 'task-import', level: 3, title: 'Import this task as a session', description: `Creates a queued session for ${repoName(task.repositoryId)}. Nothing runs until you press Start on it, and the task stays as it is in its tracker.`,
    body: form({
      name: 'task-import', id: 'task-import-form', columns: 2, fields: fields(context),
      actions: button({ type: 'submit', variant: 'primary', label: context.busy ? 'Creating session…' : 'Create session', busy: context.busy, id: 'task-import-submit' }),
    }),
  });
}
