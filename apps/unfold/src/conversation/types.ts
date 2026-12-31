type Json = Record<string, any>;

/** Where one offer stands: not pressed yet, being carried out, carried out, turned down, or refused by Ploeg or Unfold. */
export type OfferState = 'open' | 'doing' | 'done' | 'left' | 'failed';
/**
 * One change Unfold put before the person, with a button. `text` is the whole of what they agree to, `title` and `brief`
 * what the agents get when it starts work, `facts` where that happens and what it may cost, and `said` what came of it.
 * `tool` and `args` stay on the server.
 */
export type Offer = { id: string; tool: string; args: Json; label: string; title: string; brief: string; facts: string; text: string; state: OfferState; said: string; workItemId: string };
/** An offer as the page shows it. */
export type ShownOffer = Omit<Offer, 'tool' | 'args'>;

/** One part of a turn, in the order it came: what Unfold said, a change it offers, news about work, or why it could not answer. */
export type Part =
  | { kind: 'said'; text: string }
  | ({ kind: 'offer' } & Offer)
  | { kind: 'news'; workItemId: string; title: string; state: string; waitsFor: string }
  | { kind: 'problem'; code: string; text: string };
export type ShownPart = Exclude<Part, { kind: 'offer' }> | ({ kind: 'offer' } & ShownOffer);

/** One message of the person with what came of it, or, with an empty `text`, news. `doing` is what Unfold looks up right now. */
export type ShownTurn = { id: string; at: string; text: string; state: 'active' | 'complete' | 'cancelled' | 'error'; doing: string; parts: ShownPart[] };
/** A person's conversation in one project. `mayTalk` is false for a viewer, `answering` while a message is being answered. */
export type ShownConversation = { turns: ShownTurn[]; older: boolean; answering: boolean; mayTalk: boolean; demo: boolean };
