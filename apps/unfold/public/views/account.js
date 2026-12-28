import { state, onForget, disconnect } from '../core/state.js';
import { api } from '../core/api.js';
import { announce, escape, safeUrl, renderHtml, notify } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { date, dateTime, plural, relative } from '../core/format.js';
import { badge, button, chip, disclosure, dl, emptyState, skeleton, timeAt } from '../core/ui.js';
import { providerLabels } from '../core/lookup.js';
import { failureCallout, failureOf } from '../core/failure.js';
import { linkExpired } from '../core/own-connections.js';
import { shell, underConnections } from '../shell.js';
import { confirmAction } from './dialogs.js';
import { claudeCard, claudeTitleId } from '../core/connect-claude.js';
import { backToProject, projectBackLink } from '../core/project-draft.js';
import { approvalFor, approvalMarkup, cancelApproval } from '../core/approval.js';
import { approveOwnAccount, onOwnApproval, ownApprovalKey } from '../core/own-account.js';

const tokenHelp = {
  gitlab: {
    where: 'GitLab fills in the name and what the token may do. Create it there and copy it here.', placeholder: 'glpat-…',
    gives: 'read which words and amounts an agent’s merge request changes, and add the repositories you maintain there to a project. Unfold reads GitLab with it as you.',
    notFor: 'Agents do not need it: they have their own access.',
    kept: 'Used for your requests only, never given to an agent.',
  },
  clickup: {
    where: 'In ClickUp: your avatar › Settings › Apps › API Token.', placeholder: 'pk_…',
    gives: 'pick ClickUp Lists by name under Connect a tracker, see the tasks of ClickUp connections that read with each person’s own account, and put the stories you refined on a List.',
    notFor: 'Handing tasks to Ploeg does not need it: that runs through the workbench’s own ClickUp member.',
    kept: 'Used for your requests only and never given to an agent workspace.',
  },
  knowledge: {
    gives: 'look up what was decided and agreed with a client while you refine a prototype, and take along what you choose. You see only the clients your account may see there.',
    notFor: 'Agents do not get it.',
    kept: 'Used for your requests only and never given to an agent.',
  },
};

let loadError = null;
let shownAccount = '';
let notApproved = {};
onForget(() => { notApproved = {}; shownAccount = ''; });
const freshClaude = () => ({ data: null, loading: false, error: '', problem: '', team: '', fireUrl: '', busy: false });
const claude = freshClaude();
onForget(() => Object.assign(claude, freshClaude()));

const act = (attribute, options) => button(options).replace('<button ', `<button ${attribute} `);
const nameOf = provider => state.links?.find(link => link.provider === provider)?.name ?? (providerLabels[provider] || provider);
const soon = 7 * 86400e3;

function expiresAt(link) {
  const at = link.expiresAt ? Date.parse(link.expiresAt) : NaN;
  return Number.isFinite(at) && link.method !== 'oauth' ? at : null;
}

function linkState(link) {
  if (linkExpired(link)) return badge({ tone: 'danger', glyph: 'x-circle', label: 'Expired' });
  if (link.linked) return badge({ tone: 'success', glyph: 'check-circle', label: 'Linked' });
  return badge({ tone: 'neutral', glyph: 'circle-dashed', label: 'Not linked' });
}

const failed = link => notApproved.provider === link.provider ? notApproved : null;
const approves = link => link.approval && !link.oauth && failed(link)?.code !== 'approval_unavailable';
const accountProblem = link => failed(link) ? `<p class="field-error" role="alert">${escape(failed(link).problem)}</p>` : '';

const linkAction = (link, label) => act(link.oauth ? 'data-action="link"' : 'data-action="link-approve"', { label, variant: 'primary', icon: 'link', data: { provider: link.provider } });

