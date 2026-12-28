import { KnowledgeSource, type KnownClient, type KnownItem } from '../knowledge/source.ts';
import type { PersonTokens, TokenGap } from '../person-tokens.ts';
import { TaskError } from '../task-providers/shared.ts';
import type { KnowledgeSettings, User } from '../types.ts';
import type { KnownText, RefinementDesk } from './desk.ts';
import { decoded, type RefinementAnswer } from './routes.ts';
import type { Refinement } from './types.ts';

/** The knowledge source as a person finds it here: its name, whether their sign-in can show it who they are, which models may read what comes from it, and how many days a copy stays. */
export type KnowledgeStanding = { name: string; signedIn: boolean; readers: string[]; keepDays: number };
/** Who asks. `signIn` is the login of their browser; a client that acts for somebody has none, and is never shown to the source. */
export type Asker = { user: User; signIn?: string };
/** What was found: the clients this person may read about, the one that was looked up, and the start of each thing. */
export type KnowledgeFound = { clients: KnownClient[]; client: string; items: (Omit<KnownItem, 'clients'> & { taken: boolean })[] };

const firstKinds = ['decision', 'agreement'];
/** How many things one look shows and one press takes along. */
const mostItems = 20;
const spareParts = 4;
const itemsAtOnce = 4;
const excerpt = 400;
const queryLimit = 1000;
const dayMs = 86_400_000;

const invalid = (message: string): never => { throw new TaskError(400, 'knowledge_invalid', message); };
const plain = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '');

function refusal(name: string, gap: TokenGap | undefined): TaskError {
  if (gap === 'unreachable') return new TaskError(502, 'knowledge_unreachable', 'The sign-in service did not answer. Try again in a minute.');
  if (gap === 'refused') return new TaskError(409, 'knowledge_sign_in', `You may not open ${name}, or your sign-in ended. Sign out and sign in again. If that does not help, ask whoever runs it for access.`);
  if (gap === 'no_grant' || gap === 'expired') return new TaskError(409, 'knowledge_sign_in', `Unfold cannot show ${name} who you are. Sign out, then sign in with single sign-on.`);
  return new TaskError(502, 'knowledge_sign_in', `Unfold cannot sign you in to ${name}. Ask an administrator to check knowledge.personTokens.`);
}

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
 * Looks in the knowledge source while a prototype is refined, as the person who asks: their sign-in is
 * exchanged for a short token of the source. What they choose becomes a file of the material that keeps its source, so
 * everything the model draws from it points back there, and that has an end date.
 * Only text the source itself gives for this person goes in, and one Refinement never holds knowledge about two clients.
 */
export class KnowledgeDesk {
  private readonly settings: KnowledgeSettings | undefined;
  private readonly tokens: PersonTokens | undefined;
  private readonly refinements: Pick<RefinementDesk, 'shown' | 'addKnown'>;
  private readonly fetch: typeof fetch | undefined;
  private readonly now: () => number;

  constructor({ settings, tokens, refinements, fetch, now = Date.now }: { settings?: KnowledgeSettings; tokens?: PersonTokens; refinements: Pick<RefinementDesk, 'shown' | 'addKnown'>; fetch?: typeof globalThis.fetch; now?: () => number }) { this.settings = settings; this.tokens = tokens; this.refinements = refinements; this.fetch = fetch; this.now = now; }

  private editable(user: User, id: string): Refinement {
    const { refinement, mayEdit } = this.refinements.shown(user, id);
    if (!mayEdit) throw new TaskError(403, 'forbidden', 'Viewers cannot change this.');
    return refinement;
  }

  /** Does something in the source as this person. A token the source refuses is not used again. */
  private async opened<T>({ user, signIn }: Asker, work: (source: KnowledgeSource, settings: KnowledgeSettings) => Promise<T>): Promise<T> {
    const { settings, tokens } = this;
    if (!settings || !tokens) throw new TaskError(409, 'knowledge_off', 'No knowledge source is set. An administrator adds one under knowledge in the settings of Unfold.');
    const { name, url } = settings;
    const token = signIn && tokens.gap(signIn, user.id) !== 'no_grant' ? await tokens.token(signIn) : undefined;
    if (!token) throw refusal(name, signIn ? tokens.gap(signIn, user.id) : 'no_grant');
    try { return await work(new KnowledgeSource({ name, url, token, ...(this.fetch ? { fetch: this.fetch } : {}) }), settings); }
    catch (error) {
      if (error instanceof TaskError && error.code === 'knowledge_sign_in') tokens.drop(signIn!);
      throw error;
    }
  }

  /** Where the source stands for this person, without asking it anything. Null when there is none, or nothing to add to. */
  standing({ user, signIn }: Asker, id: string): KnowledgeStanding | null {
    const { mayEdit } = this.refinements.shown(user, id);
    if (!mayEdit || !this.settings || !this.tokens) return null;
    const { name, readers, keepDays } = this.settings;
    return { name, signedIn: Boolean(signIn && this.tokens.gap(signIn, user.id) !== 'no_grant'), readers, keepDays };
  }

