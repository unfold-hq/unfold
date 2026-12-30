type Json = Record<string, any>;

const approve = 'Approve';
const decline = 'Decline';

/** The answer a person gives when they agree to what a confirmation says. */
export const approvedConfirmation = { action: 'accept', content: { confirm: approve } };

/**
 * One required choice between {@link approve} and {@link decline}. A cockpit such as T3 Code fills a form in from its own
 * Approve button only when a choice is called approve, and closes any other form without showing it.
 */
export const confirmationForm = (title: string, description: string) => ({ type: 'object', properties: { confirm: { type: 'string', title, description, enum: [approve, decline] } }, required: ['confirm'] });

/** Whether the person agreed. A client that accepts a form it did not fill in has not asked them. */
export const isApproved = (decision: Json | undefined): boolean => decision?.action === approvedConfirmation.action && decision.content?.confirm === approve;
