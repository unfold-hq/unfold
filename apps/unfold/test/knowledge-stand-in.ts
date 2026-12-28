import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

type Item = { id: string; title: string; body: string; kind: string; occurred_at: string; source_link: string; clients: string[] };
const item = (id: string, client: string, kind: string, day: string, title: string, body: string): Item => ({ id, title, body, kind, occurred_at: `${day}T09:00:00+00:00`, source_link: `https://notes.example/${id}`, clients: [client] });
/** Two made-up clients. */
export const clients = [{ id: 'bakery-north', name: 'Bakery North' }, { id: 'garage-south', name: 'Garage South' }];
const knowledge = (): Item[] => [
  item('k-1', 'Bakery North', 'decision', '2026-03-02', 'Hours go to the ledger', 'The hours go to the ledger every night.'),
  item('k-2', 'Bakery North', 'agreement', '2026-04-11', 'Planning on a tablet', 'Planners work on a tablet in the bakery.'),
  item('k-3', 'Bakery North', 'summary', '2026-04-12', 'Call about invoices', 'They told how invoices work today.'),
  item('k-9', 'Garage South', 'decision', '2026-05-01', 'Tyres are out of scope', 'Nothing about tyres goes in the first version.'),
];

/** A knowledge source and the identity provider people sign in at. `enter` signs somebody in, and `rights` holds which clients each person sees. */
export async function knowledgeStandIn() {
  const source = {
    url: '', issuer: '', rights: { sam: ['bakery-north'], alex: ['garage-south'], kim: ['bakery-north', 'garage-south'] } as Record<string, string[]>,
    items: knowledge(), partChars: 8000, tokenSeconds: 240, status: 200, events: false,
    calls: [] as { person: string; tool: string; input: Record<string, unknown> }[], tokenRequests: [] as Record<string, string>[],
    enter: (person: string, seconds = 3600) => signedIn(person, seconds), endSignIns: () => { signIns.clear(); renewals.clear(); }, endTokens: () => { access.clear(); }, close: async () => {},
  };
  const signIns = new Map<string, string>([['at', 'sam']]), renewals = new Map<string, string>(), access = new Map<string, string>();
  const signedIn = (person: string, seconds: number) => {
    const [accessToken, refreshToken] = [`in-${randomUUID()}`, `rt-${randomUUID()}`];
    signIns.set(accessToken, person); renewals.set(refreshToken, person);
    return { accessToken, refreshToken, expiresInSeconds: seconds };
  };
  const exchanged = (person: string) => {
    const token = `x.${Buffer.from(JSON.stringify({ sub: `opaque-${person}`, n: randomUUID() })).toString('base64url')}.x`;
    access.set(token, person);
    return { access_token: token, expires_in: source.tokenSeconds, token_type: 'Bearer', issued_token_type: 'urn:ietf:params:oauth:token-type:access_token' };
  };
  const answer = (person: string, tool: string, input: Record<string, any>): Record<string, unknown> | string => {
    source.calls.push({ person, tool, input });
    const mine = clients.filter(({ id }) => source.rights[person].includes(id));
    const visible = source.items.filter(entry => entry.clients.some(name => mine.some(client => client.name === name)));
    const about = visible.filter(entry => entry.clients.includes(clients.find(({ id }) => id === input.client)?.name ?? ''));
    const kinds = about.filter(entry => !input.kinds || input.kinds.includes(entry.kind));
    if (tool === 'clients') return { clients: mine, sources: [] };
    if (tool === 'recent') return { items: kinds.toSorted((a, b) => b.occurred_at.localeCompare(a.occurred_at)).slice(0, input.limit) };
    if (tool === 'search') return { items: kinds.filter(entry => String(input.query).toLowerCase().split(/\W+/).some(word => word.length > 3 && `${entry.title} ${entry.body}`.toLowerCase().includes(word))).slice(0, 10) };
    const found = visible.find(({ id }) => id === input.id), from = input.offset ?? 0;
    if (!found) return 'this item does not exist, or you may not see it';
    const more = from + source.partChars < found.body.length;
    return { item: { ...found, body: `${found.body.slice(from, from + source.partChars)}${more ? '…' : ''}` }, next_offset: more ? from + source.partChars : null };
  };
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const url = new URL(req.url!, source.issuer);
    const reply = (status: number, value: unknown, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(value)); };
    if (url.pathname === '/id/.well-known/openid-configuration') return reply(200, { issuer: source.issuer, authorization_endpoint: `${source.issuer}/authorize`, token_endpoint: `${source.issuer}/token`, jwks_uri: `${source.issuer}/jwks` });
    if (url.pathname === '/id/token') {
      const form = Object.fromEntries(new URLSearchParams(body));
      source.tokenRequests.push(form);
      if (form.grant_type === 'refresh_token') {
        const person = renewals.get(form.refresh_token);
        renewals.delete(form.refresh_token);
        if (!person) return reply(400, { error: 'invalid_grant' });
        const { accessToken, refreshToken, expiresInSeconds } = signedIn(person, 3600);
        return reply(200, { access_token: accessToken, refresh_token: refreshToken, expires_in: expiresInSeconds, token_type: 'Bearer' });
      }
      const person = signIns.get(form.subject_token);
      return person && form.audience === source.url && form.client_secret === 'exchange-secret' ? reply(200, exchanged(person)) : reply(400, { error: 'invalid_grant' });
    }
    const person = access.get(String(req.headers.authorization).replace('Bearer ', ''));
    if (url.pathname !== '/mcp') return reply(404, {});
    if (!person) return reply(401, {});
    if (source.status !== 200) return reply(source.status, {});
    const { id, method, params } = JSON.parse(body);
    if (method === 'initialize') return reply(200, { jsonrpc: '2.0', id, result: { protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'stand-in', version: '1' } } }, { 'mcp-session-id': 'session-1' });
    if (req.headers['mcp-session-id'] !== 'session-1' || !req.headers['mcp-protocol-version']) return reply(400, {});
    if (method === 'notifications/initialized') { res.writeHead(202); return res.end(); }
    const said = answer(person, params.name, params.arguments);
    const message = { jsonrpc: '2.0', id, result: typeof said === 'string' ? { isError: true, content: [{ type: 'text', text: said }] } : { content: [{ type: 'text', text: JSON.stringify(said) }], ...(source.events ? {} : { structuredContent: said }) } };
    if (!source.events) return reply(200, message);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress' })}\n\nevent: message\ndata: ${JSON.stringify(message)}\n\n`);
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Object.assign(source, { url: `${origin}/mcp`, issuer: `${origin}/id`, close: () => new Promise<void>(done => { server.closeAllConnections(); server.close(() => done()); }) });
  return source;
}
