import { actionWords, changedLines, saysRead, shortPath, spokenLine } from './action-words.js';
import { activityOf } from './activity.js';
import { plural } from './format.js';
import { testResult } from './test-result.js';
import { toolHeading } from './run-transcript.js';

const quietAtLeast = 3;
const sameAtLeast = 2;
const namedInGroup = 2;
const quietActivities = Object.freeze(['orient', 'explore']);
const toMs = value => { const at = typeof value === 'number' ? value : Date.parse(value ?? ''); return Number.isFinite(at) ? at : null; };

const fileKinds = new Set(['read', 'edit', 'delete', 'move']);

function unsaidInput(item, words) {
  const input = String(item.input ?? '').trim();
  const known = fileKinds.has(item.toolKind) || /^(?:\{\s*\})?$/.test(input) || words.what.includes(input) || (item.paths ?? []).includes(input);
  return known ? '' : input;
}

function callRow(item, working) {
  const output = item.outputs.join('\n').replace(/\s+$/, '');
  const { activity } = activityOf({ kind: item.toolKind || 'other', input: item.input ?? '', title: item.title ?? '', paths: item.paths ?? [] });
  const tests = activity === 'verify' ? testResult(output) : null;
  const words = actionWords({ ...item, output });
  return {
    type: 'call', key: item.key, words, command: toolHeading(item).command || unsaidInput(item, words), paths: item.paths ?? [], output, activity, tests, clipped: item.clipped === true,
    lines: activity === 'change' ? changedLines(output) : null,
    expected: item.expected === true, trouble: !item.expected && (item.status === 'failed' || tests === 'failed'), change: activity === 'change' || activity === 'ship',
    running: working && (item.status === 'in_progress' || item.status === 'pending' || (!item.status && !output)),
  };
}

function rowOf(item, working) {
  if (item.type === 'tool') return callRow(item, working);
  if (item.type === 'gap') return { type: 'gap', key: item.key, text: `${plural(item.missing, 'entry', 'entries')} did not reach Ploeg here.` };
  if (item.type === 'note') return { type: item.trouble ? 'end' : 'note', key: item.key, title: item.text, text: item.text, note: item.detail, trouble: item.trouble === true };
  if (item.type === 'truncated') return { type: 'gap', key: item.key, text: item.text || 'The recording reached its limit and stopped here.' };
  return { type: item.type === 'stage' ? 'stage' : item.type === 'thought' ? 'thought' : 'said', key: item.key, text: item.text };
}

const settled = row => row.type === 'call' && !row.trouble && !row.expected && !row.running;
const isQuiet = row => row.type === 'thought' || (settled(row) && quietActivities.includes(row.activity));
const callsOf = rows => rows.filter(row => row.type === 'call');
const secondsOf = rows => rows.reduce((sum, row) => sum + (row.seconds ?? 0), 0);

function linesOf(rows) {
  const counted = rows.filter(row => row.lines);
  return counted.length ? counted.reduce((sum, { lines }) => ({ added: sum.added + lines.added, removed: sum.removed + lines.removed }), { added: 0, removed: 0 }) : null;
}

function groupOf(rows, words) {
  const calls = callsOf(rows);
  return { type: 'group', key: rows[0].key, at: rows[0].at, seconds: secondsOf(rows), calls: calls.length, words, lines: linesOf(calls), change: calls.some(row => row.change), rows };
}

function quietWords(calls) {
  const read = calls.filter(row => saysRead(row.words));
  const verb = read.length === calls.length ? 'Read' : read.length ? 'Read and searched' : 'Searched';
  const names = [...new Set((read.length ? read : calls).flatMap(row => row.paths.length ? row.paths.map(shortPath) : row.words.what || []))];
  const rest = names.length - namedInGroup;
  return { did: verb, doing: '', what: rest > 1 ? `${names.slice(0, namedInGroup).join(', ')} and ${rest} more` : names.join(', '), mono: false, more: 0 };
}

function runsOf(rows, belongs) {
  const out = [];
  for (const row of rows) {
    const last = out.at(-1);
    if (last && belongs(last.at(-1), row)) last.push(row); else out.push([row]);
  }
  return out;
}

const repeats = (before, row) => settled(before) && settled(row) && before.words.what !== '' && before.words.did === row.words.did && before.words.what === row.words.what;

function grouped(rows) {
  return runsOf(rows, (before, row) => isQuiet(before) && isQuiet(row)).flatMap(run => {
    const calls = callsOf(run);
    if (isQuiet(run[0]) && calls.length >= quietAtLeast) return [groupOf(run, quietWords(calls))];
    return run;
  }).reduce((out, row) => {
    const last = out.at(-1);
    if (last && repeats(last.at(-1), row)) last.push(row); else out.push([row]);
    return out;
  }, []).flatMap(run => run.length >= sameAtLeast ? [groupOf(run, run[0].words)] : run);
}

/**
 * What an agent did in one Run, one line per action: its words (`actionWords`), when it began and how long it lasted
 * until the next one, a failed command or test marked as `trouble`, and the lines an edit changed. Three or more calls
 * that only read or search after each other are one `group` line that holds them, and so are calls that say the same.
 * A call that is `expected` to fail, such as a test before its fix, is no trouble. An item of type `note` is a line of
 * Unfold itself between the actions, with `trouble` for what stopped the agent.
 * @param {object[]} items Folded transcript items, as `foldTranscript` returns them.
 * @param {number|null} end When the Run ended, or now while it works.
 * @param {{ working?: boolean }} [options] `working` marks a call without a result as the one that runs now.
 * @returns {object[]}
 */
export function actionLines(items, end, { working = false } = {}) {
  const times = items.map(item => toMs(item.at));
  const next = index => times.slice(index + 1).find(at => at !== null) ?? end;
  const rows = items.map((item, index) => {
    const until = next(index);
    return { ...rowOf(item, working && index === items.length - 1), at: times[index], seconds: times[index] === null || until === null ? null : Math.max(0, (until - times[index]) / 1000) };
  });
  return grouped(rows);
}

/** The same lines without groups: every action on its own. */
export const everyLine = lines => lines.flatMap(line => line.type === 'group' ? line.rows : [line]);

/** How many actions the lines hold, and how many of them went wrong. */
export function actionCounts(lines) {
  const every = everyLine(lines);
  return { actions: callsOf(every).length, trouble: every.filter(row => row.trouble).length };
}

/** What the agent does now, or did last: the words of its newest action in one line, or '' before its first. */
export function latestAction(lines) {
  const last = callsOf(everyLine(lines)).at(-1);
  return last ? spokenLine(last.words, { now: last.running }) : '';
}
