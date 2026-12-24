import { escape } from './dom.js';
import { waitNote } from './elapsed.js';
import { icon } from './icons.js';
import { badge, button, callout, connectNotServed, connectionsRefused, disclosure, emptyState, iconButton, skeleton } from './ui.js';

const shownAtOnce = 50;
const searchFrom = 9;
const addAllUpTo = 10;
const plural = (count, one, many) => count === 1 ? one : many;
const checkAgain = button({ label: 'Check again', icon: 'refresh', size: 'sm', action: 'forge-reload' });

/** The state of a Connect GitHub or Connect GitLab page before anything is read. */
export const freshForge = (kind = '') => ({ kind, data: null, error: '', busy: '', busySince: 0, adding: null, formError: '', way: '', group: '', another: false, replacing: '', warnings: [], left: [], inUse: '', justAdded: [], picking: false, connection: '', granted: null, grantedError: '', query: '', names: {}, refused: {} });

/**
 * The short name Unfold gives a repository: its path in lower case with every other character a hyphen.
 * @param {string} repository
 * @returns {string}
 */
export function suggestedName(repository) {
  return repository.toLowerCase().replace(/[^a-z0-9_.:-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 128);
}

/** Every connection the page shows: the ones Ploeg holds, then the ones Unfold still remembers and Ploeg no longer has. */
export function connectionsOf(data) {
  const held = new Set(data.connections.map(entry => entry.id));
  const gone = data.accounts.filter(entry => entry.state === 'removed' && !held.has(entry.connection)).map(entry => ({ id: entry.connection, account: entry.account, state: 'removed', source: 'runtime', method: '', invalidReason: null, app: null, canMint: null }));
  return [...data.connections, ...gone];
}

const works = connection => connection.state === 'active';
/** The connections repositories can be added through now. */
export const usableOf = data => connectionsOf(data).filter(works);
const accountOf = connection => connection.account || connection.id;
const groupOf = (data, connection) => data.accounts.find(entry => entry.connection === connection.id)?.group ?? '';

/** The repositories of a list still to add: not added yet, and open for Unfold to push to. */
export const addable = granted => granted.repositories.filter(entry => entry.canWrite && !entry.registered && !entry.stored);

const formError = view => view.formError ? `<p class="field-error" id="forge-error" role="alert">${escape(view.formError)}</p>` : '';
const describedBy = (view, hint) => `aria-describedby="${hint}${view.formError ? ' forge-error' : ''}"${view.formError ? ' aria-invalid="true"' : ''}`;
const steps = items => `<ol class="connect-steps">${items.map(item => `<li><div>${item}</div></li>`).join('')}</ol>`;
const card = (id, title, body) => `<section class="card settings-card" aria-labelledby="${id}"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="${id}" tabindex="-1">${escape(title)}</h2></div></header><div class="card-body connect-body">${body}</div></section>`;

const gitlabWays = data => data.methods.filter(entry => entry.served !== false);
const ownAccount = 'gitlab_service_account';

function gitlabWay(view, repairing) {
  const ways = gitlabWays(view.data);
  return ways.find(entry => entry.method === view.way) ?? ways.find(entry => entry.method === repairing?.method) ?? ways.find(entry => !entry.refused) ?? ways[0];
}

function notAllowed(way) {
  if (!way.refused) return '';
  return callout({ tone: 'attention', title: 'This installation did not allow this the last time', body: `<p>The person who installed Unfold allows it with one setting. After that you can try again.</p>${disclosure({ summary: 'The setting', plain: true, body: `<p><code>connections.allow</code> lists <code>${escape(way.method)}</code> for the instance <code>${escape(way.refused.instance)}</code>.</p>` })}` });
}

function gitlabForm(view, { submit, repairing = null }) {
  const { data } = view;
  const way = gitlabWay(view, repairing);
  if (!way) return '<p>This installation runs a version that cannot connect GitLab from this screen. The person who installed Unfold can connect it in its configuration.</p>';
  const other = gitlabWays(data).find(entry => entry !== way);
  const own = way.method === ownAccount;
  const host = data.gitlabUrl.replace(/^https?:\/\//, '');
  const group = own ? `<div class="field"><label class="field-label" for="forge-group">Your GitLab group</label><input id="forge-group" name="group" required maxlength="255" autocomplete="off" spellcheck="false" placeholder="acme" value="${escape(view.group || (repairing ? groupOf(data, repairing) : ''))}" aria-describedby="forge-group-hint"><p class="field-hint" id="forge-group-hint">The part after ${escape(host)}/ in its address. Agents can only reach repositories in this group.</p></div>` : '';
  const token = `<div class="field"><label class="field-label" for="forge-token">${own ? 'Your token' : 'Token of that account'}</label><input id="forge-token" name="token" type="password" autocomplete="off" spellcheck="false" required ${describedBy(view, 'forge-token-hint')}><p class="field-hint" id="forge-token-hint">${own ? (view.formError ? 'Make a new token for every try: Unfold revokes the one you paste.' : 'Unfold uses it once, then revokes it.') : 'It goes into this installation’s secret store and is never shown again.'}</p>${formError(view)}</div>`;
  const open = button({ label: 'Make a token in GitLab', href: data.tokenPage, external: true, size: 'sm' });
  const how = own
    ? `${steps([`<p>Make a token as an Owner of your GitLab group. The name and the permission are filled in; let it expire tomorrow.</p>${open}`, 'Paste it here.'])}`
    : `<p>${repairing ? `Make a new token for the GitLab account <strong>${escape(accountOf(repairing))}</strong>, with the scope <code>api</code>.` : 'Use a GitLab account that only Unfold signs in with. Make it Maintainer of the projects agents may work in, and give its token the scope <code>api</code>.'} <a href="${escape(data.serviceAccountDocs)}" target="_blank" rel="noopener noreferrer">GitLab’s page about service accounts</a></p>`;
  const why = own ? disclosure({ summary: 'What does Unfold do with my token?', plain: true, body: '<p>With it, Unfold makes a GitLab account of its own that is Maintainer of your group. Then it revokes your token. Agents work as that account and never as you.</p>' }) : '';
  const swap = other ? button({ id: 'forge-way', label: own ? 'I already have a service account' : 'Let Unfold make the account', size: 'sm', variant: 'ghost', action: 'forge-way', data: { way: other.method } }) : '';
  return `${notAllowed(way)}${how}<form data-form="forge-token" data-way="${escape(way.method)}" class="connect-form"${repairing ? ` data-connection="${escape(repairing.id)}"` : ''}>${group}${token}${button({ type: 'submit', label: submit, variant: 'primary', busy: view.busy === 'connect' })}${view.busy === 'connect' ? waitNote(own ? `GitLab checks your token and gives Unfold an account in ${view.group || 'your group'}.` : 'GitLab checks the token.', view.busySince) : ''}</form>${why}${swap}`;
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
    waiting: connection => ({ title: `An owner of ${accountOf(connection)} still has to approve Unfold`, text: 'GitHub asked them. After they approve, you choose the repositories here.' }),
    repair: (view, connection) => ({ title: `Unfold can no longer reach ${accountOf(connection)} on GitHub`, text: 'Install Unfold there again. Your repositories stay as they are.', actions: reinstall(view.data, connection, 'Continue to GitHub') }),
    limited: 'An owner of the organisation may still have to approve a permission on GitHub. If adding a repository fails, start there.',
    missing: (view, connection) => ({ text: 'Not in the list? Give Unfold access to it on GitHub.', actions: reinstall(view.data, connection, 'Change access on GitHub', 'secondary') }),
    change: (view, connection) => reinstall(view.data, connection, 'Change access on GitHub', 'ghost'),
    leaving: 'Unfold is uninstalled there.',
  },
  gitlab: {
    name: 'GitLab',
    subtitle: 'Agents work in your repositories and open merge requests. Nothing is merged without you.',
    connectTitle: 'Give Unfold access to GitLab',
    form: view => gitlabForm(view, { submit: 'Connect' }),
    another: 'Connect another group',
    connected: 'Connected as',
    waiting: connection => ({ title: `GitLab still has to approve ${accountOf(connection)}`, text: 'After that, you choose the repositories here.' }),
    repair: (view, connection) => ({ title: connection.state === 'token_missing' ? 'Unfold’s GitLab token is missing' : gitlabBroken[connection.invalidReason] ?? `The GitLab connection stopped working${connection.invalidReason ? ` (${connection.invalidReason})` : ''}`, text: `Connect ${accountOf(connection)} again. Its repositories stay as they are.`, reconnects: true }),
    limited: 'Agents need Unfold’s account to be Maintainer of a project, with a token that has the scope api. If adding a repository fails, check those two.',
    missing: (view, connection) => ({ text: `Not in the list? Make ${accountOf(connection)} a Maintainer of it in GitLab, then look again.`, actions: '' }),
    change: (view, connection) => connection.method === 'token' ? button({ label: 'Replace the token', size: 'sm', variant: 'ghost', action: 'forge-replace', data: { connection: connection.id } }) : '',
    leaving: 'Its account stays there; remove it in GitLab if you no longer need it.',
  },
};

/** What a Connect page says about its forge: its name, its subtitle, and what disconnecting leaves behind. */
export const forgeWords = kind => forges[kind];

function brokenConnection(view, connection) {
  const { data } = view;
  const forge = forges[view.kind];
  if (works(connection)) return data.manage && connection.canMint === false ? callout({ tone: 'attention', title: `Unfold may need more access on ${forge.name}`, body: `<p>${escape(forge.limited)}</p>` }) : '';
  if (connection.state === 'removed') return callout({ tone: 'danger', title: `This ${forge.name} connection no longer exists`, body: `<p>${data.manage ? `Remove it here, then connect ${forge.name} again.` : `Ask an administrator to connect ${forge.name} again.`}</p>`, actions: data.manage ? button({ label: 'Remove it', size: 'sm', action: 'forge-disconnect', data: { connection: connection.id } }) : '' });
  if (connection.state === 'awaiting_consent') {
    const { title, text } = forge.waiting(connection);
    return callout({ tone: 'attention', title, body: `<p>${escape(text)}</p>`, actions: checkAgain });
  }
  const { title, text, reconnects = false, actions = '' } = forge.repair(view, connection);
  if (!data.manage) return callout({ tone: 'danger', title, body: `<p>Ask an administrator to connect ${forge.name} again.</p>` });
  if (connection.source === 'static') return callout({ tone: 'danger', title, body: '<p>The installation’s configuration makes this connection. Ask the person who installed Unfold to repair it.</p>' });
  if (!reconnects) return callout({ tone: 'danger', title, body: `<p>${escape(text)}</p>${formError(view)}`, actions });
  const open = view.replacing === connection.id;
  const reconnect = open ? '' : button({ label: 'Reconnect', ariaLabel: `Reconnect ${accountOf(connection)}`, size: 'sm', variant: 'primary', action: 'forge-replace', data: { connection: connection.id } });
  return `${callout({ tone: 'danger', title, body: `<p>${escape(text)}</p>`, actions: reconnect })}${open ? card('forge-reconnect-title', `Reconnect ${accountOf(connection)}`, gitlabForm(view, { submit: 'Reconnect', repairing: connection })) : ''}`;
}

function added(view) {
  const names = view.justAdded;
  if (!names.length) return '';
  const ready = names.every(entry => entry.readiness === 'ready');
  const one = names.length === 1;
  const title = one ? `${names[0].repository} is added` : `${names.length} repositories are added`;
  const next = ready ? `Agents can work in ${one ? 'it' : 'them'}.` : `Before agents start, ${one ? 'it needs' : 'each needs'} a short guide for them, a file named AGENTS.md. Unfold helps you with that.`;
  return callout({ tone: 'success', title, body: `<p>${escape(next)}</p>`, actions: button({ id: 'forge-next', label: 'Continue', variant: 'primary', size: 'sm', href: '#settings/connections' }) });
}

function repositoryRow(view, entry) {
  const connection = connectionsOf(view.data).find(found => found.id === entry.connection);
  const paused = connection && !works(connection) ? badge({ tone: 'neutral', label: 'Paused', size: 'sm' }) : '';
  const remove = view.data.manage && view.data.served.connect === true ? `<div class="connect-list-actions">${iconButton({ icon: 'trash', label: `Remove ${entry.repository}`, size: 'sm', action: 'forge-remove', data: { repository: entry.id } })}</div>` : '';
  return `<li class="connect-list"><div class="connect-list-main"><h3 class="connect-list-name">${escape(entry.repository)}</h3></div>${paused}${remove}</li>`;
}

function repositoriesCard(view) {
  const { data } = view;
  if (!data.repositories.length) return '';
  const add = data.manage && data.served.register === true && usableOf(data).length && !view.picking ? `<div class="card-actions">${button({ id: 'forge-open', label: 'Add a repository', icon: 'plus', size: 'sm', action: 'forge-open' })}</div>` : '';
  return `<section class="card settings-card" aria-labelledby="forge-repositories-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="forge-repositories-title">Repositories</h2></div>${add}</header><ul class="connect-lists">${data.repositories.map(entry => repositoryRow(view, entry)).join('')}</ul></section>`;
}

function refusal(view, entry) {
  const refused = view.refused[entry.repository];
  if (!refused) return '';
  const failed = refused.checks.filter(check => check.result === 'fail');
  const why = failed.length ? `<ul>${failed.map(check => `<li>${escape(check.text || check.name)}</li>`).join('')}</ul>` : '';
  const id = `forge-name-${suggestedName(entry.repository)}`;
  const rename = refused.reason === 'key_taken' ? `<div class="field"><label class="field-label" for="${escape(id)}">Short name</label><input id="${escape(id)}" data-forge-name="${escape(entry.repository)}" maxlength="128" autocomplete="off" spellcheck="false" value="${escape(view.names[entry.repository] ?? '')}"><p class="field-hint">In lower case. A task picks this repository with the label repo/ and this name.</p></div>` : '';
  return `<div class="scope-problem"><div class="field-error" role="alert"><p>${escape(refused.message)}</p>${why}</div>${rename}</div>`;
}

function addingNote(view) {
  const { number, of, repository } = view.adding;
  return waitNote(`${of > 1 ? `${number} of ${of}: ` : ''}${forges[view.kind].name} checks what Unfold may do in ${repository}.`, view.busySince);
}

function grantedRow(view, entry) {
  const name = `<span class="scope-name">${escape(entry.repository)}</span>`;
  if (entry.registered || entry.stored) return `<li><div class="scope-row" data-added>${icon('check')}${name}<span class="scope-note">Added</span></div></li>`;
  if (!entry.canWrite) return `<li><div class="scope-row" data-added>${icon('folder')}${name}<span class="scope-note">Unfold may only read it</span></div></li>`;
  const add = button({ id: `forge-add-${suggestedName(entry.repository)}`, label: 'Add', ariaLabel: `Add ${entry.repository}`, size: 'sm', action: 'forge-add', data: { repository: entry.repository }, busy: view.busy === `add-${entry.repository}` });
  return `<li><div class="scope-row">${icon('folder')}${name}${add}</div>${view.busy === `add-${entry.repository}` ? addingNote(view) : ''}${refusal(view, entry)}</li>`;
}

function grantedList(view) {
  if (!view.granted) return `<div class="scope-picker" aria-busy="true">${skeleton({ rows: 3 })}</div>`;
  const all = view.granted.repositories;
  const query = view.query.trim().toLowerCase();
  const found = query ? all.filter(entry => entry.repository.toLowerCase().includes(query)) : all;
  const search = all.length >= searchFrom ? `<div class="field"><label class="field-label" for="forge-query">Find a repository</label><input id="forge-query" type="search" data-forge-query autocomplete="off" spellcheck="false" value="${escape(view.query)}"></div>` : '';
  const empty = `<p class="scope-empty">${query ? `No repository has “${escape(view.query.trim())}” in its name.` : 'There is no repository here that Unfold may see.'}</p>`;
  const rows = found.length ? `<ul class="scope-list" id="forge-list">${found.slice(0, shownAtOnce).map(entry => grantedRow(view, entry)).join('')}</ul>` : empty;
  const more = found.length > shownAtOnce ? `<p class="field-hint">Showing ${shownAtOnce} of ${found.length}. Type part of a name to find the others.</p>` : '';
  return `${search}<div class="scope-picker">${rows}</div>${more}`;
}

function pickerCard(view) {
  const { data } = view;
  const forge = forges[view.kind];
  const usable = usableOf(data);
  if (!data.manage || !usable.length) return '';
  if (data.served.register === null) return callout({ tone: 'attention', title: 'Unfold could not check whether repositories can be added', body: '<p>Try again in a minute.</p>', actions: checkAgain });
  if (data.served.register === false) return callout({ tone: 'neutral', title: 'Repositories cannot be added from this screen yet', body: '<p>This installation runs a version that cannot do it. The person who installed Unfold can add them in its configuration.</p>' });
  if (!view.picking) return '';
  const title = data.repositories.length ? 'Add a repository' : 'Choose where agents may work';
  if (view.grantedError) return card('forge-picker-title', title, callout({ tone: 'danger', title: `Unfold could not read your repositories on ${forge.name}`, body: `<p role="alert">${escape(view.grantedError)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'forge-look' }) }));
  const connection = usable.find(entry => entry.id === view.connection) ?? usable[0];
  const from = usable.length > 1 ? `<div class="field"><label class="field-label" for="forge-connection">${forge.name} account</label><select id="forge-connection" data-forge-connection>${usable.map(entry => `<option value="${escape(entry.id)}"${entry === connection ? ' selected' : ''}>${escape(accountOf(entry))}</option>`).join('')}</select></div>` : '';
  const open = view.granted ? addable(view.granted) : [];
  const everything = open.length > 1 && open.length <= addAllUpTo ? button({ id: 'forge-add-all', label: `Add all ${open.length}`, variant: 'primary', action: 'forge-add-all', busy: view.busy === 'add-all' }) : '';
  const done = data.repositories.length ? button({ label: 'Close', action: 'forge-close' }) : '';
  const missing = forge.missing(view, connection);
  const elsewhere = view.granted ? `<div class="connect-missing"><p class="field-hint">${escape(missing.text)}</p><div class="connect-actions">${missing.actions}${button({ id: 'forge-look', label: 'Look again', icon: 'refresh', size: 'sm', variant: 'ghost', action: 'forge-look' })}</div></div>` : '';
  return card('forge-picker-title', title, `${from}${grantedList(view)}${everything || done ? `<div class="connect-actions">${everything}${done}</div>` : ''}${view.busy === 'add-all' ? addingNote(view) : ''}${elsewhere}`);
}

function accountLine(view, connection) {
  const forge = forges[view.kind];
  if (!view.data.manage || connection.state === 'removed') return '';
  const label = `<p>${works(connection) ? forge.connected : 'Account'} <strong>${escape(accountOf(connection))}</strong></p>`;
  if (connection.source === 'static') return `<div class="connect-account">${label}${badge({ tone: 'neutral', label: 'Set by the installation', size: 'sm' })}</div>`;
  const replacing = works(connection) && view.replacing === connection.id ? `<div class="connect-replace connect-body">${gitlabForm(view, { submit: 'Save the token', repairing: connection })}</div>` : '';
  return `<div class="connect-account">${label}${works(connection) && !view.picking ? forge.change(view, connection) : ''}${button({ label: 'Disconnect', size: 'sm', variant: 'ghost', action: 'forge-disconnect', data: { connection: connection.id } })}${replacing}</div>`;
}

const leftBehind = {
  service_account: id => `The account ${id} is still in your GitLab group. Remove it there under Settings, Service accounts, if nothing else uses it.`,
  token: id => `The token ${id} still works. Revoke it in GitLab under Access tokens.`,
  webhook: id => `The project webhook ${id} is still there. Remove it under the project’s Settings, Webhooks.`,
  installation: () => 'Unfold is still installed on GitHub. Uninstall it there under Settings, GitHub Apps.',
};

function aftermath(view) {
  const forge = forges[view.kind];
  const page = view.data.gitlabUrl ? `${view.data.gitlabUrl}/-/user_settings/personal_access_tokens` : '';
  const warnings = view.warnings.map(entry => entry.code === 'owner_token_not_revoked'
    ? callout({ tone: 'danger', title: 'Revoke your token in GitLab now', body: '<p>GitLab is connected, but Unfold could not revoke the token you pasted. It is the one named Unfold setup.</p>', actions: button({ label: 'Open your tokens', href: page, external: true, size: 'sm', variant: 'primary' }) })
    : callout({ tone: 'attention', title: `${forge.name} is connected, with a remark`, body: `<p>${escape(entry.message || entry.code)}</p>` })).join('');
  const left = view.left.length ? callout({ tone: 'attention', title: `Still on ${forge.name}`, body: view.left.map(entry => `<p>${escape((leftBehind[entry.kind] ?? (id => `${entry.kind} ${id}`))(entry.id))}${entry.url ? ` <a href="${escape(entry.url)}" target="_blank" rel="noopener noreferrer">Open it</a>` : ''}</p>`).join('') }) : '';
  const inUse = view.inUse ? callout({ tone: 'attention', title: 'Lists still use a repository', body: `<p id="forge-in-use" tabindex="-1">${escape(view.inUse)}</p>`, actions: button({ label: 'Open Connections', href: '#settings/connections', size: 'sm' }) }) : '';
  return `${warnings}${left}${inUse}`;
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
  const empty = known ? { title: `${name} has no repositories here yet`, body: '<p>Ask an administrator to add one.</p>' } : { title: `${name} is not connected yet`, body: '<p>Ask an administrator to connect it.</p>' };
  return `${connectionsOf(data).map(connection => brokenConnection(view, connection)).join('')}${repositoriesCard(view) || `<div class="card">${emptyState({ icon: 'link', ...empty })}</div>`}`;
}

/** The Connect GitHub or Connect GitLab page for `view`: how to connect while nothing is connected, then the repositories, and only the one thing to repair when something broke. */
export function forgeMarkup(view) {
  const { data } = view;
  const forge = forges[view.kind];
  if (!data) return view.error ? callout({ tone: 'danger', title: 'Unfold could not open this page', body: `<p role="alert">${escape(view.error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'forge-reload' }) }) : skeleton({ rows: 4 });
  if (data.demo) return callout({ tone: 'neutral', title: 'Demo', body: `<p>The demo connects nothing. In your own Unfold, you connect ${forge.name} here.</p>` });
  if (!data.manage) return forColleagues(view);
  const stop = blocked(view);
  if (stop) return stop;
  const connections = connectionsOf(data);
  if (!connections.length) return `${aftermath(view)}${card('forge-connect-title', forge.connectTitle, forge.form(view))}`;
  const another = view.another ? `${card('forge-connect-title', forge.another, forge.form(view))}<div class="connect-actions">${button({ label: 'Cancel', action: 'forge-another' })}</div>` : '';
  const more = !view.another && data.connections.length ? `<div class="connect-account">${button({ id: 'forge-another', label: forge.another, icon: 'plus', size: 'sm', variant: 'ghost', action: 'forge-another' })}</div>` : '';
  return `${aftermath(view)}${connections.map(connection => brokenConnection(view, connection)).join('')}${added(view)}${repositoriesCard(view)}${pickerCard(view)}${another}${connections.map(connection => accountLine(view, connection)).join('')}${more}`;
}

/** How many of `names` were added, as the toast says it. */
export const addedText = names => `${names.length === 1 ? names[0] : `${names.length} repositories`} ${plural(names.length, 'is', 'are')} added.`;
