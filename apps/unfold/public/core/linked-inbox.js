/** The most characters one message to a Linked Session may have. */
export const messageLimit = 2000;

const sources = { person: 'Message', work_item: 'Work Item notice', pull_request: 'Pull request notice', ci: 'CI notice' };

/** Who a message in a session's inbox is from, as its row names it: `You`, a person's name, or Unfold for a notice. */
export function messageSender(message) {
  if (message.kind !== 'person') return `Unfold · ${sources[message.kind] ?? 'notice'}`;
  return message.fromOwner ? `${message.createdBy} · you` : `${message.createdBy} · administrator`;
}
