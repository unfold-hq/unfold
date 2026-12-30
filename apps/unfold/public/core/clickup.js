import { escape } from './dom.js';
import { waitNote } from './elapsed.js';
import { icon } from './icons.js';
import { button, callout, card, connectNotOffered, connectNotServed, connectionsRefused, disclosure, emptyState, field, form, guidedSteps, iconButton, note, row, rows, skeleton, stack } from '../components/index.js';
import { howItStands } from './check-row.js';
import { administrator } from './administrators.js';

const plural = (count, one, many) => count === 1 ? one : many;
const memberOf = data => data.connections.length === 1 && data.connections[0].account ? data.connections[0].account : 'the Unfold member';
const works = connection => connection.ploeg?.state === 'active';
const down = connection => Boolean(connection.ploeg) && !works(connection);
const listsOf = data => data.connections.flatMap(connection => connection.sources.map(source => ({ ...source, down: down(connection) })));

/** The state of the Connect ClickUp page before anything is read. */
export const freshView = () => ({ data: null, error: '', busy: '', busySince: 0, tokenError: '', replacing: '' });

function credentials(view, { label = 'New API token', submit }) {
  const { data, tokenError } = view;
  if (data.method === 'oauth') return `${tokenError ? callout({ tone: 'danger', title: tokenError }) : ''}${button({ id: 'clickup-sign-in', label: 'Sign in to ClickUp', variant: 'primary', action: 'clickup-oauth', busy: view.busy === 'oauth' })}`;
  const token = field({ id: 'clickup-token', name: 'token', label, type: 'password', autocomplete: 'off', spellcheck: false, required: true, placeholder: 'pk_…', hint: 'It goes into this installation’s secret store and is never shown again.', error: tokenError });
  return form({ name: 'clickup-token', fields: [token], actions: [button({ type: 'submit', label: submit, variant: 'primary', busy: view.busy === 'token' })], noteHtml: view.busy === 'token' ? waitNote('ClickUp checks the token.', view.busySince) : '' });
}

function connectCard(view) {
  const { guide } = view.data;
  if (!guide) return '';
  const why = disclosure({ summary: 'Why does Unfold need its own member?', plain: true, body: `<p>${escape(guide.why)} <a href="${escape(guide.docs)}" target="_blank" rel="noopener noreferrer">ClickUp’s page about tokens</a></p>` });
  return card({ id: 'clickup-connect', title: 'Make a ClickUp member for Unfold', body: stack([guidedSteps(guide.steps.map(title => ({ title })), { all: true }), credentials(view, { label: 'API token of the new member', submit: 'Connect' }), why]) });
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
  const more = binding?.allow.length ? ` and ${binding.allow.length} more` : '';
  const route = binding ? `${binding.target.owner}/${binding.target.repo}${more} · Team ${binding.team}` : '';
  const quiet = (line.status === 'ok' && !line.configured) || source.down || isCutOff(source);
  const again = line.action?.kind === 'refresh' ? button({ id: `clickup-check-${source.id}`, label: 'Check again', icon: 'refresh', size: 'sm', action: 'clickup-check', data: { source: source.id }, busy: view.busy === `check-${source.id}` }) : '';
  const project = source.clientProject ? button({ label: 'Project', ariaLabel: `Open the project of ${source.name}`, size: 'sm', variant: 'ghost', href: `#projects/${source.clientProject}` }) : '';
  const remove = iconButton({ icon: 'trash', label: `Remove ${source.name}`, size: 'sm', action: 'clickup-unbind', data: { source: source.id } });
  return row({ level: 3, title: source.name, text: route, ...howItStands(listState(source)), controls: view.data.manage ? `${again}${project}${remove}` : '', extra: quiet ? '' : `<p>${escape([line.text, line.fix].filter(Boolean).join(' '))}</p>` });
}

