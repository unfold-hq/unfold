import { TaskError } from '../task-providers/shared.ts';

/** A client whose knowledge a person may read. */
export type KnownClient = { id: string; name: string };
/** One thing the source knows, with the start of its text. `url` is where it stands, or empty when the source gives no address people can open. */
export type KnownItem = { id: string; title: string; text: string; kind: string; at: string; url: string; clients: string[] };

type Json = Record<string, unknown>;
const protocolVersion = '2025-11-25';
const timeoutMs = 20_000;
const mostBytes = 4 * 1024 * 1024;
const mostParts = 4;

const object = (value: unknown): Json => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {};
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const whole = (value: unknown, most: number): string => typeof value === 'string' ? value.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').slice(0, most) : '';
const said = (value: unknown, most: number): string => whole(value, most).trim();
const web = (value: unknown): string => { try { const url = new URL(String(value)); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href.slice(0, 2000) : ''; } catch { return ''; } };

function itemOf(value: unknown): KnownItem[] {
  const entry = object(value);
  const id = said(entry.id, 100), title = said(entry.title, 300).replace(/\s+/g, ' ');
  if (!id || !title) return [];
  const at = said(entry.occurred_at, 40);
  return [{ id, title, text: whole(entry.body, 40_000), kind: said(entry.kind, 40), at: Number.isFinite(Date.parse(at)) ? new Date(at).toISOString() : '', url: web(entry.source_link) || web(object(entry.source_item).source_link), clients: list(entry.clients).map(name => said(name, 200)).filter(Boolean) }];
}

async function textOf(response: Response): Promise<string> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of response.body ?? []) {
    size += part.length;
    if (size > mostBytes) throw new Error('too large');
    parts.push(part);
  }
  return Buffer.concat(parts).toString('utf8');
}

/** The answer to request `id` in a body that is one JSON message or a stream of events. */
function answerIn(type: string, body: string, id: number): Json {
  const messages = type.includes('text/event-stream')
    ? body.split(/\r?\n\r?\n/).map(event => event.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n')).filter(Boolean)
    : [body];
  const answer = messages.map(message => object(JSON.parse(message))).find(message => message.id === id && ('result' in message || 'error' in message));
  if (!answer) throw new Error('no answer');
  return answer;
}

/**
 * Reads a knowledge source over MCP (Streamable HTTP) with the token of one person, so that the source itself decides
 * what that person sees. It needs the tools `clients`, `search`, `recent` and `item`; nothing is ever written there.
 */
export class KnowledgeSource {
  private readonly name: string;
  private readonly url: string;
  private readonly token: string;
  private readonly fetch: typeof fetch;
  private asked = 0;
  private session: Promise<Record<string, string>> | undefined;

  constructor({ name, url, token, fetch: send = fetch }: { name: string; url: string; token: string; fetch?: typeof fetch }) { this.name = name; this.url = url; this.token = token; this.fetch = send; }

  private unreachable(): TaskError { return new TaskError(502, 'knowledge_unreachable', `${this.name} did not give a usable answer. Try again in a minute.`); }

  private async post(message: Json, headers: Record<string, string> = {}): Promise<{ response: Response; body: string }> {
    let response: Response;
    try {
      response = await this.fetch(this.url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${this.token}`, ...headers }, body: JSON.stringify({ jsonrpc: '2.0', ...message }), signal: AbortSignal.timeout(timeoutMs), redirect: 'error' });
      const body = await textOf(response);
      if (response.ok) return { response, body };
    } catch { throw this.unreachable(); }
    if (response.status === 401) throw new TaskError(409, 'knowledge_sign_in', `${this.name} did not accept your sign-in. Sign out and sign in again.`);
    if (response.status === 403) throw new TaskError(403, 'knowledge_refused', `${this.name} does not let your account in.`);
    if (response.status === 429) throw new TaskError(429, 'knowledge_busy', `You asked ${this.name} a lot in a short time. Wait a minute and try again.`, Number(response.headers.get('retry-after')) || 60);
    throw this.unreachable();
  }

  private async ask(method: string, params: Json, headers?: Record<string, string>): Promise<{ result: Json; response: Response }> {
    const id = this.asked += 1;
    const { response, body } = await this.post({ id, method, params }, headers);
    let answer: Json;
    try { answer = answerIn(response.headers.get('content-type') ?? '', body, id); } catch { throw this.unreachable(); }
    if (answer.error) throw this.unreachable();
    return { result: object(answer.result), response };
  }

  private started(): Promise<Record<string, string>> {
    return this.session ??= (async () => {
      const { result, response } = await this.ask('initialize', { protocolVersion, capabilities: {}, clientInfo: { name: 'unfold', version: '1' } });
      const session = response.headers.get('mcp-session-id');
      const headers = { 'mcp-protocol-version': said(result.protocolVersion, 40) || protocolVersion, ...(session ? { 'mcp-session-id': session } : {}) };
      await this.post({ method: 'notifications/initialized' }, headers);
      return headers;
    })();
  }

  private async tool(name: string, input: Json): Promise<Json> {
    const { result } = await this.ask('tools/call', { name, arguments: input }, await this.started());
    const text = list(result.content).map(object).find(part => part.type === 'text')?.text;
    if (result.isError) throw new TaskError(502, 'knowledge_refused', `${this.name} could not answer: ${said(text, 200) || 'it gave no reason'}`);
    if (result.structuredContent) return object(result.structuredContent);
    try { return object(JSON.parse(String(text))); } catch { throw this.unreachable(); }
  }

  /** The clients this person may read about. */
  async clients(): Promise<KnownClient[]> {
    return list((await this.tool('clients', {})).clients).map(object).flatMap(entry => { const id = said(entry.id, 100), name = said(entry.name, 200); return id && name ? [{ id, name }] : []; });
  }

  /** The newest of these kinds about a client. */
  async recent(client: string, kinds: string[], limit: number): Promise<KnownItem[]> { return list((await this.tool('recent', { client, kinds, limit })).items).flatMap(itemOf); }

  /** What the source finds about a client for these words. */
  async search(client: string, query: string, kinds?: string[]): Promise<KnownItem[]> { return list((await this.tool('search', { client, query, ...(kinds ? { kinds } : {}) })).items).flatMap(itemOf); }

  /** One thing with its text. A long text comes in parts; `more` says whether another part may be asked for, and `partial` that something is left. */
  async item(id: string, more: () => boolean): Promise<KnownItem & { partial: boolean }> {
    let found: KnownItem | undefined;
    let offset: number | null = 0;
    for (let part = 0; part < mostParts && offset !== null && (part === 0 || more()); part += 1) {
      const answer = await this.tool('item', offset ? { id, offset } : { id });
      const [next] = itemOf(answer.item);
      if (next?.id !== id) throw this.unreachable();
      const following: number | null = Number.isSafeInteger(answer.next_offset) && Number(answer.next_offset) > offset ? Number(answer.next_offset) : null;
      const text = following === null ? next.text : next.text.replace(/…$/, '');
      found = found ? { ...found, text: found.text + text } : { ...next, text };
      offset = following;
    }
    return { ...found!, text: found!.text.trim(), partial: offset !== null };
  }
}