  /** Looks up what was decided and agreed with a client, or what fits the words given. Without a client it takes the one the Refinement names. */
  async look(asker: Asker, id: string, input: Record<string, unknown>): Promise<KnowledgeFound> {
    const refinement = this.editable(asker.user, id);
    const query = typeof input.query === 'string' ? input.query.trim() : '';
    if (query.length > queryLimit) invalid(`Search with at most ${queryLimit.toLocaleString('en-US')} characters.`);
    return this.opened(asker, async source => {
      const clients = await source.clients();
      const held = refinement.materials.find(material => material.source)?.source?.client;
      const client = typeof input.client === 'string' && input.client ? input.client : held ?? clientNamed(clients, refinement.client);
      if (!client) return { clients, client: '', items: [] };
      const { name } = clients.find(entry => entry.id === client) ?? invalid('Choose a client from the list.');
      const about = [refinement.name, refinement.brief].filter(Boolean).join('\n').slice(0, queryLimit);
      const found = query ? await source.search(client, query) : (await Promise.all([source.recent(client, firstKinds, mostItems), ...(about ? [source.search(client, about, firstKinds)] : [])])).flat();
      const taken = new Set(refinement.materials.map(({ source: from }) => from?.ended ? undefined : from?.id));
      const own = [...new Map(found.map(item => [item.id, item])).values()].filter(({ clients: names }) => names.includes(name));
      const items = (query ? own : own.sort((a, b) => b.at.localeCompare(a.at))).slice(0, mostItems);
      return { clients, client, items: items.map(({ clients: _, text, ...item }) => ({ ...item, text: text.length > excerpt ? `${text.slice(0, excerpt).trimEnd()}…` : text, taken: taken.has(item.id) })) };
    });
  }

  /** Puts what a person chose in the material, as the source gives it to them now. */
  async take(asker: Asker, id: string, input: Record<string, unknown>): Promise<Refinement> {
    const refinement = this.editable(asker.user, id);
    const ids = Array.isArray(input.items) ? [...new Set(input.items)] : [];
    if (!ids.length || ids.some(item => typeof item !== 'string' || !item || item.length > 100)) invalid('Choose what goes along first.');
    if (ids.length > mostItems) invalid(`Take at most ${mostItems} along at once.`);
    const other = refinement.materials.find(({ source }) => source && source.client !== input.client)?.source;
    if (other) throw new TaskError(409, 'knowledge_other_client', `This prototype holds knowledge about ${other.clientName} already. Take those files out before you add another client.`);
    const texts = await this.opened(asker, async (source, { name, keepDays }) => {
      const client = (await source.clients()).find(entry => entry.id === input.client) ?? invalid('Choose a client from the list.');
      const until = new Date(this.now() + keepDays * dayMs).toISOString();
      let spare = spareParts;
      const texts: KnownText[] = [];
      for (let at = 0; at < ids.length; at += itemsAtOnce) texts.push(...await Promise.all((ids.slice(at, at + itemsAtOnce) as string[]).map(async itemId => {
        const { partial, ...item } = await source.item(itemId, () => (spare -= 1) >= 0);
        if (!item.clients.includes(client.name)) invalid(`“${item.title}” is not about ${client.name}.`);
        return {
          path: pathOf(name, item), text: [`# ${item.title}`, [item.at.slice(0, 10), item.kind.replaceAll('_', ' ')].filter(Boolean).join(', '), item.text].filter(Boolean).join('\n\n'),
          source: { name, id: item.id, client: client.id, clientName: client.name, title: item.title, kind: item.kind, url: item.url, at: item.at, until, ...(partial ? { partial: true as const } : {}) },
        };
      })));
      return texts;
    });
    return this.refinements.addKnown(asker.user, id, texts);
  }
}

const knowledgePath = /^\/api\/refinements\/([^/]+)\/knowledge(\/look)?$/;
/** Whether a request looks in the knowledge source for a Refinement. */
export const isKnowledgeRoute = (path: string): boolean => knowledgePath.test(path);

/** Serves the knowledge routes. A refusal is thrown with its status and code. */
export async function knowledgeRoute(desk: KnowledgeDesk, { method, path, asker, body }: { method: string; path: string; asker: Asker; body: () => Promise<Record<string, unknown>> }): Promise<RefinementAnswer> {
  const [, part, look] = knowledgePath.exec(path)!;
  const id = decoded(part);
  if (look && method === 'POST') return { status: 200, body: await desk.look(asker, id, await body()) };
  if (!look && method === 'GET') return { status: 200, body: { source: desk.standing(asker, id) } };
  if (!look && method === 'POST') return { status: 201, body: { refinement: await desk.take(asker, id, await body()) } };
  throw new TaskError(405, 'method', look ? 'Look in the knowledge source with POST.' : 'See the knowledge source with GET and take something along with POST.');
}
