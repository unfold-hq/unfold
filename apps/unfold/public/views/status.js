import { state } from '../core/state.js';
import { api } from '../core/api.js';
import { escape, renderHtml, notify, announce } from '../core/dom.js';
import { plural, time } from '../core/format.js';
import { icon } from '../core/icons.js';
import { checkRow } from '../core/check-row.js';
import { badge, button, callout, card, disclosure, field, form, note, page, row, rows, section, skeleton, stack, standing, table, timeAgo } from '../components/index.js';
import { shell } from '../shell.js';
import { live } from '../core/live.js';
import { brokenConnectionsMarkup } from '../core/broken-connection.js';
import { silenceFrom, silentNoticesMarkup } from '../core/silent-notices.js';
import { applyStatusReport } from '../core/status-signal.js';
import { language } from '../core/language.js';

const notNow = 'Not right now.';
const ticketQuestion = 'Do agents pick up tickets?';
const agentQuestion = 'Can agents work?';
const linksShown = 3;
const stateWords = { ok: 'Working', degraded: 'Unreliable', down: 'Stopped', idle: 'Not proven recently', not_used: 'Not used here' };
const stepLooks = { ok: 'success', degraded: 'attention', down: 'danger' };
const noteLooks = { info: { tone: 'info', label: 'Information' }, degraded: { tone: 'attention', label: 'Work starts, but not reliably' }, outage: { tone: 'danger', label: 'New work cannot start' } };

let report = null;
let failure = '';
let failedAt = '';
let previous = new Map();
let changed = new Set();

const isAdmin = () => state.bootstrap?.user?.role === 'admin';

const links = (items, more) => `<ul class="status-links">${items.join('')}${more > 0 ? `<li class="muted">and ${more} more</li>` : ''}</ul>`;
const pre = text => `<pre data-private>${escape(text)}</pre>`;
const quiet = markup => `<p class="muted">${markup}</p>`;

/**
 * The answer to "Can agents work?" from what Ploeg, the model gateway and the administrators' notes say: a short
 * verdict, one sentence of reason and the tone.
 * @param {{ checks: { id: string, state: string, summary: string }[], notes: { severity: string, resolvedAt?: string }[] }} value
 * @returns {{ tone: string, verdict: string, reason: string }}
 */
export function answer(value) {
  const { checks } = value;
  const noted = severity => value.notes.some(entry => !entry.resolvedAt && entry.severity === severity);
  if (checks.every(check => check.state === 'not_used')) return { tone: 'neutral', verdict: 'This is a demo.', reason: 'No agent runs, no model is called and nothing is spent.' };
  const down = checks.find(check => check.state === 'down');
  if (down) return { tone: 'danger', verdict: notNow, reason: down.summary };
  if (noted('outage')) return { tone: 'danger', verdict: notNow, reason: 'An administrator reported an outage. Their note is right below.' };
  const shaky = checks.find(check => check.state === 'degraded');
  if (shaky) return { tone: 'attention', verdict: 'Yes, but not reliably.', reason: shaky.summary };
  if (noted('degraded')) return { tone: 'attention', verdict: 'Yes, but expect problems.', reason: 'An administrator reported a problem. Their note is right below.' };
  return { tone: 'success', verdict: 'Yes.', reason: 'Nothing is in the way.' };
}

const ticketVerdicts = { ok: 'Yes.', degraded: 'Not always.', down: 'No.', budget: 'Not for every Team.', idle: 'Probably.' };
const ticketReasons = { ok: 'Agents start on the tickets of your Teams.', degraded: 'Some Runs fail or wait before the agent can do its work.', down: 'Ploeg cannot get the work of a Team started.', budget: 'The tickets of a Team wait for its budget.', idle: 'No agent had a ticket in the last 24 hours, so nothing recent proves it.' };

/**
 * The answer to "Do agents pick up tickets?" in the shape of {@link answer}, or null when the report says nothing about
 * tickets. What stops every agent, a gateway that is down or an outage an administrator reported, comes before what the
 * Teams' last Runs show.
 * @param {{ tickets?: { state: string, teams: object[] }, checks: object[], notes: { severity: string, resolvedAt?: string }[] }} value
 * @returns {{ tone: string, verdict: string, reason: string } | null}
 */
