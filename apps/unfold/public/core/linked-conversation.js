import { escape } from './dom.js';
import { icon } from './icons.js';
import { dateTime } from './format.js';
import { card, message, messageList, note, row, skeleton } from '../components/index.js';
import { markdown } from './markdown.js';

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

function entryMessage(entry) {
  if (entry.kind === 'tool') return row({ lead: icon('terminal'), title: '', textHtml: `<span data-private class="mono">${escape(entry.text)}</span>` });
  const time = entry.at ? dateTime(entry.at) : '';
  if (entry.kind === 'prompt') return message({ own: true, who: 'You', time, text: entry.text });
  return message({ who: 'Claude', time, body: markdown(entry.text, { baseLevel: 4 }) });
}

/** The messages alone, which the page swaps in place on each refresh so the reader's scroll position holds. */
export function conversationList(conversation) {
  if (!conversation?.entries?.length) return '';
  const older = conversation.truncated ? note({ text: 'Older messages are on the machine that runs the session.' }) : '';
  return `${older}${messageList(conversation.entries.map(entryMessage))}`;
}

/**
 * The Conversation card of a Linked Session's page, for its owner only: the prompts, replies and tool calls read live
 * from the machine that runs it, and a plain reason when that machine does not answer. `conversation` is null while
 * the first read is on its way.
 */
export function conversationCard(session, conversation) {
  if (!session?.mine) return '';
  const gap = conversation && !conversation.reachable ? `<div id="linked-conversation-gap" role="status">${note({ text: conversationGaps[conversation.reason] ?? conversationGaps.no_answer })}</div>` : '';
  const said = conversationList(conversation);
  const quiet = conversation?.reachable ? note({ text: 'Nothing said yet.' }) : '';
  const body = !conversation ? skeleton({ rows: 2 }) : `${said ? `<div class="linked-conversation" id="linked-conversation-list" role="log" aria-live="polite" tabindex="0" aria-label="Conversation">${said}</div>` : quiet}${gap}`;
  return card({ id: 'linked-session-conversation', title: 'Conversation', subtitle: 'Read live from the machine that runs this session. Unfold passes it to you and keeps none of it.', body });
}
