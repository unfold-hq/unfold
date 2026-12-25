import { activityOf, activityTally, tallyCall } from './activity.js';

/** How much of a transcript a Run's health is read from: its newest entries, its newest tool calls and its newest plan. */
export const tailSize = Object.freeze({ entries: 40, calls: 20 });

/** An empty tail: what `tailAdd` keeps of a transcript read in order, with the tally of its calls' Activities. */
export function transcriptTail() {
  return { tally: activityTally(), placed: new Set(), entries: [], plan: null, calls: new Map() };
}

/**
 * Reads one more transcript entry into `tail`, in place. A tool call counts in the tally once, at the entry that first
 * says what it does; its latest status and time replace the earlier ones.
 * @param {ReturnType<typeof transcriptTail>} tail
 * @param {object} entry
 */
export function tailAdd(tail, entry) {
  tail.entries.push(entry);
  if (tail.entries.length > tailSize.entries) tail.entries.shift();
  if (entry.kind === 'plan') tail.plan = entry;
  if (entry.kind !== 'tool_call' || !entry.toolCallId) return tail;
  const known = tail.calls.get(entry.toolCallId);
  const input = known?.input || entry.input || '';
  if (!tail.placed.has(entry.toolCallId) && (input || (entry.toolKind && entry.toolKind !== 'execute'))) {
    tail.placed.add(entry.toolCallId);
    const at = Date.parse(entry.at);
    tallyCall(tail.tally, { ...activityOf({ kind: entry.toolKind ?? 'other', input, title: entry.title ?? '', paths: entry.paths ?? [] }), at: Number.isFinite(at) ? at : null });
  }
  tail.calls.set(entry.toolCallId, known ? { ...known, at: entry.at, status: entry.status ?? known.status, input: known.input || entry.input } : entry);
  if (tail.calls.size > tailSize.calls) tail.calls.delete(tail.calls.keys().next().value);
  return tail;
}

/** The entries the tail holds, each once, in seq order. */
export function tailEntries(tail) {
  const bySeq = new Map();
  for (const entry of [...(tail.plan ? [tail.plan] : []), ...tail.calls.values(), ...tail.entries]) bySeq.set(entry.seq, entry);
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}
