import { escape } from './dom.js';
import { button, callout, card, chip, cluster, columns, copyLine, dl, emptyState, field, figures, form, note, row, rows, stack, stateBadge, statusLine } from '../components/index.js';
import { compactCount, duration, money, plural, relativeWords, dateTime } from './format.js';
import { collisionCallout, collisions, collisionsOf, runningRunsOf } from './collisions.js';

/** How each Linked Session state reads: its label, tone and glyph, the same for every surface that shows one. */
export const linkedStates = {
  working: { key: 'linked:working', label: 'Working', tone: 'live', live: true },
  waiting: { key: 'linked:waiting', label: 'Waiting for its person', tone: 'attention', glyph: 'bell' },
  idle: { key: 'linked:idle', label: 'Idle', tone: 'neutral', glyph: 'pause' },
  ended: { key: 'linked:ended', label: 'Ended', tone: 'neutral', glyph: 'check' },
  stale: { key: 'linked:stale', label: 'Not heard from', tone: 'neutral', glyph: 'clock' },
};

const harnessNames = { 'claude-code': 'Claude Code', opencode: 'OpenCode', codex: 'Codex', acp: 'ACP agent', 'vscode-copilot': 'VS Code Copilot' };
const waitingWords = { permission_prompt: 'asks for a permission', idle_prompt: 'waits for your next prompt', elicitation_dialog: 'asks you a question', agent_needs_input: 'needs your input' };

/** The name of a harness, such as `Claude Code` for `claude-code`. */
export function harnessName(harness) { return harnessNames[harness] ?? String(harness ?? 'Agent'); }

/** The harness and the cockpit a session runs in, such as `Claude Code in T3 Code`, or the harness alone in a terminal. */
export function sessionPlace(session) { return `${harnessName(session.harness)}${session.cockpit ? ` in ${session.cockpit.name}` : ''}`; }

/**
 * Where a session opens from Unfold: in Claude when it runs under Remote Control, else its thread in the cockpit it runs
 * in. Null when neither has an address for it.
 * @returns {{ app: string, url: string } | null}
 */
export function sessionOpens(session) {
  if (session.remoteUrl) return { app: 'Claude', url: session.remoteUrl };
  return session.cockpit?.url ? { app: session.cockpit.name, url: session.cockpit.url } : null;
}

/** One line saying what a Linked Session is doing: its state, what it waits for, and when it last reported. */
export function linkedStatusLine(session, now = Date.now()) {
  return `${(linkedStates[session.state] ?? linkedStates.idle).label} · ${heardLine(session, now)}`;
}

function heardLine(session, now) {
  const waits = session.state === 'waiting' && waitingWords[session.waitingFor] ? `${waitingWords[session.waitingFor]} · ` : '';
  return `${waits}last heard ${relativeWords(session.lastSeenAt, now)}`;
}

/** What a session's commits say about AI-written lines: `312 AI-written lines in 4 commits`, or why there is nothing to count. */
export function attributionLine(session) {
  const commits = session.commits ?? [];
  if (!commits.length) return 'No commits yet';
  const traced = commits.filter(entry => entry.aiLines !== null && entry.aiLines !== undefined);
  if (!traced.length) return `${plural(commits.length, 'commit')}, none with an Agent Trace record`;
  return `${compactCount(session.aiLines ?? 0)} AI-written ${session.aiLines === 1 ? 'line' : 'lines'} in ${plural(traced.length, 'commit')}${traced.length < commits.length ? ` of ${commits.length}` : ''}`;
}

/** The name a Linked Session shows: the server's display title, or its branch or harness when an older server sent none. */
export function sessionTitle(session) { return session.displayTitle || session.title || (session.branch ? `On ${session.branch}` : `${harnessName(session.harness)} session`); }

const howWords = { branch: 'by its branch', commit: 'by a commit message', mention: 'named in a prompt', pull_request: 'by its pull request' };

/** How a Work Item came to be linked, in words: `by its branch`, `named in a prompt`, or `by <person>`. */
export function linkedHow(entry) { return howWords[entry?.how] ?? `by ${entry?.linkedBy ?? 'a person'}`; }

const badgeOf = session => stateBadge(linkedStates[session.state] ?? linkedStates.idle);

/**
 * One Linked Session as a row that leads to its page.
 * @param {object} session
 * @param {{ now?: number, facts: string[], controls?: string }} options `facts` is what the page it stands on asks about.
 */
