import { KnowledgeSource, type KnownClient, type KnownItem } from '../knowledge/source.ts';
import { knowledgeLinks } from '../link-providers/knowledge.ts';
import type { Links } from '../links.ts';
import { TaskError } from '../task-providers/shared.ts';
import type { KnowledgeSettings, User } from '../types.ts';
import type { KnownText, RefinementDesk } from './desk.ts';
import { decoded, type RefinementAnswer } from './routes.ts';
import type { Refinement } from './types.ts';

/** The knowledge source as a person finds it here: its name, whether they linked their account, and which models may read what comes from it. */
export type KnowledgeStanding = { name: string; provider: string; linked: boolean; login: string; readers: string[] };
/** What was found: the clients this person may read about, the one that was looked up, and the start of each thing. */
export type KnowledgeFound = { clients: KnownClient[]; client: string; items: (Omit<KnownItem, 'clients'> & { taken: boolean })[] };

const firstKinds = ['decision', 'agreement'];
/** How many things one look shows and one press takes along. */
const mostItems = 20;
const spareParts = 4;
const itemsAtOnce = 4;
const excerpt = 400;
const queryLimit = 1000;

const invalid = (message: string): never => { throw new TaskError(400, 'knowledge_invalid', message); };
const plain = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '');

/** The client a Refinement is about, when exactly one of the clients fits its name. */
export function clientNamed(clients: KnownClient[], name: string): string {
  const wanted = plain(name);
  if (!wanted) return '';
  const same = clients.filter(client => plain(client.name) === wanted);
  const near = same.length ? same : wanted.length < 4 ? [] : clients.filter(client => { const other = plain(client.name); return other.length >= 4 && (other.includes(wanted) || wanted.includes(other)); });
  return near.length === 1 ? near[0].id : '';
}

const pathOf = (source: string, { title, at }: KnownItem) => `${source}/${at ? `${at.slice(0, 10)} ` : ''}${title.replace(/[/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90).trim() || 'Untitled'}.md`;

/**
 * Looks in the knowledge source while a prototype is refined, with the linked account of the person who asks. What they
 * choose becomes a file of the material that keeps its source, so everything the model draws from it points back there.
 * Only text the source itself gives for this person goes in, and one Refinement never holds knowledge about two clients.
 */
export class KnowledgeDesk {
  private readonly settings: KnowledgeSettings | undefined;
  private readonly links: Links | undefined;
  private readonly refinements: Pick<RefinementDesk, 'shown' | 'addKnown'>;
  private readonly fetch: typeof fetch | undefined;

  constructor({ settings, links, refinements, fetch }: { settings?: KnowledgeSettings; links?: Links; refinements: Pick<RefinementDesk, 'shown' | 'addKnown'>; fetch?: typeof globalThis.fetch }) { this.settings = settings; this.links = links; this.refinements = refinements; this.fetch = fetch; }

  private editable(user: User, id: string): Refinement {
    const { refinement, mayEdit } = this.refinements.shown(user, id);
    if (!mayEdit) throw new TaskError(403, 'forbidden', 'Viewers cannot change this.');
    return refinement;
  }

  private async opened(user: User): Promise<{ source: KnowledgeSource; name: string }> {
    if (!this.settings || !this.links) throw new TaskError(409, 'knowledge_off', 'No knowledge source is set. An administrator adds one under knowledge in the settings of Unfold.');
    const { name, url } = this.settings;
    const held = await this.links.token(user.id, knowledgeLinks.name);
    if (!held) throw new TaskError(409, 'knowledge_unlinked', `Link your own account of ${name} first.`);
    return { name, source: new KnowledgeSource({ name, url, token: held.token, ...(this.fetch ? { fetch: this.fetch } : {}) }) };
  }

  /** Where the source stands for this person, without asking it anything. Null when there is none, or nothing to add to. */
  standing(user: User, id: string): KnowledgeStanding | null {
    const { mayEdit } = this.refinements.shown(user, id);
    if (!mayEdit || !this.settings || !this.links) return null;
    const { linked, login = '' } = this.links.describe(user.id, knowledgeLinks.name);
    return { name: this.settings.name, provider: knowledgeLinks.name, linked, login, readers: this.settings.readers };
  }

