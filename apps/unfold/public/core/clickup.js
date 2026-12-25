import { escape } from './dom.js';
import { waitNote } from './elapsed.js';
import { icon } from './icons.js';
import { badge, button, callout, connectNotOffered, connectNotServed, connectionsRefused, disclosure, emptyState, iconButton, skeleton } from './ui.js';
import { administrator } from './administrators.js';

const plural = (count, one, many) => count === 1 ? one : many;
const memberOf = data => data.connections.length === 1 && data.connections[0].account ? data.connections[0].account : 'the Unfold member';
const works = connection => connection.ploeg?.state === 'active';
const down = connection => Boolean(connection.ploeg) && !works(connection);
const listsOf = data => data.connections.flatMap(connection => connection.sources.map(source => ({ ...source, down: down(connection) })));

/** The state of the Connect ClickUp page before anything is read. */
export const freshView = () => ({ data: null, error: '', busy: '', busySince: 0, tokenError: '', replacing: '' });

function credentials(view, { label = 'New API token', submit }) {
  const { data } = view;
  const error = view.tokenError ? `<p class="field-error" id="clickup-token-error" role="alert">${escape(view.tokenError)}</p>` : '';
  if (data.method === 'oauth') return `${error}${button({ id: 'clickup-sign-in', label: 'Sign in to ClickUp', variant: 'primary', action: 'clickup-oauth', busy: view.busy === 'oauth' })}`;
  return `<form data-form="clickup-token" class="account-token"><div class="field"><label class="field-label" for="clickup-token">${escape(label)}</label><input id="clickup-token" name="token" type="password" autocomplete="off" spellcheck="false" required placeholder="pk_…" aria-describedby="clickup-token-hint${view.tokenError ? ' clickup-token-error' : ''}"${view.tokenError ? ' aria-invalid="true"' : ''}><p class="field-hint" id="clickup-token-hint">It goes into this installation’s secret store and is never shown again.</p>${error}</div>${button({ type: 'submit', label: submit, variant: 'primary', busy: view.busy === 'token' })}${view.busy === 'token' ? waitNote('ClickUp checks the token.', view.busySince) : ''}</form>`;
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
  if (!ploeg && !data.manage) return '';
  if (!ploeg) return callout({ tone: 'attention', title: 'Unfold could not check the ClickUp connection', body: '<p>Try again in a minute.</p>', actions: button({ label: 'Check again', icon: 'refresh', size: 'sm', action: 'clickup-reload' }) });
  if (ploeg.state === 'removed') return callout({ tone: 'danger', title: 'This ClickUp connection no longer exists', body: `<p>${data.manage ? 'Remove it here, then connect ClickUp again.' : `Ask ${escape(administrator())} to connect ClickUp again.`}</p>`, actions: data.manage ? button({ label: 'Remove it', size: 'sm', action: 'clickup-disconnect', data: { connection: connection.id } }) : '' });
  const title = ploeg.state === 'token_missing' ? 'Unfold’s ClickUp token is missing' : brokenTitles[ploeg.invalidReason] ?? `The ClickUp connection stopped working${ploeg.invalidReason ? ` (${ploeg.invalidReason})` : ''}`;
  const kept = 'Your Lists stay as they are, and tasks assigned in the meantime start by themselves within ten minutes.';
  const how = !data.manage ? `Ask ${administrator()} to connect ClickUp again.` : data.method === 'oauth' ? `Sign in again as the Unfold member. ${kept}` : `Make a new token as ${connection.account || 'the Unfold member'} in ClickUp and paste it here. ${kept}`;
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
  const project = source.clientProject ? button({ label: 'Project', ariaLabel: `Open the project of ${source.name}`, size: 'sm', variant: 'ghost', href: `#projects/${source.clientProject}` }) : '';
  return `<li class="connect-list"><div class="connect-list-main"><h3 class="connect-list-name">${escape(source.name)}</h3>${route}</div>${badge({ ...look, size: 'sm' })}${view.data.manage ? `<div class="connect-list-actions">${again}${project}${remove}</div>` : ''}${story}</li>`;
}

function listsCard(view) {
  const { data } = view;
  const sources = listsOf(data);
  if (!sources.length) return '';
  const start = sources.some(source => source.line.status === 'ok' && !source.down) ? `<footer class="settings-card-footer"><p class="settings-card-note">${icon('spark')}<span>To start work, assign a task in one of these Lists to <strong>${escape(memberOf(data))}</strong>.</span></p></footer>` : '';
  return `${cutOffLists(sources)}<section class="card settings-card" aria-labelledby="clickup-lists-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="clickup-lists-title">Lists</h2></div></header><ul class="connect-lists">${sources.map(source => listRow(view, source)).join('')}</ul>${start}</section>`;
}

function whatNext(view) {
  const { data } = view;
  if (!data.manage || listsOf(data).length || !data.connections.some(works)) return '';
  if (data.steps.bind === null) return callout({ tone: 'attention', title: 'Unfold could not check whether Lists can be added', body: '<p>Try again in a minute.</p>', actions: button({ label: 'Check again', icon: 'refresh', size: 'sm', action: 'clickup-reload' }) });
  if (data.steps.bind === false) return callout({ tone: 'neutral', title: 'Lists cannot be added from this screen yet', body: '<p>This installation runs a version that cannot do it. The person who installed Unfold can add Lists in its configuration.</p>' });
  return callout({ tone: 'success', title: 'ClickUp is connected', body: '<p>Make a project to choose the List agents take their tasks from.</p>', actions: button({ id: 'clickup-project', label: 'New project', size: 'sm', variant: 'primary', href: '#projects/new' }) });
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

/** The Connect ClickUp page for `view`: how to connect while nothing is connected, then the Lists, and only the one thing to repair when something broke. */
export function clickupMarkup(view) {
  const { data } = view;
  if (!data) return view.error ? callout({ tone: 'danger', title: 'Unfold could not open this page', body: `<p role="alert">${escape(view.error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'clickup-reload' }) }) : skeleton({ rows: 4 });
  if (data.demo) return callout({ tone: 'neutral', title: 'Demo', body: '<p>The demo connects nothing. In your own Unfold, you connect ClickUp here.</p>' });
  if (data.offered === false && !data.connections.length) return connectNotOffered({ name: 'ClickUp' });
  if (data.refused && data.manage) return connectionsRefused({ refused: data.refused, name: 'ClickUp', action: 'clickup-reload' });
  if (!data.connections.length && !data.manage) return `<div class="card">${emptyState({ icon: 'link', title: 'ClickUp is not connected yet', body: `<p>Ask ${escape(administrator())} to connect it.</p>` })}</div>`;
  if (!data.connections.length && data.steps.connect !== true) return connectNotServed({ name: 'ClickUp', served: data.steps.connect, action: 'clickup-reload' });
  const pending = unfinished(view);
  if (!data.connections.length) return pending || connectCard(view);
  return `${pending}${data.connections.map(connection => brokenConnection(view, connection)).join('')}${whatNext(view)}${listsCard(view)}${data.connections.map(connection => accountLine(view, connection)).join('')}`;
}