function tokenForm(link) {
  const help = tokenHelp[link.provider] || { where: '', placeholder: '' };
  const id = `token-${escape(link.provider)}`;
  const make = link.tokenPage ? `<div class="connect-actions">${button({ label: `Make a token in ${nameOf(link.provider)}`, href: link.tokenPage, external: true })}</div>` : '';
  return `${make}<form data-form="paste-token" data-provider="${escape(link.provider)}" class="account-token"><div class="field"><label class="field-label" for="${id}">Personal token</label><input id="${id}" name="token" type="password" autocomplete="off" spellcheck="false" required placeholder="${escape(help.placeholder)}" aria-describedby="${id}-hint"><p class="field-hint" id="${id}-hint">${escape(help.where)} Stored encrypted, for your account only.</p></div>${button({ type: 'submit', label: 'Save token', variant: link.oauth || link.linked || approves(link) ? 'secondary' : 'primary' })}</form>`;
}

function inWords(ms) {
  const days = Math.floor(ms / 86400e3);
  if (days >= 1) return `in ${plural(days, 'day')}`;
  const hours = Math.floor(ms / 3600e3);
  return hours >= 1 ? `in ${plural(hours, 'hour')}` : 'within the hour';
}

function expiry(link) {
  if (link.method === 'oauth') return link.expiresAt && Number.isFinite(Date.parse(link.expiresAt)) ? `<span title="${escape(`The current access token runs until ${dateTime(link.expiresAt)}; the workbench renews it the next time it clones for you.`)}">Renews when used</span>` : null;
  const at = expiresAt(link);
  if (at === null) return null;
  const left = at - Date.now();
  const moment = new Date(at);
  const when = `<time class="num" datetime="${escape(moment.toISOString())}" title="${escape(dateTime(moment))}">${left <= 0 ? `Expired ${escape(relative(moment))}` : left > soon ? `On ${escape(date(moment))}` : escape(inWords(left))}</time>`;
  return left > 0 && left < soon ? `<span class="account-expiry">${when}${badge({ tone: 'attention', glyph: 'alert', label: 'Expires soon', size: 'sm' })}</span>` : when;
}

function linkedFacts(link) {
  const web = safeUrl(link.webUrl || '');
  const who = link.login ? (web ? `<a href="${escape(web)}" target="_blank" rel="noopener noreferrer">${escape(link.login)}<span class="sr-only"> (opens in a new tab)</span></a>` : escape(link.login)) : null;
  const scopes = (link.scopes || []).length ? `<span class="account-scopes">${link.scopes.map(scope => chip({ label: scope })).join('')}</span>` : null;
  const rows = [
    ['Signed in as', who],
    ['Method', link.method === 'token' ? 'Personal token' : link.method === 'oauth' ? 'Approved in the browser' : null],
    ['Linked', link.linkedAt ? timeAt(link.linkedAt) : null],
    [link.method === 'oauth' ? 'Access' : 'Expires', expiry(link)],
    ['Scopes', scopes],
  ];
  return dl(rows.filter(([, value]) => value !== null), { rows: true });
}

function linkCard(link) {
  const label = nameOf(link.provider);
  const help = tokenHelp[link.provider] || {};
  const id = `link-${escape(link.provider)}`;
  const why = help.gives ? `<p class="account-why"><strong>${link.linked ? 'With this link you can' : `Link ${escape(label)} to`}</strong> ${escape(help.gives)} ${escape(help.notFor)}</p>` : `<p class="account-why">Link ${escape(label)} to use it here.</p>`;
  const approval = approvalFor(ownApprovalKey(link.provider));
  let body;
  let note;
  if (approval) {
    body = approvalMarkup(approval, { action: 'link-approve-cancel' });
    note = `You approve this at ${label}; the workbench never sees your password.`;
  } else if (link.linked) {
    const again = linkExpired(link) && approves(link) ? `<div class="account-primary">${linkAction(link, `Link ${label} again`)}</div>` : '';
    body = `${why}${accountProblem(link)}${linkedFacts(link)}${again}${link.method === 'token' ? disclosure({ summary: 'Use another token', body: tokenForm(link), id: `${id}-token` }) : ''}`;
    note = help.kept || 'Used for your requests only.';
  } else if (link.oauth || approves(link)) {
    body = `${why}${accountProblem(link)}<div class="account-primary">${linkAction(link, `Link ${label}`)}</div>${link.signInOnly ? '' : disclosure({ summary: 'Use a personal token instead', body: tokenForm(link), id: `${id}-token` })}`;
    note = `You sign in at ${label}; the workbench never sees your password.`;
  } else {
    body = `${why}${accountProblem(link)}${tokenForm(link)}`;
    note = '';
  }
  const unlink = link.linked ? act('data-action="unlink"', { label: `Unlink ${label}`, variant: 'danger-ghost', size: 'sm', data: { provider: link.provider } }) : '';
  const footer = note ? `<footer class="settings-card-footer"><p class="settings-card-note">${icon('lock')}<span>${escape(note)}</span></p>${unlink}</footer>` : '';
  return `<section class="card settings-card account-card" aria-labelledby="${id}-title"><header class="card-header account-header"><div class="account-heading"><h2 class="card-title" id="${id}-title">${escape(label)}</h2><p class="card-subtitle">${escape(link.host)}</p></div>${linkState(link)}</header><div class="card-body">${body}</div>${footer}</section>`;
}

