import { approvalMarkup } from './approval.js';
import { escape } from './dom.js';
import { waitNote } from './elapsed.js';
import { icon } from './icons.js';
import { badge, button, callout, connectNotOffered, connectNotServed, connectionsRefused, disclosure, emptyState, iconButton, skeleton } from './ui.js';
import { administrator } from './administrators.js';
import { andList } from './setup.js';

const checkAgain = button({ label: 'Check again', icon: 'refresh', size: 'sm', action: 'forge-reload' });

/** The state of a Connect GitHub or Connect GitLab page before anything is read. */
export const freshForge = (kind = '') => ({ kind, data: null, error: '', busy: '', busySince: 0, formError: '', way: '', group: '', another: false, replacing: '', approval: null, approvalRefused: '', approved: null, scope: '', chosen: [], query: '', warnings: [], refused: [], left: [], inUse: '', progress: '' });

/** Every connection the page shows: the ones Ploeg holds, then the ones Unfold still remembers and Ploeg no longer has. */
export function connectionsOf(data) {
  const held = new Set(data.connections.map(entry => entry.id));
  const gone = data.accounts.filter(entry => entry.state === 'removed' && !held.has(entry.connection)).map(entry => ({ id: entry.connection, account: entry.account, state: 'removed', source: 'runtime', method: '', invalidReason: null, app: null, canMint: null }));
  return [...data.connections, ...gone];
}

const works = connection => connection.state === 'active';
const accountOf = connection => connection.account || connection.id;
/** The GitLab group a connection was made for, or '' when nobody recorded it. */
export const groupOf = (data, connection) => data.accounts.find(entry => entry.connection === connection.id)?.group ?? '';
/** The one repository a GitLab connection was made for, or '' when it reaches more. */
export const repositoryOf = (data, connection) => data.accounts.find(entry => entry.connection === connection.id)?.repository ?? '';
const reachOf = (data, connection) => repositoryOf(data, connection) || groupOf(data, connection);
const nameOf = (data, connection) => reachOf(data, connection) || accountOf(connection);
/** What an approval connects: repositories one by one, everything its person owns, or one group. */
export const scopeOf = view => view.scope || (view.data.perRepository ? 'repositories' : 'everything');

const formError = view => view.formError ? `<p class="field-error" id="forge-error" role="alert">${escape(view.formError)}</p>` : '';
const describedBy = (view, hint) => `aria-describedby="${hint}${view.formError ? ' forge-error' : ''}"${view.formError ? ' aria-invalid="true"' : ''}`;
const steps = items => `<ol class="connect-steps">${items.map(item => `<li><div>${item}</div></li>`).join('')}</ol>`;
const card = (id, title, body) => `<section class="card settings-card" aria-labelledby="${id}"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="${id}" tabindex="-1">${escape(title)}</h2></div></header><div class="card-body connect-body">${body}</div></section>`;

const gitlabWays = data => data.methods.filter(entry => entry.served !== false);
const ownAccount = 'gitlab_service_account';
const more = 'Connect more of GitLab';

function gitlabWay(view, repairing) {
  const ways = gitlabWays(view.data);
  if (repairing?.method === 'token') return ways.find(entry => entry.method === 'token');
  return ways.find(entry => entry.method === view.way) ?? ways.find(entry => entry.method === repairing?.method) ?? ways.find(entry => !entry.refused) ?? ways[0];
}

function notAllowed(way) {
  if (!way.refused) return '';
  return callout({ tone: 'attention', title: 'This installation did not allow this the last time', body: `<p>The person who installed Unfold allows it with one setting. After that you can try again.</p>${disclosure({ summary: 'The setting', plain: true, body: `<p><code>connections.allow</code> lists <code>${escape(way.method)}</code> for the instance <code>${escape(way.refused.instance)}</code>.</p>` })}` });
}

/** Which GitLab connection an approval is for: a new one, or the one it repairs. */
export const approvalKey = connection => `gitlab-connection:${connection ?? ''}`;

const searchFrom = 9;
const shownAtOnce = 50;

