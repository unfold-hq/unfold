import { button, copyLine, figures, note, rows, row, stack, standing } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { compactCount, compactDuration, duration, money, plural, relativeWords, time } from '../../core/format.js';
import { permissionButtons, secondsLeft } from '../../core/linked-permissions.js';
import { harnessName, linkedStates, sessionOpens } from '../../core/linked-sessions.js';

const waits = Object.freeze({ permission_prompt: 'asks for a permission', idle_prompt: 'waits for the next prompt', elicitation_dialog: 'asks a question', agent_needs_input: 'needs input' });

function headOf(session) {
  const name = harnessName(session.harness);
  if (session.state === 'working') return `${name} is working`;
  if (session.state === 'waiting') return `${name} ${waits[session.waitingFor] ?? `waits for ${session.mine ? 'you' : session.ownerName}`}`;
  if (session.state === 'ended') return 'This session ended';
  if (session.state === 'stale') return `Nothing heard from ${name} lately`;
  return `${name} is idle`;
}

/**
 * One prompt a session waits on: the tool, what the agent says it does as text, how long it still waits here, and
 * the two answers. Unfold never offers to allow it always.
 */
export function permissionRow(request, { now = Date.now() } = {}) {
  const left = secondsLeft(request, now);
  const until = left === null ? '' : left > 0 ? `Waits for an answer here for ${compactDuration(left)} more, until ${time(request.expiresAt)}; your terminal can answer at any time.` : 'No longer waits for an answer here. Answer it in your terminal.';
  return row({ id: `linked-page-request-${request.id}`, title: request.summary, text: [request.tool, request.detail].filter(Boolean).join(' · '), meta: [escape(until)].filter(Boolean), controls: left === 0 ? '' : permissionButtons(request, { prefix: 'linked-page' }) });
}

function asked({ session, permissions, now }) {
  if (!session.mine || !permissions?.length) return '';
  return stack([rows(permissions.map(request => permissionRow(request, { now })), { label: 'Waiting for your answer', framed: true }), note({ text: 'Approving runs the tool on your machine, once. The summary comes from the session, so read it as the agent’s words.' })]);
}

/** Where a session on a person's own computer stands, the prompts it waits on, and how its owner gets back to it. */
export function linkedStanding(model) {
  const { session, now, permissions } = model;
  const { tone, live, glyph } = linkedStates[session.state] ?? linkedStates.idle;
  const opens = session.mine ? sessionOpens(session) : null;
  const resume = session.mine && session.resume ? copyLine({ label: 'Resume it on your machine', text: session.resume, multiline: true }) : '';
  return standing({
    id: 'linked-session', tone, live, icon: glyph, head: headOf(session), sub: `Last heard ${relativeWords(session.lastSeenAt, now)}`,
    actions: opens ? button({ label: `Open in ${opens.app}`, href: opens.url, external: true, variant: permissions?.length ? undefined : 'primary' }) : '', extra: stack([asked(model), resume]),
  });
}

function costFigure({ costUsd }, recorded) {
  const live = typeof costUsd === 'number' ? costUsd : null;
  if (recorded && (live === null || recorded.costUsd > live)) return { label: 'API-price estimate', value: money(recorded.costUsd), means: `Recorded by Unfold, read ${recorded.observedAt.slice(0, 10)}. It stays when the metrics store drops the session.` };
  if (live === null) return { label: 'API-price estimate', value: 'Not known yet', means: 'Claude Code has reported no cost for this session.', quiet: true };
  return { label: 'API-price estimate', value: money(live), means: 'What Claude Code estimates. A Claude plan is not billed this.' };
}

/** What a session used, from its own telemetry, or why nothing is known; '' for someone who may not see it. */
export function linkedFigures({ telemetry, recordedUsage }) {
  if (!telemetry) return '';
  const { tokens, events, activeSeconds, tools = [] } = telemetry;
  const counted = [
    telemetry.available || recordedUsage ? costFigure(telemetry, recordedUsage) : null,
    tokens ? { label: 'Tokens', value: compactCount(tokens.input + tokens.output + tokens.cacheRead + tokens.cacheCreation), means: `${compactCount(tokens.output)} out, ${compactCount(tokens.cacheRead)} from cache` } : null,
    typeof activeSeconds === 'number' ? { label: 'Active time', value: duration(activeSeconds) } : null,
    events ? { label: 'Prompts', value: compactCount(events.prompts), means: [plural(events.toolResults, 'tool call'), events.apiErrors ? plural(events.apiErrors, 'API error') : ''].filter(Boolean).join(', ') } : null,
  ].filter(Boolean);
  const why = telemetry.available ? telemetry.reason : `No telemetry for this session. ${telemetry.reason || 'Claude Code sent none to the stores this workbench reads.'}`;
  return stack([
    counted.length ? figures(counted, { label: 'What this session used' }) : '', tools.length ? note({ text: `Most used tools: ${tools.map(entry => `${entry.name} ${compactCount(entry.count)}`).join(', ')}` }) : '', why ? note({ text: why }) : '',
  ]);
}