function listsCard(view) {
  const { data } = view;
  const sources = listsOf(data);
  if (!sources.length) return '';
  const start = sources.some(source => source.line.status === 'ok' && !source.down) ? note({ icon: 'spark', html: `To start work, assign a task in one of these Lists to <strong>${escape(memberOf(data))}</strong>.` }) : '';
  return `${cutOffLists(sources)}${card({ id: 'clickup-lists', title: 'Lists', flush: true, body: rows(sources.map(source => listRow(view, source))) })}${start}`;
}

function whatNext(view) {
  const { data } = view;
  if (!data.manage || listsOf(data).length || !data.connections.some(works)) return '';
  if (data.steps.bind === null) return callout({ tone: 'attention', title: 'Unfold could not check whether Lists can be added', body: '<p>Try again in a minute.</p>', actions: button({ label: 'Check again', icon: 'refresh', size: 'sm', action: 'clickup-reload' }) });
  if (data.steps.bind === false) return callout({ tone: 'neutral', title: 'Lists cannot be added from this screen yet', body: '<p>This installation runs a version that cannot do it. The person who installed Unfold can add Lists in its configuration.</p>' });
  return callout({ tone: 'success', title: 'ClickUp is connected', body: '<p>Make a project to choose the List agents take their tasks from.</p>', actions: button({ id: 'clickup-project', label: 'New project', size: 'sm', variant: 'primary', href: '#projects/new' }) });
}

function accountRow(view, connection) {
  const { data } = view;
  const broken = !works(connection);
  const change = data.method === 'oauth' ? button({ label: 'Sign in again', size: 'sm', variant: 'ghost', action: 'clickup-oauth' }) : button({ label: 'Replace the token', size: 'sm', variant: 'ghost', action: 'clickup-replace', data: { connection: connection.id } });
  const disconnect = connection.ploeg?.state === 'removed' ? '' : button({ label: 'Disconnect', size: 'sm', variant: 'ghost', action: 'clickup-disconnect', data: { connection: connection.id } });
  const replacing = !broken && view.replacing === connection.id ? credentials(view, { submit: 'Save the token' }) : '';
  return row({ level: 3, title: connection.account || connection.id, text: broken ? 'The ClickUp member Unfold works as, once it is connected again.' : 'The ClickUp member Unfold works as.', controls: `${broken ? '' : change}${disconnect}`, extra: replacing });
}

const accountsCard = view => view.data.manage ? card({ id: 'clickup-accounts', title: 'Connected as', flush: true, body: rows(view.data.connections.map(connection => accountRow(view, connection))) }) : '';

/** The Connect ClickUp page for `view`: how to connect while nothing is connected, then the Lists, and only the one thing to repair when something broke. */
export function clickupMarkup(view) {
  const { data } = view;
  if (!data) return view.error ? callout({ tone: 'danger', title: 'Unfold could not open this page', body: `<p role="alert">${escape(view.error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'clickup-reload' }) }) : skeleton({ rows: 4 });
  if (data.demo) return callout({ tone: 'neutral', title: 'Demo', body: '<p>The demo connects nothing. In your own Unfold, you connect ClickUp here.</p>' });
  if (data.offered === false && !data.connections.length) return connectNotOffered({ name: 'ClickUp' });
  if (data.refused && data.manage) return connectionsRefused({ refused: data.refused, name: 'ClickUp', action: 'clickup-reload' });
  if (!data.connections.length && !data.manage) return card({ body: emptyState({ icon: 'link', title: 'ClickUp is not connected yet', body: `<p>Ask ${escape(administrator())} to connect it.</p>` }) });
  if (!data.connections.length && data.steps.connect !== true) return connectNotServed({ name: 'ClickUp', served: data.steps.connect, action: 'clickup-reload' });
  const pending = unfinished(view);
  if (!data.connections.length) return pending || connectCard(view);
  return `${pending}${data.connections.map(connection => brokenConnection(view, connection)).join('')}${whatNext(view)}${listsCard(view)}${accountsCard(view)}`;
}
