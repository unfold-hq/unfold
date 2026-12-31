import assert from 'node:assert/strict';
import { test } from 'node:test';
import { foldTranscript, toolHeading } from '../public/core/run-transcript.js';
import { workInputOf } from '../public/live/work-fixtures.js';
import { workView } from '../public/live/work-view.js';
import { logPart } from '../public/screens/work/log.js';
import { byId, words } from './markup-support.mjs';

const at = '2026-10-11T10:00:00Z';
const transcript = [
  { seq: 1, at, kind: 'stage', text: 'Workspace ready' },
  { seq: 2, at, kind: 'plan', plan: [{ content: 'Read the failing test', status: 'pending' }] },
  { seq: 3, at, kind: 'thought', text: 'The rounding happens before tax.' },
  { seq: 4, at, kind: 'tool_call', toolCallId: 'c1', title: 'Read order.js', toolKind: 'read', status: 'pending', input: 'src/order.js', paths: ['src/order.js'] },
  { seq: 5, at, kind: 'tool_call', toolCallId: 'c1', status: 'completed' },
  { seq: 6, at, kind: 'tool_call', toolCallId: 'c2', title: 'Edit order.js', toolKind: 'edit', status: 'in_progress', paths: ['src/order.js', 'test/order.test.js'] },
  { seq: 7, at, kind: 'tool_output', toolCallId: 'c2', text: 'edit src/order.js\n@@ line 4: -round +roundHalfEven @@\n-return round(x)\n+return roundHalfEven(x)' },
  { seq: 8, at, kind: 'tool_call', toolCallId: 'c2', status: 'completed' },
  { seq: 11, at, kind: 'tool_call', toolCallId: 'c3', title: 'npm test', toolKind: 'execute', status: 'failed', input: 'npm test' },
  { seq: 12, at, kind: 'plan', plan: [{ content: 'Read the failing test', status: 'completed' }, { content: 'Fix <rounding>', status: 'in_progress' }] },
  { seq: 13, at, kind: 'message', text: 'I fixed the rounding.\n\n- **Tests:** `npm test` <still> fails.' },
];

test('tool calls fold by toolCallId into one row at the first entry, with the latest status, outputs joined, and the latest plan only', () => {
  const folded = foldTranscript(transcript);
  assert.deepEqual(folded.items.map(item => item.type), ['stage', 'thought', 'tool', 'tool', 'gap', 'tool', 'message']);
  assert.equal(folded.tools, 3);
  const [read, edit] = folded.items.filter(item => item.type === 'tool');
  assert.deepEqual([read.title, read.status, read.toolKind, read.input], ['Read order.js', 'completed', 'read', 'src/order.js']);
  assert.deepEqual([edit.status, edit.paths, edit.outputs.length], ['completed', ['src/order.js', 'test/order.test.js'], 1]);
  assert.deepEqual(folded.plan.map(step => step.status), ['completed', 'in_progress']);
  assert.equal(folded.lost, 2);
  assert.equal(folded.items.find(item => item.type === 'gap').missing, 2);
  assert.equal(foldTranscript([{ seq: 40, at, kind: 'message', text: 'x' }], { known: null }).lost, 0, 'dropped older entries are not a gap');
  assert.equal(foldTranscript([{ seq: 3, at, kind: 'message', text: 'x' }]).lost, 2, 'entries missing at the start are a gap');
  const orphan = foldTranscript([{ seq: 1, at, kind: 'tool_output', toolCallId: 'c9', text: 'out' }]).items[0];
  assert.deepEqual([orphan.type, orphan.title, orphan.outputs], ['tool', '', ['out']]);
});

const input = workInputOf('running');
const view = workView(input);
const [working, ended] = [input.detail.runs.find(run => run.state === 'running'), input.detail.runs.find(run => run.state === 'finished')];
const log = (run, entry, options) => byId(logPart(view, { runs: input.detail.runs, transcripts: new Map([[String(run.id), entry]]), runTone: () => ({ label: 'Working' }), ...options }), `work-run-${run.id}`);
const read = (entries, data = {}) => ({ data: { available: true, complete: false, ...data }, entries });

