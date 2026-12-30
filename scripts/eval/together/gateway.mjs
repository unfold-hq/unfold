import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';

const USD_PER_INPUT_TOKEN = 1e-7;
const USD_PER_OUTPUT_TOKEN = 4e-7;
const digest = key => createHash('sha256').update(key).digest('hex');
const largest = (text, name) => Math.max(0, ...[...text.matchAll(new RegExp(`"${name}"\\s*:\\s*(\\d+)`, 'g'))].map(match => Number(match[1])));

/**
 * Reads the tokens a model call reports about itself, streamed or whole, in Anthropic's or OpenAI's words.
 *
 * @param {string} answer
 * @returns {{ input: number, cached: number, output: number }}
 */
export function tokensIn(answer) {
  const anthropic = largest(answer, 'input_tokens') + largest(answer, 'cache_creation_input_tokens') + largest(answer, 'cache_read_input_tokens');
  return {
    input: Math.max(anthropic, largest(answer, 'prompt_tokens')),
    cached: Math.max(largest(answer, 'cache_read_input_tokens'), largest(answer, 'cached_tokens')),
    output: Math.max(largest(answer, 'output_tokens'), largest(answer, 'completion_tokens')),
  };
}

async function bodyOf(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Starts the model gateway of one round: LiteLLM's key administration as Ploeg uses it, in memory, and model calls
 * passed on to one model behind one address. Every call is written to a log with its key, time and tokens.
 *
 * @param {{ port: number, masterKey: string, log: string, upstream: { url: string, key: string, model: string, extra?: object } }} options
 */
export async function startGateway({ port, masterKey, log, upstream }) {
  const keys = new Map();
  const calls = [];
  const root = upstream.url.replace(/\/+$/, '').replace(/\/v1$/, '');
  const find = value => keys.get(value) ?? keys.get(digest(value ?? ''));
  const spendOf = token => calls.filter(call => call.token === token).reduce((sum, call) => sum + call.usd, 0);
  const describe = key => ({ token: key.token, key_name: key.alias, key_alias: key.alias, max_budget: key.budget, models: key.models, blocked: key.blocked, spend: spendOf(key.token) });

  function record(key, request, started, status, answer) {
    const tokens = tokensIn(answer);
    const call = { token: key.token, alias: key.alias, path: request.url.split('?')[0], at: new Date(started).toISOString(), ms: Date.now() - started, status, ...tokens, usd: tokens.input * USD_PER_INPUT_TOKEN + tokens.output * USD_PER_OUTPUT_TOKEN };
    calls.push(call);
    const { token, ...shown } = call;
    appendFileSync(log, `${JSON.stringify(status < 400 ? shown : { ...shown, answer: answer.slice(0, 600) })}\n`);
  }

  function passOn(request, response, key, text) {
    const started = Date.now();
    const body = request.method === 'POST' ? JSON.stringify({ ...JSON.parse(text), ...upstream.extra, model: upstream.model }) : undefined;
    const target = new URL(root + request.url);
    const headers = { accept: request.headers.accept ?? '*/*', 'content-type': 'application/json', authorization: `Bearer ${upstream.key}`, 'x-api-key': upstream.key };
    for (const name of ['anthropic-version', 'anthropic-beta']) if (request.headers[name]) headers[name] = request.headers[name];
    if (body) headers['content-length'] = Buffer.byteLength(body);
    const outgoing = (target.protocol === 'https:' ? https : http).request(target, { method: request.method, headers }, incoming => {
      const parts = [];
      response.writeHead(incoming.statusCode, { 'content-type': incoming.headers['content-type'] ?? 'application/json' });
      incoming.on('data', part => { parts.push(part); response.write(part); });
      incoming.on('end', () => { response.end(); record(key, request, started, incoming.statusCode, Buffer.concat(parts).toString('utf8')); });
      incoming.on('error', () => { response.destroy(); record(key, request, started, 599, 'the answer broke off'); });
    });
    outgoing.on('error', error => {
      record(key, request, started, 599, error.message);
      if (!response.headersSent) response.writeHead(502, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: { message: 'the model could not be reached' } }));
    });
    response.on('close', () => { if (!response.writableEnded) outgoing.destroy(); });
    outgoing.end(body);
  }

  const administration = {
    'POST /key/generate': body => {
      const key = `sk-${randomBytes(24).toString('hex')}`;
      keys.set(digest(key), { token: digest(key), alias: body.key_alias, budget: body.max_budget, models: body.models ?? [], blocked: false });
      return { key, token: digest(key), key_alias: body.key_alias };
    },
    'GET /key/info': (_, query) => { const key = find(query.get('key')); return key && { key: key.token, info: describe(key) }; },
    'GET /key/list': () => ({ keys: [...keys.values()].map(describe), total_count: keys.size, current_page: 1, total_pages: 1 }),
    'POST /key/block': body => { const key = find(body.key); if (key) key.blocked = true; return key && describe(key); },
    'POST /key/delete': body => { const found = (body.keys ?? []).map(find).filter(Boolean); for (const key of found) keys.delete(key.token); return found.length ? { deleted_keys: found.map(key => key.token) } : undefined; },
    'GET /spend/logs': (_, query) => calls.filter(call => call.token === query.get('api_key')).map(call => ({ api_key: call.token, spend: call.usd, model: upstream.model, model_group: 'trial', prompt_tokens: call.input, completion_tokens: call.output })),
    'GET /spend/logs/ui': () => ({ data: [], total: 0, page: 1, total_pages: 0 }),
    'GET /model/info': () => ({ data: [] }),
  };

  const server = http.createServer(async (request, response) => {
    const send = (status, body) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    try {
      const url = new URL(request.url, 'http://gateway.invalid');
      const text = await bodyOf(request);
      const presented = request.headers['x-api-key'] ?? (request.headers.authorization ?? '').replace(/^Bearer /, '');
      if (url.pathname.startsWith('/v1/')) {
        const key = find(presented);
        return key && !key.blocked ? passOn(request, response, key, text) : send(401, { error: { message: 'no live key' } });
      }
      if (presented !== masterKey) return send(401, { error: { message: 'the master key is needed' } });
      const answer = administration[`${request.method} ${url.pathname}`]?.(text ? JSON.parse(text) : {}, url.searchParams);
      return answer ? send(200, answer) : send(404, { error: { message: `nothing for ${request.method} ${url.pathname}` } });
    } catch (error) {
      if (!response.headersSent) send(400, { error: { message: error.message } });
    }
  });
  server.requestTimeout = 0;
  server.headersTimeout = 0;
  await new Promise((done, fail) => server.once('error', fail).listen(port, '127.0.0.1', done));
  return { calls, close: () => new Promise(done => { server.closeAllConnections(); server.close(done); }) };
}
