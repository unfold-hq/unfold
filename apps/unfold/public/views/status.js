import { state } from '../core/state.js';
import { api } from '../core/api.js';
import { escape, renderHtml, notify, announce } from '../core/dom.js';
import { plural, time } from '../core/format.js';
import { icon } from '../core/icons.js';
import { checkRow } from '../core/check-row.js';
import { badge, button, callout, card, disclosure, dl, field, form, note, page, row, rows, section, skeleton, stack, standing, table, timeAgo } from '../components/index.js';
import { shell } from '../shell.js';
import { live } from '../core/live.js';
import { parseHash } from '../core/route.js';
import { brokenConnectionsMarkup } from '../core/broken-connection.js';
import { silenceFrom, silentNoticesMarkup } from '../core/silent-notices.js';
import { applyStatusReport } from '../core/status-signal.js';
import { workspacePhaseLabel, workspacePhaseProblem } from '../core/states.js';

const ticketQuestion = 'Do agents pick up tickets?';
const sessionQuestion = 'Can a new session start?';
const waitingShown = 5;
const linksShown = 3;
const steps = [
  { id: 'ploeg', name: 'Ploeg authorizes the work' },
  { id: 'gateway', name: 'The gateway issues the budget' },
  { id: 'workspaces', name: 'A machine starts the workspace' },
  { id: 'team', name: 'The team works' },
];
const stateWords = { ok: 'Working', degraded: 'Unreliable', down: 'Stopped here', idle: 'Not proven recently', not_used: 'Not used here', ready: 'Ready', unproven: 'Not proven', unreached: 'Not reached' };
const stepLooks = { ok: 'success', degraded: 'attention', down: 'danger' };
const noteLooks = { info: { tone: 'info', label: 'Information' }, degraded: { tone: 'attention', label: 'Work starts, but not reliably' }, outage: { tone: 'danger', label: 'New work cannot start' } };

let report = null;
let failure = '';
let failedAt = '';
let previous = new Map();
let changed = new Set();
let returnSession = null;
let cameFromSession = false;

const isAdmin = () => state.bootstrap?.user?.role === 'admin';
const panel = ({ id, title, total, subtitle, list }) => card({ id, title, count: total || undefined, subtitle, flush: true, body: list });
const links = (items, more) => `<ul class="status-links">${items.join('')}${more > 0 ? `<li class="muted">and ${more} more</li>` : ''}</ul>`;
const pre = text => `<pre data-private>${escape(text)}</pre>`;
const quiet = markup => `<p class="muted">${markup}</p>`;

/**
 * The four steps a new session takes, in the engine's order, each with the state of the check behind it. The team
 * step has no check of its own: it is `unreached` when a step before it is down, `unproven` when the workspace step is
 * not proven recently, and `ready` otherwise.
 * @param {{ checks: { id: string, state: string, summary: string, checkedAt?: string, detail?: string }[] }} value
 * @returns {{ id: string, number: number, name: string, state: string, summary: string, checkedAt?: string, detail?: string }[]}
 */
export function startLine(value) {
  const checks = new Map(value.checks.map(check => [check.id, check]));
  const blocked = value.checks.find(check => check.state === 'down');
  const unproven = checks.get('workspaces')?.state === 'idle';
  return steps.map((step, index) => {
    const check = checks.get(step.id);
    if (check) return { ...step, number: index + 1, state: check.state, summary: check.summary, checkedAt: check.checkedAt, detail: check.detail, next: check.next };
    if (blocked) return { ...step, number: index + 1, state: 'unreached', summary: `Waits for step ${steps.findIndex(item => item.id === blocked.id) + 1}.` };
    return { ...step, number: index + 1, state: unproven ? 'unproven' : 'ready', summary: unproven ? 'Follows once step 3 is proven.' : 'Each Role starts as soon as its workspace is up.' };
  });
}

/**
 * The answer to "Can a new session start?": a short verdict, one sentence of reason, the tone, the step it stops at
 * and what to do next.
 * @param {{ overall: string, checks: object[], notes: { severity: string, resolvedAt?: string }[], startLimitSeconds?: number }} value
 * @returns {{ tone: string, verdict: string, reason: string, next: string, stop: number|null }}
 */
