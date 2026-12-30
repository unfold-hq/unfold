import { addOutput, wholeTexts } from './agent-text.js';

/** The most transcript entries the page keeps for one Run; older entries are dropped first. */
export const transcriptEntryCap = 2000;

const commandTitle = /^(.*?):\s*\$\s+([^]*)$/;

/**
 * Folds transcript entries into what the page shows: messages and thoughts whole, stages and notices in order, one row per tool
 * call (its `tool_call` entries merged by `toolCallId` at the position of the first, its outputs joined), the latest plan,
 * and a gap wherever seq skips entries. `known` is the seq read before the first entry, or null when older entries were
 * dropped, so the start cannot be checked for a gap.
 * @param {object[]} entries Transcript entries in seq order.
 * @param {{ known?: number|null }} [options]
 * @returns {{ items: object[], plan: object[]|null, tools: number, lost: number }}
 */
export function foldTranscript(entries, { known = 0 } = {}) {
  const items = [];
  const tools = new Map();
  let plan = null;
  let previous = known;
  let lost = 0;
  for (const entry of wholeTexts(entries)) {
    if (previous !== null && entry.seq > previous + 1) { const missing = entry.seq - previous - 1; lost += missing; items.push({ type: 'gap', key: `g${entry.seq}`, missing }); }
    previous = entry.upTo;
    if (entry.kind === 'plan') { plan = entry.plan || []; continue; }
    if (entry.kind === 'tool_call' || entry.kind === 'tool_output') {
      let tool = tools.get(entry.toolCallId);
      if (!tool) { tool = { type: 'tool', key: `c${entry.seq}`, at: entry.at, id: entry.toolCallId, title: '', toolKind: 'other', status: null, input: '', paths: [], outputs: [], clipped: false }; tools.set(entry.toolCallId, tool); items.push(tool); }
      if (entry.kind === 'tool_call') {
        if (entry.title) tool.title = entry.title;
        if (entry.toolKind) tool.toolKind = entry.toolKind;
        if (entry.status) tool.status = entry.status;
        if (entry.input) tool.input = entry.input;
        if (entry.paths?.length) tool.paths = entry.paths;
      } else if (entry.text) addOutput(tool.outputs, entry.text);
      if (entry.clipped) tool.clipped = true;
      continue;
    }
    items.push({ type: entry.kind, key: `e${entry.seq}`, at: entry.at, text: entry.text || '', clipped: entry.clipped === true });
  }
  return { items, plan, tools: tools.size, lost };
}

/**
 * What a tool call row names: a short label and, for a command, the command itself. A title such as
 * `Explore the repo: $ ls -la` splits into both; a title that only repeats the input becomes the command.
 * @param {{ title: string, input: string, toolKind: string }} tool
 * @returns {{ label: string, command: string }}
 */
export function toolHeading(tool) {
  const title = (tool.title || '').trim();
  const input = (tool.input || '').trim();
  const split = commandTitle.exec(title);
  if (split) return { label: split[1].trim(), command: input || split[2].trim() };
  if (tool.toolKind === 'execute') return { label: title && title !== input && !input.startsWith(title.replace(/…$/, '')) ? title : '', command: input || title };
  return { label: title || input || 'Tool call', command: '' };
}
