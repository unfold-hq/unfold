import { api } from './core/api.js';
import { $, escape } from './core/dom.js';
import { button, callout, cluster, dialogFrame, note, skeleton } from './core/ui.js';
import { agentsWindowLink } from './core/vscode.js';

const subjects = { sessions: 'session', 'work-items': 'Work Item' };

/** Whether this person may open their work in VS Code's Agents window: the workbench serves an agent host and their account can attach one. */
export function agentsWindowAvailable(bootstrap) {
  return Boolean(bootstrap?.agentHost) && Boolean(bootstrap?.user) && bootstrap.user.role !== 'viewer';
}

/** The header tool that opens the Agents window dialog: on the session page for a session (`kind` `sessions`), on the Work Item page for a Ploeg Work Item (`work-items`). */
export function agentsWindowButton(kind, id, { size = 'sm' } = {}) {
  const press = kind === 'sessions' ? { action: 'session-agents-window' } : { action: 'work-agents-window' };
  return button({ label: 'Open in Agents window', icon: 'code', variant: 'ghost', size, ...press, data: { kind, id } });
}

function refusal(kind, error) {
  if (error?.status === 404 && kind === 'work-items') return { title: 'This Work Item has no session in your Agents window', body: 'Ploeg does not show it to you there, or an Unfold session drives it. Open that session instead.' };
  if (error?.status === 404) return { title: 'This session is not in your Agents window', body: 'It may have been removed, or your account cannot see it.' };
  if (error?.status === 403) return { title: 'Your account cannot open the Agents window', body: error.message || 'An operator account connects VS Code.' };
  return { title: 'The link could not be built', body: error?.message || 'Try again in a moment.' };
}

const connectFirst = origin => callout({
  tone: 'attention', title: 'No Agents window of yours is attached right now',
  body: '<p>The link only finds the session once VS Code’s Agents window has this workbench as a remote agent host. If you have not added it yet, connect VS Code first. Once added, the Agents window reconnects by itself when it opens.</p>',
  actions: [button({ label: 'Connect VS Code', icon: 'code', size: 'sm', variant: 'primary', href: agentsWindowLink(origin), opensApp: true }), button({ label: 'Other ways to connect', size: 'sm', variant: 'ghost', href: '#settings/editors' })],
});

function opening({ links, attached }, subject, origin) {
  return [
    attached ? '' : connectFirst(origin),
    cluster([
      button({ label: 'Open in VS Code', icon: 'code', variant: attached ? 'primary' : 'secondary', href: links.stable, opensApp: true }),
      links.insiders ? button({ label: 'Open in VS Code Insiders', variant: 'ghost', href: links.insiders, opensApp: true }) : '',
    ]),
    note({ text: `Opens this ${subject} in VS Code’s Agents window, through the Unfold host it is attached to. Needs VS Code 1.142 or later. If VS Code cannot find the ${subject}, the Agents window says so after about 15 seconds; this page stays as it is.` }),
  ];
}

function refused(kind, error) {
  const { title, body } = refusal(kind, error);
  return callout({ tone: error?.status && error.status < 500 ? 'neutral' : 'danger', title, body: `<p>${escape(body)}</p>` });
}

function dialogBody({ kind, loading, error, link }, origin) {
  if (loading) return `<div aria-busy="true">${skeleton({ variant: 'text', rows: 3 })}</div>`;
  return error || !link?.links?.stable ? refused(kind, error) : opening(link, subjects[kind] || 'session', origin);
}

/**
 * The Agents window dialog: loading, a refusal, or the Stable and Insiders links with what they need. `view` is
 * `{ kind, title, loading?, error?, link? }`, `link` the body of `GET /api/agent-host/<kind>/<id>/link`; `origin` is this
 * workbench, which the connect link hands the Unfold extension.
 */
export function agentsWindowDialogMarkup(view, { origin = '' } = {}) {
  return dialogFrame({ title: 'Open in Agents window', subtitle: view.title, answers: true, body: dialogBody(view, origin), actions: button({ label: 'Close', type: 'submit', value: 'close', autofocus: true }) });
}

/** Opens the Agents window dialog for the control's `data-kind` and `data-id`, then asks the workbench for the person's link. */
export async function openAgentsWindow(control, title) {
  const kind = control?.dataset?.kind;
  const id = control?.dataset?.id;
  if (!subjects[kind] || !id) return;
  const dialog = $('#confirm-dialog');
  const view = { kind, title, loading: true };
  let drawn = null;
  const draw = () => { dialog.innerHTML = agentsWindowDialogMarkup(view, { origin: location.origin }); drawn = dialog.firstElementChild; };
  dialog.className = 'dialog';
  draw();
  dialog.addEventListener('close', () => { control.isConnected && control.focus(); }, { once: true });
  dialog.showModal();
  try { view.link = await api(`/api/agent-host/${kind}/${encodeURIComponent(id)}/link`); }
  catch (error) { view.error = error; }
  view.loading = false;
  if (dialog.open && drawn && dialog.contains(drawn)) draw();
}