const claudeName = 'claude';
const titleOf = provider => `Your ${provider === claudeName ? 'Claude' : nameOf(provider)} account`;
const absent = provider => `<section class="card settings-card account-empty">${emptyState({ icon: 'link', title: 'Nothing to link here', body: `<p>${escape(`This Unfold does not work with personal ${provider === claudeName ? 'Claude' : nameOf(provider)} accounts.`)}</p>`, actions: button({ label: 'Open Connections', href: '#settings/connections', size: 'sm' }) })}</section>`;
const waiting = () => `<section class="card settings-card account-card account-loading" aria-busy="true">${skeleton({ rows: 2 })}</section>`;

function claudeMarkup() {
  return claudeCard(claude.data, state.bootstrap?.user?.role, claude) || (claude.loading ? waiting() : absent(claudeName));
}

function linkMarkup() {
  if (loadError && !state.links) return failureCallout({ title: 'Could not read your accounts', failure: loadError, action: 'accounts-retry' });
  if (!state.links) return waiting();
  const link = state.links.find(entry => entry.provider === shownAccount);
  return link ? linkCard(link) : absent(shownAccount);
}

function renderAccount() {
  const title = titleOf(shownAccount);
  const content = shownAccount === claudeName ? claudeMarkup() : linkMarkup();
  renderHtml(shell(`<div class="settings-page connect-page">${content}</div>`, { ...underConnections(title), subtitle: 'Only you can use it.', ...projectBackLink(title) }));
}

function renderClaude() {
  if (state.view === 'account' && shownAccount === claudeName && state.bootstrap) renderAccount();
}

/** Explains a `link_error` code returned from a provider's authorization page. */
export function linkFailure(code) {
  if (code === 'exchange_401') return 'The provider refused the exchange. For GitLab that means the application is marked Confidential: edit it, untick Confidential, and link again.';
  if (code === 'link_state') return 'The link attempt expired or was started elsewhere. Start it again from this page.';
  if (code === 'access_denied') return 'You declined to link the account.';
  return `The account was not linked: ${code}.`;
}

async function loadClaude() {
  if (state.ploegStatus === 'unconfigured' || state.bootstrap?.user?.role === 'viewer') return;
  claude.loading = true;
  renderClaude();
  try { Object.assign(claude, { data: await api('/api/claude-routines'), error: '' }); }
  catch (error) { if (error.status !== 401) claude.error = error.message || 'Unfold could not read your Claude connection.'; }
  claude.loading = false;
  renderClaude();
}

async function connectClaude(data, form) {
  const token = String(data.token ?? '');
  const field = form.querySelector('[name="token"]');
  if (field) field.value = '';
  Object.assign(claude, { busy: true, problem: '', team: String(data.team ?? ''), fireUrl: String(data.fireUrl ?? '').trim() });
  renderClaude();
  try {
    await api(`/api/claude-routines/${encodeURIComponent(claude.team)}`, { method: 'PUT', body: JSON.stringify({ fireUrl: claude.fireUrl, token }) });
  } catch (error) {
    Object.assign(claude, { busy: false, problem: error.status === 401 ? '' : error.message || 'Ploeg did not connect your Claude.' });
    renderClaude();
    document.getElementById('claude-problem')?.focus();
    return;
  }
  const { team } = claude;
  Object.assign(claude, { busy: false, team: '', fireUrl: '' });
  notify(`Your Claude is connected to Team ${team}.`);
  announce(`Your Claude is connected to Team ${team}.`);
  await loadClaude();
  document.getElementById(claudeTitleId)?.focus();
}

