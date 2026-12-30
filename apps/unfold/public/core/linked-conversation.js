/** How many entries the page keeps in memory: older ones drop off the top as new ones arrive. */
export const conversationKept = 400;

/** Why the conversation cannot be shown, in the words the page uses, per reason the API gives. */
export const conversationGaps = {
  ended: 'The session ended and no Unfold relay runs on its machine now. Its conversation stays there: start or resume any Claude Code session on that machine, with Unfold plugin 0.24.0 or later, to read it here.',
  not_relaying: 'The session’s machine is not answering: it may be asleep or offline, the session may have closed, its Unfold plugin may be older than 0.14.0, or it runs with UNFOLD_CONVERSATION=0.',
  no_answer: 'The session’s machine did not answer in time. Trying again.',
  no_transcript: 'The session has not written a transcript yet, or its hooks have not run since the plugin was updated. Send it a prompt.',
};

/**
 * The conversation the page holds after one read: the new entries appended, or, when the machine started over (the
 * first read, or a transcript Claude Code rewrote), replaced; at most {@link conversationKept}. A read that failed keeps
 * what was already shown and records why.
 */
export function mergedConversation(current, read) {
  const known = current ?? { entries: [], cursor: null, truncated: false };
  if (!read?.reachable) return { ...known, reachable: false, reason: read?.reason ?? 'no_answer' };
  const fresh = known.cursor === null || read.restarted;
  const seen = new Set(fresh ? [] : known.entries.map(entry => entry.id));
  const entries = [...(fresh ? [] : known.entries), ...read.entries.filter(entry => !entry.id || !seen.has(entry.id))];
  return { entries: entries.slice(-conversationKept), cursor: read.cursor, truncated: (fresh ? read.truncated : known.truncated) || entries.length > conversationKept, reachable: true, reason: '' };
}

/**
 * The entries as a person reads them: each prompt and reply by itself, and the actions between two of them together.
 * @returns {({ kind: 'prompt'|'reply', id: string, at?: string, text: string } | { kind: 'tools', id: string, entries: object[] })[]}
 */
export function conversationTurns(entries) {
  const turns = [];
  for (const entry of entries) {
    const last = turns.at(-1);
    if (entry.kind !== 'tool') turns.push(entry);
    else if (last?.kind === 'tools') last.entries.push(entry);
    else turns.push({ kind: 'tools', id: entry.id, entries: [entry] });
  }
  return turns;
}
