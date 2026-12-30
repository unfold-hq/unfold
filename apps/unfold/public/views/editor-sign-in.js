import { state, onForget, disconnect } from '../core/state.js';
import { api } from '../core/api.js';
import { escape, notify, announce } from '../core/dom.js';
import { button, callout, card, cluster, dl, stack, stat, timeAt } from '../components/index.js';
import { underConnections } from '../shell.js';
import { notReadYet, renderSettings } from './settings-page.js';

const view = { code: '', request: null, error: '', loading: false };
onForget(() => Object.assign(view, { code: '', request: null, error: '', loading: false }));

const appName = request => request?.label || 'VS Code';

const roleNames = { admin: 'administrator', operator: 'operator', viewer: 'viewer' };

/**
 * The plain-language question the approval page asks, naming the workbench and the person.
 * @param {{ workbench: string, label?: string }} request
 * @returns {string}
 */
export function editorQuestion(request) {
  const client = appName(request) === 'VS Code' ? 'A VS Code editor' : request.label;
  return `${client} is asking to sign in to ${request.workbench} as you.`;
}

function decided(request) {
  if (request.status === 'approved') return callout({ tone: 'success', icon: 'check-circle', title: 'Approved', body: `<p>Return to ${escape(appName(request))}: it finishes signing in by itself. You can sign it out at any time under <a href="#settings/connections">Settings › Connections</a>.</p>` });
  return callout({ tone: 'neutral', icon: 'x-circle', title: 'Denied', body: `<p>${escape(appName(request))} gets no access. If you did not start this sign-in, someone may have sent you the link on purpose; you do not need to do anything else.</p>` });
}

function requestCard(request) {
  const app = appName(request);
  const facts = dl([
    ['Signing in as', `${escape(request.user)} <span class="subtle">(${escape(roleNames[request.role] || request.role)})</span>`],
    ['Started', timeAt(request.createdAt)],
    ['Request expires', timeAt(request.expiresAt)],
    ['What approving gives', escape(`It works in Unfold as you, with your role, for ${request.credentialDays} days or until you sign it out. It cannot approve other apps.`)],
  ], { rows: true });
  const answer = cluster([button({ label: 'Approve', icon: 'check', variant: 'primary', action: 'editor-approve' }), button({ label: 'Deny', icon: 'x', variant: 'danger-ghost', action: 'editor-deny' })]);
  return card({ id: 'editor-request', title: editorQuestion(request), subtitle: 'Signing in yourself is not enough: you approve each app here.', body: stack([
    stat({ label: `${app} shows this code`, value: request.userCode }),
    `<p>Approve only if you started this sign-in yourself just now, in your own ${escape(app)}, and it shows the same code. If someone sent you this link, deny it.</p>`,
    request.status === 'waiting' ? answer : decided(request),
    facts,
  ], { gap: 'lg' }) });
}

function content() {
  if (view.request) return requestCard(view.request);
  if (view.loading) return notReadYet({});
  return callout({ tone: 'danger', title: 'This sign-in cannot be approved', body: `<p>${escape(view.error || 'It is unknown, has expired or was started for someone else.')} Start the sign-in again from your app.</p>` });
}

function renderRequest() {
  renderSettings(content(), { ...underConnections('Approve an app'), subtitle: 'Check the code before you approve.' });
}

async function enterRequest({ code }) {
  disconnect(); state.session = null; state.view = 'editor-sign-in';
  Object.assign(view, { code, request: null, error: '', loading: true });
  renderRequest();
  try { view.request = await api(`/api/editor-requests/${encodeURIComponent(code)}`); }
  catch (error) { if (error.status !== 401) view.error = error.message; }
  view.loading = false;
  if (state.view === 'editor-sign-in') renderRequest();
}

async function decide(element, decision) {
  element.disabled = true;
  view.request = await api(`/api/editor-requests/${encodeURIComponent(view.code)}/${decision}`, { method: 'POST', body: '{}' });
  renderRequest();
  const name = appName(view.request);
  announce(decision === 'approve' ? `${name} is approved` : `${name} is denied`);
  notify(decision === 'approve' ? `Approved. Return to ${name}.` : `Denied. ${name} gets no access.`);
}

/** Approve an app (`#editor-sign-in/<code>`): after a browser sign-in for an editor or Claude Code, names the app that asks, shows its code and offers Approve and Deny. */
export default {
  id: 'editor-sign-in',
  match: hash => { const found = /^editor-sign-in\/([A-Za-z0-9_-]{8,32})$/.exec(hash); return found ? { code: found[1] } : null; },
  enter: enterRequest,
  render: renderRequest,
  actions: { 'editor-approve': element => decide(element, 'approve'), 'editor-deny': element => decide(element, 'deny') },
};