export function answer(value) {
  const line = startLine(value);
  const checked = line.filter(step => step.id !== 'team');
  const open = value.notes.filter(note => !note.resolvedAt);
  const retry = number => `Try again when step ${number} turns green. This page checks again every 30 seconds.`;
  if (checked.every(step => step.state === 'not_used')) return { tone: 'neutral', verdict: 'This is a demo.', reason: 'Sessions here run a local fixture: real Git and checks, no model calls and no spend.', next: '', stop: null };
  const down = line.find(step => step.state === 'down');
  if (down) {
    const wait = down.id === 'workspaces' && value.startLimitSeconds ? `A session you start now waits up to ${minutes(value.startLimitSeconds)} for a machine, then stops. The wait is not charged. ` : '';
    const told = open.length ? '' : ' No administrator has posted a note about it yet.';
    return { tone: 'danger', verdict: 'Not right now.', reason: `New sessions stop at step ${down.number}. ${down.summary} This is a problem on the workbench; there is nothing to change in your session.`, next: `${wait}${retry(down.number)}${told}`, stop: down.number };
  }
  if (open.some(note => note.severity === 'outage')) return { tone: 'danger', verdict: 'Not right now.', reason: 'An administrator reported an outage. Their note is right below.', next: '', stop: null };
  const shaky = line.find(step => step.state === 'degraded');
  if (shaky) return { tone: 'attention', verdict: 'Yes, but not reliably.', reason: `Step ${shaky.number}: ${shaky.summary}`, next: 'If your session fails to start, try again in a few minutes.', stop: null };
  const workspace = line.find(step => step.id === 'workspaces');
  const noted = open.some(note => note.severity === 'degraded');
  if (workspace.state === 'idle') return { tone: noted ? 'attention' : 'neutral', verdict: noted ? 'Probably, but expect problems.' : 'Probably.', reason: `The services answered, but no workspace started in the last 24 hours, so step 3 is not proven yet.${noted ? ' An administrator also reported a problem.' : ''}`, next: '', stop: null };
  if (noted) return { tone: 'attention', verdict: 'Yes, but expect problems.', reason: 'An administrator reported a problem. Their note is below.', next: '', stop: null };
  return { tone: 'success', verdict: 'Yes.', reason: `Nothing is in the way. ${workspace.state === 'ok' ? workspace.summary : ''}`.trim(), next: '', stop: null };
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
  if (gateway?.state === 'down') return { tone: 'danger', verdict: 'Not right now.', reason: `${gateway.summary} There is nothing to change in your tickets.` };
  if (noted('outage')) return { tone: 'danger', verdict: 'Not right now.', reason: 'An administrator reported an outage. Their note is right below.' };
  if (noted('degraded') && ['ok', 'idle'].includes(known)) return { tone: 'attention', verdict: `${ticketVerdicts[known].slice(0, -1)}, but expect problems.`, reason: 'An administrator reported a problem. Their note is right below.' };
  return { tone: { ok: 'success', degraded: 'attention', down: 'danger', budget: 'attention', idle: 'neutral' }[known], verdict: ticketVerdicts[known], reason: ticketReasons[known] };
}

/** The question the page opens with and its answer: about tickets where agents work from them, and about a new session for a person who came from a failed one. */
function lead(value) {
  const tickets = cameFromSession ? null : ticketAnswer(value);
  return tickets ? { question: ticketQuestion, ...tickets } : { question: sessionQuestion, ...answer(value) };
}

/**
 * Plain words for a workspace wait phase.
 * @param {string} phase
 * @returns {string}
 */
export { workspacePhaseLabel as phaseLabel };

function minutes(seconds) {
  return seconds < 90 ? plural(seconds, 'second') : plural(Math.round(seconds / 60), 'minute');
}

function stepRow(step) {
  const timed = step.checkedAt && !['not_used', 'ready', 'unreached'].includes(step.state);
  const label = stateWords[step.state] ?? step.state;
  return checkRow({
    id: `status-step-${step.id}`, title: step.name, lead: `<span class="num">${step.number}</span>`,
    look: { tone: stepLooks[step.state] ?? 'neutral', label: changed.has(step.id) ? `${label}, changed just now` : label },
    marks: timed ? `checked ${escape(time(step.checkedAt, { seconds: true }))}` : '',
    text: step.summary, next: step.next,
    extra: step.detail ? disclosure({ id: `status-detail-${step.id}`, plain: true, summary: step.id === 'workspaces' ? 'Scheduler message' : 'Details', body: pre(step.detail) }) : '',
  });
}

