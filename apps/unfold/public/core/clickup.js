import { escape } from './dom.js';
import { icon } from './icons.js';
import { badge, button, callout, connectionsRefused, disclosure, emptyState, iconButton, skeleton } from './ui.js';

const plural = (count, one, many) => count === 1 ? one : many;
const nameOf = scope => scope.untrusted?.name || scope.id;
const memberOf = data => data.connections.length === 1 && data.connections[0].account ? data.connections[0].account : 'the Unfold member';
const works = connection => connection.ploeg?.state === 'active';
const down = connection => Boolean(connection.ploeg) && !works(connection);
const listsOf = data => data.connections.flatMap(connection => connection.sources.map(source => ({ ...source, down: down(connection) })));
const copyLinkHint = 'In ClickUp, open the ⋯ menu next to the List and choose Copy link.';

/** The start of the Add a List form: nothing chosen, the picker at the top of ClickUp. */
export const freshForm = () => ({ open: false, map: null, error: '', problems: [], level: null, trail: [], levelError: '', typing: false, typed: '', connection: '', list: '', listName: '', repository: '', team: '', allow: [] });

/** The state of the Connect ClickUp page before anything is read. */
export const freshView = () => ({ data: null, error: '', busy: '', tokenError: '', replacing: '', form: freshForm() });

