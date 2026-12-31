import { badge, button, composer, disclosure, message, messageList, note, row, rows, section, skeleton, stack, timeAgo } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { dateTime, plural } from '../../core/format.js';
import { conversationGaps, conversationTurns } from '../../core/linked-conversation.js';
import { messageLimit, messageSender } from '../../core/linked-inbox.js';
import { harnessName } from '../../core/linked-sessions.js';
import { markdown } from '../../core/markdown.js';

const alert = text => `<p role="alert">${escape(text)}</p>`;

function turnMessage(turn, { newest, who }) {
  if (turn.kind === 'tools') {
    const lines = rows(turn.entries.map(({ text }) => row({ icon: 'terminal', textHtml: `<span data-private class="mono">${escape(text)}</span>` })));
    return message({ extra: disclosure({ id: `linked-tools-${turn.id}`, plain: true, open: newest, summary: plural(turn.entries.length, 'action'), body: lines }) });
  }
  const time = turn.at ? escape(dateTime(turn.at)) : '';
  if (turn.kind === 'prompt') return message({ own: true, who: 'You', time, text: turn.text });
  return message({ who, time, body: markdown(turn.text, { baseLevel: 4 }) });
}

/** Why the machine that runs the session shows no more of its conversation; '' while it answers. */
function gapNote(conversation) {
  if (!conversation || conversation.reachable) return '';
  return `<div role="status">${note({ text: conversationGaps[conversation.reason] ?? conversationGaps.no_answer })}</div>`;
}

/**
 * What was said, newest last, with the actions between two messages behind one line. The page draws it again by itself
 * as the machine sends more. `shown` is how many turns stand here before a person asks for earlier ones.
 */
export function conversationSaid({ session, conversation, shown = 12 }) {
  if (!conversation) return skeleton({ rows: 2 });
  const turns = conversationTurns(conversation.entries);
  if (!turns.length) return conversation.reachable ? note({ text: 'Nothing said yet.' }) : gapNote(conversation);
  const visible = turns.slice(-shown);
  const hidden = turns.length - visible.length;
  return stack([
    hidden ? `<div>${button({ id: 'linked-earlier', label: `Show ${plural(Math.min(hidden, shown), 'earlier message')}`, icon: 'chevron-up', variant: 'ghost', size: 'sm', action: 'linked-earlier' })}</div>` : conversation.truncated ? note({ text: 'Older messages are on the machine that runs the session.' }) : '',
    `<div role="log" aria-live="polite" aria-label="Conversation">${messageList(visible.map((turn, index) => turnMessage(turn, { newest: index === visible.length - 1, who: harnessName(session.harness) })))}</div>`, gapNote(conversation),
  ], { gap: 'lg' });
}

/** The conversation of a session and the place to say something in it, for its owner only; '' for anyone else. */
export function conversationPart(model) {
  const { session, draft = {} } = model;
  if (!session?.mine) return '';
  return section({
    id: 'linked-session-conversation', title: 'Conversation', description: 'Read live from the machine that runs this session. Unfold passes it to you and keeps none of it.',
    body: stack([
      `<div id="linked-conversation">${conversationSaid(model)}</div>`,
      composer({ form: 'linked-session-message', data: { id: session.id }, id: 'linked-session-message', label: 'Send to this session', value: draft.message ?? '', maxlength: messageLimit, placeholder: 'Rebase on development before you push', note: 'The session reads it as your instruction on its next prompt, command or stop.', actions: button({ label: 'Send', icon: 'send', type: 'submit' }) }),
    ], { gap: 'lg' }),
  });
}

function sentRow(sent) {
  const delivered = sent.deliveredAt
    ? badge({ tone: 'success', glyph: 'check', label: 'Delivered', size: 'sm', title: `The session collected it ${dateTime(sent.deliveredAt)}` })
    : badge({ glyph: 'clock', label: 'Waiting', size: 'sm', title: 'The session collects it on its next prompt, command or stop' });
  return row({ title: sent.text, text: messageSender(sent), badge: delivered, time: timeAgo(sent.createdAt) });
}

/** What Unfold sent a session, newest first, and whether the session collected it; for its owner only, '' for anyone else. */
export function sentPart({ session, messages, messagesError = '' }) {
  if (!session?.mine) return '';
  const quiet = note({ text: 'No messages yet. Unfold also writes here when a linked Work Item waits for review or a person, finishes, or its CI turns red or green.' });
  const sent = !messages ? skeleton({ rows: 1 }) : messages.length ? rows(messages.map(sentRow), { framed: true }) : quiet;
  return section({ id: 'linked-session-messages', title: 'Messages', description: 'What Unfold sent this session, newest first.', body: messagesError ? alert(messagesError) : sent });
}