export function ticketAnswer(value) {
  const { tickets } = value;
  if (!tickets?.teams.length) return null;
  const known = Object.hasOwn(ticketVerdicts, tickets.state) ? tickets.state : 'idle';
  const noted = severity => value.notes.some(note => !note.resolvedAt && note.severity === severity);
  const gateway = value.checks.find(check => check.id === 'gateway');
  if (gateway?.state === 'down') return { tone: 'danger', verdict: notNow, reason: `${gateway.summary} There is nothing to change in your tickets.` };
  if (noted('outage')) return { tone: 'danger', verdict: notNow, reason: 'An administrator reported an outage. Their note is right below.' };
  if (noted('degraded') && ['ok', 'idle'].includes(known)) return { tone: 'attention', verdict: `${ticketVerdicts[known].slice(0, -1)}, but expect problems.`, reason: 'An administrator reported a problem. Their note is right below.' };
  return { tone: { ok: 'success', degraded: 'attention', down: 'danger', budget: 'attention', idle: 'neutral' }[known], verdict: ticketVerdicts[known], reason: ticketReasons[known] };
}

/** The question the page opens with and its answer: about tickets where agents work from them, and about agents in general elsewhere. */
function lead(value) {
  const tickets = ticketAnswer(value);
  return tickets ? { question: ticketQuestion, ...tickets } : { question: agentQuestion, ...answer(value) };
}

function checkMarkup(check) {
  const label = stateWords[check.state] ?? check.state;
  return checkRow({
    id: `status-step-${check.id}`, title: check.title, look: { tone: stepLooks[check.state] ?? 'neutral', label: changed.has(check.id) ? `${label}, changed just now` : label },
    marks: check.checkedAt && check.state !== 'not_used' ? `checked ${escape(time(check.checkedAt, { seconds: true }))}` : '', text: check.summary, next: check.next,
    extra: check.detail ? disclosure({ id: `status-detail-${check.id}`, plain: true, summary: 'Details', body: pre(check.detail) }) : '',
  });
}

const checksMarkup = () => card({ id: 'status-checks', title: 'What the agents need', flush: true, body: rows(report.checks.map(checkMarkup), { label: failure ? 'What the agents need, as last checked' : 'What the agents need' }) });

function answerMarkup() {
  const result = lead(report);
  const reason = failure ? `Unfold could not check again at ${time(failedAt, { seconds: true })}: ${failure} The last check, at ${time(report.generatedAt, { seconds: true })}, said: ${result.verdict}` : result.reason;
  return stack([
    standing({ id: 'status-verdict', tone: failure ? 'neutral' : result.tone, head: `${result.question} ${failure ? 'Unknown.' : result.verdict}`, sub: reason }),
    ...report.notes.filter(entry => !entry.resolvedAt).map(noteMarkup),
    result.question === ticketQuestion && card({ flush: true, body: ticketTeams(report.tickets) }),
    checksMarkup(),
  ], { gap: 'md' });
}

/**
 * The line that tells a person Ploeg records their actions as named by Unfold rather than proven by their sign-in, or
 * '' while their sign-in proves them or the workbench does not prove people to Ploeg.
 * @param {{ personProof?: { state: string, summary: string } }} value
 * @returns {string}
 */
export function proofMarkup(value) {
  const proof = value?.personProof;
  if (!proof || proof.state !== 'degraded') return '';
  return callout({ tone: 'attention', title: 'Ploeg cannot check that your actions are yours', body: `<p>${escape(proof.summary)}</p>` });
}

/**
 * For an administrator, who is told when this page turns red while nobody looks at it: a warning with the way to
 * change it when nobody is, and one line when someone is. '' for everyone else, in the demo, and while the page
 * already says that the reader's own notices do not arrive.
 * @param {{ alerts?: { told: number, you: boolean, possible: boolean }, ownSilence?: { all: boolean } }} value
 * @returns {string}
 */
