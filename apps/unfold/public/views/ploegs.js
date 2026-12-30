import { state, onForget } from '../core/state.js';
import { api } from '../core/api.js';
import { escape, notify } from '../core/dom.js';
import { badge, button, callout, card, choices, cluster, disclosure, dl, emptyState, field, form, openRow, rows, stack } from '../components/index.js';
import { plural, relativeWords } from '../core/format.js';
import { failureOf } from '../core/failure.js';
import { refreshCounts } from '../core/counts.js';
import { keepNumbersReadable } from '../core/ploeg-numbers.js';
import { confirmAction } from './dialogs.js';
import { administers, forAdministrators, notReadYet, renderSettings } from './settings-page.js';

const fresh = () => ({ ploegs: null, error: null, busy: false, open: null });
const view = fresh();
onForget(() => Object.assign(view, fresh()));

const looks = {
  working: ['success', 'Working'],
  unchecked: ['neutral', 'Not asked yet'],
  unreachable: ['danger', 'No answer'],
  refused: ['danger', 'Refuses Unfold'],
  incompatible: ['danger', 'Does not fit'],
};
const shown = () => state.view === 'ploegs' && Boolean(state.bootstrap);
const pathOf = id => `/api/ploegs/${encodeURIComponent(id)}`;

/** What is wrong with a Ploeg and what an administrator does about it; empty while it works. */
export function ploegTrouble(ploeg) {
  if (ploeg.state === 'unreachable') return callout({ tone: 'danger', title: `${ploeg.name} gives no answer`, body: `${ploeg.release && ploeg.since ? `<p>It stopped answering ${escape(relativeWords(ploeg.since))}.</p>` : ''}<p>Its work is left out here until it answers again. The agents that run there go on.</p><p>Check that it runs and that its address is right.</p>` });
  if (ploeg.state === 'refused') return callout({ tone: 'danger', title: `${ploeg.name} does not accept the token`, body: ploeg.managed === 'screen' ? '<p>Paste the token this Ploeg knows Unfold by, and save.</p>' : '<p>Give Unfold and this Ploeg the same token in the settings of the installation.</p>' });
  if (ploeg.state === 'incompatible') return callout({ tone: 'danger', title: `This release of Unfold cannot work with ${ploeg.name}`, body: `<p>${escape(ploeg.message)}</p>` });
  return '';
}

function facts(ploeg) {
  return dl([
    ['Address', ploeg.managed === 'settings' ? `<code>${escape(ploeg.url)}</code>` : null],
    ['Release', ploeg.release ? `<span class="num">${escape(ploeg.release)}</span>` : null],
    ['Teams', ploeg.teams?.length ? escape(ploeg.teams.join(', ')) : null],
    ['Numbers of its work', ploeg.number > 1 ? `They start with <span class="num">${ploeg.number}-</span>` : null],
  ].filter(([, value]) => value !== null), { rows: true });
}

function missing({ missing: later }) {
  if (!later.length) return '';
  const list = later.map(({ name, since }) => `<li>${escape(name)} (${escape(since)})</li>`).join('');
  return disclosure({ summary: `${plural(later.length, 'feature')} it is too old for`, plain: true, body: `<p>Everything else works. Update this Ploeg when you want these too.</p><ul>${list}</ul>` });
}

function hidden({ hiddenTeams }) {
  return hiddenTeams.length ? callout({ tone: 'attention', title: 'Another Ploeg has a Team of the same name', body: `<p>Unfold leaves ${escape(hiddenTeams.join(', '))} of this Ploeg out. Give the Team another name in one of the two.</p>` }) : '';
}

function shared({ id, teams, sharedTeams, hiddenTeams }) {
  const names = [...new Set([...teams ?? [], ...sharedTeams])].filter(name => !hiddenTeams.includes(name));
  if (!names.length) return '';
  return choices({ name: 'sharedTeams', id: `ploeg-teams-${id}`, legend: 'Teams everybody may use', hint: 'Administrators can use every Team.', multiple: true, value: sharedTeams, options: names.map(name => ({ value: name, label: name })) });
}

function editing(ploeg) {
  if (ploeg.managed === 'settings') return '<p class="muted">This Ploeg is in the settings of the installation. Change it there.</p>';
  const { id, name, url } = ploeg;
  return form({ name: 'ploeg-change', data: { id }, fields: [
    field({ id: `ploeg-name-${id}`, name: 'name', label: 'Name', value: name, required: true, maxlength: 60, width: 'md' }),
    field({ id: `ploeg-url-${id}`, name: 'url', label: 'Address', type: 'url', value: url, required: true, maxlength: 2048 }),
    field({ id: `ploeg-token-${id}`, name: 'token', label: 'New token', type: 'password', autocomplete: 'off', spellcheck: false, optional: true, hint: 'Leave it empty to keep the one Unfold has.' }),
    shared(ploeg),
  ].filter(Boolean), actions: [
    button({ label: 'Save', variant: 'primary', type: 'submit' }),
    button({ label: 'Disconnect', variant: 'danger-ghost', action: 'ploeg-disconnect', data: { id, name }, ariaLabel: `Disconnect ${name}` }),
  ] });
}

