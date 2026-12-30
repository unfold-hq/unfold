import { actionList, actionPlan, button, disclosure, note, openRow, row, rows, section, segmented, stack } from '../../components/index.js';
import { actionCounts, actionLines, everyLine, latestAction } from '../../core/action-lines.js';
import { opening } from '../../core/agent-text.js';
import { escape } from '../../core/dom.js';
import { dayKey, dayLabel, plural, time } from '../../core/format.js';
import { handOverNote } from '../../core/hand-over.js';
import { failureNote, runFailure, runFailureText } from '../../core/states.js';
import { span } from '../../live/parts.js';
import { theTracker } from '../../live/work-view.js';
import { foldTranscript } from '../../core/run-transcript.js';

const textLength = 180;
const toMs = value => { const at = typeof value === 'number' ? value : Date.parse(value ?? ''); return Number.isFinite(at) ? at : null; };
const said = text => String(text ?? '').replace(/^\s*\*{0,2}Reasoning\*{0,2}:\s*/, '').replace(/^\s*(?:[-*+]|#{1,6})\s+/, '').trim();
const clock = at => at === null ? '' : `<span class="num">${escape(time(at, { seconds: true }))}</span>`;
const small = text => `${text.charAt(0).toLowerCase()}${text.slice(1)}`;
const pauseBefore = pause => pause ? `after ${escape(span(pause.seconds))} without work, ${escape(small(pause.reason))}` : '';

function endOf(run, { live, runs }) {
  const failure = runFailure(run);
  if (!failure && run.outcome !== 'stuck') return [];
  const { reason, output } = runFailureText(run);
  const next = handOverNote(run, runs.values()) || (failure ? failureNote(failure, { live }) : '');
  return [{ type: 'end', key: 'end', at: toMs(run.finishedAt), title: failure ? failure.label : 'The agent got stuck', reason: reason ?? '', note: next, output: output ?? '', trouble: true }];
}

function actionsOf(run, entry, now) {
  if (!entry?.data?.available) return { lines: [], plan: null };
  const working = run.state === 'running';
  const folded = foldTranscript(entry.entries ?? [], { known: entry.trimmed ? null : 0 });
  return { lines: actionLines(folded.items, working ? now : toMs(run.finishedAt), { working }), plan: folded.plan };
}

function notRead(run, { data: known, error }) {
  return `${note({ text: `${known ? 'Newer lines could not be read.' : 'The log could not be read.'} ${error.message}` })}${button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'work-run-transcript-retry', data: { id: run.id } })}`;
}

function whyEmpty(run, entry, lines) {
  if (run.state === 'pending') return note({ text: 'This agent has not started yet.' });
  if (!entry?.data) return entry?.error ? notRead(run, entry) : `<div aria-busy="true">${note({ text: 'Loading the log…' })}</div>`;
  if (!entry.data.available) return note({ text: entry.data.message || 'This Ploeg records no log of what an agent does.' });
  if (!lines.length) return note({ text: run.state === 'running' ? 'Lines appear here as the agent works.' : 'Ploeg recorded nothing for this agent.' });
  if (entry.error) return notRead(run, entry);
  return entry.trimmed ? note({ text: 'Only the newest lines are shown. Copy or download starts with these too.' }) : '';
}

const kept = Object.freeze({ trouble: line => line.trouble, change: line => line.change || line.type === 'end' });
const noneLeft = Object.freeze({ trouble: 'No errors.', change: 'It changed nothing.' });

function runDetails(run, entry, { lines, plan }, context) {
  const id = `work-log-${run.id}`;
  const all = [...lines, ...endOf(run, context)];
  const shown = context.filter === 'all' ? all : everyLine(all).filter(kept[context.filter]);
  return stack([
    whyEmpty(run, entry, lines),
    context.filter === 'all' ? actionPlan(plan, { id: `${id}-plan` }) : '',
    shown.length ? actionList(shown, { id, label: `What ${run.role || 'the agent'} did`, now: context.now, whole: context.filter !== 'all' }) : '',
    all.length && !shown.length ? note({ text: noneLeft[context.filter] }) : '',
    context.runFacts ? disclosure({ summary: 'Report, cost and machine log of this agent', plain: true, id: `work-run-facts-${run.id}`, body: context.runFacts(String(run.id)) }) : '',
  ]);
}

const toneGlyphs = Object.freeze({ success: 'check', danger: 'x', attention: 'alert' });

function runRow(entry, context) {
  const run = context.runs.get(String(entry.id));
  if (!run) return '';
  const transcript = context.transcripts?.get(String(run.id));
  const result = context.runTone(run);
  const did = actionsOf(run, transcript, context.now);
  const { actions, trouble } = actionCounts(did.lines);
  const working = run.state === 'running';
  const line = said(working ? latestAction(did.lines) || entry.move?.title : entry.said);
  return openRow({
    id: `work-run-${run.id}`, data: { logRun: run.id }, open: context.open.has(String(run.id)), tone: result.tone, title: entry.role,
    ...(working ? { lead: '<span class="live-dot"></span>' } : { icon: toneGlyphs[result.tone] ?? 'circle' }),
    textHtml: line ? `<span data-private>${escape(opening(line, textLength))}</span>` : '',
    meta: [escape(result.label), escape(span(entry.seconds) || '0 s'), actions ? plural(actions, 'action') : '', trouble ? plural(trouble, 'error') : '', escape(entry.cause ?? ''), pauseBefore(entry.pause)],
    time: clock(entry.at), body: runDetails(run, transcript, did, context),
  });
}

function agentRow(entry, context) {
  const members = entry.members ?? [{ id: entry.id, n: entry.n }];
  if (members.length < 2) return runRow(entry, context);
  const each = members.map(({ id, n }) => {
    const run = context.runs.get(String(id));
    const [from, to] = [toMs(run?.startedAt), toMs(run?.finishedAt)];
    return runRow({ ...entry, id, n, pause: null, at: from, seconds: from !== null && to !== null ? (to - from) / 1000 : 0 }, context);
  });
  return openRow({
    id: `work-burst-${members[0].id}`, icon: 'alert', tone: 'attention', title: `${members.length} tries of ${entry.role} lost`, text: 'The machine or the connection failed, not the agent.',
    meta: [escape(span(entry.seconds)), pauseBefore(entry.pause)], time: clock(entry.at), open: members.some(({ id }) => context.open.has(String(id))), body: rows(each),
  });
}

const people = Object.freeze({
  brief: entry => ({ icon: 'tasks', title: entry.who === theTracker ? 'The task came in' : `${entry.who} wrote the task` }),
  context: entry => ({ icon: 'file', title: `${entry.who} added ${entry.name}`, text: entry.note }),
  steer: entry => ({ icon: 'send', title: `${entry.who} told the agents`, text: entry.text }),
  note: entry => ({ icon: 'send', title: `${entry.who} left a note for the agents`, text: entry.readBy ? `${entry.readBy.role} read it at ${time(entry.readBy.at)}.` : 'The next agent reads it.' }),
  reply: entry => ({ icon: 'send', title: entry.role ? `${entry.who} answered the ${entry.role}` : `${entry.who} answered an agent`, text: [entry.question, entry.text].filter(Boolean).join(' ') }),
  linked: entry => ({ icon: 'terminal', title: `${entry.who} worked on it in ${entry.harness}`, text: [entry.commits ? plural(entry.commits, 'commit') : '', entry.branch ? `on ${entry.branch}` : ''].filter(Boolean).join(' ') }),
  unstarted: entry => ({ icon: 'circle-slash', title: 'An attempt closed before an agent started', text: `${entry.reason ? `${entry.reason}. ` : ''}Nothing was spent.` }),
});

function eventRow(entry) {
  const { icon, title, text = '' } = people[entry.kind](entry);
  return row({ icon, title, titleHtml: `<span data-private>${escape(title)}</span>`, textHtml: text ? `<span data-private>${escape(text)}</span>` : '', meta: [pauseBefore(entry.pause)], time: clock(entry.at) });
}

function openRuns(runs, state) {
  const running = runs.filter(run => run.state === 'running');
  if (running.length) return new Set(running.map(run => String(run.id)));
  if (!['needs_human', 'stale'].includes(state)) return new Set();
  const failed = [...runs].filter(run => runFailure(run) || run.outcome === 'stuck').sort((a, b) => (toMs(b.finishedAt) ?? 0) - (toMs(a.finishedAt) ?? 0))[0];
  return new Set(failed ? [String(failed.id)] : []);
}

/** The entries of the log per attempt and day, each group with its title; a quiet stretch goes with the entry that ended it. */
function groupsOf(entries, { attempts, now }) {
  const groups = [];
  let attempt = 0;
  let pause = null;
  for (const entry of entries) {
    if (entry.kind === 'admit') { attempt = entry.attempt; continue; }
    if (entry.kind === 'fold') { pause = entry; continue; }
    if (entry.kind !== 'run' && !people[entry.kind]) continue;
    const key = `${attempts > 1 ? attempt : 0}:${dayKey(entry.at)}`;
    if (groups.at(-1)?.key !== key) groups.push({ key, title: [attempts > 1 && attempt ? `Attempt ${attempt}` : '', dayLabel(entry.at, now)].filter(Boolean).join(' · '), entries: [] });
    groups.at(-1).entries.push({ ...entry, pause });
    pause = null;
  }
  return groups;
}

const filters = Object.freeze([['all', 'Everything'], ['trouble', 'Errors only'], ['change', 'Changes only']]);

function tools(filter) {
  return [
    segmented({ label: 'Show in the log', action: 'work-log-filter', items: filters.map(([id, label]) => ({ id, label, selected: filter === id })) }),
    button({ label: 'Copy', icon: 'copy', size: 'sm', variant: 'ghost', action: 'work-log-copy', ariaLabel: 'Copy log' }),
    button({ label: 'Download', icon: 'download', size: 'sm', variant: 'ghost', action: 'work-log-download', ariaLabel: 'Download log' }),
  ];
}

/**
 * The one log of a Work Item, oldest first with clock times: every agent as a line that opens to what it did, and
 * between them what people answered and added. A failed command stands open where it happened with the end of its
 * output, and a failed Run ends with its reason and what happens next. The running agent, or the one that stopped the
 * work, starts open.
 * @param {object} view A `workView` result.
 * @param {object} options
 * @param {object[]} options.runs The Work Item's Runs as Ploeg reports them.
 * @param {Map<string, object>|null} [options.transcripts] The view's transcript state per Run.
 * @param {(run: object) => { tone?: string, label: string }} options.runTone
 * @param {(runId: string) => string} [options.runFacts] The report, cost and machine log of one Run.
 * @param {'all'|'trouble'|'change'} [options.filter]
 * @returns {string}
 */
export function logPart(view, { runs, transcripts = null, runTone, runFacts = null, filter = 'all' }) {
  const { live } = view;
  const context = { runs: new Map(runs.map(run => [String(run.id), run])), transcripts, runTone, runFacts, filter, now: live.now, live: !['done', 'withdrawn', 'needs_human', 'stale'].includes(live.state), open: openRuns(runs, live.state) };
  const shown = filter === 'all' ? view.entries : view.entries.filter(({ kind }) => ['admit', 'run'].includes(kind));
  const groups = groupsOf(shown, { attempts: live.attempts.length, now: live.now }).map(({ title, entries }) => section({
    title, level: 3, body: rows(entries.map(entry => entry.kind === 'run' ? agentRow(entry, context) : eventRow(entry)), { ordered: true, label: `Log, ${title}`, framed: true }),
  }));
  return section({ id: 'work-log', title: 'Log', actions: runs.some(run => run.startedAt) ? tools(filter) : '', body: stack(groups) });
}
