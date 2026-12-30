import { activityOf } from '../core/activity.js';
import { opening } from '../core/agent-text.js';
import { button } from '../core/ui.js';
import { icon } from '../core/icons.js';
import { dayKey, dayLabel, plural, time } from '../core/format.js';
import { handOverNote } from '../core/hand-over.js';
import { failureNote, runFailure, runFailureText } from '../core/states.js';
import { testResult } from '../core/test-result.js';
import { foldTranscript, toolHeading } from '../run-transcript.js';
import { cx, escape, span } from './parts.js';

const quietAtLeast = 3;
const shownOutput = 12;
const textLength = 180;
const shownLines = 60;
const glyphs = Object.freeze({ change: 'code', ship: 'branch', verify: 'check-circle', setup: 'settings', wait: 'clock', orient: 'eye', explore: 'search', other: 'terminal' });
const toMs = value => { const at = typeof value === 'number' ? value : Date.parse(value ?? ''); return Number.isFinite(at) ? at : null; };
const said = text => String(text ?? '').replace(/^\s*\*{0,2}Reasoning\*{0,2}:\s*/, '').replace(/^\s*(?:[-*+]|#{1,6})\s+/, '').trim();
const clock = at => at === null ? '' : time(at, { seconds: true });

function callRow(item) {
  const output = item.outputs.join('\n').replace(/\s+$/, '');
  const { activity } = activityOf({ kind: item.toolKind || 'other', input: item.input ?? '', title: item.title ?? '', paths: item.paths ?? [] });
  const tests = activity === 'verify' ? testResult(output) : null;
  return { type: 'call', key: item.key, ...toolHeading(item), paths: item.paths ?? [], output, activity, tests, trouble: item.status === 'failed' || tests === 'failed', change: activity === 'change' || activity === 'ship' };
}

function rowOf(item) {
  if (item.type === 'tool') return callRow(item);
  if (item.type === 'gap') return { type: 'gap', key: item.key, text: `${plural(item.missing, 'entry', 'entries')} did not reach Ploeg here.` };
  if (item.type === 'truncated') return { type: 'gap', key: item.key, text: item.text || 'The recording reached its limit and stopped here.' };
  return { type: item.type === 'stage' ? 'stage' : item.type === 'thought' ? 'thought' : 'said', key: item.key, text: item.text };
}

const isQuiet = row => row.type === 'thought' || (row.type === 'call' && !row.trouble && ['orient', 'explore'].includes(row.activity));

function grouped(rows) {
  const out = [];
  let run = [];
  const flush = () => {
    const calls = run.filter(row => row.type === 'call');
    if (calls.length >= quietAtLeast) out.push({ type: 'quiet', key: run[0].key, at: run[0].at, seconds: run.reduce((sum, row) => sum + (row.seconds ?? 0), 0), calls: calls.length, rows: run });
    else out.push(...run);
    run = [];
  };
  for (const row of rows) if (isQuiet(row)) run.push(row); else { flush(); out.push(row); }
  flush();
  return out;
}

/**
 * What an agent did in one Run, as the lines of its log: every line with its time and how long it lasted until the
 * next one, a failed command or test marked as `trouble`, and three or more calls that only read or search after each
 * other as one `quiet` line that holds them.
 * @param {object[]} items Folded transcript items, as `foldTranscript` returns them.
 * @param {number|null} end When the Run ended, or now while it works.
 * @returns {object[]}
 */
export function logLines(items, end) {
  const times = items.map(item => toMs(item.at));
  const next = index => times.slice(index + 1).find(at => at !== null) ?? end;
  const rows = items.map((item, index) => {
    const until = next(index);
    return { ...rowOf(item), at: times[index], seconds: times[index] === null || until === null ? null : Math.max(0, (until - times[index]) / 1000) };
  });
  return grouped(rows);
}

const flat = lines => lines.flatMap(line => line.type === 'quiet' ? line.rows : [line]);
const lasted = seconds => seconds !== null && seconds >= 1 ? span(seconds) : '';

function lineRow({ at, glyph = '', main, seconds = null }) {
  return `<span class="wp-line-time">${escape(clock(at))}</span><span class="wp-line-mark" aria-hidden="true">${glyph ? icon(glyph) : ''}</span><span class="wp-line-main">${main}</span><span class="wp-line-took">${escape(lasted(seconds))}</span>`;
}

function outputMarkup(output, id) {
  const lines = output.split('\n');
  const from = lines.length > shownOutput + 3 ? lines.length - shownOutput : 0;
  const earlier = from ? `<details class="wp-output-more" id="${escape(id)}-more"><summary>${escape(plural(from, 'earlier line'))}</summary><pre data-private>${escape(lines.slice(0, from).join('\n'))}</pre></details>` : '';
  return `<div class="wp-output" data-private>${earlier}<pre data-private>${escape(lines.slice(from).join('\n'))}</pre></div>`;
}

const testWords = Object.freeze({ passed: 'Tests passed', failed: 'Tests failed' });

function callLine(row, id) {
  const chip = row.tests ? `<span class="wp-line-chip is-${row.tests}">${testWords[row.tests]}</span>` : row.trouble ? '<span class="wp-line-chip is-failed">Failed</span>' : '';
  const name = row.label || (row.command ? '' : 'Tool call');
  const files = row.paths.filter(path => !name.includes(path) && !row.command.includes(path));
  const main = `${chip}${name ? `<span class="wp-line-name">${escape(name)}</span>` : ''}${row.command ? `<code data-private>${escape(row.command)}</code>` : ''}${files.length ? `<code data-private>${escape(files.join(' '))}</code>` : ''}`;
  const content = lineRow({ at: row.at, glyph: row.trouble ? 'x' : glyphs[row.activity] ?? 'terminal', main, seconds: row.seconds });
  const facts = `${row.trouble ? ' data-trouble' : ''}${row.change ? ' data-change' : ''}`;
  if (!row.output) return `<li class="${cx('wp-line', row.trouble ? 'is-trouble' : '')}"${facts}><div class="wp-line-row">${content}</div></li>`;
  return `<li class="${cx('wp-line', row.trouble ? 'is-trouble' : '')}"${facts}><details id="${escape(id)}"${row.trouble ? ' open' : ''}><summary class="wp-line-row">${content}</summary>${outputMarkup(row.output, id)}</details></li>`;
}

function textLine(row, id) {
  const text = said(row.text);
  const short = opening(text, textLength);
  const plain = short === text.replace(/\s+/g, ' ');
  const glyph = row.type === 'thought' ? 'spark' : row.type === 'said' ? 'bot' : '';
  const content = lineRow({ at: row.at, glyph, main: `<span class="wp-line-text" data-private>${escape(short || 'Stage')}</span>`, seconds: row.type === 'stage' ? null : row.seconds });
  if (plain || !text) return `<li class="wp-line is-${row.type}"><div class="wp-line-row">${content}</div></li>`;
  return `<li class="wp-line is-${row.type}"><details id="${escape(id)}"><summary class="wp-line-row">${content}</summary><div class="wp-output is-text" data-private><p>${escape(text)}</p></div></details></li>`;
}

function lineMarkup(row, base) {
  const id = `${base}-${row.key}`;
  if (row.type === 'call') return callLine(row, id);
  if (row.type === 'quiet') return `<li class="wp-line is-quiet"><details id="${escape(id)}"><summary class="wp-line-row">${lineRow({ at: row.at, glyph: 'search', main: `<span class="wp-line-name">Read and searched</span><span class="wp-line-count">${escape(plural(row.calls, 'call'))}</span>`, seconds: row.seconds })}</summary><ol class="wp-lines">${row.rows.map(inner => lineMarkup(inner, base)).join('')}</ol></details></li>`;
  if (row.type === 'gap') return `<li class="wp-line is-gap"><div class="wp-line-row">${lineRow({ at: row.at, glyph: 'alert', main: escape(row.text) })}</div></li>`;
  return textLine(row, id);
}

function failureLine(run, { live, runs }) {
  const failure = runFailure(run);
  if (!failure && run.outcome !== 'stuck') return '';
  const { reason, output } = runFailureText(run);
  const title = failure ? failure.label : 'The agent got stuck';
  const note = handOverNote(run, runs.values()) || (failure ? failureNote(failure, { live }) : '');
  const id = `wp-end-${run.id}`;
  return `<li class="wp-line is-trouble is-end" data-trouble><div class="wp-line-row">${lineRow({ at: toMs(run.finishedAt), glyph: 'x', main: `<strong>${escape(title)}</strong>${reason ? `<span class="wp-line-text" data-private>${escape(reason)}</span>` : ''}${note ? `<span class="wp-line-text">${escape(note)}</span>` : ''}` })}</div>${output ? outputMarkup(output, id) : ''}</li>`;
}

const status = text => `<p class="wp-log-status">${escape(text)}</p>`;

function runLines(run, entry, { now, live, filter, runs }) {
  const failure = failureLine(run, { live, runs });
  const end = failure ? `<ol class="wp-lines">${failure}</ol>` : '';
  if (run.state === 'pending') return status('This agent has not started yet.');
  if (!entry?.data) return `${entry?.error ? `<p class="wp-log-status">${escape(`The log could not be read. ${entry.error.message}`)} ${button({ label: 'Try again', icon: 'refresh', size: 'xs', action: 'work-run-transcript-retry', data: { id: run.id } })}</p>` : '<p class="wp-log-status" aria-busy="true">Loading the log…</p>'}${end}`;
  if (!entry.data.available) return `${status(entry.data.message || 'This Ploeg records no log of what an agent does.')}${end}`;
  const lines = logLines(foldTranscript(entry.entries ?? [], { known: entry.trimmed ? null : 0 }).items, run.state === 'running' ? now : toMs(run.finishedAt));
  if (!lines.length) return `${status(run.state === 'running' ? 'Lines appear here as the agent works.' : 'Ploeg recorded nothing for this agent.')}${end}`;
  const trimmed = entry.trimmed ? status('Only the newest lines are shown. Copy or download starts with these too.') : '';
  const from = filter === 'all' && lines.length > shownLines * 1.5 ? lines.length - shownLines : 0;
  const draw = part => part.map(line => lineMarkup(line, `wp-${run.id}`)).join('');
  const errors = flat(lines.slice(0, from)).filter(row => row.trouble).length;
  const older = from ? `<details class="wp-older-lines" id="wp-older-lines-${escape(run.id)}"><summary>${escape(`Show ${plural(from, 'earlier line')}${errors ? `, with ${plural(errors, 'error')}` : ''}`)}</summary><ol class="wp-lines">${draw(lines.slice(0, from))}</ol></details>` : '';
  return `${trimmed}${older}<ol class="wp-lines">${draw(lines.slice(from))}${failure}</ol>`;
}

function troubleCount(run, entry) {
  if (!entry?.data?.available) return 0;
  return flat(logLines(foldTranscript(entry.entries ?? [], { known: null }).items, null)).filter(row => row.trouble).length;
}

const toneGlyphs = Object.freeze({ success: 'check', danger: 'x', attention: 'alert' });

function runEntry(entry, context) {
  const run = context.runs.get(String(entry.id));
  if (!run) return '';
  const transcript = context.transcripts?.get(String(run.id));
  const result = context.runTone(run);
  const trouble = troubleCount(run, transcript);
  const working = run.state === 'running';
  const facts = `${trouble ? `<span class="wp-run-trouble">${escape(plural(trouble, 'error'))}</span>` : ''}${entry.cause ? `<span class="wp-run-cause">${escape(entry.cause)}</span>` : ''}`;
  const line = said(working ? entry.move?.title : entry.said);
  const mark = working ? '<span class="wp-step-live"></span>' : icon(toneGlyphs[result.tone] ?? 'circle');
  const summary = `<summary class="wp-run-sum"><span class="wp-line-time">${escape(clock(entry.at))}</span><span class="wp-run-mark" data-tone="${escape(result.tone ?? 'neutral')}" aria-hidden="true">${mark}</span><span class="wp-run-main"><span class="wp-run-name"><strong>${escape(entry.role)}</strong><span class="wp-run-result" data-tone="${escape(result.tone ?? 'neutral')}">${escape(result.label)}</span>${facts}</span>${line ? `<span class="wp-run-said" data-private>${escape(opening(line, textLength))}</span>` : ''}</span><span class="wp-line-took">${escape(span(entry.seconds) || '0 s')}</span>${icon('chevron-down')}</summary>`;
  const more = context.runFacts ? `<details class="wp-run-more" id="wp-more-${escape(run.id)}"><summary>Report, cost and machine log of this agent${icon('chevron-down')}</summary><div class="work-run-body">${context.runFacts(String(run.id))}</div></details>` : '';
  return `<details class="wp-run" id="work-run-${escape(run.id)}" data-log-run="${escape(run.id)}"${context.open.has(String(run.id)) ? ' open' : ''}>${summary}<div class="wp-run-body">${runLines(run, transcript, context)}${more}</div></details>`;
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
  return `<div class="wp-event is-${entry.kind}">${lineRow({ at: entry.at, glyph: made.glyph, main: `<span class="wp-line-name" data-private>${escape(made.lead)}</span>${made.text ? `<span class="wp-line-text" data-private>${escape(made.text)}</span>` : ''}` })}</div>`;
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
    else for (const row of flat(logLines(foldTranscript(entry.entries ?? [], { known: null }).items, null))) {
      const text = row.type === 'call' ? [row.trouble ? 'FAILED' : '', row.label, row.command ? `$ ${row.command}` : '', row.paths.join(' ')].filter(Boolean).join(' ') : String(row.text ?? '').replace(/\s+/g, ' ').trim();
      parts.push(`${stamp(row.at)} ${text}`);
      if (row.output) parts.push(indent(row.output));
    }
    const failure = runFailure(run);
    if (failure || run.outcome === 'stuck') parts.push(`${stamp(toMs(run.finishedAt))} FAILED ${failure?.label ?? 'The agent got stuck'}`, ...[run.stuckReason, handOverNote(run, detail.runs)].filter(Boolean).map(indent));
  }
  return `${parts.join('\n')}\n`;
}
