import { randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import http from 'node:http';

const textOf = content => (typeof content === 'string' ? content : (content ?? []).map(part => part.text ?? textOf(part.content)).join('\n'));

function reply({ plan, log }, call) {
  const asked = call.messages.map(message => textOf(message.content)).join('\n');
  const said = call.messages.filter(message => message.role === 'assistant').length;
  const command = call.tools?.length ? plan(asked, said) : undefined;
  appendFileSync(log, `${JSON.stringify({ step: said, read: said ? textOf(call.messages.at(-1).content) : asked, command })}\n`);
  return command
    ? { content: { type: 'tool_use', id: `toolu_${randomUUID().slice(0, 12)}`, name: 'Bash', input: { command, description: 'Scripted step' } }, stop: 'tool_use' }
    : { content: { type: 'text', text: 'The work is done.' }, stop: 'end_turn' };
}

/**
 * Starts a model that reads a script instead of thinking, in Anthropic's message format. It proves a round without a
 * model or spend; what its agents build says nothing about agents.
 *
 * @param {{ port: number, log: string, plan: (asked: string, step: number) => string | undefined }} options
 */
export async function startScriptedModel({ port, log, plan }) {
  const server = http.createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    if (!request.url.startsWith('/v1/messages')) return response.writeHead(404).end();
    const call = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const input = Math.ceil(JSON.stringify(call.messages).length / 4);
    if (request.url.includes('count_tokens')) return response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ input_tokens: input }));
    const { content, stop } = reply({ plan, log }, call);
    const message = { id: `msg_${randomUUID().slice(0, 12)}`, type: 'message', role: 'assistant', model: call.model, stop_sequence: null };
    if (!call.stream) return response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ...message, content: [content], stop_reason: stop, usage: { input_tokens: input, output_tokens: 20 } }));
    const events = [
      { type: 'message_start', message: { ...message, content: [], stop_reason: null, usage: { input_tokens: input, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: content.type === 'text' ? { type: 'text', text: '' } : { ...content, input: {} } },
      { type: 'content_block_delta', index: 0, delta: content.type === 'text' ? { type: 'text_delta', text: content.text } : { type: 'input_json_delta', partial_json: JSON.stringify(content.input) } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 20 } },
      { type: 'message_stop' },
    ];
    response.writeHead(200, { 'content-type': 'text/event-stream' }).end(events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''));
  });
  await new Promise((done, fail) => server.once('error', fail).listen(port, '127.0.0.1', done));
  return { close: () => new Promise(done => { server.closeAllConnections(); server.close(done); }) };
}