export function sessionRow(session, { now = Date.now(), facts, controls = '' }) {
  return row({ id: `linked-${session.id}`, level: 3, title: sessionTitle(session), href: `#linked-session/${encodeURIComponent(session.id)}`, text: facts.filter(Boolean).join(' · '), badge: badgeOf(session), meta: escape(heardLine(session, now)), controls });
}

function linkedRow(session, { now, canChange, workItemId }) {
  const how = howWords[session.workItems?.find(entry => entry.id === String(workItemId))?.how];
  const unlink = canChange && session.mine ? button({ label: 'Unlink', variant: 'ghost', size: 'sm', action: 'linked-session-unlink', data: { id: session.id, workItem: workItemId } }) : '';
  return sessionRow(session, { now, controls: unlink, facts: [`${sessionPlace(session)}${session.model ? ` · ${session.model}` : ''}`, session.mine ? 'you' : session.ownerName, session.branch ? `branch ${session.branch}` : '', attributionLine(session), how ? `linked ${how}` : ''] });
}

/**
 * The Work Item page's Agent sessions card: the sessions people run outside Unfold that are linked to this Work Item,
 * each with its state, owner, branch and AI-written lines. Empty when none is linked and the person has none to offer.
 * A warning leads it when two live sessions, or a live session and a running Run of this Work Item, work it at once.
 */
export function linkedSessionsMarkup(detail, linked, { now = Date.now(), canChange = true } = {}) {
  if (!linked || linked.error || !linked.sessions?.length) return '';
  const clash = collisionCallout(collisionsOf(collisions({ sessions: linked.sessions, runs: runningRunsOf(detail) }), { workItemId: detail.item.id }));
  return card({ id: 'work-linked-sessions', title: 'Agent sessions', subtitle: 'Sessions people run on their own machines that report to Unfold and are linked here.', icon: 'bot', flush: true, body: `${clash}${rows(linked.sessions.map(session => linkedRow(session, { now, canChange, workItemId: detail.item.id })))}`, region: true });
}

function recordedFigure(recorded) {
  return { label: 'Recorded estimate', value: money(recorded.costUsd), means: `What Unfold kept of Claude Code’s API-price estimate, read ${recorded.observedAt.slice(0, 10)}. It stays when the metrics store drops the session.` };
}

function telemetryFigures(telemetry, recorded) {
  const liveCost = typeof telemetry.costUsd === 'number' ? telemetry.costUsd : null;
  const keep = recorded && (liveCost === null || recorded.costUsd > liveCost) ? recordedFigure(recorded) : '';
  if (!telemetry.available) return stack([keep && figures([keep]), callout({ tone: 'neutral', title: 'No telemetry for this session', body: `<p>${escape(telemetry.reason || 'Claude Code sent no telemetry for this session to the stores this workbench reads.')}</p>` })].filter(Boolean));
  const { tokens } = telemetry;
  const counted = [
    telemetry.costUsd !== null ? { label: 'API-price estimate', value: money(telemetry.costUsd), means: 'What Claude Code estimates at API prices. A Claude plan is not billed this.' } : { label: 'API-price estimate', value: 'Not known yet', means: 'Claude Code has reported no cost for this session to the metrics store.', quiet: true },
    keep,
    tokens ? { label: 'Tokens', value: compactCount(tokens.input + tokens.output + tokens.cacheRead + tokens.cacheCreation), means: `${compactCount(tokens.output)} out · ${compactCount(tokens.cacheRead)} from cache` } : '',
    telemetry.activeSeconds !== null ? { label: 'Active time', value: duration(telemetry.activeSeconds) } : '',
    telemetry.events ? { label: 'Prompts', value: compactCount(telemetry.events.prompts), means: `${compactCount(telemetry.events.toolResults)} tool calls${telemetry.events.apiErrors ? ` · ${plural(telemetry.events.apiErrors, 'API error')}` : ''}` } : '',
  ].filter(Boolean);
  const tools = telemetry.tools.length ? note({ text: `Most used tools: ${telemetry.tools.map(entry => `${entry.name} ${compactCount(entry.count)}`).join(' · ')}` }) : '';
  return stack([figures(counted, { label: 'What this session used' }), tools, telemetry.reason ? note({ text: telemetry.reason }) : ''].filter(Boolean));
}

/** Who wrote a commit's AI lines: `main 12 · code-reviewer 40`, or a dash when the record names no agents. */
export function agentsText(agents) {
  const entries = Object.entries(agents ?? {}).filter(([, lines]) => lines > 0);
  if (!entries.length) return '<span class="meta">—</span>';
  return entries.map(([agent, lines]) => `${escape(agent === 'main' ? 'main agent' : agent)} ${escape(compactCount(lines))}`).join(' · ');
}

