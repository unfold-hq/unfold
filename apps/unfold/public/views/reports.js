import { state, onForget, disconnect } from '../core/state.js';
import { api } from '../core/api.js';
import { $, announce, escape, notify, renderHtml } from '../core/dom.js';
import { live } from '../core/live.js';
import { refreshReports } from '../core/report-follow.js';
import { openSections } from '../core/folds.js';
import { claudeCodePrompt, workBrief, workPicture } from '../core/report-looks.js';
import { emptyState, page, skeleton } from '../core/ui.js';
import { reportsPage } from '../screens/reports/list.js';
import { reportPage } from '../screens/reports/report.js';
import { shell } from '../shell.js';
import { canStartWork, startWorkFrom } from './start-work.js';

const refreshEvery = 30_000;
const empty = () => ({ id: null, reports: null, target: null, ticket: null, unknown: false, error: '', answers: {}, answerError: '', busy: false });
const view = empty();
onForget(() => Object.assign(view, empty()));

const shown = () => state.view === 'reports';
const chosen = () => view.reports?.find(report => report.id === view.id) ?? (view.ticket?.id === view.id ? view.ticket : null);
const administrator = () => state.bootstrap?.user?.role === 'admin';

function render() {
  const report = chosen();
  if (view.id && report) {
    const markup = reportPage(report, { canStart: canStartWork(), target: view.target, answer: view.answers[report.id] ?? '', error: view.answerError, busy: view.busy });
    const from = { label: report.mine ? 'Your report' : `From ${report.reporter}` };
    return renderHtml(shell(markup, administrator()
      ? { title: report.title, breadcrumbs: [{ label: 'Reports', href: '#reports' }, from], back: { href: '#reports', label: 'Reports' } }
      : { title: report.title, breadcrumbs: [from] }));
  }
  if (view.id && !administrator()) return renderHtml(shell(page([view.unknown || view.error ? unreadable() : skeleton({ variant: 'list', rows: 4 })]), { title: 'Report' }));
  const missing = view.id && view.unknown ? 'Unfold does not have this report.' : '';
  renderHtml(shell(reportsPage({ ...view, error: view.error || missing }, { open: openSections() }), { title: 'Reports', subtitle: 'What people marked on a screen, and what they expect there.' }));
}

const unreadable = () => emptyState({ icon: 'flag', title: view.unknown ? 'You cannot open this report' : 'Unfold could not read the report', body: `<p>${view.unknown ? 'Only the person who made it and the administrators of this Unfold can. What it says is in the ticket too.' : escape(view.error)}</p>` });

const signature = () => JSON.stringify([view.reports, view.target, view.ticket, view.unknown, view.error]);

async function readTicket(id) {
  try {
    const { report: { screenshot, console: _console, requests: _requests, ...report } } = await api(`/api/reports/${id}`);
    return { ticket: { ...report, screenshot: Boolean(screenshot) }, unknown: false };
  } catch (error) {
    if (error.status === 404) return { ticket: null, unknown: true };
    throw error;
  }
}

async function load() {
  const epoch = state.epoch;
  const before = signature();
  try {
    const { id } = view;
    const { reports = null, target = null } = administrator() ? await api('/api/reports/inbox') : {};
    const listed = !id || reports?.some(report => report.id === id);
    const alone = listed ? { ticket: null, unknown: false } : view.ticket ? {} : await readTicket(id);
    if (state.epoch !== epoch || view.id !== id) return;
    Object.assign(view, { reports, target, ...alone, error: '' });
  } catch (error) {
    if (state.epoch !== epoch) return;
    view.error = error.message;
  }
  if (shown() && !view.busy && signature() !== before) render();
}

async function open(id) {
  disconnect();
  Object.assign(view, { id, ticket: null, unknown: false, answerError: '' });
  state.session = null;
  state.view = 'reports';
  render();
  await load();
  const report = chosen();
  if (report && report !== view.ticket && !report.seenBy && !report.mine) await change(`/api/reports/${id}/opened`, {}).catch(() => {});
}

