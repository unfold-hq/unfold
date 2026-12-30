type Json = Record<string, any>;

const approve = 'Approve';
const decline = 'Decline';

/**
 * The clients that put every question to the person. T3 Code answers a form with its own Approve button only when a
 * choice is called approve. It shows that button in a Claude Code thread, and presses it by itself in a Codex thread
 * with full access, so only a client named here gets that form.
 */
const alwaysAskingClients = new Set(['claude-code']);

const answersWithAChoice = (client: string | undefined): boolean => alwaysAskingClients.has(String(client).split(' ')[0]);

/** The answer a person gives in `client` when they agree to what a confirmation says. */
export const approvedConfirmation = (client?: string) => ({ action: 'accept', content: { confirm: answersWithAChoice(client) ? approve : true } });

/** One required field nothing fills in beforehand: a choice between {@link approve} and {@link decline}, or a box to tick. */
export function confirmationForm(client: string | undefined, title: string, description: string) {
  const confirm = answersWithAChoice(client) ? { type: 'string', title: `${title}?`, description, enum: [approve, decline] } : { type: 'boolean', title, description };
  return { type: 'object', properties: { confirm }, required: ['confirm'] };
}

/** Whether the person agreed in the form `client` was given. A client that accepts a form it did not fill in has not asked them. */
export function isApproved(client: string | undefined, decision: Json | undefined): boolean {
  const { action, content } = approvedConfirmation(client);
  return decision?.action === action && decision.content?.confirm === content.confirm;
}
