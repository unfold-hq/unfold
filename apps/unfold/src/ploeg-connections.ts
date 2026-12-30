import { PloegError } from './ploeg.ts';
import { addressOf, areTeamNames, isPloegName } from './ploeg-settings.ts';
import type { PloegStatus, Ploegs } from './ploegs.ts';
import type { User } from './types.ts';

/** A connected Ploeg as an administrator manages it: `teams` are the Teams it has, or null while it does not tell. */
export type ConnectedPloeg = PloegStatus & { teams: string[] | null };
type Asked = { method: string; path: string; user: User; body: () => Promise<Record<string, unknown>> };
type Input = { name: string; url: string; token?: string; sharedTeams: string[] };

const refuse = (status: number, code: string, message: string): never => { throw new PloegError(status, code, message); };
const oneAt = /^\/api\/ploegs\/([a-z0-9][a-z0-9-]{0,39})$/;
export const isPloegsRoute = (path: string): boolean => path === '/api/ploegs' || path.startsWith('/api/ploegs/');

const invalid = (message: string): never => refuse(400, 'ploeg_invalid', message);
const nameOf = (value: unknown): string => isPloegName(value) ? value.trim() : invalid('Give this Ploeg a name of at most 60 characters.');
const urlOf = (value: unknown): string => addressOf(value) ?? invalid('Enter the address of this Ploeg, such as https://ploeg.example.com, without a name, a password or anything after a question mark.');
const teamsOf = (value: unknown): string[] => areTeamNames(value) ? [...new Set(value)] : invalid('Choose at most 50 Teams, each by the name it has in Ploeg.');
function tokenOf(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  const token = typeof value === 'string' ? value.trim() : '';
  if (!token || token.length > 4096 || /[^\x21-\x7e]/.test(token)) invalid('Paste the operator token of this Ploeg: one line of letters, digits and signs, without spaces.');
  return token;
}

/** Connects, changes and disconnects Ploegs on the screen (system ADR-0074). A Ploeg from the settings is shown and stays as it is. */
export class PloegConnections {
  private readonly ploegs: Ploegs;
  private readonly demo: boolean;
  constructor(ploegs: Ploegs, demo: boolean) { this.ploegs = ploegs; this.demo = demo; }

  async list(): Promise<ConnectedPloeg[]> {
    const teams = await this.ploegs.teamNames();
    return this.ploegs.list().map(ploeg => ({ ...ploeg, teams: teams.get(ploeg.id) ?? null }));
  }
  private async one(id: string): Promise<ConnectedPloeg> { return (await this.list()).find(ploeg => ploeg.id === id)!; }
  private onScreen(id: string): PloegStatus {
    const found = this.ploegs.list().find(ploeg => ploeg.id === id) ?? refuse(404, 'ploeg_unknown', 'Unfold is not connected to this Ploeg.');
    if (found.managed === 'settings') refuse(409, 'ploeg_read_only', `${found.name} is in the settings of this installation. Change or remove it there.`);
    return found;
  }
  private free(input: Input, id?: string): Input {
    const others = this.ploegs.list().filter(ploeg => ploeg.id !== id);
    const same = others.find(ploeg => ploeg.url === input.url);
    if (same) refuse(409, 'ploeg_exists', `Unfold is already connected to this address, as ${same.name}.`);
    if (others.some(ploeg => ploeg.name.toLowerCase() === input.name.toLowerCase())) refuse(409, 'ploeg_exists', `There is already a Ploeg called ${input.name}. Choose another name.`);
    return input;
  }

  async connect(body: Record<string, unknown>): Promise<ConnectedPloeg> {
    if (this.demo) refuse(409, 'ploeg_demo', 'The demo shows made-up work and connects to no Ploeg.');
    const token = tokenOf(body.token ?? '')!;
    const input = this.free({ name: nameOf(body.name), url: urlOf(body.url), sharedTeams: teamsOf(body.sharedTeams ?? []) });
    return this.one(await this.ploegs.connect({ ...input, token }));
  }
  async change(id: string, body: Record<string, unknown>): Promise<ConnectedPloeg> {
    const held = this.onScreen(id);
    const token = tokenOf(body.token);
    const url = urlOf(body.url ?? held.url);
    if (url !== held.url && token === undefined) refuse(400, 'ploeg_token_needed', 'Paste the token again when you change the address, so that Unfold sends it only to a Ploeg you chose.');
    await this.ploegs.change(id, { ...this.free({ name: nameOf(body.name ?? held.name), url, sharedTeams: teamsOf(body.sharedTeams ?? held.sharedTeams) }, id), token });
    return this.one(id);
  }
  disconnect(id: string): void { this.onScreen(id); this.ploegs.disconnect(id); }
  async check(): Promise<ConnectedPloeg[]> { await this.ploegs.check(); return this.list(); }
}

export async function ploegsRoute(connections: PloegConnections, { method, path, user, body }: Asked): Promise<{ status: number; body: object; location?: string }> {
  if (user.role !== 'admin') refuse(403, 'forbidden', 'Only administrators manage the Ploegs of this workbench.');
  if (path === '/api/ploegs') {
    if (method === 'GET') return { status: 200, body: { ploegs: await connections.list() } };
    if (method === 'POST') { const ploeg = await connections.connect(await body()); return { status: 201, body: { ploeg }, location: `/api/ploegs/${ploeg.id}` }; }
    refuse(405, 'method', 'List the connected Ploegs with GET and connect one with POST.');
  }
  if (path === '/api/ploegs/check') return method === 'POST' ? { status: 200, body: { ploegs: await connections.check() } } : refuse(405, 'method', 'Ask every Ploeg again with POST.');
  const id = oneAt.exec(path)?.[1] ?? refuse(404, 'not_found', 'This address does not exist.');
  if (method === 'PATCH') return { status: 200, body: { ploeg: await connections.change(id, await body()) } };
  if (method === 'DELETE') { connections.disconnect(id); return { status: 200, body: { removed: id } }; }
  return refuse(405, 'method', 'Change a Ploeg with PATCH or disconnect it with DELETE.');
}