function put(report) {
  view.reports = view.reports?.map(entry => entry.id === report.id ? report : entry) ?? null;
  if (view.ticket?.id === report.id) view.ticket = { ...view.ticket, work: report.work };
}

async function change(path, body) {
  const { report } = await api(path, { method: 'POST', body: JSON.stringify(body) });
  if (report) put(report);
  void refreshReports().catch(() => {});
  if (shown()) render();
  return report;
}

async function acting(work) {
  if (view.busy) return;
  Object.assign(view, { busy: true, answerError: '' });
  render();
  try { return await work(); }
  finally { view.busy = false; if (shown()) render(); }
}

async function answer(id, outcome) {
  const text = (view.answers[id] ?? '').trim();
  if (!text && outcome !== 'done') {
    view.answerError = outcome === 'declined' ? 'Say why it will not happen. The reporter reads it.' : 'Write an answer first.';
    render();
    $('#desk-answer')?.focus();
    return;
  }
  await acting(async () => {
    try {
      const report = await change(`/api/reports/${id}/answers`, { text, ...(outcome ? { outcome } : {}) });
      delete view.answers[id];
      announce(outcome ? 'The report is closed.' : `${report.reporter} sees your answer under Your reports.`);
    } catch (error) { view.answerError = error.message; }
  });
}

const reopen = id => acting(() => change(`/api/reports/${id}/answers`, { outcome: 'open' }));

async function file(id) {
  await acting(async () => {
    const outcome = await api(`/api/reports/${id}/file`, { method: 'POST', body: '{}' });
    notify(outcome.status === 'filed' ? `Sent to ${view.target}.` : outcome.message);
    if (outcome.url) globalThis.open(outcome.url, '_blank', 'noopener');
    location.hash = 'reports';
  });
}

const png = base64 => new File([Uint8Array.from(atob(base64), character => character.charCodeAt(0))], workPicture, { type: 'image/png' });
const log = (name, entries) => entries?.length ? [new File([JSON.stringify(entries)], name, { type: 'application/json' })] : [];

/** Opens Start work with what a report says and shows. The Work Item that starts is linked to the report, and its ticket says so. */
export async function startWorkOn(id) {
  const { report } = await api(`/api/reports/${id}`);
  const files = [...(report.screenshot ? [png(report.screenshot)] : []), ...log('console.json', report.console), ...log('requests.json', report.requests)];
  const brief = workBrief({ happened: report.happened, expected: report.expected, route: report.page.route, ticket: report.url, elements: report.page.marked, files: files.map(entry => entry.name), later: report.notes, before: report.work });
  startWorkFrom({ title: report.title, brief, files, ofUnfold: Boolean(report.page.route), started: workItemId => change(`/api/reports/${id}/work`, { workItemId }) });
}

async function copy(control, id) {
  const label = control.querySelector('.button-label');
  try { await navigator.clipboard.writeText(claudeCodePrompt({ id, title: chosen()?.title })); label.textContent = 'Copied'; }
  catch { label.textContent = 'Copy failed'; }
}

/** Reports: the administrators' list of the reports no tracker holds, and one report with its marked-up screenshot, which is also where the ticket of a filed one leads. */
export default {
  id: 'reports',
  match(path) {
    const found = /^reports(?:\/([0-9a-f-]{36}))?$/.exec(path);
    return found && (found[1] || administrator()) ? { id: found[1] ?? null } : null;
  },
  enter: ({ id }) => open(id),
  render,
  actions: {
    'desk-refresh': () => load(),
    'desk-start': control => startWorkOn(control.dataset.id),
    'desk-copy': control => copy(control, control.dataset.id),
    'desk-file': control => file(control.dataset.id),
    'desk-close': control => answer(control.dataset.id, control.dataset.outcome),
    'desk-reopen': control => reopen(control.dataset.id),
  },
  forms: { 'desk-answer': (_data, form) => answer(form.dataset.id) },
  inputs: { '#desk-answer': field => { view.answers[field.closest('form').dataset.id] = field.value; } },
};

live.register('reports', { interval: refreshEvery, refresh: load });