/** The id of the ClickUp List that a pasted link or id names, or an empty string when it names none. */
export function listIdFrom(text) {
  const value = String(text ?? '').trim();
  if (/^\d{3,20}$/.test(value)) return value;
  return (/\/li\/(\d{3,20})(?:[/?#]|$)/.exec(value) ?? /\/6-(\d{3,20})-\d+(?:[/?#]|$)/.exec(value))?.[1] ?? '';
}

/** Whether a person typed something that names no List. */
export const leadsNowhere = typed => Boolean(typed) && !listIdFrom(typed);

/** The only place to go on a level that offers nothing to choose and one container to open, so the picker opens it itself. */
export function onlyWayDown(level) {
  const [scope, ...others] = level?.scopes ?? [];
  return scope && !others.length && !level.nextCursor && scope.browsable && !scope.bindable ? scope : null;
}

/** Fills in every choice of the Add a List form that has one possible answer. */
export function withOnlyChoices(form, data) {
  const teams = (form.map?.teams ?? []).filter(team => team.bindable);
  const repositories = form.map?.repositories ?? [];
  const usable = data.connections.filter(works);
  return {
    ...form,
    connection: form.connection || usable[0]?.id || '',
    repository: form.repository || (repositories.length === 1 ? repositories[0].key : ''),
    team: form.team || (teams.length === 1 ? teams[0].id : ''),
  };
}

function credentials(view, { label = 'New API token', submit }) {
  const { data } = view;
  const error = view.tokenError ? `<p class="field-error" id="clickup-token-error" role="alert">${escape(view.tokenError)}</p>` : '';
  if (data.method === 'oauth') return `${error}${button({ id: 'clickup-sign-in', label: 'Sign in to ClickUp', variant: 'primary', action: 'clickup-oauth', busy: view.busy === 'oauth' })}`;
  return `<form data-form="clickup-token" class="account-token"><div class="field"><label class="field-label" for="clickup-token">${escape(label)}</label><input id="clickup-token" name="token" type="password" autocomplete="off" spellcheck="false" required placeholder="pk_…" aria-describedby="clickup-token-hint${view.tokenError ? ' clickup-token-error' : ''}"${view.tokenError ? ' aria-invalid="true"' : ''}><p class="field-hint" id="clickup-token-hint">It goes into this installation’s secret store and is never shown again.</p>${error}</div>${button({ type: 'submit', label: submit, variant: 'primary', busy: view.busy === 'token' })}</form>`;
}

function guideSteps(guide) {
  return `<ol class="connect-steps">${guide.steps.map(step => `<li>${escape(step)}</li>`).join('')}</ol>`;
}

function connectCard(view) {
  const { guide } = view.data;
  if (!guide) return '';
  const why = disclosure({ summary: 'Why does Unfold need its own member?', plain: true, body: `<p>${escape(guide.why)} <a href="${escape(guide.docs)}" target="_blank" rel="noopener noreferrer">ClickUp’s page about tokens</a></p>` });
  return `<section class="card settings-card" aria-labelledby="clickup-connect-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="clickup-connect-title">Make a ClickUp member for Unfold</h2></div></header><div class="card-body connect-body">${guideSteps(guide)}${credentials(view, { label: 'API token of the new member', submit: 'Connect' })}${why}</div></section>`;
}

function unfinished(view) {
  return view.data.unrecorded.map(entry => callout({
    tone: 'attention', title: `The connection of ${entry.account || 'a ClickUp member'} is not finished`,
    body: '<p>ClickUp accepted it, but Unfold did not get to save it.</p>',
    actions: `${button({ label: 'Finish connecting', size: 'sm', variant: 'primary', action: 'clickup-adopt', data: { connection: entry.id }, busy: view.busy === `adopt-${entry.id}` })}${button({ label: 'Discard', size: 'sm', action: 'clickup-forget', data: { connection: entry.id } })}`,
  })).join('');
}

const brokenTitles = { credential_refused: 'ClickUp no longer accepts Unfold’s token', refresh_failed: 'ClickUp signed Unfold out', scopes_insufficient: 'Unfold’s ClickUp sign-in lacks a permission', account_changed: 'The token belongs to another ClickUp member now' };

function brokenConnection(view, connection) {
  const { data } = view;
  const { ploeg } = connection;
  if (works(connection)) return '';
  if (!ploeg) return callout({ tone: 'attention', title: 'Unfold could not check the ClickUp connection', body: '<p>Try again in a minute.</p>', actions: button({ label: 'Check again', icon: 'refresh', size: 'sm', action: 'clickup-reload' }) });
  if (ploeg.state === 'removed') return callout({ tone: 'danger', title: 'This ClickUp connection no longer exists', body: `<p>${data.manage ? 'Remove it here, then connect ClickUp again.' : 'Ask an administrator to connect ClickUp again.'}</p>`, actions: data.manage ? button({ label: 'Remove it', size: 'sm', action: 'clickup-disconnect', data: { connection: connection.id } }) : '' });
  const title = ploeg.state === 'token_missing' ? 'Unfold’s ClickUp token is missing' : brokenTitles[ploeg.invalidReason] ?? `The ClickUp connection stopped working${ploeg.invalidReason ? ` (${ploeg.invalidReason})` : ''}`;
  const how = !data.manage ? 'Ask an administrator to connect ClickUp again.' : data.method === 'oauth' ? 'Sign in again as the Unfold member. Your Lists stay as they are.' : `Make a new token as ${connection.account || 'the Unfold member'} in ClickUp and paste it here. Your Lists stay as they are.`;
  return callout({ tone: 'danger', title, body: `<p>${escape(how)}</p>${data.manage ? credentials(view, { submit: 'Reconnect' }) : ''}` });
}

const isCutOff = source => !source.down && source.line.reason === 'target_unavailable';

function cutOffLists(sources) {
  const groups = Map.groupBy(sources.filter(isCutOff), source => source.line.action?.href ?? '');
  return [...groups.values()].map(group => {
    const [{ line, name }] = group;
    const title = group.length === 1 ? `${name} stopped, because Unfold cannot reach its repository` : `${group.length} Lists stopped, because Unfold cannot reach their repositories`;
    const repair = line.action ? `Repair the connection and ${plural(group.length, 'the List starts', 'they start')} working again by ${plural(group.length, 'itself', 'themselves')}.` : line.fix;
    return callout({ tone: 'danger', title, body: `<p>${escape(repair)}</p>`, actions: line.action?.href ? button({ label: line.action.label, href: line.action.href, size: 'sm', variant: 'primary' }) : '' });
  }).join('');
}

function listState(source) {
  if (source.down) return { tone: 'neutral', label: 'Paused' };
  if (source.line.configured) return { tone: 'neutral', label: 'Set by the installation' };
  if (source.line.reason === 'awaiting_webhook') return { tone: 'attention', label: 'Waiting for ClickUp' };
  return { ok: { tone: 'success', label: 'Works' }, problem: { tone: 'danger', label: 'Stopped' }, pending: { tone: 'neutral', label: 'Not linked' } }[source.line.status] ?? { tone: 'neutral', label: 'Unknown' };
}

function listRow(view, source) {
  const { line, binding } = source;
  const look = listState(source);
  const more = binding?.allow.length ? ` and ${binding.allow.length} more` : '';
  const route = binding ? `<p class="connect-list-route">${escape(`${binding.target.owner}/${binding.target.repo}${more} · Team ${binding.team}`)}</p>` : '';
  const healthy = line.status === 'ok' && !line.configured;
  const story = healthy || source.down || isCutOff(source) ? '' : `<p class="connect-list-note">${escape(line.text)}${line.fix ? ` ${escape(line.fix)}` : ''}</p>`;
  const again = line.action?.kind === 'refresh' ? button({ id: `clickup-check-${source.id}`, label: 'Check again', icon: 'refresh', size: 'sm', action: 'clickup-check', data: { source: source.id }, busy: view.busy === `check-${source.id}` }) : '';
  const remove = iconButton({ icon: 'trash', label: `Remove ${source.name}`, size: 'sm', action: 'clickup-unbind', data: { source: source.id } });
  return `<li class="connect-list"><div class="connect-list-main"><h3 class="connect-list-name">${escape(source.name)}</h3>${route}</div>${badge({ ...look, size: 'sm' })}${view.data.manage ? `<div class="connect-list-actions">${again}${remove}</div>` : ''}${story}</li>`;
}

function listsCard(view) {
  const { data, form } = view;
  const sources = listsOf(data);
  if (!sources.length) return '';
  const canAdd = data.manage && data.steps.bind === true && data.connections.some(works) && !form.open;
  const add = canAdd ? button({ id: 'clickup-add', label: 'Add a List', icon: 'plus', size: 'sm', action: 'clickup-add' }) : '';
  const start = sources.some(source => source.line.status === 'ok' && !source.down) ? `<footer class="settings-card-footer"><p class="settings-card-note">${icon('spark')}<span>To start work, assign a task in one of these Lists to <strong>${escape(memberOf(data))}</strong>.</span></p></footer>` : '';
  return `${cutOffLists(sources)}<section class="card settings-card" aria-labelledby="clickup-lists-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="clickup-lists-title">Lists</h2></div>${add ? `<div class="card-actions">${add}</div>` : ''}</header><ul class="connect-lists">${sources.map(source => listRow(view, source)).join('')}</ul>${start}</section>`;
}

function trail(form) {
  const steps = [{ name: 'ClickUp', skipped: form.trail[0]?.skipped }, ...form.trail];
  const last = steps.length - 1;
  if (!last) return '';
  return `<nav class="scope-trail" aria-label="Where in ClickUp">${steps.map((step, depth) => depth === last ? `<span aria-current="location">${escape(step.name)}</span>` : steps[depth + 1].skipped ? `<span>${escape(step.name)}</span>` : button({ label: step.name, size: 'xs', variant: 'ghost', action: 'clickup-level', data: { depth } })).join(icon('chevron'))}</nav>`;
}

function scopeRow(scope, added) {
  const name = nameOf(scope);
  if (scope.bindable && added.has(scope.id)) return `<li><span class="scope-row" data-added>${icon('list')}<span class="scope-name">${escape(name)}</span><span class="scope-note">Added already</span></span></li>`;
  if (scope.bindable) return `<li><button type="button" class="scope-row" data-action="clickup-pick" data-id="${escape(scope.id)}" data-name="${escape(name)}">${icon('list')}<span class="scope-name">${escape(name)}</span></button></li>`;
  return `<li><button type="button" class="scope-row" data-action="clickup-open" data-ref="${escape(scope.ref)}" data-name="${escape(name)}"${scope.browsable ? '' : ' disabled'}>${icon('folder')}<span class="scope-name">${escape(name)}</span>${icon('chevron')}</button></li>`;
}

function picker(form, sources) {
  const { level } = form;
  if (!level) return `<div class="scope-picker" aria-busy="true">${trail(form)}${skeleton({ rows: 3 })}</div>`;
  const added = new Set(sources.map(source => source.project));
  const rows = level.scopes.length ? `<ul class="scope-list">${level.scopes.map(scope => scopeRow(scope, added)).join('')}</ul>` : '<p class="scope-empty">There is nothing here that the Unfold member can see. Share the List with it in ClickUp, then look again.</p>';
  const more = level.nextCursor ? button({ id: 'clickup-more', label: 'Show more', size: 'sm', variant: 'ghost', action: 'clickup-more' }) : '';
  return `<div class="scope-picker" id="clickup-picker" tabindex="-1" role="group" aria-labelledby="clickup-list-label">${trail(form)}${rows}${more}</div>`;
}

function listField(view) {
  const { form, data } = view;
  const label = '<span class="field-label" id="clickup-list-label">List</span>';
  if (form.list) return `<div class="field">${label}<p class="scope-chosen">${icon('check')}<span>${escape(form.listName || `List ${form.list}`)}</span>${button({ id: 'clickup-change', label: 'Change', size: 'sm', variant: 'ghost', ariaLabel: 'Change the List', action: 'clickup-change' })}</p></div>`;
  const canPick = data.steps.lists === true && !form.levelError;
  if (form.typing || !canPick) {
    const back = canPick ? button({ label: 'Choose from ClickUp instead', size: 'sm', variant: 'ghost', action: 'clickup-browse' }) : '';
    return `<div class="field">${form.levelError ? `<p class="field-hint">${escape(form.levelError)}</p>` : ''}<label class="field-label" for="clickup-link">Link to the List</label><input id="clickup-link" data-clickup-link value="${escape(form.typed)}" autocomplete="off" spellcheck="false" placeholder="https://app.clickup.com/…" aria-describedby="clickup-link-hint"><p class="field-error" id="clickup-link-error" role="alert"${leadsNowhere(form.typed) ? '' : ' hidden'}>That link does not lead to a List.</p><p class="field-hint" id="clickup-link-hint">${copyLinkHint}</p>${back}</div>`;
  }
  return `<div class="field">${label}${picker(form, listsOf(data))}${button({ label: 'Paste a link instead', size: 'sm', variant: 'ghost', action: 'clickup-type' })}</div>`;
}

const select = (id, name, label, placeholder, options, hint = '') => `<div class="field"><label class="field-label" for="${id}">${label}</label><select id="${id}" data-clickup-field="${name}"${hint ? ` aria-describedby="${id}-hint"` : ''}>${placeholder ? `<option value="">${placeholder}</option>` : ''}${options}</select>${hint ? `<p class="field-hint" id="${id}-hint">${hint}</p>` : ''}</div>`;
const option = (value, label, chosen) => `<option value="${escape(value)}"${value === chosen ? ' selected' : ''}>${escape(label)}</option>`;

/** Whether the Add a List form names everything Ploeg needs. */
export const formReady = form => Boolean(form.connection && (form.list || listIdFrom(form.typed)) && form.repository && form.team);

function cannotAdd(form) {
  const { repositories, teams, waiting } = form.map;
  if (!repositories.length) return callout({ tone: 'attention', title: waiting.length ? 'No repository is ready yet' : 'Connect a repository first', body: `<p>${escape(waiting.length ? `Merge the readiness pull request of ${waiting.join(', ')}. After that you can add a List here.` : 'Unfold needs a repository to open pull requests in before a List can send it work.')}</p>`, actions: button({ label: 'Open Connections', href: '#settings/connections', size: 'sm', variant: 'primary' }) });
  if (!teams.length) return callout({ tone: 'attention', title: 'This installation has no Team of agents yet', body: '<p>The person who installed Unfold adds one. After that you can add a List here.</p>' });
  if (!teams.some(team => team.bindable)) return callout({ tone: 'attention', title: 'No Team has a spending limit yet', body: '<p>Unfold only sends work to a Team that cannot overspend. The person who installed Unfold sets the limit.</p>' });
  return '';
}

function formBody(view) {
  const { form, data } = view;
  if (form.error && !form.map) return callout({ tone: 'danger', title: 'Unfold could not read your repositories', body: `<p role="alert">${escape(form.error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'clickup-add' }) });
  if (!form.map) return skeleton({ rows: 3 });
  const blocked = cannotAdd(form);
  if (blocked) return blocked;
  const { repositories, teams } = form.map;
  const usable = data.connections.filter(works);
  const account = usable.length > 1 ? select('clickup-connection', 'connection', 'ClickUp member', '', usable.map(entry => option(entry.id, entry.account || entry.id, form.connection)).join('')) : '';
  const repository = select('clickup-repository', 'repository', 'Repository', repositories.length > 1 ? 'Choose a repository' : '', repositories.map(entry => option(entry.key, entry.name, form.repository)).join(''), 'Unfold opens its pull requests here.');
  const team = teams.length > 1 ? select('clickup-team', 'team', 'Team', 'Choose a Team', teams.filter(entry => entry.bindable).map(entry => option(entry.id, entry.id, form.team)).join(''), 'The agents that do the work.') : '';
  const others = repositories.filter(entry => entry.key !== form.repository);
  const allow = form.repository && others.length ? disclosure({ id: 'clickup-allow', summary: 'Tasks in this List also touch other repositories', plain: true, open: form.allow.length > 0, body: `<fieldset class="connect-allow"><legend class="field-hint">A task goes to one of these when it carries the label repo: with the repository’s name.</legend>${others.map(entry => `<label><input type="checkbox" data-clickup-allow value="${escape(entry.key)}"${form.allow.includes(entry.key) ? ' checked' : ''}> ${escape(entry.name)}</label>`).join('')}</fieldset>` }) : '';
  const problems = form.problems.length || form.error ? callout({ tone: 'danger', title: 'This List could not be added', body: `<div role="alert">${form.error ? `<p>${escape(form.error)}</p>` : ''}${form.problems.map(text => `<p>${escape(text)}</p>`).join('')}</div>` }) : '';
  const cancel = listsOf(data).length ? button({ label: 'Cancel', action: 'clickup-cancel' }) : '';
  return `${account}${listField(view)}${repository}${team}${allow}${problems}<div class="connect-actions">${button({ id: 'clickup-bind', label: 'Add List', variant: 'primary', action: 'clickup-bind', disabled: !formReady(form), busy: view.busy === 'bind' })}${cancel}</div>`;
}

function addCard(view) {
  const { data, form } = view;
  if (!data.manage || !data.connections.some(works)) return '';
  if (data.steps.bind === null) return callout({ tone: 'attention', title: 'Unfold could not check whether Lists can be added', body: '<p>Try again in a minute.</p>', actions: button({ label: 'Check again', icon: 'refresh', size: 'sm', action: 'clickup-reload' }) });
  if (data.steps.bind === false) return callout({ tone: 'neutral', title: 'Lists cannot be added from this screen yet', body: '<p>This installation runs a version that cannot do it. The person who installed Unfold can add Lists in its configuration.</p>' });
  if (!form.open) return '';
  return `<section class="card settings-card" aria-labelledby="clickup-form-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="clickup-form-title" tabindex="-1">${listsOf(data).length ? 'Add a List' : 'Choose your first List'}</h2><p class="card-subtitle">Unfold takes its tasks from this List.</p></div></header><div class="card-body connect-body">${formBody(view)}</div></section>`;
}

function accountLine(view, connection) {
  const { data } = view;
  if (!data.manage) return '';
  const broken = !works(connection);
  const signInAgain = button({ label: 'Sign in again', size: 'sm', variant: 'ghost', action: 'clickup-oauth' });
  const replaceToken = button({ label: 'Replace the token', size: 'sm', variant: 'ghost', action: 'clickup-replace', data: { connection: connection.id } });
  const replace = broken ? '' : data.method === 'oauth' ? signInAgain : replaceToken;
  const disconnect = connection.ploeg?.state === 'removed' ? '' : button({ label: 'Disconnect', size: 'sm', variant: 'ghost', action: 'clickup-disconnect', data: { connection: connection.id } });
  const form = !broken && view.replacing === connection.id ? `<div class="connect-replace">${credentials(view, { submit: 'Save the token' })}</div>` : '';
  return `<div class="connect-account"><p>${broken ? 'ClickUp member' : 'Connected as'} <strong>${escape(connection.account || connection.id)}</strong></p>${replace}${disconnect}${form}</div>`;
}

function notServed(step) {
  if (step === null) return callout({ tone: 'attention', title: 'Unfold could not check whether ClickUp can be connected', body: '<p>Try again in a minute.</p>', actions: button({ label: 'Check again', icon: 'refresh', size: 'sm', action: 'clickup-reload' }) });
  return callout({ tone: 'neutral', title: 'ClickUp cannot be connected from this screen yet', body: '<p>This installation runs a version that cannot do it. The person who installed Unfold can connect ClickUp in its configuration.</p>', actions: button({ label: 'Open Connections', href: '#settings/connections', size: 'sm' }) });
}

/** The Connect ClickUp page for `view`: how to connect while nothing is connected, then the Lists, and only the one thing to repair when something broke. */
export function clickupMarkup(view) {
  const { data } = view;
  if (!data) return view.error ? callout({ tone: 'danger', title: 'Unfold could not open this page', body: `<p role="alert">${escape(view.error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'clickup-reload' }) }) : skeleton({ rows: 4 });
  if (data.demo) return callout({ tone: 'neutral', title: 'Demo', body: '<p>The demo connects nothing. In your own Unfold, you connect ClickUp here.</p>' });
  if (data.refused) return connectionsRefused({ refused: data.refused, name: 'ClickUp', action: 'clickup-reload' });
  if (!data.connections.length && !data.manage) return `<div class="card">${emptyState({ icon: 'link', title: 'ClickUp is not connected yet', body: '<p>Ask an administrator to connect it.</p>' })}</div>`;
  if (!data.connections.length && data.steps.connect !== true) return notServed(data.steps.connect);
  const pending = unfinished(view);
  if (!data.connections.length) return pending || connectCard(view);
  return `${pending}${data.connections.map(connection => brokenConnection(view, connection)).join('')}${listsCard(view)}${addCard(view)}${data.connections.map(connection => accountLine(view, connection)).join('')}`;
}