export function alertsMarkup(value) {
  const alerts = value?.alerts;
  if (!alerts) return '';
  const link = label => `<a href="#settings/notifications">${label}</a>`;
  if (alerts.you) return note({ icon: 'bell', html: `You are told when agents stop starting or a connection breaks. ${link('Change how')}` });
  if (alerts.told) return note({ icon: 'bell', html: `${escape(plural(alerts.told, 'administrator is', 'administrators are'))} told when agents stop starting or a connection breaks. ${link('Tell me too')}` });
  if (value.ownSilence?.all) return '';
  const how = alerts.possible ? 'Turn on notifications to hear it on your phone or in your browser, and again when it works.' : 'This installation offers no way to send a notice yet; the Notifications page says what each one needs.';
  return callout({ tone: 'attention', icon: 'bell', title: 'Nobody is told when agents stop', body: `<p>When agents stop starting or a connection breaks, this page shows it, but only to someone who looks. ${how}</p>`, actions: button({ label: 'Set up notifications', size: 'sm', href: '#settings/notifications' }) });
}

/**
 * Whether the model that reads what the agents write still does, because its silence looks the same as nothing being
 * wrong: a line while it works, and what nobody hears now while it does not. '' without such a model.
 * @param {{ reading?: { state: string, summary: string, next?: string, detail?: string } }} value
 * @returns {string}
 */
export function readingMarkup(value) {
  const reading = value?.reading;
  if (!reading) return '';
  if (reading.state === 'ok') return note({ icon: 'eye', text: `A model reads along with the agents. ${reading.summary}` });
  const detail = reading.detail ? disclosure({ id: 'status-reading', plain: true, summary: 'Details', body: `<p>${escape(reading.detail)}</p>` }) : '';
  return callout({ tone: reading.state === 'down' ? 'danger' : 'attention', title: reading.state === 'down' ? 'Nobody reads along with the agents' : 'The model that reads along misses too much', body: `<p>${escape(reading.summary)}</p>${reading.next ? `<p>${escape(reading.next)}</p>` : ''}${detail}` });
}

const ticketLooks = { ok: { tone: 'success', label: 'Working' }, degraded: { tone: 'attention', label: 'Unreliable' }, down: { tone: 'danger', label: 'Stopped' }, budget: { tone: 'attention', label: 'Waiting for budget' }, idle: { tone: 'neutral', label: 'Not proven recently' } };
const ticketMoments = { started: 'The last one started', failed: 'The last one failed', waited: 'The wait began' };

/**
 * One row per Team: whether its agents start, why not, what an administrator checks and the Work Items it holds up.
 * @param {{ teams: { team: string, state: string, reason: string, next: string, last: { event: string, at: string }|null, items: { id: string, title: string }[] }[] }} tickets
 * @returns {string}
 */
