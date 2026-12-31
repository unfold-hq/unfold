import type { User } from '../types.ts';

type Json = Record<string, any>;

/**
 * The allowance a chat last saw for its Team, as the chat shows it: what is left, the limit and when the period resets,
 * what Ploeg settled at actual cost, what it still holds for messages not settled yet, and the most one message holds.
 * A chat saved before Unfold kept the last three lacks them.
 */
export type ChatAllowanceView = { remainingUsd: number; limitUsd: number; resetAt: string; settledUsd?: number; heldUsd?: number; chatBudgetUsd?: number };

/** One conversation with Unfold, in the Agents window or on the page of a project, owned by one person and paid from one Team's chat allowance (Unfold ADR 0049, proposed). */
export type ChatRecord = {
  id: string;
  owner: Pick<User, 'id' | 'name' | 'role'>;
  title: string;
  team: string;
  createdAt: string;
  updatedAt: string;
  allowance: ChatAllowanceView | null;
  /** The Client Project this is the person's conversation of, left out for a chat in an editor. */
  project?: string;
};

/** Where a chat turn is: still being answered, answered, stopped by the person, or ended with an error. */
export type ChatTurnState = 'active' | 'complete' | 'cancelled' | 'error';

/**
 * One person message and what came of it, kept as the Agent Host Protocol response parts the chat showed: Markdown,
 * tool calls with their confirmation and result, and an error; in the conversation of a project as the parts that
 * `src/conversation/types.ts` names. `admission` names the Ploeg chat record that paid for it,
 * so a turn a restart interrupted can still be finished in Ploeg.
 */
export type ChatTurn = {
  chatId: string;
  id: string;
  seq: number;
  startedAt: string;
  finishedAt: string | null;
  text: string;
  responseParts: Json[];
  state: ChatTurnState;
  admission: { team: string; chatId: string } | null;
  /** What Ploeg settled this message at, kept once it is final so usage does not ask Ploeg again. */
  settled?: { usd: number };
};