  /** Looks up what was decided and agreed with a client, or what fits the words given. Without a client it takes the one the Refinement names. */
  async look(user: User, id: string, input: Record<string, unknown>): Promise<KnowledgeFound> {
    const refinement = this.editable(user, id);
    const query = typeof input.query === 'string' ? input.query.trim() : '';
    if (query.length > queryLimit) invalid(`Search with at most ${queryLimit.toLocaleString('en-US')} characters.`);
    const { source } = await this.opened(user);
    const clients = await source.clients();
    const held = refinement.materials.find(material => material.source)?.source?.client;
    const client = typeof input.client === 'string' && input.client ? input.client : held ?? clientNamed(clients, refinement.client);
    if (!client) return { clients, client: '', items: [] };
    const { name } = clients.find(entry => entry.id === client) ?? invalid('Choose a client from the list.');
    const about = [refinement.name, refinement.brief].filter(Boolean).join('\n').slice(0, queryLimit);
    const found = query ? await source.search(client, query) : (await Promise.all([source.recent(client, firstKinds, mostItems), ...(about ? [source.search(client, about, firstKinds)] : [])])).flat();
    const taken = new Set(refinement.materials.map(material => material.source?.id));
    const own = [...new Map(found.map(item => [item.id, item])).values()].filter(({ clients: names }) => names.includes(name));
    const items = (query ? own : own.sort((a, b) => b.at.localeCompare(a.at))).slice(0, mostItems);
    return { clients, client, items: items.map(({ clients: _, text, ...item }) => ({ ...item, text: text.length > excerpt ? `${text.slice(0, excerpt).trimEnd()}…` : text, taken: taken.has(item.id) })) };
  }

  /** Puts what a person chose in the material, as the source gives it to them now. */
  async take(user: User, id: string, input: Record<string, unknown>): Promise<Refinement> {
    const refinement = this.editable(user, id);
    const ids = Array.isArray(input.items) ? [...new Set(input.items)] : [];
    if (!ids.length || ids.some(item => typeof item !== 'string' || !item || item.length > 100)) invalid('Choose what goes along first.');
    if (ids.length > mostItems) invalid(`Take at most ${mostItems} along at once.`);
    const other = refinement.materials.find(({ source }) => source && source.client !== input.client)?.source;
    if (other) throw new TaskError(409, 'knowledge_other_client', `This prototype holds knowledge about ${other.clientName} already. Take those files out before you add another client.`);
    const { source, name } = await this.opened(user);
    const client = (await source.clients()).find(entry => entry.id === input.client) ?? invalid('Choose a client from the list.');
    let spare = spareParts;
    const texts: KnownText[] = [];
    for (let at = 0; at < ids.length; at += itemsAtOnce) texts.push(...await Promise.all((ids.slice(at, at + itemsAtOnce) as string[]).map(async itemId => {
      const { partial, ...item } = await source.item(itemId, () => (spare -= 1) >= 0);
      if (!item.clients.includes(client.name)) invalid(`“${item.title}” is not about ${client.name}.`);
      return {
        path: pathOf(name, item), text: [`# ${item.title}`, [item.at.slice(0, 10), item.kind.replaceAll('_', ' ')].filter(Boolean).join(', '), item.text].filter(Boolean).join('\n\n'),
        source: { name, id: item.id, client: client.id, clientName: client.name, title: item.title, kind: item.kind, url: item.url, at: item.at, ...(partial ? { partial: true as const } : {}) },
      };
    })));
    return this.refinements.addKnown(user, id, texts);
  }
}

const knowledgePath = /^\/api\/refinements\/([^/]+)\/knowledge(\/look)?$/;
/** Whether a request looks in the knowledge source for a Refinement. */
export const isKnowledgeRoute = (path: string): boolean => knowledgePath.test(path);

/** Serves the knowledge routes. A refusal is thrown with its status and code. */
export async function knowledgeRoute(desk: KnowledgeDesk, { method, path, user, body }: { method: string; path: string; user: User; body: () => Promise<Record<string, unknown>> }): Promise<RefinementAnswer> {
  const [, part, look] = knowledgePath.exec(path)!;
  const id = decoded(part);
  if (look && method === 'POST') return { status: 200, body: await desk.look(user, id, await body()) };
  if (!look && method === 'GET') return { status: 200, body: { source: desk.standing(user, id) } };
  if (!look && method === 'POST') return { status: 201, body: { refinement: await desk.take(user, id, await body()) } };
  throw new TaskError(405, 'method', look ? 'Look in the knowledge source with POST.' : 'See the knowledge source with GET and take something along with POST.');
}