export function ticketTeams(tickets) {
  const team = entry => {
    const look = ticketLooks[entry.state] ?? ticketLooks.idle;
    const glyph = ['down', 'degraded', 'budget'].includes(entry.state) ? 'alert' : entry.state === 'ok' ? 'check-circle' : 'clock';
    const when = entry.last ? ` ${ticketMoments[entry.last.event] ?? ''} ${timeAgo(entry.last.at)}.` : '';
    return checkRow({
      title: entry.team, look: { ...look, glyph }, textHtml: `${escape(entry.reason)}${when}`, next: entry.next,
      extra: entry.items.length ? links(entry.items.slice(0, linksShown).map(item => `<li><a href="#work/${encodeURIComponent(item.id)}">${escape(item.title || `Work Item #${item.id}`)}</a></li>`), entry.items.length - linksShown) : '',
    });
  };
  return rows(tickets.teams.map(team), { label: 'Teams' });
}

const residencyLooks = { idle: { tone: 'neutral', label: 'Nothing to check' }, named: { tone: 'neutral', label: 'Models known' }, unknown: { tone: 'neutral', label: 'Unknown' }, not_used: { tone: 'neutral', label: 'Demo' } };

/** Which models answered the Runs of the last 7 days, and the Runs another model answered than the one their Role is set to use. */
function modelsMarkup(used) {
  if (!used?.runs) return '';
  const answers = used.models.map(model => ({ model: `<code>${escape(model.name)}</code>`, day: String(model.day), week: String(model.week), teams: model.teams.map(escape).join(', ') }));
  const answered = answers.length ? table({
    caption: 'Models that answered your agents, in Runs',
    compact: true,
    rowHeader: true,
    columns: [{ key: 'model', label: 'Model' }, { key: 'week', label: 'Last 7 days', numeric: true }, { key: 'day', label: 'Last 24 hours', numeric: true }, { key: 'teams', label: 'Teams' }],
    rows: answers,
  }) : '';
  const unnamed = used.unnamed && answers.length ? `<p class="muted">${escape(plural(used.unnamed, 'other Run'))} ${used.unnamed === 1 ? 'names' : 'name'} no model: the agent stopped before it called one, or it finished less than about 15 minutes ago and Ploeg has yet to read the gateway’s log.</p>` : '';
  const free = used.models.filter(model => model.free).map(model => `<code>${escape(model.name)}</code>`);
  const costless = free.length ? `<p class="muted">${new Intl.ListFormat(language).format(free)} ${free.length === 1 ? 'costs' : 'cost'} nothing in the gateway, so no budget in dollars stops an agent there. That is right for a model you run yourself. If a provider sends you a bill for it, give the model its price in LiteLLM.</p>` : '';
  const other = run => row({
    lead: icon('alert'), tone: 'attention', titleHtml: `${run.models.length ? `${run.models.map(escape).join(', ')} answered` : 'Another model answered'}, not ${escape(run.insteadOf)}`,
    textHtml: `<a href="#work/${encodeURIComponent(run.workItemId)}">${escape(run.title || `Work Item #${run.workItemId}`)}</a> · ${escape(run.role || run.team)} · ${timeAgo(run.at)}`,
  });
  const others = used.others.length ? section({
    level: 3, title: 'Answered by another model than the Team is set to use',
    description: 'Ploeg forbids the gateway to fall back to another model, so a route inside the gateway sent these on. If your code may not go there, change that route.',
    body: rows([...used.others.map(other), used.othersHidden && row({ title: `${plural(used.othersHidden, 'older Run')} not listed` })].filter(Boolean)),
  }) : '';
  return stack([answered, costless, unnamed, others], { gap: 'sm' });
}

/**
 * The "Where your data goes" section: which models answered the Runs, and where Unfold, Ploeg and the agent workspaces
 * run. '' when the report carries no residency.
 * @param {{ residency?: { state: string, summary: string, models?: object, places: { id: string, title: string, where: string, region: string|null, detail?: string }[] } }} value
 * @returns {string}
 */
export function residencyMarkup(value) {
  const residency = value?.residency;
  if (!residency) return '';
  const look = residencyLooks[residency.state] ?? residencyLooks.unknown;
  const unknownRegion = residency.places.find(place => place.region === null && place.detail)?.detail;
  const places = table({
    caption: 'Where each part runs',
    compact: true,
    rowHeader: true,
    region: false,
    columns: [{ key: 'part', label: 'Part' }, { key: 'where', label: 'Runs on' }, { key: 'region', label: 'Region' }],
    rows: residency.places.map(place => ({ part: escape(place.title), where: escape(place.where), region: place.region ? escape(place.region) : '<span class="subtle">Unknown</span>' })),
  });
  return card({
    id: 'status-residency', title: 'Where your data goes', actions: badge({ tone: look.tone, label: look.label }), subtitle: residency.summary,
    body: stack([residency.models && modelsMarkup(residency.models), places, unknownRegion && quiet(escape(unknownRegion))], { gap: 'md' }),
  });
}

function noteMarkup(posted) {
  const look = noteLooks[posted.severity] ?? noteLooks.info;
  const resolve = isAdmin() && !posted.resolvedAt ? button({ label: 'Mark resolved', icon: 'check', size: 'sm', action: 'status-note-resolve', data: { id: posted.id } }) : '';
  const meta = quiet(`${escape(posted.author)} · ${timeAgo(posted.createdAt)}${posted.resolvedAt ? ` · resolved ${timeAgo(posted.resolvedAt)}` : ''}`);
  return callout({ tone: posted.resolvedAt ? 'neutral' : look.tone, title: posted.resolvedAt ? `Resolved: ${look.label}` : `${look.label}: a note from an administrator`, body: `<p>${escape(posted.text)}</p>${meta}`, actions: resolve });
}

const noteForm = () => form({
  name: 'status-note',
  fields: [
    field({
      id: 'status-note-severity', name: 'severity', type: 'select', label: 'Severity', value: 'info',
      options: [{ value: 'info', label: 'Information: nothing is broken' }, { value: 'degraded', label: 'Degraded: work starts, but not reliably' }, { value: 'outage', label: 'Outage: new work cannot start' }],
      hint: 'Outage and Degraded change the answer at the top for everyone until you mark the note resolved.',
    }),
    field({ id: 'status-note-text', name: 'text', type: 'textarea', label: 'Note', rows: 3, maxlength: 500, required: true, hint: 'Say what is affected and when you expect it fixed. Up to 500 characters.' }),
  ],
  actions: button({ label: 'Post note', icon: 'send', variant: 'primary', type: 'submit' }),
});

function noteToolsMarkup() {
  const resolved = report.notes.filter(posted => posted.resolvedAt);
  return stack([
    isAdmin() && disclosure({ id: 'status-note-form', summary: 'Post a note for everyone', body: noteForm() }),
    resolved.length > 0 && disclosure({ id: 'status-resolved', summary: `Resolved in the last 7 days (${resolved.length})`, body: stack(resolved.map(noteMarkup), { gap: 'sm' }) }),
  ], { gap: 'sm' });
}

function statusBody() {
  if (!report && failure) return callout({ tone: 'danger', title: 'Could not read the status', body: `<p>${escape(failure)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'status-refresh' }) });
  if (!report) return `<div aria-busy="true">${stack([standing({ id: 'status-verdict', head: 'Can agents work right now? Checking…' }), skeleton({ rows: 4 })], { gap: 'md' })}</div>`;
  return [
    answerMarkup(), brokenConnectionsMarkup(report.brokenConnections), silentNoticesMarkup(silenceFrom(report)), proofMarkup(report), readingMarkup(report), alertsMarkup(report),
    residencyMarkup(report), noteToolsMarkup(),
  ];
}

function renderStatus() {
  if (!state.bootstrap) return;
  const checked = report && `Checked ${escape(time(report.generatedAt, { seconds: true }))}`;
  renderHtml(shell(page(statusBody(), { width: 'reading', id: 'status-page' }), {
    title: 'Status', subtitle: 'Whether agents can work right now, and what is in the way.', meta: checked,
    actions: report ? button({ label: 'Check again', icon: 'refresh', size: 'sm', action: 'status-refresh', id: 'status-refresh' }) : '',
  }));
}

async function loadStatus() {
  try {
    const next = await api('/api/status');
    applyStatusReport(next);
    const before = report ? lead(report).verdict : '';
    changed = new Set(next.checks.filter(check => previous.has(check.id) && previous.get(check.id) !== check.state).map(check => check.id));
    previous = new Map(next.checks.map(check => [check.id, check.state]));
    report = next; failure = '';
    const after = lead(report);
    if (before && before !== after.verdict) announce(`Status changed. ${after.verdict} ${after.reason}`);
  } catch (error) {
    if (error.status === 401) return;
    failure = error.message || 'The workbench did not answer.'; failedAt = new Date().toISOString(); changed = new Set();
  }
  if (state.view === 'status') {
    const active = document.activeElement;
    const focused = active?.closest('#status-page') ? active.dataset?.action ? `[data-action="${CSS.escape(active.dataset.action)}"]` : active.closest('details[id]') ? `#${CSS.escape(active.closest('details[id]').id)} > summary` : active.getAttribute('href') ? `[href="${CSS.escape(active.getAttribute('href'))}"]` : '' : '';
    const open = [...document.querySelectorAll('#status-page details[open][id]')].map(item => item.id);
    renderStatus();
    for (const id of open) { const item = document.getElementById(id); if (item) item.open = true; }
    if (focused) document.querySelector(`#status-page ${focused}`)?.focus();
  }
}

async function postNote(data, form) {
  await api('/api/status/notes', { method: 'POST', body: JSON.stringify({ severity: data.severity, text: data.text }) });
  form.reset();
  notify('The note is on the Status page for everyone.');
  await loadStatus();
}

async function resolveNote(control) {
  control.disabled = true;
  try { await api(`/api/status/notes/${encodeURIComponent(control.dataset.id)}/resolve`, { method: 'POST', body: '{}' }); notify('The note is marked resolved.'); await loadStatus(); }
  finally { control.disabled = false; }
}

/** The Status page (`#status`): whether agents can work and pick up tickets, what they need, administrators' notes and which models answered. */
export default {
  id: 'status',
  match: hash => hash === 'status' ? {} : null,
  load: loadStatus,
  render: renderStatus,
  actions: { 'status-refresh': () => loadStatus(), 'status-note-resolve': resolveNote },
  forms: { 'status-note': postNote },
};

live.register('status', { interval: 30000, refresh: loadStatus });