const approveAgain = ({ connection }) => button({ label: 'Approve as someone else', size: 'sm', variant: 'ghost', action: 'forge-approve', data: connection ? { connection } : {} });
const named = (entries, query) => entries.filter(({ path, name = '' }) => `${path} ${name}`.toLowerCase().includes(query.trim().toLowerCase()));
const findField = (label, query) => `<div class="field"><label class="field-label" for="forge-group-query">${label}</label><input id="forge-group-query" type="search" data-forge-query autocomplete="off" spellcheck="false" value="${escape(query)}"></div>`;
const beyondShown = found => found.length > shownAtOnce ? `<p class="field-hint">Showing ${shownAtOnce} of ${found.length}. Type part of a name to find the others.</p>` : '';

function repositoryCheck({ path, own, shared }, chosen) {
  const note = own ? 'Connected' : shared ? 'Agents work here through a shared account' : '';
  const inside = `<span class="scope-name">${escape(path)}</span>${note ? `<span class="scope-note">${note}</span>` : ''}`;
  return own ? `<li><span class="scope-row" data-added>${icon('check')}${inside}</span></li>`
    : `<li><label class="scope-row"><input type="checkbox" data-forge-repository value="${escape(path)}"${chosen.includes(path) ? ' checked' : ''}>${inside}</label></li>`;
}

/** The repositories among `found` that a person can still give an account of its own, by their paths. */
export const choosable = (approved, query) => named(approved.repositories, query).filter(({ own }) => !own).map(({ path }) => path);

function repositoryChoice({ approved, chosen, query }) {
  const { repositories, login } = approved;
  if (!repositories.length) return `<p><strong>${escape(login)}</strong> is not a Maintainer of a GitLab repository. Ask a Maintainer to approve Unfold, or make a repository first.</p>${approveAgain(approved)}`;
  const found = named(repositories, query);
  const open = choosable(approved, query);
  const all = open.length > 1 ? button({ id: 'forge-choose-all', label: open.every(path => chosen.includes(path)) ? 'Choose none' : query.trim() ? `Choose these ${open.length}` : `Choose all ${open.length}`, size: 'sm', variant: 'ghost', action: 'forge-choose-all' }) : '';
  const rows = found.slice(0, shownAtOnce).map(entry => repositoryCheck(entry, chosen)).join('');
  const count = chosen.length;
  const submit = button({ id: 'forge-repositories-connect', type: 'submit', label: count ? `Connect ${count} ${count === 1 ? 'repository' : 'repositories'}` : 'Connect', variant: 'primary', disabled: !count });
  return `<p id="forge-repositories-ask">Choose the repositories agents may work in. Each gets a GitLab account of its own that works nowhere else. If its CI uses files from other private repositories, the account may read those too.</p>${repositories.length >= searchFrom ? findField('Find a repository', query) : ''}<form data-form="forge-repositories" class="connect-form"><div class="scope-picker" role="group" aria-labelledby="forge-repositories-ask">${rows ? `<ul class="scope-list" id="forge-choices">${rows}</ul>` : `<p class="scope-empty">No repository has “${escape(query.trim())}” in its name.</p>`}</div>${beyondShown(found)}<div class="connect-actions">${submit}${all}</div></form><p class="field-hint">You approved as ${escape(login)}.</p>${approveAgain(approved)}`;
}

function groupChoice({ approved, query }) {
  const again = approveAgain(approved);
  if (!approved.groups.length) return `<p><strong>${escape(approved.login)}</strong> is not an Owner of a top-level GitLab group. Ask an Owner to approve Unfold, or make a group first.</p>${again}`;
  const found = named(approved.groups, query);
  const search = approved.groups.length >= searchFrom ? findField('Find a group', query) : '';
  const rows = found.slice(0, shownAtOnce).map(({ path }) => `<li><button type="button" class="scope-row" data-action="forge-group" data-group="${escape(path)}">${icon('folder')}<span class="scope-name">${escape(path)}</span></button></li>`).join('');
  return `<p>Choose the group agents work in. They reach only the repositories in it.</p>${search}<div class="scope-picker">${rows ? `<ul class="scope-list" id="forge-groups">${rows}</ul>` : `<p class="scope-empty">No group has “${escape(query.trim())}” in its name.</p>`}</div>${beyondShown(found)}<p class="field-hint">You approved as ${escape(approved.login)}.</p>${again}`;
}