function removeClaude(button) {
  const { team } = button.dataset;
  confirmAction(`Disconnect your Claude from Team ${team}?`, 'Ploeg deletes the token. To connect again you need a new token from claude.ai. The routine itself stays in claude.ai.', 'Disconnect', async () => { await api(`/api/claude-routines/${encodeURIComponent(team)}`, { method: 'DELETE' }); await loadClaude(); notify(`Your Claude is disconnected from Team ${team}.`); }, { tone: 'danger', dismiss: 'Keep it connected' });
}

async function loadAccount() {
  loadError = null;
  try { state.links = (await api('/api/links')).links; }
  catch (error) { if (error.status !== 401) loadError = failureOf(error); state.links = null; }
  if (state.view === 'account' && state.bootstrap) renderAccount();
}

async function enterAccount({ provider }) {
  disconnect(); state.session = null; state.view = 'account';
  shownAccount = provider;
  renderAccount();
  await (provider === claudeName ? loadClaude() : loadAccount());
}

async function linkByApproval(button) {
  notApproved = {};
  await approveOwnAccount(button.dataset.provider);
}

async function ownApproval({ linked, provider, problem, code }) {
  notApproved = problem ? { provider, problem, code } : {};
  if (linked) {
    notify(`${nameOf(linked)} is linked to your account.`);
    announce(`${nameOf(linked)} is linked to your account.`);
    if (state.view === 'account' && backToProject()) return;
    state.links = null;
  }
  if (state.view !== 'account' || !state.bootstrap) return;
  if (linked) await loadAccount(); else renderAccount();
}

onOwnApproval(ownApproval);

async function link(button) { button.disabled = true; try { const { url } = await api(`/api/links/${encodeURIComponent(button.dataset.provider)}`, { method: 'POST', body: '{}' }); location.assign(url); } finally { button.disabled = false; } }

function unlink(button) {
  const provider = button.dataset.provider;
  const label = nameOf(provider);
  const consequence = provider === 'gitlab' ? 'forgets your tokens and asks GitLab to revoke them. Sessions on private repositories from this host cannot clone until you link again' : `forgets your token. ${label} task connections show nothing until you link again`;
  confirmAction(`Unlink ${label}?`, `The workbench ${consequence}.`, 'Unlink', async () => { await api(`/api/links/${encodeURIComponent(provider)}`, { method: 'DELETE' }); state.links = (await api('/api/links')).links; if (state.view === 'account' && state.bootstrap) renderAccount(); notify(`${label} is unlinked.`); }, { tone: 'danger', dismiss: 'Keep it linked' });
}

async function pasteToken(data, form) {
  await api(`/api/links/${encodeURIComponent(form.dataset.provider)}`, { method: 'PUT', body: JSON.stringify({ token: data.token }) });
  notify(`${nameOf(form.dataset.provider)} is linked to your account.`);
  if (backToProject()) return;
  state.links = (await api('/api/links')).links;
  if (state.view === 'account' && state.bootstrap) renderAccount();
}

/** One of a person's own accounts (`#settings/accounts/<provider>`): its state, and link, unlink or paste a personal token; `claude` is the person's own Claude per Team, through Ploeg (Ploeg ADR-0197 section 7). */
export default {
  id: 'account',
  match: hash => { const found = /^settings\/accounts\/([a-z][a-z0-9-]{0,39})$/.exec(hash); return found ? { provider: found[1] } : null; },
  enter: enterAccount,
  render: renderAccount,
  actions: { link, unlink, 'link-approve': linkByApproval, 'link-approve-cancel': () => { cancelApproval(); renderAccount(); }, 'claude-refresh': loadClaude, 'claude-remove': removeClaude, 'accounts-retry': () => { state.links = null; renderAccount(); return loadAccount(); } },
  forms: { 'paste-token': pasteToken, 'claude-connect': connectClaude },
};