function commitRow(entry) {
  const lines = entry.aiLines === null || entry.aiLines === undefined ? 'No Agent Trace record' : `${compactCount(entry.aiLines)} AI-written ${entry.aiLines === 1 ? 'line' : 'lines'}`;
  const by = Object.values(entry.agents ?? {}).some(count => count > 0) ? ` · by ${agentsText(entry.agents)}` : '';
  const tool = entry.tool ? ` · <span title="Agent Trace record written by ${escape(entry.tool)}, not by Unfold's plugin">recorded by ${escape(entry.tool)}</span>` : '';
  return row({ title: entry.subject || entry.sha.slice(0, 10), textHtml: `<span class="mono">${escape(entry.sha.slice(0, 10))}</span> · ${escape(lines)}${by}${tool}${entry.trailer ? ' · has the Unfold-Session trailer' : ''}` });
}

function commitRows(session) {
  const commits = [...(session.commits ?? [])].reverse().slice(0, 50);
  if (!commits.length) return emptyState({ compact: true, icon: 'branch', title: 'No commits reported yet' });
  return `<div data-private>${rows(commits.map(commitRow), { label: 'Commits this session reported' })}</div>`;
}

/** The facts of one Linked Session as `[term, html]` pairs for its page. */
export function linkedFacts(session, now = Date.now()) {
  const when = value => `<time datetime="${escape(value)}" title="${escape(dateTime(value))}">${escape(relativeWords(value, now))}</time>`;
  return [
    ['Harness', escape(`${harnessName(session.harness)}${session.harnessVersion ? ` ${session.harnessVersion}` : ''}`)],
    ...(session.cockpit ? [['Runs in', escape(session.cockpit.name)]] : []),
    ['Model', session.model ? escape(session.model) : '<span class="meta">Not reported</span>'],
    ['Person', escape(session.mine ? 'You' : session.ownerName)],
    ['Repository', session.repository ? `<span class="mono">${escape(session.repository)}</span>` : '<span class="meta">Not reported</span>'],
    ['Branch', session.branch ? `<span class="mono">${escape(session.branch)}</span>` : '<span class="meta">Not reported</span>'],
    ['Started', when(session.startedAt)],
    ['Last heard', when(session.lastSeenAt)],
    ['Session id', `<span class="mono">${escape(session.id)}</span>`],
    ...(session.telemetry?.account ? [['Claude account', `<span class="mono" title="The account Claude Code reported in its telemetry. Unfold holds no Claude credential.">${escape(session.telemetry.account.uuid)}</span>`]] : []),
  ];
}

const workItemTitle = (id, titles) => titles[id] ? `${id} · ${titles[id]}` : `Work Item ${id}`;
const workItemHref = id => `#work/${encodeURIComponent(id)}`;

function suggestionRows(session, suggestions) {
  if (!session.mine || !suggestions?.length) return [];
  const reason = { pull_request: 'Maybe this one: its pull request is one this session opened', repository: 'Maybe this one: it is open on this repository' };
  return suggestions.map(entry => row({ title: `${entry.id} · ${entry.title}`, href: workItemHref(entry.id), text: reason[entry.reason] ?? 'Maybe this one', controls: button({ label: 'Link', ariaLabel: `Link Work Item ${entry.id}`, size: 'sm', action: 'linked-session-suggest', data: { id: session.id, workItem: entry.id } }) }));
}

/** The head of a session's page: its state, where it works, its Work Items, its cost so far and how to resume it. */
function sessionHeader(session, { now, workItems }) {
  const where = session.repository ? `${session.repository}${session.branch ? ` @ ${session.branch}` : ''}` : session.branch;
  const live = session.telemetry?.available && typeof session.telemetry.costUsd === 'number' ? session.telemetry.costUsd : null;
  const known = [live, session.recordedUsage?.costUsd].filter(value => typeof value === 'number');
  const cost = known.length ? `≈ ${money(Math.max(...known))} API-price estimate` : '';
  const items = (session.workItems ?? []).map(entry => chip({ label: workItemTitle(entry.id, workItems), href: workItemHref(entry.id), icon: 'work' }));
  const opens = sessionOpens(session);
  const state = linkedStates[session.state] ?? linkedStates.idle;
  return card({ id: 'linked-session-head', body: stack([
    statusLine({ tone: state.tone, live: state.live, text: state.label, detail: heardLine(session, now) }),
    `<p>${escape([`${sessionPlace(session)}${session.model ? ` · ${session.model}` : ''}`, session.mine ? 'you' : session.ownerName, cost].filter(Boolean).join(' · '))}</p>${where ? `<p class="mono">${escape(where)}</p>` : ''}`,
    items.length ? cluster(items) : '',
    session.mine && session.resume ? copyLine({ label: 'Resume it on your machine', text: session.resume, multiline: true }) : '',
    session.mine && opens ? cluster([button({ label: `Open in ${opens.app}`, href: opens.url, external: true })]) : '',
  ].filter(Boolean)) });
}