function approvalWords(view, repairing) {
  const own = repairing && repositoryOf(view.data, repairing);
  const approver = view.data.accounts.some(({ connection, reads }) => connection === repairing?.id && reads?.length) ? `an Owner of ${escape(own.split('/')[0])}` : `a Maintainer of ${escape(own)}`;
  if (repairing) return { ask: own ? `Approve Unfold in GitLab as ${approver}. There is nothing to copy or paste.` : `Approve Unfold in GitLab as an Owner of ${escape(groupOf(view.data, repairing) || 'your group')}. There is nothing to copy or paste.`, what: `Unfold uses your approval once, to make a new token for <strong>${escape(accountOf(repairing))}</strong>, its own GitLab account. Then it withdraws the approval. Agents never work as you.` };
  if (scopeOf(view) === 'repositories') return { ask: 'Approve Unfold in GitLab, then choose the repositories agents may work in. There is nothing to copy or paste.', what: 'Unfold uses your approval once, to make a GitLab account of its own in each repository you choose. That account works only in that repository. Then Unfold withdraws the approval. Agents never work as you.' };
  if (scopeOf(view) === 'group') return { ask: 'Approve Unfold in GitLab as an Owner. Then you choose the group it may reach.', what: 'Unfold uses your approval once, to make a GitLab account of its own that is Maintainer of that group. Then it withdraws the approval. Agents never work as you.' };
  return { ask: 'Approve Unfold in GitLab once, as an Owner. It then reaches every group you own, and there is nothing to copy or paste.', what: 'Unfold uses your approval once, to make a GitLab account of its own that is Maintainer of your groups. Then it withdraws the approval.' };
}

const scopes = { repositories: 'Choose repositories', everything: 'Connect everything I own', group: 'Connect one group only' };
const agentsReach = 'Agents only work in repositories you add to a project. Each one gets a token for that one repository, which stops when its work ends.';

function gitlabApproval(view, { repairing, other }) {
  if (view.busy === 'connect') return waitNote(view.progress || (repairing ? `GitLab gives Unfold’s account in ${view.group} a new token.` : `GitLab gives Unfold an account in ${view.group || 'your groups'}.`), view.busySince);
  if (view.approval) return approvalMarkup(view.approval, { action: 'forge-approve-cancel' });
  if (view.approved) return `${formError(view)}${view.approved.scope === 'repositories' ? repositoryChoice(view) : groupChoice(view)}`;
  const { ask, what } = approvalWords(view, repairing);
  const about = disclosure({ summary: 'What may Unfold do then?', plain: true, body: `<p>${agentsReach}</p><p>${what}</p>` });
  const others = repairing ? '' : Object.entries(scopes).filter(([scope]) => scope !== scopeOf(view) && (scope !== 'repositories' || view.data.perRepository)).map(([scope, label]) => button({ id: `forge-scope-${scope}`, label, size: 'sm', variant: 'ghost', action: 'forge-scope', data: { scope } })).join('');
  const byHand = other ? button({ id: 'forge-way', label: 'I already have a service account', size: 'sm', variant: 'ghost', action: 'forge-way', data: { way: other.method } }) : '';
  const ways = others || byHand ? disclosure({ id: 'forge-ways', summary: 'Other ways to connect', plain: true, body: `<div class="connect-actions">${others}${byHand}</div>` }) : '';
  return `<p>${ask}</p>${formError(view)}${button({ id: 'forge-approve', label: 'Continue to GitLab', variant: 'primary', action: 'forge-approve', data: repairing ? { connection: repairing.id } : {} })}${about}${ways}`;
}