test('the log of the agent at work stands open with its plan, what it said and each action once', () => {
  const html = log(working, read(transcript));
  assert.match(html, /^<details[^>]* open>/);
  const said = words(html);
  assert.match(said, /3 actions 1 error/);
  assert.match(said, /Plan Fix <rounding> 1 of 2 done/);
  assert.match(said, /Read src\/order\.js Changed src\/order\.js and test\/order\.test\.js .* 2 entries did not reach Ploeg here\. Ran tests npm test Failed .* I fixed the rounding\./);
  assert.doesNotMatch(html, /<still>|<rounding>/, 'what an agent writes is text');
  assert.doesNotMatch(log(ended, read(transcript)), /^<details[^>]* open>/, 'an agent that is done stays closed');
});

test('only the errors, or only the changes, of an agent can be shown', () => {
  const errors = words(log(working, read(transcript), { filter: 'trouble' }));
  assert.match(errors, /npm test/);
  assert.doesNotMatch(errors, /I fixed the rounding|order\.js/);
  const changes = words(log(working, read(transcript), { filter: 'change' }));
  assert.match(changes, /order\.js/);
  assert.doesNotMatch(changes, /I fixed the rounding/);
  assert.match(words(log(working, read(transcript.slice(0, 1)), { filter: 'trouble' })), /No errors\./);
});

test('the log says when it loads, is not recorded by this Ploeg, is empty, is cut short or could not be read', () => {
  assert.match(words(log(working, undefined)), /Loading the log…/);
  assert.match(words(log(working, { data: { available: false, message: 'Ploeg on this workbench does not record agent transcripts yet.' }, entries: [] })), /Ploeg on this workbench does not record agent transcripts yet\./);
  assert.match(words(log(working, read([]))), /Lines appear here as the agent works\./);
  assert.match(words(log(ended, read([], { complete: true }))), /Ploeg recorded nothing for this agent\./);
  assert.match(words(log(ended, { ...read(transcript, { complete: true }), trimmed: true })), /Only the newest lines are shown\./);
  const failed = log(working, { data: null, entries: [], error: { message: 'Ploeg could not be reached.' } });
  assert.match(words(failed), /The log could not be read\. Ploeg could not be reached\. Try again/);
  assert.match(failed, new RegExp(`data-action="work-run-transcript-retry" data-id="${working.id}"`));
  assert.match(words(log(working, { ...read(transcript.slice(-1)), error: { message: 'Timed out.' } })), /Newer lines could not be read\. Timed out\..*I fixed the rounding/, 'an earlier read stays on screen when a refresh fails');
});

test('a command title splits into its label and its command', () => {
  const command = 'cd /work && ls -la';
  assert.deepEqual(toolHeading({ title: `Explore repo root: $ ${command}`, input: command, toolKind: 'execute' }), { label: 'Explore repo root', command });
  assert.deepEqual(toolHeading({ title: command, input: command, toolKind: 'execute' }), { label: '', command });
  assert.deepEqual(toolHeading({ title: 'Read order.js', input: 'src/order.js', toolKind: 'read' }), { label: 'Read order.js', command: '' });
});

test('a message that came in pieces is one message, and output that streams in is shown once', () => {
  const folded = foldTranscript([
    { seq: 1, at, kind: 'message', text: 'It charges €4.95 below €2' },
    { seq: 2, at, kind: 'message', text: '5. Let me run the tests:' },
    { seq: 3, at, kind: 'tool_call', toolCallId: 'c1', title: 'npm test', toolKind: 'execute', status: 'in_progress', input: 'npm test' },
    { seq: 4, at, kind: 'tool_output', toolCallId: 'c1', text: '> node --test\n' },
    { seq: 5, at, kind: 'tool_output', toolCallId: 'c1', text: '> node --test\n\nok 1\n' },
    { seq: 6, at, kind: 'tool_output', toolCallId: 'c1', text: 'exit code 0' },
  ]);
  assert.deepEqual(folded.items.map(item => item.text ?? item.outputs), ['It charges €4.95 below €25. Let me run the tests:', ['> node --test\n\nok 1\n', 'exit code 0']]);
  assert.equal(folded.lost, 0, 'a piece that was put back is not a gap');
});
