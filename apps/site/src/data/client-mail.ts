/** What becomes of each thing a client writes or sends in the example mail, as in the prototype of Unfold's demo. */
export const MAIL_PARTS = ['story', 'question', 'aside'] as const;

export type MailPart = (typeof MAIL_PARTS)[number];
