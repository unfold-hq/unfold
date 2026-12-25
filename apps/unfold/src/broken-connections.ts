import { connectedTools, type ScreenTool, type ToolRole } from './connected-tools.ts';
import type { User } from './types.ts';

/** A forge or tracker that stopped working until a person connects it again. `accounts` names the ones that lost access while the rest of the tool works, and is empty when none works; `href` is the page that repairs it. */
export type BrokenConnection = { kind: string; name: string; role: ToolRole; accounts: string[]; href: string | null };
/** What the last read says: the connections that broke, and the kinds Ploeg did not answer for, of which nothing is known. */
export type ConnectionHealth = { broken: BrokenConnection[]; unread: string[] };

/** The connections in need of a repair among the tools people connect from the screen. */
export function connectionHealth(tools: ScreenTool[]): ConnectionHealth {
  return {
    broken: connectedTools(tools, null).filter(tool => tool.state === 'broken').map(({ kind, name, role, lost, href }) => ({ kind, name, role, accounts: lost, href })),
    unread: tools.filter(tool => tool.state === 'unknown').map(tool => tool.kind),
  };
}

/** Reads the state of every connection from Ploeg, and answers from memory for a minute once Ploeg answered for all of them. */
export class ConnectionWatch {
  private readonly tools: (user: User) => Promise<ScreenTool[]>;
  private readonly clock: () => number;
  private readonly keepMs: number;
  private last?: { at: number; health: ConnectionHealth };

  constructor(tools: (user: User) => Promise<ScreenTool[]>, options: { clock?: () => number; keepMs?: number } = {}) {
    this.tools = tools;
    this.clock = options.clock ?? Date.now;
    this.keepMs = options.keepMs ?? 60_000;
  }

  async read(user: User): Promise<ConnectionHealth> {
    if (this.last && this.clock() - this.last.at < this.keepMs) return this.last.health;
    const health = connectionHealth(await this.tools(user));
    this.last = health.unread.length ? undefined : { at: this.clock(), health };
    return health;
  }
}
