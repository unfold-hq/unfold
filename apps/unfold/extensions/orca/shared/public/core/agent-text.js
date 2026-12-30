const written = new Set(['message', 'thought']);
const sentenceEnd = /[.!?…:;)\]}"'”’`*]$/;
const freshStart = /^[\p{Lu}\p{Extended_Pictographic}#>*\-•"'“‘(`[]/u;

/**
 * Whether `entry` goes on with the text that `before` started. Ploeg closes a text once nothing arrived for two seconds,
 * so what a slow model writes in one go comes in pieces, cut anywhere: "orders below €2" and then "5 and free delivery".
 * A piece starts with a space or in the middle of a sentence. Two whole texts in a row stay two.
 * @param {{ kind: string, text?: string, clipped?: boolean }|undefined} before
 * @param {{ kind: string, text?: string }} entry
 */
export function goesOn(before, entry) {
  if (!before || before.kind !== entry.kind || !written.has(entry.kind) || before.clipped) return false;
  const text = entry.text ?? '';
  if (/^\s/.test(text)) return true;
  if (/^\d/.test(text)) return !sentenceEnd.test((before.text ?? '').trimEnd());
  return !freshStart.test(text);
}

/**
 * Transcript entries with the pieces of one text put together again: one entry with the place and time of its first
 * piece, the seq of its last as `upTo` and that one's time as `lastAt`.
 * @template {{ seq: number, at: string, kind: string, text?: string, clipped?: boolean }} T
 * @param {T[]} entries In seq order.
 * @returns {(T & { upTo: number, lastAt: string })[]}
 */
export function wholeTexts(entries) {
  const whole = [];
  for (const entry of entries) {
    const before = whole.at(-1);
    if (before && entry.seq === before.upTo + 1 && goesOn(before, entry)) {
      whole[whole.length - 1] = { ...before, text: `${before.text ?? ''}${entry.text ?? ''}`, ...(entry.clipped ? { clipped: true } : {}), upTo: entry.seq, lastAt: entry.at };
    } else whole.push({ ...entry, upTo: entry.seq, lastAt: entry.at });
  }
  return whole;
}

/** Whether an entry is something the agent writes, as text or as reasoning. */
export const isWritten = entry => written.has(entry.kind);

/**
 * Adds what a tool call printed to `outputs`, in place. A Harness that streams sends everything so far each time, so a
 * longer version takes the place of the shorter one.
 * @param {string[]} outputs
 * @param {string} text
 */
export function addOutput(outputs, text) {
  const last = outputs.at(-1);
  if (last !== undefined && text.startsWith(last)) outputs[outputs.length - 1] = text;
  else outputs.push(text);
}

/**
 * The start of what an agent wrote, as one line of plain words of at most `max` characters: whole sentences where they
 * fill a third of it, otherwise whole words and an ellipsis.
 * @param {string} text
 * @param {number} max
 * @returns {string}
 */
export function opening(text, max) {
  const line = String(text ?? '').trim().split('\n')[0].replace(/\*\*|`/g, '').trim();
  if (line.length <= max) return line;
  const head = line.slice(0, max);
  const sentence = head.match(/^.*[.!?](?=\s)/)?.[0];
  return sentence && sentence.length > max / 3 ? sentence : `${head.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;
}