function stepsMarkup(result) {
  const label = failure ? 'The steps a new session takes, as last checked' : 'The steps a new session takes';
  return stack([card({ flush: true, body: rows(startLine(report).map(stepRow), { label, ordered: true }) }), result.next && !failure && quiet(escape(result.next))], { gap: 'sm' });
}

function answerMarkup() {
  const result = lead(report);
  const aboutTickets = result.question === ticketQuestion;
  const reason = failure ? `Unfold could not check again at ${time(failedAt, { seconds: true })}: ${failure} The last check, at ${time(report.generatedAt, { seconds: true })}, said: ${result.verdict}` : result.reason;
  const open = report.notes.filter(entry => !entry.resolvedAt);
  return stack([
    standing({ id: 'status-verdict', tone: failure ? 'neutral' : result.tone, head: `${result.question} ${failure ? 'Unknown.' : result.verdict}`, sub: reason }),
    !aboutTickets && returnMarkup(result),
    ...open.map(noteMarkup),
    aboutTickets ? card({ flush: true, body: ticketTeams(report.tickets) }) : stepsMarkup(result),
  ], { gap: 'md' });
}

/**
 * The part about sessions below an answer about tickets: closed with its verdict in the title while nothing about them
 * needs a look, open while sessions stop, wait or failed.
 */