function gitlabForm(view, { submit, repairing = null }) {
  const { data } = view;
  const way = gitlabWay(view, repairing);
  if (!way) return '<p>This installation runs a version that cannot connect GitLab from this screen. The person who installed Unfold can connect it in its configuration.</p>';
  const other = repairing?.method === 'token' ? undefined : gitlabWays(data).find(entry => entry !== way);
  const own = way.method === ownAccount;
  if (own && data.approval && !view.approvalRefused) return `${notAllowed(way)}${gitlabApproval(view, { repairing, other })}`;
  const host = data.gitlabUrl.replace(/^https?:\/\//, '');
  const group = own ? `<div class="field"><label class="field-label" for="forge-group">Your GitLab group</label><input id="forge-group" name="group" required maxlength="255" autocomplete="off" spellcheck="false" placeholder="acme" value="${escape(view.group || (repairing ? groupOf(data, repairing) : ''))}" aria-describedby="forge-group-hint"><p class="field-hint" id="forge-group-hint">The part after ${escape(host)}/ in its address. Agents can only reach repositories in this group.</p></div>` : '';
  const token = `<div class="field"><label class="field-label" for="forge-token">${own ? 'Your token' : 'Token of that account'}</label><input id="forge-token" name="token" type="password" autocomplete="off" spellcheck="false" required ${describedBy(view, 'forge-token-hint')}><p class="field-hint" id="forge-token-hint">${own ? (view.formError ? 'Make a new token for every try: Unfold revokes the one you paste.' : 'Unfold uses it once, then revokes it.') : 'It goes into this installation’s secret store and is never shown again.'}</p>${formError(view)}</div>`;
  const open = button({ label: 'Make a token in GitLab', href: data.tokenPage, external: true, size: 'sm' });
  const account = repairing ? `<strong>${escape(accountOf(repairing))}</strong>` : '';
  const how = own
    ? `${steps([`<p>Make a token as an Owner of your GitLab group. The name and the permission are filled in; let it expire tomorrow.</p>${open}`, 'Paste it here.'])}`
    : `<p>${repairing ? `Make a new token for the GitLab account ${account}, with the scope <code>api</code>. That account must still be Maintainer of the repositories below. If you cannot do that, choose <strong>${more}</strong> at the bottom of this page and add the repositories again through it.` : 'Use a GitLab account that only Unfold signs in with. Make it Maintainer of the projects agents may work in, and give its token the scope <code>api</code>.'} <a href="${escape(data.serviceAccountDocs)}" target="_blank" rel="noopener noreferrer">GitLab’s page about service accounts</a></p>`;
  const why = own ? disclosure({ summary: 'What does Unfold do with my token?', plain: true, body: `<p>With it, Unfold ${repairing ? `makes a new token for ${account} and keeps that account Maintainer of your group` : 'makes a GitLab account of its own that is Maintainer of your group'}. Then it revokes your token. Agents work as that account and never as you.</p>` }) : '';
  const swap = other ? button({ id: 'forge-way', label: own ? 'I already have a service account' : 'Let Unfold make the account', size: 'sm', variant: 'ghost', action: 'forge-way', data: { way: other.method } }) : '';
  return `${notAllowed(way)}${own && view.approvalRefused ? callout({ tone: 'attention', title: 'You cannot approve Unfold here yet', body: `<p>${escape(view.approvalRefused)} Until the person who installed Unfold changes that, you connect with a token.</p>` }) : ''}${how}<form data-form="forge-token" data-way="${escape(way.method)}" class="connect-form"${repairing ? ` data-connection="${escape(repairing.id)}"` : ''}>${group}${token}${button({ type: 'submit', label: submit, variant: 'primary', busy: view.busy === 'connect' })}${view.busy === 'connect' ? waitNote(own ? `GitLab checks your token and gives Unfold an account in ${view.group || 'your group'}.` : 'GitLab checks the token.', view.busySince) : ''}</form>${why}${swap}`;
}

function githubForm(view) {
  const { data } = view;
  if (!data.callbackUrl) return `<p>GitHub sends you back to Unfold at the end, and this installation does not know its own address yet. The person who installed Unfold sets it.</p>${disclosure({ summary: 'The setting', plain: true, body: '<p><code>baseUrl</code>, the address people open Unfold at.</p>' })}`;
  const why = disclosure({ summary: 'What may Unfold do on GitHub?', plain: true, body: '<p>Push branches, open pull requests and read their checks, only in the repositories you choose. The key stays in this installation. You can change or withdraw the access on GitHub at any time.</p>' });
  if (data.apps.length && view.way !== 'new') {
    const install = data.apps.map(app => button({ label: data.apps.length === 1 ? 'Continue to GitHub' : `Continue with ${app.slug || app.id}`, variant: data.apps.length === 1 ? 'primary' : 'secondary', action: 'forge-install', data: { app: app.id }, busy: view.busy === `install-${app.id}` }));
    return `<p>Choose the repositories agents may work in on GitHub, then <strong>Install</strong>. GitHub sends you back here.</p>${formError(view)}<div class="connect-actions">${install.join('')}</div>${why}${button({ id: 'forge-way', label: 'Use another GitHub organisation', size: 'sm', variant: 'ghost', action: 'forge-way', data: { way: 'new' } })}`;
  }
  const back = data.apps.length ? button({ id: 'forge-way', label: 'Back', size: 'sm', variant: 'ghost', action: 'forge-way', data: { way: '' } }) : '';
  return `${steps(['GitHub opens with everything filled in. Choose <strong>Create GitHub App</strong>.', 'Choose the repositories agents may work in, then <strong>Install</strong>. GitHub sends you back here.'])}<form data-form="forge-app" class="connect-form"><div class="field"><label class="field-label" for="forge-owner">GitHub organisation</label><input id="forge-owner" name="owner" maxlength="39" autocomplete="off" spellcheck="false" placeholder="acme" ${describedBy(view, 'forge-owner-hint')}><p class="field-hint" id="forge-owner-hint">The part after github.com/ in its address. Leave it empty if the repositories are on your own account.</p>${formError(view)}</div>${button({ type: 'submit', label: 'Continue to GitHub', variant: 'primary', busy: view.busy === 'connect' })}</form>${why}${back}`;
}

const reinstall = (data, connection, label, variant = 'primary') => {
  const app = connection.app || (data.apps.length === 1 ? data.apps[0].id : '');
  return app ? button({ label, size: 'sm', variant, action: 'forge-install', data: { app, connection: connection.id } }) : '';
};

const gitlabBroken = {
  credential_refused: 'GitLab no longer accepts Unfold’s token',
  scopes_insufficient: 'Unfold’s GitLab token lacks the scope api',
  account_changed: 'The token belongs to another GitLab account now',
};

const forges = {
  github: {
    name: 'GitHub',
    subtitle: 'Agents work in your repositories and open pull requests. Nothing is merged without you.',
    connectTitle: 'Give Unfold access on GitHub',
    form: githubForm,
    another: 'Connect another organisation',
    connected: 'Installed on',
    waiting: connection => ({ title: `An owner of ${accountOf(connection)} still has to approve Unfold`, text: 'GitHub asked them. After they approve, you choose the repositories in your project.' }),
    repair: (view, connection) => ({ title: `Unfold can no longer reach ${accountOf(connection)} on GitHub`, text: 'Install Unfold there again. Your repositories stay as they are.', actions: reinstall(view.data, connection, 'Continue to GitHub') }),
    limited: 'An owner of the organisation may still have to approve a permission on GitHub. If adding a repository fails, start there.',
    change: (view, connection) => reinstall(view.data, connection, 'Change access on GitHub', 'ghost'),
    leaving: 'Unfold is uninstalled there.',
  },
  gitlab: {
    name: 'GitLab',
    subtitle: 'Agents work in your repositories and open merge requests. Nothing is merged without you.',
    connectTitle: 'Give Unfold access to GitLab',
    form: view => gitlabForm(view, { submit: 'Connect' }),
    another: more,
    connected: 'Connected as',
    waiting: connection => ({ title: `GitLab still has to approve ${accountOf(connection)}`, text: 'After that, you choose the repositories in your project.' }),
    repair: (view, connection) => ({ title: connection.state === 'token_missing' ? 'Unfold’s GitLab token is missing' : gitlabBroken[connection.invalidReason] ?? `The GitLab connection stopped working${connection.invalidReason ? ` (${connection.invalidReason})` : ''}`, text: `Connect ${nameOf(view.data, connection)} again. Its repositories stay as they are.`, reconnects: true }),
    limited: 'Agents need Unfold’s account to be Maintainer of a project, with a token that has the scope api. If adding a repository fails, check those two.',
    change: (view, connection) => connection.method === 'token' ? button({ label: 'Replace the token', size: 'sm', variant: 'ghost', action: 'forge-replace', data: { connection: connection.id } }) : '',
    leaving: 'Its account stays there; remove it in GitLab if you no longer need it.',
  },
};

/** What a Connect page says about its forge: its name, its subtitle, and what disconnecting leaves behind. */
export const forgeWords = kind => forges[kind];

const approves = (view, connection) => view.kind === 'gitlab' && view.data.approval && !view.approvalRefused && connection.method === ownAccount;

function brokenConnection(view, connection) {
  const { data } = view;
  const forge = forges[view.kind];
  if (works(connection)) return data.manage && connection.canMint === false && connection.method !== ownAccount ? callout({ tone: 'attention', title: `Unfold may need more access on ${forge.name}`, body: `<p>${escape(forge.limited)}</p>` }) : '';
  if (connection.state === 'removed') return callout({ tone: 'danger', title: `This ${forge.name} connection no longer exists`, body: `<p>${data.manage ? `Remove it here, then connect ${forge.name} again.` : `Ask ${escape(administrator())} to connect ${forge.name} again.`}</p>`, actions: data.manage ? button({ label: 'Remove it', size: 'sm', action: 'forge-disconnect', data: { connection: connection.id } }) : '' });
  if (connection.state === 'awaiting_consent') {
    const { title, text } = forge.waiting(connection);
    return callout({ tone: 'attention', title, body: `<p>${escape(text)}</p>`, actions: checkAgain });
  }
  const { title, text, reconnects = false, actions = '' } = forge.repair(view, connection);
  if (!data.manage) return callout({ tone: 'danger', title, body: `<p>Ask ${escape(administrator())} to connect ${forge.name} again.</p>` });
  if (connection.source === 'static') return callout({ tone: 'danger', title, body: '<p>The installation’s configuration makes this connection. Ask the person who installed Unfold to repair it.</p>' });
  if (!reconnects) return callout({ tone: 'danger', title, body: `<p>${escape(text)}</p>${formError(view)}`, actions });
  const open = view.replacing === connection.id;
  const reconnect = open ? '' : button({ label: 'Reconnect', ariaLabel: `Reconnect ${nameOf(data, connection)}`, size: 'sm', variant: 'primary', action: approves(view, connection) ? 'forge-approve' : 'forge-replace', data: { connection: connection.id } });
  return `${callout({ tone: 'danger', title, body: `<p>${escape(text)}</p>`, actions: reconnect })}${open ? card('forge-reconnect-title', `Reconnect ${nameOf(data, connection)}`, gitlabForm(view, { submit: 'Reconnect', repairing: connection })) : ''}`;
}

function ciNote(view, entry) {
  const { reads = [], unread = [] } = view.data.accounts.find(({ connection }) => connection === entry.connection) ?? {};
  const notes = [reads.length ? `Its CI uses ${andList(reads)}, so its account may read ${reads.length === 1 ? 'that one' : 'those'} too.` : '', unread.length ? `Its CI uses ${andList(unread)}, which its account may not read. Unfold cannot start that CI, so start it yourself in GitLab.` : ''].filter(Boolean);
  return notes.map(note => `<p class="field-hint">${escape(note)}</p>`).join('');
}

function repositoryRow(view, entry) {
  const connection = connectionsOf(view.data).find(found => found.id === entry.connection);
  const paused = connection && !works(connection) ? badge({ tone: 'neutral', label: 'Paused', size: 'sm' }) : '';
  const remove = view.data.manage && view.data.served.connect === true ? `<div class="connect-list-actions">${iconButton({ icon: 'trash', label: `Remove ${entry.repository}`, size: 'sm', action: 'forge-remove', data: { repository: entry.id } })}</div>` : '';
  return `<li class="connect-list"><div class="connect-list-main"><h3 class="connect-list-name">${escape(entry.repository)}</h3>${ciNote(view, entry)}</div>${paused}${remove}</li>`;
}

function repositoriesCard(view) {
  const { data } = view;
  if (!data.repositories.length) return '';
  return `<section class="card settings-card" aria-labelledby="forge-repositories-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="forge-repositories-title">Repositories</h2></div></header><ul class="connect-lists">${data.repositories.map(entry => repositoryRow(view, entry)).join('')}</ul></section>`;
}

function addressRefused(view) {
  return callout({ tone: 'attention', title: `Repositories of this ${forges[view.kind].name} cannot be added here`, body: `<p>${escape(view.data.addressRefused)}</p><p>The person who installed Unfold can add its repositories in the configuration instead.</p>` });
}

function whatNext(view) {
  const { data } = view;
  if (data.manage && data.addressRefused) return addressRefused(view);
  if (!data.manage || data.repositories.length || !connectionsOf(data).some(works)) return '';
  if (data.served.register === null) return callout({ tone: 'attention', title: 'Unfold could not check whether repositories can be added', body: '<p>Try again in a minute.</p>', actions: checkAgain });
  if (data.served.register === false) return callout({ tone: 'neutral', title: 'Repositories cannot be added from this screen yet', body: '<p>This installation runs a version that cannot do it. The person who installed Unfold can add them in its configuration.</p>' });
  return callout({ tone: 'success', title: `${forges[view.kind].name} is connected`, body: '<p>Make a project to choose the repository agents work in.</p>', actions: button({ id: 'forge-project', label: 'New project', size: 'sm', variant: 'primary', href: '#projects/new' }) });
}

/** The repositories of projects that agents reach through `connection`. */
export const addedThrough = (data, connection) => data.repositories.filter(entry => entry.connection === connection.id);

function narrowing(view) {
  const { data } = view;
  if (!data.perRepository || !data.approval || view.approvalRefused || view.another || data.addressRefused || data.offered === false) return '';
  const wide = data.connections.filter(connection => works(connection) && connection.source === 'runtime' && !repositoryOf(data, connection));
  const sharing = wide.flatMap(connection => addedThrough(data, connection));
  if (sharing.length) return callout({ tone: 'neutral', title: 'Give each repository its own account', body: `<p>Agents reach ${escape(andList(sharing.map(({ repository }) => repository)))} through an account that can reach more than that. With an account of its own, a repository stays apart from the rest. Work that is going on continues.</p>`, actions: button({ id: 'forge-narrow', label: 'Continue to GitLab', size: 'sm', action: 'forge-narrow' }) });
  const moved = data.accounts.some(({ repository }) => repository);
  return moved ? wide.map(connection => callout({ tone: 'neutral', title: `No repository uses the account for ${nameOf(data, connection)} any more`, body: '<p>Your repositories have accounts of their own. Disconnect this one, unless you want to add more repositories through it.</p>', actions: button({ label: 'Disconnect', ariaLabel: `Disconnect ${nameOf(data, connection)}`, size: 'sm', action: 'forge-disconnect', data: { connection: connection.id } }) })).join('') : '';
}

function accountLine(view, connection) {
  const forge = forges[view.kind];
  if (!view.data.manage || connection.state === 'removed') return '';
  const reach = reachOf(view.data, connection);
  if (repositoryOf(view.data, connection) && addedThrough(view.data, connection).length) return '';
  const label = `<p>${reach ? 'Connected to' : works(connection) ? forge.connected : 'Account'} <strong>${escape(reach || accountOf(connection))}</strong></p>`;
  if (connection.source === 'static') return `<div class="connect-account">${label}${badge({ tone: 'neutral', label: 'Set by the installation', size: 'sm' })}</div>`;
  const replacing = works(connection) && view.replacing === connection.id ? `<div class="connect-replace connect-body">${gitlabForm(view, { submit: 'Save the token', repairing: connection })}</div>` : '';
  return `<div class="connect-account">${label}${works(connection) ? forge.change(view, connection) : ''}${button({ label: 'Disconnect', size: 'sm', variant: 'ghost', action: 'forge-disconnect', data: { connection: connection.id } })}${replacing}</div>`;
}

const leftBehind = {
  service_account: id => `The account ${id} is still in GitLab. Remove it there under Settings, Service accounts, if nothing else uses it.`,
  token: id => `The token ${id} still works. Revoke it in GitLab under Access tokens.`,
  webhook: id => `The project webhook ${id} is still there. Remove it under the project’s Settings, Webhooks.`,
  installation: () => 'Unfold is still installed on GitHub. Uninstall it there under Settings, GitHub Apps.',
};

function aftermath(view) {
  const forge = forges[view.kind];
  const page = view.data.gitlabUrl ? `${view.data.gitlabUrl}/-/user_settings/personal_access_tokens` : '';
  const applications = view.data.gitlabUrl ? `${view.data.gitlabUrl}/-/user_settings/applications` : '';
  const warnings = view.warnings.map(entry => entry.code === 'approval_not_withdrawn'
    ? callout({ tone: 'attention', title: 'Withdraw your approval in GitLab', body: '<p>GitLab is connected, but Unfold could not withdraw your approval. Remove Unfold from the applications you authorized.</p>', actions: button({ label: 'Open your applications', href: applications, external: true, size: 'sm', variant: 'primary' }) })
    : entry.code === 'owner_token_not_revoked'
    ? callout({ tone: 'danger', title: 'Revoke your token in GitLab now', body: '<p>GitLab is connected, but Unfold could not revoke the token you pasted. It is the one named Unfold setup.</p>', actions: button({ label: 'Open your tokens', href: page, external: true, size: 'sm', variant: 'primary' }) })
    : callout({ tone: 'attention', title: `${forge.name} is connected, with a remark`, body: `<p>${escape(entry.message || entry.code)}</p>` })).join('');
  const left = view.left.length ? callout({ tone: 'attention', title: `Still on ${forge.name}`, body: view.left.map(entry => `<p>${escape((leftBehind[entry.kind] ?? (id => `${entry.kind} ${id}`))(entry.id))}${entry.url ? ` <a href="${escape(entry.url)}" target="_blank" rel="noopener noreferrer">Open it</a>` : ''}</p>`).join('') }) : '';
  const inUse = view.inUse ? callout({ tone: 'attention', title: 'Lists still use a repository', body: `<p id="forge-in-use" tabindex="-1">${escape(view.inUse)}</p>`, actions: button({ label: 'Open Connections', href: '#settings/connections', size: 'sm' }) }) : '';
  const refused = view.refused.length ? callout({ tone: 'attention', title: `Unfold is not connected to ${andList(view.refused.map(({ group }) => group))}`, body: view.refused.map(({ group, message }) => `<p>${view.refused.length > 1 ? `<strong>${escape(group)}</strong>: ` : ''}${escape(message.split(' (Ploeg: ')[0])}</p>`).join(''), actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'forge-approve' }) }) : '';
  return `${warnings}${refused}${left}${inUse}`;
}