function workItemsCard(session, { workItems, suggestions }) {
  const linked = (session.workItems ?? []).map(entry => row({ title: workItemTitle(entry.id, workItems), href: workItemHref(entry.id), text: `Linked ${linkedHow(entry)}`, controls: session.mine ? button({ label: 'Unlink', ariaLabel: `Unlink Work Item ${entry.id}`, variant: 'ghost', size: 'sm', action: 'linked-session-unlink', data: { id: session.id, workItem: entry.id } }) : '' }));
  const none = linked.length ? '' : emptyState({ icon: 'work', title: 'Not linked to a Work Item', body: 'Link it here, or name the Work Item or its task (VIK-123) in a prompt or a commit message. The Work Item’s own branch, a branch that names the task, such as feat/vik-123-login, and a pull request of the Work Item link it too.', compact: true });
  const choices = [...linked, ...suggestionRows(session, suggestions)];
  const link = session.mine ? form({ name: 'linked-session-link', data: { id: session.id }, compact: true, fields: [field({ id: 'linked-session-work-item', name: 'workItem', label: 'Link to Work Item', inputmode: 'numeric', pattern: '[0-9]*', autocomplete: 'off', placeholder: '184', width: 'sm' })], actions: [button({ label: 'Link', type: 'submit' })] }) : '';
  return card({ id: 'linked-session-work', title: 'Work Items', body: stack([none, choices.length ? rows(choices) : '', link].filter(Boolean)) });
}

function telemetryCard(session) {
  if (!session.telemetry) return '';
  const dashboard = session.telemetry.dashboardUrl ? button({ label: 'Open in Grafana', href: session.telemetry.dashboardUrl, external: true, size: 'sm', variant: 'ghost' }) : '';
  return card({ id: 'linked-session-telemetry', title: 'Telemetry', subtitle: 'From Claude Code\'s OpenTelemetry export. Prompts and tool content are never read here.', actions: dashboard, body: telemetryFigures(session.telemetry, session.recordedUsage) });
}

function commitsCard(session) {
  const traced = session.commits?.some(entry => entry.aiLines !== null && entry.aiLines !== undefined);
  const records = traced ? button({ label: 'Agent Trace records', icon: 'download', href: `/api/linked-sessions/${encodeURIComponent(session.id)}/agent-trace`, size: 'sm', variant: 'ghost' }) : '';
  const pullRequests = session.pullRequests?.length ? rows(session.pullRequests.map(url => row({ title: url.replace(/^https:\/\//, ''), href: url, external: true, text: 'Pull request' }))) : '';
  return card({ id: 'linked-session-commits', title: 'Commits', subtitle: attributionLine(session), actions: records, flush: true, body: `${commitRows(session)}${pullRequests}` });
}

/**
 * The page of one Linked Session (`#linked-session/<id>`): state, facts, Work Items, telemetry, commits and how to
 * resume it, with `act` (what its owner does on it: answer, message, hand over) beside the
 * reference cards. A head says its state, where it works and how to resume it. `clashes`, from `collisions`, leads it with a warning when other live work shares its Work Item or
 * branch.
 */
export function linkedSessionPage(session, { now = Date.now(), workItems = {}, suggestions = [], clashes = [], act = [] } = {}) {
  const about = card({ id: 'linked-session-about', title: 'Details', body: dl(linkedFacts(session, now), { rows: true }) });
  const reference = stack([workItemsCard(session, { workItems, suggestions }), telemetryCard(session), commitsCard(session), about].filter(Boolean), { gap: 'lg' });
  const doing = [act].flat().filter(Boolean);
  return `${collisionCallout(clashes, { sessionId: session.id })}${sessionHeader(session, { now, workItems })}${doing.length ? columns([stack(doing, { gap: 'lg' }), reference], { min: 'lg' }) : reference}`;
}
