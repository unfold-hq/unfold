import { wholeTexts } from './agent-text.js';

/** What an agent does before its first output. */
export const starting = 'Starting';
const thinking = 'Thinking';
const toolInWords = new Map(Object.entries({ read: 'Reading a file', write: 'Writing a file', edit: 'Changing a file', apply_patch: 'Changing files', bash: 'Running a command', grep: 'Searching the code', glob: 'Looking for files', list: 'Looking for files', webfetch: 'Reading a web page', todowrite: 'Updating its plan' }));

const linesOf = text => String(text ?? '').split('\n').map(line => line.trim()).filter(line => /[\p{L}\p{N}]/u.test(line));
const firstLine = text => linesOf(text)[0] ?? '';
const lastSentence = text => (linesOf(text).at(-1) ?? '').replace(/^[#>*\-\s]+/, '');

function isObject(input) {
  try { return typeof JSON.parse(input) === 'object'; } catch { return false; }
}

function what(entry, call) {
  if (entry.kind === 'tool_call' || entry.kind === 'tool_output') {
    const command = call?.toolKind === 'execute' && !isObject(call.input) ? firstLine(call.input) : '';
    const said = command || firstLine(call?.title || entry.title || call?.input || entry.input);
    return toolInWords.get(said) ?? said;
  }
  if (entry.kind === 'message') return lastSentence(entry.text);
  if (entry.kind === 'thought') return thinking;
  return '';
}

/**
 * What a working agent last put out, and when: the call it made, the last line of what it said, or that it thinks or
 * starts. A call the agent is still writing has only its tool's name, and reads in words. `calls` maps a tool call's id
 * to that call with its title and input. Null before its first output, and once the recording stopped, because the time
 * since then says nothing about the agent.
 * @param {object[]} entries Transcript entries in seq order.
 * @param {Map<string, object>} [calls]
 * @returns {{ at: string, what: string } | null}
 */
export function latestOutput(entries, calls = new Map()) {
  const last = entries.at(-1);
  if (!last || last.kind === 'truncated') return null;
  const whole = wholeTexts(entries);
  for (let index = whole.length - 1; index >= 0; index -= 1) {
    const entry = whole[index];
    const text = what(entry, calls.get(entry.toolCallId));
    if (text) return { at: last.at, what: text };
  }
  return { at: last.at, what: starting };
}

/**
 * The step of its own plan a working agent is at. Null without a plan, and when every step is done.
 * @param {{ content: string, status: string }[] | null | undefined} plan
 * @returns {{ number: number, of: number, text: string } | null}
 */
export function planStep(plan) {
  if (!plan?.length) return null;
  const working = plan.findIndex(step => step.status === 'in_progress');
  const index = working >= 0 ? working : plan.findIndex(step => step.status !== 'completed');
  return index < 0 ? null : { number: index + 1, of: plan.length, text: firstLine(plan[index].content) };
}
