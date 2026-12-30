import { connectedTools, type ScreenTool, type ToolRole } from './connected-tools.ts';
import type { PloegItem } from './ploeg.ts';
import type { User } from './types.ts';

/** A forge or tracker that stopped working until a person connects it again. `accounts` names the ones that lost access while the rest of the tool works, and is empty when none works; `href` is the page that repairs it. */
export type BrokenConnection = { kind: string; name: string; role: ToolRole; accounts: string[]; href: string | null };
/**
 * What the last read says: the connections that broke, the kinds Ploeg did not answer for, of which nothing is known,
 * and in `stopped` the repositories agents cannot reach, by the kind of their forge.
 */
export type ConnectionHealth = { broken: BrokenConnection[]; unread: string[]; stopped: Record<string, string[]> };

/** The connections in need of a repair among the tools people connect from the screen. */
export function connectionHealth(tools: ScreenTool[]): ConnectionHealth {
  return {
    broken: connectedTools(tools, null).filter(tool => tool.state === 'broken').map(({ kind, name, role, lost, href }) => ({ kind, name, role, accounts: lost, href })),
    unread: tools.filter(tool => tool.state === 'unknown').map(tool => tool.kind),
    stopped: Object.fromEntries(tools.filter(tool => tool.role === 'code' && tool.stopped.length).map(tool => [tool.kind, tool.stopped])),
  };
}

const unfinished: ReadonlySet<string> = new Set(['ingested', 'queued', 'leased', 'awaiting_review', 'needs_human']);

/**
 * The broken connection an unfinished Work Item needs, or null: the forge of its repository first, then the tracker
 * its task came from once no account of that tracker works.
 */
export function holdingBack({ broken, stopped }: ConnectionHealth, item: Pick<PloegItem, 'state' | 'provider' | 'target'>): BrokenConnection | null {
  if (!unfinished.has(item.state)) return null;
  const { target } = item;
  const forge = target && stopped[target.forge]?.includes(`${target.owner}/${target.repo}`) ? broken.find(entry => entry.role === 'code' && entry.kind === target.forge) : undefined;
  return forge ?? broken.find(entry => entry.role === 'tasks' && entry.kind === item.provider && !entry.accounts.length) ?? null;
}

/**
 * Reads the state of every connection from Ploeg, and answers from memory for a minute once Ploeg answered for all of
 * them. With one broken it asks again after a few seconds, so a repair shows on the page a person comes back to.
 */
export class ConnectionWatch {
  private readonly tools: (user: User) => Promise<ScreenTool[]>;
  private readonly clock: () => number;
  private readonly keepMs: number;
  private readonly keepBrokenMs: number;
  private last?: { at: number; health: ConnectionHealth };

  constructor(tools: (user: User) => Promise<ScreenTool[]>, options: { clock?: () => number; keepMs?: number; keepBrokenMs?: number } = {}) {
    this.tools = tools;
    this.clock = options.clock ?? Date.now;
    this.keepMs = options.keepMs ?? 60_000;
    this.keepBrokenMs = options.keepBrokenMs ?? 5_000;
  }

  async read(user: User): Promise<ConnectionHealth> {
    if (this.last && this.clock() - this.last.at < (this.last.health.broken.length ? this.keepBrokenMs : this.keepMs)) return this.last.health;
    const health = connectionHealth(await this.tools(user));
    this.last = health.unread.length ? undefined : { at: this.clock(), health };
    return health;
  }
}