function blocked(view) {
  const { data } = view;
  const forge = forges[view.kind];
  if (data.refused) return connectionsRefused({ refused: data.refused, name: forge.name, action: 'forge-reload' });
  if (data.served.connect !== true) return `${connectNotServed({ name: forge.name, served: data.served.connect, action: 'forge-reload' })}${repositoriesCard(view)}`;
  if (!data.secondForge || data.connections.length) return '';
  if (data.secondForge.unread) return connectNotServed({ name: forge.name, served: null, action: 'forge-reload' });
  const { release, record } = data.secondForge.waitsFor;
  return callout({ tone: 'neutral', title: `${forge.name} cannot be connected here yet`, body: `<p>This installation already works with ${escape(data.secondForge.forges.join(', '))}. ${forge.name} next to it needs a newer Ploeg (${escape(release || record)}). The person who installed Unfold upgrades it.</p>` });
}

function forColleagues(view) {
  const { data } = view;
  const { name } = forges[view.kind];
  const known = data.accounts.length || data.connections.length;
  const empty = known ? { title: `${name} has no repositories here yet`, body: `<p>Ask ${escape(administrator())} to add one.</p>` } : { title: `${name} is not connected yet`, body: `<p>Ask ${escape(administrator())} to connect it.</p>` };
  return `${connectionsOf(data).map(connection => brokenConnection(view, connection)).join('')}${repositoriesCard(view) || `<div class="card">${emptyState({ icon: 'link', ...empty })}</div>`}`;
}

