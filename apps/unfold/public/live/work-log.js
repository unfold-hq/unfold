import { actionList, actionPlan } from '../components/action-list.js';
import { actionCounts, actionLines, everyLine, latestAction } from '../core/action-lines.js';
import { spokenLine } from '../core/action-words.js';
import { opening } from '../core/agent-text.js';
import { button } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { dayKey, dayLabel, plural, time } from '../core/format.js';
import { handOverNote } from '../core/hand-over.js';
import { failureNote, runFailure, runFailureText } from '../core/states.js';
import { foldTranscript } from '../run-transcript.js';
import { escape, span } from './parts.js';

const textLength = 180;
const toMs = value => { const at = typeof value === 'number' ? value : Date.parse(value ?? ''); return Number.isFinite(at) ? at : null; };
const said = text => String(text ?? '').replace(/^\s*\*{0,2}Reasoning\*{0,2}:\s*/, '').replace(/^\s*(?:[-*+]|#{1,6})\s+/, '').trim();
const clock = at => at === null ? '' : time(at, { seconds: true });

function eventLine({ at, glyph = '', main }) {
  return `<span class="wp-line-time">${escape(clock(at))}</span><span class="wp-line-mark" aria-hidden="true">${glyph ? icon(glyph) : ''}</span><span class="wp-line-main">${main}</span>`;
}

function endLine(run, { live, runs }) {
  const failure = runFailure(run);
  if (!failure && run.outcome !== 'stuck') return [];
  const { reason, output } = runFailureText(run);
  const note = handOverNote(run, runs.values()) || (failure ? failureNote(failure, { live }) : '');
  return [{ type: 'end', key: 'end', at: toMs(run.finishedAt), title: failure ? failure.label : 'The agent got stuck', reason: reason ?? '', note, output: output ?? '', trouble: true }];
}

const status = text => `<p class="wp-log-status">${escape(text)}</p>`;

const notRead = (run, error) => `<p class="wp-log-status">${escape(`The log could not be read. ${error.message}`)} ${button({ label: 'Try again', icon: 'refresh', size: 'xs', action: 'work-run-transcript-retry', data: { id: run.id } })}</p>`;

function actionsOf(run, entry, now) {
  if (!entry?.data?.available) return { lines: [], plan: null };
  const working = run.state === 'running';
  const folded = foldTranscript(entry.entries ?? [], { known: entry.trimmed ? null : 0 });
  return { lines: actionLines(folded.items, working ? now : toMs(run.finishedAt), { working }), plan: folded.plan };
}

function whyEmpty(run, entry, lines) {
  if (run.state === 'pending') return status('This agent has not started yet.');
  if (!entry?.data) return entry?.error ? notRead(run, entry.error) : '<p class="wp-log-status" aria-busy="true">Loading the log…</p>';
  if (!entry.data.available) return status(entry.data.message || 'This Ploeg records no log of what an agent does.');
  if (!lines.length) return status(run.state === 'running' ? 'Lines appear here as the agent works.' : 'Ploeg recorded nothing for this agent.');
  return entry.trimmed ? status('Only the newest lines are shown. Copy or download starts with these too.') : '';
}

function runLines(run, entry, { lines, plan }, context) {
  const id = `wp-${run.id}`;
  const all = [...lines, ...endLine(run, context)];
  const list = all.length ? actionList(all, { id, label: `What ${run.role || 'the agent'} did`, now: context.now, whole: context.filter !== 'all' }) : '';
  return `${whyEmpty(run, entry, lines)}${actionPlan(plan, { id: `${id}-plan` })}${list}`;
}

const toneGlyphs = Object.freeze({ success: 'check', danger: 'x', attention: 'alert' });

function runEntry(entry, context) {
  const run = context.runs.get(String(entry.id));
  if (!run) return '';
  const transcript = context.transcripts?.get(String(run.id));
  const result = context.runTone(run);
  const did = actionsOf(run, transcript, context.now);
  const { actions, trouble } = actionCounts(did.lines);
  const working = run.state === 'running';
  const facts = `${actions ? `<span class="wp-run-cause">${escape(plural(actions, 'action'))}</span>` : ''}${trouble ? `<span class="wp-run-trouble">${escape(plural(trouble, 'error'))}</span>` : ''}${entry.cause ? `<span class="wp-run-cause">${escape(entry.cause)}</span>` : ''}`;
  const line = said(working ? latestAction(did.lines) || entry.move?.title : entry.said);
  const mark = working ? '<span class="wp-step-live"></span>' : icon(toneGlyphs[result.tone] ?? 'circle');
  const summary = `<summary class="wp-run-sum"><span class="wp-line-time">${escape(clock(entry.at))}</span><span class="wp-run-mark" data-tone="${escape(result.tone ?? 'neutral')}" aria-hidden="true">${mark}</span><span class="wp-run-main"><span class="wp-run-name"><strong>${escape(entry.role)}</strong><span class="wp-run-result" data-tone="${escape(result.tone ?? 'neutral')}">${escape(result.label)}</span>${facts}</span>${line ? `<span class="wp-run-said" data-private>${escape(opening(line, textLength))}</span>` : ''}</span><span class="wp-line-took">${escape(span(entry.seconds) || '0 s')}</span>${icon('chevron-down')}</summary>`;
  const more = context.runFacts ? `<details class="wp-run-more" id="wp-more-${escape(run.id)}"><summary>Report, cost and machine log of this agent${icon('chevron-down')}</summary><div class="work-run-body">${context.runFacts(String(run.id))}</div></details>` : '';
  return `<details class="wp-run" id="work-run-${escape(run.id)}" data-log-run="${escape(run.id)}"${context.open.has(String(run.id)) ? ' open' : ''}>${summary}<div class="wp-run-body">${runLines(run, transcript, did, context)}${more}</div></details>`;
}

function burst(entry, context) {
  const members = entry.members ?? [{ id: entry.id, n: entry.n }];
  if (members.length < 2) return runEntry(entry, context);
  const each = members.map(({ id, n }) => {
    const run = context.runs.get(String(id));
    const from = toMs(run?.startedAt);
    const to = toMs(run?.finishedAt);
    return runEntry({ ...entry, id, n, at: from, seconds: from !== null && to !== null ? (to - from) / 1000 : 0 }, context);
  }).join('');
  return `<details class="wp-burst" id="wp-burst-${escape(members[0].id)}"${members.some(({ id }) => context.open.has(String(id))) ? ' open' : ''}><summary class="wp-run-sum"><span class="wp-line-time">${escape(clock(entry.at))}</span><span class="wp-run-mark" data-tone="attention" aria-hidden="true">${icon('alert')}</span><span class="wp-run-main"><span class="wp-run-name"><strong>${escape(`${members.length} tries of ${entry.role} lost`)}</strong></span><span class="wp-run-said">The machine or the connection failed, not the agent.</span></span><span class="wp-line-took">${escape(span(entry.seconds))}</span>${icon('chevron-down')}</summary><div class="wp-burst-runs">${each}</div></details>`;
}

const people = Object.freeze({
  brief: entry => ({ glyph: 'tasks', lead: entry.who === 'The tracker' ? 'The task came in' : `${entry.who} wrote the task` }),
  context: entry => ({ glyph: 'file', lead: `${entry.who} added ${entry.name}`, text: entry.note }),
  ask: entry => ({ glyph: 'help-circle', lead: `${entry.who} asked: ${entry.question}`, text: entry.answer || (entry.status === 'answering' ? 'Answering…' : 'No answer.') }),
  steer: entry => ({ glyph: 'send', lead: `${entry.who} told the agents`, text: entry.text }),
  note: entry => ({ glyph: 'send', lead: `${entry.who} left a note for the agents`, text: entry.readBy ? `${entry.readBy.role} read it at ${time(entry.readBy.at)}.` : 'The next agent reads it.' }),
  reply: entry => ({ glyph: 'send', lead: entry.role ? `${entry.who} answered the ${entry.role}` : `${entry.who} answered an agent`, text: [entry.question, entry.text].filter(Boolean).join(' ') }),
  linked: entry => ({ glyph: 'terminal', lead: `${entry.who} worked on it in ${entry.harness}`, text: [entry.commits ? plural(entry.commits, 'commit') : '', entry.branch ? `on ${entry.branch}` : ''].filter(Boolean).join(' ') }),
  unstarted: entry => ({ glyph: 'circle-slash', lead: 'An attempt closed before an agent started', text: `${entry.reason ? `${entry.reason}. ` : ''}Nothing was spent.` }),
});

function eventRow(entry) {
  const made = people[entry.kind]?.(entry);
  if (!made) return '';
  return `<div class="wp-event is-${entry.kind}">${eventLine({ at: entry.at, glyph: made.glyph, main: `<span class="wp-line-name" data-private>${escape(made.lead)}</span>${made.text ? `<span class="wp-line-text" data-private>${escape(made.text)}</span>` : ''}` })}</div>`;
}

function openRuns(runs, state) {
  const running = runs.filter(run => run.state === 'running');
  if (running.length) return new Set(running.map(run => String(run.id)));
  if (!['needs_human', 'stale'].includes(state)) return new Set();
  const failed = [...runs].filter(run => runFailure(run) || run.outcome === 'stuck').sort((a, b) => (toMs(b.finishedAt) ?? 0) - (toMs(a.finishedAt) ?? 0))[0];
  return new Set(failed ? [String(failed.id)] : []);
}

const filters = Object.freeze([['all', 'Everything'], ['trouble', 'Errors only'], ['change', 'Changes only']]);

/**
 * The one log of a Work Item, oldest first with clock times: every agent as a line that opens to what it did, and
 * between them what people asked, answered and added. A failed command stands open where it happened with the end of
 * its output, and a failed Run ends with its reason and what happens next. The running agent, or the one that stopped
 * the work, starts open.
 * @param {object} view A `workView` result.
 * @param {object} options
 * @param {object[]} options.runs The Work Item's Runs as Ploeg reports them.
 * @param {Map<string, object>|null} [options.transcripts] The view's transcript state per Run.
 * @param {(run: object) => { tone?: string, label: string }} options.runTone
 * @param {(runId: string) => string} [options.runFacts] The report, cost and machine log of one Run.
 * @param {'all'|'trouble'|'change'} [options.filter]
 * @returns {string}
 */
export function workLog(view, { runs, transcripts = null, runTone, runFacts = null, filter = 'all' }) {
  const { live } = view;
  const context = { runs: new Map(runs.map(run => [String(run.id), run])), transcripts, runTone, runFacts, filter, now: live.now, live: !['done', 'withdrawn', 'needs_human', 'stale'].includes(live.state), open: openRuns(runs, live.state) };
  let shownDay = '';
  let attempt = 0;
  const rows = [];
  for (const entry of view.entries) {
    if (entry.kind === 'admit') { attempt = entry.attempt; if (live.attempts.length > 1) rows.push(`<li class="wp-log-attempt"><h3>${escape(`Attempt ${attempt}`)}</h3></li>`); continue; }
    if (entry.kind === 'fold') { rows.push(`<li class="wp-log-pause">${escape(`${span(entry.seconds)} without work · ${entry.reason}`)}</li>`); continue; }
    if (dayKey(entry.at) !== shownDay) { shownDay = dayKey(entry.at); rows.push(`<li class="wp-log-day">${escape(dayLabel(entry.at, live.now))}</li>`); }
    rows.push(`<li>${entry.kind === 'run' ? burst(entry, context) : eventRow(entry)}</li>`);
  }
  const name = `wp-filter-${view.id}`;
  const choices = filters.map(([value, label]) => `<label class="wp-filter-choice"><input class="wp-filter-radio" type="radio" id="${escape(`${name}-${value}`)}" name="${escape(name)}" value="${value}"${filter === value ? ' checked' : ''}><span>${label}</span></label>`).join('');
  const tools = runs.some(run => run.startedAt) ? `<div class="wp-log-tools"><fieldset class="wp-filter"><legend class="sr-only">Show in the log</legend>${choices}</fieldset>${button({ label: 'Copy log', icon: 'copy', size: 'sm', variant: 'ghost', action: 'work-log-copy' })}${button({ label: 'Download log', icon: 'download', size: 'sm', variant: 'ghost', action: 'work-log-download' })}</div>` : '';
  return `<section class="wp-log" id="work-log" aria-labelledby="work-log-title"><header class="wp-section-head"><h2 id="work-log-title">Log</h2>${tools}</header><ol class="wp-log-list">${rows.join('')}</ol></section>`;
}

function callText({ trouble, words, command, paths }) {
  const did = command && words.mono ? words.did : spokenLine(words);
  return [trouble ? 'FAILED' : '', did, command ? `$ ${command}` : paths.join(' ')].filter(Boolean).join(' ');
}

/**
 * The same log as plain text, to copy or download: one line per thing an agent did with its date and time, output
 * indented under it, and why a Run failed.
 * @param {object} detail A Ploeg Work Item detail.
 * @param {Map<string, object>|null} transcripts The view's transcript state per Run.
 * @returns {string}
 */
export function logText(detail, transcripts) {
  const stamp = at => at === null ? '' : new Date(at).toISOString();
  const indent = text => text.split('\n').map(line => `    ${line}`).join('\n');
  const parts = [`Work Item ${detail.item.id}: ${detail.item.title}`];
  const started = [...(detail.runs ?? [])].filter(run => run.startedAt).sort((a, b) => toMs(a.startedAt) - toMs(b.startedAt));
  for (const run of started) {
    parts.push('', `== ${run.role || 'agent'} · Run ${run.id} · ${stamp(toMs(run.startedAt))} to ${stamp(toMs(run.finishedAt)) || 'now'}`);
    const entry = transcripts?.get(String(run.id));
    if (!entry?.data?.available) parts.push('No log was recorded.');
    else for (const row of everyLine(actionLines(foldTranscript(entry.entries ?? [], { known: null }).items, null))) {
      const text = row.type === 'call' ? callText(row) : String(row.text ?? '').replace(/\s+/g, ' ').trim();
      parts.push(`${stamp(row.at)} ${text}`);
      if (row.output) parts.push(indent(row.output));
    }
    const failure = runFailure(run);
    if (failure || run.outcome === 'stuck') parts.push(`${stamp(toMs(run.finishedAt))} FAILED ${failure?.label ?? 'The agent got stuck'}`, ...[run.stuckReason, handOverNote(run, detail.runs)].filter(Boolean).map(indent));
  }
  return `${parts.join('\n')}\n`;
}
