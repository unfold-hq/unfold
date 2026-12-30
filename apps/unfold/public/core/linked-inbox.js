import { escape } from './dom.js';
import { badge, button, card, field, form, note, row, rows, skeleton, stack } from '../components/index.js';
import { dateTime, relativeWords } from './format.js';

/** The most characters one message to a Linked Session may have. */
export const messageLimit = 2000;

const sources = { person: 'Message', work_item: 'Work Item notice', pull_request: 'Pull request notice', ci: 'CI notice' };

/** Who a message in a session's inbox is from, as its row names it: `You`, a person's name, or Unfold for a notice. */
export function messageSender(message) {
  if (message.kind !== 'person') return `Unfold · ${sources[message.kind] ?? 'notice'}`;
  return message.fromOwner ? `${message.createdBy} · you` : `${message.createdBy} · administrator`;
}

function messageRow(message, now) {
  const delivered = message.deliveredAt
    ? badge({ tone: 'success', glyph: 'check', label: 'Delivered', size: 'sm', title: `The session collected it ${dateTime(message.deliveredAt)}` })
    : badge({ tone: 'neutral', glyph: 'clock', label: 'Waiting', size: 'sm', title: 'The session collects it on its next prompt, command or stop' });
  return row({ title: message.text, text: messageSender(message), badge: delivered, meta: `<time datetime="${escape(message.createdAt)}" title="${escape(dateTime(message.createdAt))}">${escape(relativeWords(message.createdAt, now))}</time>` });
}

/**
 * The Messages card of a Linked Session's page: what Unfold sent the session and whether it collected it, and, for its
 * owner, a box to send it one that keeps `draft` across renders. `messages` is null while loading; empty for someone who may not read them.
 */
export function linkedInboxCard(session, messages, { now = Date.now(), error = '', draft = '' } = {}) {
  if (!session?.mine) return '';
  const send = form({
    name: 'linked-session-message', data: { id: session.id },
    fields: [field({ id: 'linked-session-message', name: 'text', label: 'Send to this session', type: 'textarea', rows: 2, maxlength: messageLimit, required: true, value: draft, placeholder: 'Rebase on development before you push', hint: 'The session reads it as your instruction on its next prompt, command or stop.' })],
    actions: [button({ label: 'Send', icon: 'send', type: 'submit' })],
  });
  const sent = error ? `<p role="alert">${escape(error)}</p>` : !messages ? skeleton({ rows: 1 }) : messages.length ? rows(messages.map(message => messageRow(message, now))) : note({ text: 'No messages yet. Unfold also writes here when a linked Work Item waits for review or a person, finishes, or its CI turns red or green.' });
  return card({ id: 'linked-session-messages', title: 'Messages', subtitle: 'What Unfold sent this session, newest first.', body: stack([send, sent]) });
}