/** The Connect GitHub or Connect GitLab page for `view`: how to connect while nothing is connected, then what it reaches, and only the one thing to repair when something broke. */
export function forgeMarkup(view) {
  const { data } = view;
  const forge = forges[view.kind];
  if (!data) return view.error ? callout({ tone: 'danger', title: 'Unfold could not open this page', body: `<p role="alert">${escape(view.error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'forge-reload' }) }) : skeleton({ rows: 4 });
  if (data.demo) return callout({ tone: 'neutral', title: 'Demo', body: `<p>The demo connects nothing. In your own Unfold, you connect ${forge.name} here.</p>` });
  const shut = data.offered === false;
  if (shut && !connectionsOf(data).length) return connectNotOffered({ name: forge.name });
  if (!data.manage) return forColleagues(view);
  const stop = blocked(view);
  if (stop) return stop;
  const connections = connectionsOf(data);
  if (!connections.length) return `${aftermath(view)}${data.addressRefused ? addressRefused(view) : card('forge-connect-title', forge.connectTitle, forge.form(view))}`;
  const back = view.approval || view.busy ? '' : `<div class="connect-actions">${button({ label: 'Cancel', action: 'forge-another' })}</div>`;
  const another = view.another ? `${card('forge-connect-title', forge.another, forge.form(view))}${back}` : '';
  const more = !shut && !view.another && !data.addressRefused && data.connections.length ? `<div class="connect-account">${button({ id: 'forge-another', label: forge.another, icon: 'plus', size: 'sm', variant: 'ghost', action: 'forge-another' })}</div>` : '';
  return `${aftermath(view)}${connections.map(connection => brokenConnection(view, connection)).join('')}${whatNext(view)}${narrowing(view)}${repositoriesCard(view)}${another}${connections.map(connection => accountLine(view, connection)).join('')}${more}`;
}