function ploegRow(ploeg) {
  const [tone, label] = looks[ploeg.state];
  const trouble = ploegTrouble(ploeg);
  return openRow({ id: `ploeg-${ploeg.id}`, title: ploeg.name, badge: badge({ tone, label, size: 'sm' }), text: ploeg.release ?? ploeg.url, body: stack([trouble, hidden(ploeg), facts(ploeg), missing(ploeg), editing(ploeg)].filter(Boolean)), open: view.open === ploeg.id || Boolean(trouble) });
}

function connectCard() {
  return card({ id: 'ploeg-connect', title: view.ploegs.length ? 'Connect another Ploeg' : 'Connect a Ploeg', body: form({ name: 'ploeg-connect', fields: [
    field({ id: 'ploeg-name', name: 'name', label: 'Name', required: true, maxlength: 60, width: 'md', hint: 'What people here call it, such as the place where it runs.' }),
    field({ id: 'ploeg-url', name: 'url', label: 'Address', type: 'url', required: true, maxlength: 2048, placeholder: 'https://ploeg.example.com', hint: 'Where Unfold’s server reaches it. An address inside your network is fine.' }),
    field({ id: 'ploeg-token', name: 'token', label: 'Token', type: 'password', autocomplete: 'off', spellcheck: false, required: true, hint: 'The operator token this Ploeg knows Unfold by. Whoever runs it has that. Unfold stores it encrypted and never shows it again.' }),
  ], actions: button({ label: 'Connect', icon: 'link', variant: 'primary', type: 'submit' }) }) });
}

function content() {
  if (!administers()) return forAdministrators('Administrators connect Ploegs', 'Ask an administrator to connect another Ploeg.');
  if (!view.ploegs) return notReadYet({ error: view.error, title: 'Could not read the Ploegs', retry: 'ploegs-retry' });
  if (state.bootstrap.mode === 'demo') return callout({ title: 'The demo connects to no Ploeg', body: '<p>It shows made-up work. In your own Unfold you connect Ploegs here.</p>' });
  const empty = emptyState({ icon: 'link', title: 'No Ploeg yet', body: '<p>Ploeg runs the agents. Until one is connected you can prepare projects here, but start no work.</p>', compact: true });
  return [
    card({ id: 'ploegs', title: 'Ploegs', count: view.ploegs.length || null, subtitle: 'Each may be of another release, and may be away. The others go on.', flush: true, body: view.ploegs.length ? rows(view.ploegs.map(ploegRow)) : empty }),
    connectCard(),
  ];
}

function render() {
  const actions = administers() && view.ploegs?.length ? button({ id: 'ploegs-check', label: view.busy ? 'Checking…' : 'Check again', icon: 'refresh', size: 'sm', action: 'ploegs-check', busy: view.busy }) : '';
  renderSettings(content(), { title: 'Ploegs', subtitle: 'Which Ploegs run the work you see here.', actions });
}
const show = () => { if (shown()) render(); };

async function load() {
  view.error = null;
  try { view.ploegs = (await api('/api/ploegs')).ploegs; }
  catch (error) { if (error.status !== 401) view.error = failureOf(error); }
  show();
}

async function enter() {
  state.view = 'ploegs';
  render();
  if (administers()) await load();
}

async function changed(id) {
  view.open = id;
  await load();
  if (view.ploegs?.some(ploeg => ploeg.number > 1)) keepNumbersReadable();
  refreshCounts().catch(() => {});
}
const said = ploeg => ploeg.state === 'working' ? `${ploeg.name} is connected.` : `${ploeg.name} is saved, but Unfold cannot use it yet.`;

async function connect({ name, url, token }) {
  const { ploeg } = await api('/api/ploegs', { method: 'POST', body: JSON.stringify({ name, url, token }) });
  await changed(ploeg.id);
  notify(said(ploeg), ploeg.state !== 'working');
}

async function change({ name, url, token }, form) {
  const { id } = form.dataset;
  const sharedTeams = form.querySelector('[name="sharedTeams"]') ? new FormData(form).getAll('sharedTeams') : undefined;
  const { ploeg } = await api(pathOf(id), { method: 'PATCH', body: JSON.stringify({ name, url, sharedTeams, ...(token ? { token } : {}) }) });
  await changed(id);
  notify(ploeg.state === 'working' ? `${ploeg.name} is saved.` : said(ploeg), ploeg.state !== 'working');
}

async function checkAgain() {
  view.busy = true; show();
  try { view.ploegs = (await api('/api/ploegs/check', { method: 'POST', body: '{}' })).ploegs; }
  finally { view.busy = false; show(); }
  refreshCounts().catch(() => {});
}

function disconnect({ dataset: { id, name } }) {
  confirmAction(`Disconnect ${name}?`, 'Unfold forgets its token and no longer shows its work. The agents there go on. Connect it again at the same address and everything is back.', 'Disconnect', async () => {
    await api(pathOf(id), { method: 'DELETE' });
    await changed(null);
    notify(`${name} is disconnected.`);
  }, { tone: 'danger', dismiss: 'Keep it' });
}

/** Ploegs (`#settings/ploegs`, administrators): the Ploegs this Unfold works with, how each is, and connecting, changing and disconnecting them. */
export default {
  id: 'ploegs',
  match: hash => hash === 'settings/ploegs' ? {} : null,
  enter,
  render,
  actions: {
    'ploegs-retry': () => { view.error = null; render(); return load(); },
    'ploegs-check': checkAgain,
    'ploeg-disconnect': disconnect,
  },
  forms: { 'ploeg-connect': connect, 'ploeg-change': change },
};