function sessionsMarkup() {
  const result = answer(report);
  const lists = stack([waitingMarkup(report), failuresMarkup()], { gap: 'md' });
  if (lead(report).question !== ticketQuestion) return lists;
  const busy = ['danger', 'attention'].includes(result.tone) || report.waiting.length > 0 || report.failures.total > 0;
  return section({ id: 'status-sessions', title: sessionQuestion, note: result.verdict, fold: true, open: busy, body: stack([`<p>${escape(result.reason)}</p>`, stepsMarkup(result), lists], { gap: 'md' }) });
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

function ticketTeams(tickets) {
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

/**
 * The tickets part for a person whose page opens with a question about sessions: the answer and one row per Team with
 * whether its agents start, why not, what an administrator checks and the Work Items it holds up. '' when the report says
 * nothing about tickets.
 * @param {{ tickets?: { state: string, teams: { team: string, state: string, reason: string, next: string, last: { event: string, at: string }|null, items: { id: string, title: string }[] }[] }, checks: object[], notes: object[] }} value
 * @returns {string}
 */
export function ticketsMarkup(value) {
  const result = ticketAnswer(value);
  return result ? panel({ id: 'status-tickets', title: ticketQuestion, subtitle: `${result.verdict} ${result.reason}`, list: ticketTeams(value.tickets) }) : '';
}

const residencyLooks = { ok: { tone: 'success', label: 'Within the policy' }, degraded: { tone: 'danger', label: 'Outside the policy' }, idle: { tone: 'neutral', label: 'Nothing to check' }, unchecked: { tone: 'neutral', label: 'No policy set' }, named: { tone: 'neutral', label: 'Models known' }, unknown: { tone: 'neutral', label: 'Unknown' }, not_used: { tone: 'neutral', label: 'Demo' } };
const windowNames = { '24h': 'Last 24 hours', '7d': 'Last 7 days' };

function tally(items, unreported) {
  const named = items.map(item => `${escape(item.name)} ${item.requests}${item.allowed === false ? ' <strong>outside</strong>' : ''}`);
  if (unreported) named.push(`<span class="subtle">${unreported} not reported</span>`);
  return named.length ? named.join(', ') : '<span class="subtle">None</span>';
}

function allowed(list, enforcedBy) {
  if (list) return list.map(escape).join(', ');
  return enforcedBy === 'gateway' ? 'Set in the gateway’s own policy' : 'Any: no policy is set';
}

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
  const costless = free.length ? `<p class="muted">${new Intl.ListFormat('en').format(free)} ${free.length === 1 ? 'costs' : 'cost'} nothing in the gateway, so no budget in dollars stops an agent there. That is right for a model you run yourself. If a provider sends you a bill for it, give the model its price in LiteLLM.</p>` : '';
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
 * The "Where your data goes" section: the provider and region policy, what the gateway answered from in the last 24
 * hours and 7 days, or which models answered the Runs when only Ploeg can say, each request outside the policy with
 * its session, Run and Work Item where the reader may open them, and where Unfold, Ploeg and the agent workspaces run. '' when the report carries no residency.
 * @param {{ residency?: { state: string, summary: string, policy: { providers: string[]|null, regions: string[]|null, enforcedBy: string }, windows: object[], outside: object[], outsideHidden: number, places: { id: string, title: string, where: string, region: string|null, detail?: string }[] } }} value
 * @returns {string}
 */
export function residencyMarkup(value) {
  const residency = value?.residency;
  if (!residency) return '';
  const look = residencyLooks[residency.state] ?? residencyLooks.unknown;
  const policy = dl([['Allowed providers', allowed(residency.policy.providers, residency.policy.enforcedBy)], ['Allowed regions', allowed(residency.policy.regions, residency.policy.enforcedBy)]], { rows: true });
  const observed = residency.models ? modelsMarkup(residency.models) : residency.windows.length ? table({
    caption: 'Providers and regions that answered',
    compact: true,
    rowHeader: true,
    region: false,
    columns: [{ key: 'window', label: 'Window' }, { key: 'requests', label: 'Requests', numeric: true }, { key: 'providers', label: 'Providers' }, { key: 'regions', label: 'Regions' }, { key: 'outside', label: 'Outside the policy', numeric: true }],
    rows: residency.windows.map(window => ({ window: escape(windowNames[window.id] ?? window.id), requests: String(window.requests), providers: tally(window.providers, window.unreported.provider), regions: tally(window.regions, window.unreported.region), outside: window.outside ? `<strong>${window.outside}</strong>` : '0' })),
  }) : '';
  const breach = item => {
    const items = [item.session ? `<a href="#session/${encodeURIComponent(item.session.id)}">${escape(item.session.title)}</a>` : '<span class="muted">Another person’s session</span>', item.run && `Run ${escape(item.run.roleName)}`, item.workItemId && `<a href="#work/${encodeURIComponent(item.workItemId)}">Work Item #${escape(item.workItemId)}</a>`].filter(Boolean).map(link => `<li>${link}</li>`);
    return row({ lead: icon('alert'), tone: 'danger', title: `${item.model} answered by ${item.reason}`, textHtml: timeAgo(item.at), extra: links(items, 0) });
  };
  const outside = residency.outside.length ? rows([...residency.outside.map(breach), residency.outsideHidden && row({ title: `${plural(residency.outsideHidden, 'older request')} outside the policy not listed` })].filter(Boolean), { label: 'Requests outside the policy' }) : '';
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
    body: stack([policy, observed, outside, places, unknownRegion && quiet(escape(unknownRegion))], { gap: 'md' }),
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

/**
 * The sessions that still wait for a workspace, the caller's own by name and other people's as a count.
 * @param {{ waiting: any[], checks: { id: string, detail?: string }[] }} report
 */
export function waitingMarkup({ waiting, checks }) {
  const schedulerDetail = checks.find(check => check.id === 'workspaces')?.detail;
  const named = waiting.filter(wait => wait.sessionId);
  const others = waiting.filter(wait => !wait.sessionId);
  const shown = named.slice(0, waitingShown);
  const waits = [
    ...shown.map(wait => row({
      lead: icon(workspacePhaseProblem(wait.phase) ? 'alert' : 'clock'), tone: workspacePhaseProblem(wait.phase) ? 'attention' : undefined,
      title: wait.title || 'Untitled session', href: `#session/${encodeURIComponent(wait.sessionId)}`, textHtml: `${escape(workspacePhaseLabel(wait.phase))} · since ${timeAgo(wait.since)}`,
      extra: wait.reason && wait.reason !== schedulerDetail ? disclosure({ id: `status-wait-${wait.sessionId}`, plain: true, summary: 'Scheduler message', body: pre(wait.reason) }) : '',
    })),
    named.length > shown.length && row({ lead: icon('more'), title: plural(named.length - shown.length, 'more session'), href: '#sessions', text: 'Open Sessions to see them all.' }),
    others.length > 0 && row({ lead: icon('user'), title: plural(others.length, 'other person’s session', 'other people’s sessions'), textHtml: `Waiting since ${timeAgo(others.map(wait => wait.since).sort()[0])}` }),
  ].filter(Boolean);
  const list = rows(waits, { empty: 'Nothing is waiting. Every session that asked for a workspace has one.' });
  return panel({ id: 'status-waiting', title: 'Waiting for a workspace', total: waiting.length, subtitle: 'Sessions still getting a workspace. The wait is not charged.', list });
}

function failuresMarkup() {
  const { causes, total } = report.failures;
  const cause = entry => row({
    lead: `<span class="num" aria-hidden="true">${entry.count}</span>`, title: entry.message, textHtml: `${escape(plural(entry.count, 'session'))} · last ${timeAgo(entry.lastAt)}`,
    extra: entry.sessions.length ? links(entry.sessions.slice(0, linksShown).map(session => `<li><a href="#session/${encodeURIComponent(session.id)}">${escape(session.title)}</a></li>`), entry.sessions.length - linksShown) : '',
  });
  const list = rows(causes.map(cause), { empty: 'No session failed in the last 24 hours.' });
  return panel({ id: 'status-failures', title: 'Failed in the last 24 hours', total, subtitle: isAdmin() ? 'Grouped by cause, most frequent first. Cancelled sessions and review decisions are left out.' : 'Grouped by cause, most frequent first. Workbench problems count everyone’s sessions; other causes count only yours.', list });
}

function statusBody() {
  if (!report && failure) return callout({ tone: 'danger', title: 'Could not read the status', body: `<p>${escape(failure)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'status-refresh' }) });
  if (!report) return `<div aria-busy="true">${stack([standing({ id: 'status-verdict', head: 'Can agents work right now? Checking…' }), skeleton({ rows: 4 })], { gap: 'md' })}</div>`;
  return [
    answerMarkup(), brokenConnectionsMarkup(report.brokenConnections), silentNoticesMarkup(silenceFrom(report)), proofMarkup(report), readingMarkup(report), alertsMarkup(report),
    lead(report).question !== ticketQuestion && ticketsMarkup(report), sessionsMarkup(), residencyMarkup(report), noteToolsMarkup(),
  ];
}

function renderStatus() {
  if (!state.bootstrap) return;
  const checked = report && `Checked ${escape(time(report.generatedAt, { seconds: true }))}`;
  renderHtml(shell(page(statusBody(), { width: 'reading', id: 'status-page' }), {
    title: 'Status', subtitle: 'Whether new work can start right now, and what got in the way recently.', meta: checked,
    actions: report ? button({ label: 'Check again', icon: 'refresh', size: 'sm', action: 'status-refresh', id: 'status-refresh' }) : '',
  }));
}

/**
 * The way back to a failed session that sent the person here, or '' when there is none: a link once nothing stops a
 * new session, otherwise what to wait for.
 * @param {{ id: string, title: string, status: string } | null} session
 * @param {{ verdict: string, stop: number|null }} result
 * @returns {{ ready: boolean, text: string } | null}
 */
export function returnTo(session, result) {
  if (!session || session.status !== 'failed') return null;
  if (result.verdict === 'Not right now.') return { ready: false, text: result.stop ? `When step ${result.stop} turns green, you can try “${session.title}” again.` : `When the outage is resolved, you can try “${session.title}” again.` };
  return { ready: true, text: `You can try “${session.title}” again now.` };
}

function returnMarkup(result) {
  const back = returnTo(returnSession, result);
  if (!back || failure) return '';
  return callout({ tone: back.ready ? 'success' : 'neutral', icon: back.ready ? 'check-circle' : 'clock', body: `<p>${escape(back.text)}</p>`, actions: button({ label: 'Back to the session', icon: back.ready ? 'arrow' : undefined, variant: back.ready ? 'primary' : 'secondary', size: 'sm', href: `#session/${encodeURIComponent(returnSession.id)}` }) });
}

async function loadStatus() {
  const from = parseHash(location.hash).query.from;
  cameFromSession = Boolean(from);
  if (!from) returnSession = null;
  else if (returnSession?.id !== from || returnSession.status === 'failed') returnSession = await api(`/api/sessions/${encodeURIComponent(from)}`).then(session => ({ id: session.id, title: session.title, status: session.status })).catch(() => null);
  try {
    const next = await api('/api/status');
    applyStatusReport(next);
    const before = report ? lead(report).verdict : '';
    changed = new Set(report ? startLine(next).filter(step => previous.has(step.id) && previous.get(step.id) !== step.state).map(step => step.id) : []);
    previous = new Map(startLine(next).map(step => [step.id, step.state]));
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

/** The Status page (`#status`): whether a new session can start and where it stops, administrators' notes, whether agents pick up tickets, what waits for a workspace, recent failures by cause and where model requests went. */
export default {
  id: 'status',
  match: hash => hash === 'status' ? {} : null,
  load: loadStatus,
  render: renderStatus,
  actions: { 'status-refresh': () => loadStatus(), 'status-note-resolve': resolveNote },
  forms: { 'status-note': postNote },
};

live.register('status', { interval: 30000, refresh: loadStatus });
