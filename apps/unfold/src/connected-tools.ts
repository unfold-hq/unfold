import { findDeliveryPublisher } from './delivery-publishers/index.ts';
import type { PloegConnections } from './ploeg.ts';
import { findTaskProvider } from './task-providers/index.ts';

/** `code` for a forge agents open pull requests on, `tasks` for a tracker people hand work over in. */
export type ToolRole = 'code' | 'tasks';
/** `works`, `waiting` for someone at the tool to approve it, `broken` until a person repairs it, `silent` while it says nothing about any repository there, `absent`, or `unknown` when Ploeg did not say, as for a tool only the installation's configuration connects. */
export type ToolState = 'works' | 'waiting' | 'broken' | 'silent' | 'unknown' | 'absent';
/** An account of a tool as Ploeg reports it: the name people know it by and the state of its connection. */
export type ToolAccount = { account: string; state: string };
/** A forge or tracker with a screen to connect it: whether this installation lets people do that (`offered`), its state, the repositories or Lists it reaches, in `lost` the accounts that need a repair while another account works, and in `stopped` the repositories or Lists reached through an account that needs one. */
export type ScreenTool = { kind: string; offered: boolean; role: ToolRole; state: ToolState; reaches: string[]; lost: string[]; stopped: string[] };
/** One tool on Settings → Connections with the page that connects it, null when only the installation's configuration can. `configured` when that configuration connects it. */
export type ConnectedTool = Omit<ScreenTool, 'offered'> & { name: string; href: string | null; configured: boolean };

const needsRepair = new Set(['invalid', 'token_missing', 'removed']);

/** One state for the connections of a tool, from the state Ploeg reports for each. */
export function toolState(states: string[]): ToolState {
  if (!states.length) return 'absent';
  if (states.some(state => needsRepair.has(state))) return 'broken';
  if (states.includes('active')) return 'works';
  return states.includes('awaiting_consent') ? 'waiting' : 'unknown';
}

/** The accounts of a tool that need a repair while another one works; empty when none does or the whole tool does. */
export function lostAccounts(accounts: ToolAccount[]): string[] {
  return accounts.some(entry => entry.state === 'active') ? accounts.filter(entry => needsRepair.has(entry.state)).map(entry => entry.account) : [];
}

/** Whether a connection in this state of Ploeg's works again only after a person repairs it. */
export const asksRepair = (state: string): boolean => needsRepair.has(state);

const adapterOf = (role: ToolRole, kind: string) => role === 'code' ? findDeliveryPublisher(kind) : findTaskProvider(kind);
const nameOf = (role: ToolRole, kind: string) => adapterOf(role, kind)?.label ?? `${kind.charAt(0).toUpperCase()}${kind.slice(1)}`;

type ConfiguredTool = { role: ToolRole; kind: string; reaches: string[]; silent: boolean };

function configuredTools(connections: Pick<PloegConnections, 'repositories' | 'boards'> | null): Map<string, ConfiguredTool> {
  const tools = new Map<string, ConfiguredTool>();
  const add = (role: ToolRole, kind: string, reaches: string, silent = false) => {
    const key = `${role}:${kind}`;
    const tool = tools.get(key) ?? { role, kind, reaches: [], silent: true };
    tool.reaches.push(reaches);
    tool.silent &&= silent;
    tools.set(key, tool);
  };
  for (const repository of connections?.repositories ?? []) add('code', repository.forge, `${repository.owner}/${repository.repo}`, repository.readiness === 'unknown');
  for (const board of connections?.boards ?? []) add('tasks', board.tracker, board.name);
  return tools;
}

/**
 * Every forge and tracker of this installation in one list: those people can connect from the screen, connected or
 * not, joined with those the installation's configuration connects. One the installation does not offer shows only
 * while an account of it is still connected. A forge that says nothing about any of its repositories does not count as
 * working, whatever its connection says.
 */
export function connectedTools(screen: ScreenTool[], connections: Pick<PloegConnections, 'repositories' | 'boards'> | null): ConnectedTool[] {
  const configured = configuredTools(connections);
  const shown = screen.filter(tool => tool.offered || tool.state !== 'absent').map(({ offered: _offered, ...tool }) => {
    const held = configured.get(`${tool.role}:${tool.kind}`);
    const state = tool.state === 'absent' && held ? 'unknown' : tool.state === 'works' && held?.silent ? 'silent' : tool.state;
    return { ...tool, state, name: nameOf(tool.role, tool.kind), href: adapterOf(tool.role, tool.kind)?.connectPage ?? null, configured: Boolean(held), reaches: [...new Set([...held?.reaches ?? [], ...tool.reaches])] };
  });
  const known = new Set(shown.map(tool => `${tool.role}:${tool.kind}`));
  const others = [...configured].filter(([key]) => !known.has(key)).map(([, { silent: _silent, ...tool }]) => ({ ...tool, name: nameOf(tool.role, tool.kind), href: null, state: 'unknown' as const, configured: true, lost: [], stopped: [] }));
  return [...shown, ...others];
}
