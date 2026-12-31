import { actionWords, spokenLine } from './action-words.js';
import { wholeTexts } from './agent-text.js';

/** What an agent does before its first output. */
export const starting = 'Starting';
const thinking = 'Thinking';
const finished = new Set(['completed', 'failed']);
const atWork = new Set(['pending', 'in_progress']);

const linesOf = text => String(text ?? '').split('\n').map(line => line.trim()).filter(line => /[\p{L}\p{N}]/u.test(line));
const firstLine = text => linesOf(text)[0] ?? '';
const lastSentence = text => (linesOf(text).at(-1) ?? '').replace(/^[#>*\-\s]+/, '');

function called(entry, known) {
  const call = known ?? entry;
  const status = entry.status ?? call.status;
  const now = atWork.has(status) || (entry.kind === 'tool_call' && !finished.has(status));
  return spokenLine(actionWords(call), { now });
}

function what(entry, call) {
  if (entry.kind === 'tool_call' || entry.kind === 'tool_output') return called(entry, call);
  if (entry.kind === 'message') return lastSentence(entry.text);
  if (entry.kind === 'thought') return thinking;
  return '';
}

/**
 * What a working agent last put out, and when: the action it is at or just did in the words of its list, the last line
 * of what it said, or that it thinks or starts. `calls` maps a tool call's id to that call with its title and input. Null before its first output, and once the recording stopped, because the time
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
