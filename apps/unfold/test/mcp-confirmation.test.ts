import assert from 'node:assert/strict';
import test from 'node:test';
import { approvedConfirmation, confirmationForm, isApproved } from '../src/mcp-confirmation.ts';
import { createMcpServer } from '../src/mcp.ts';
import { application } from './api-support.ts';

type Field = { type: string; enum?: string[] };
type Form = { properties: Record<string, Field>; required: string[] };

const claudeCode = 'claude-code 2.1.358';
const codex = 'codex-mcp-client 0.180.0';

const pressApprove = (form: Form) => {
  const content = Object.fromEntries(Object.entries(form.properties).flatMap(([key, field]) => {
    const approving = field.enum?.find(choice => /^(once|accept|approve|allow)$/i.test(choice));
    return approving ? [[key, approving]] : [];
  }));
  return form.required.every(key => Object.hasOwn(content, key)) ? { action: 'accept', content } : { action: 'cancel' };
};

const form = (client?: string) => confirmationForm(client, 'Do it', 'Carry out exactly what the message says') as Form;

test('the Approve button of a cockpit answers the question in a client that always asks the person', () => {
  assert.deepEqual(form(claudeCode).properties.confirm.enum, ['Approve', 'Decline']);
  assert.deepEqual(pressApprove(form(claudeCode)), approvedConfirmation(claudeCode));
  assert.equal(isApproved(claudeCode, pressApprove(form(claudeCode))), true);
});

test('a cockpit that presses Approve by itself cannot answer for the person in any other client', () => {
  for (const client of [codex, undefined, '', 'some-client 1.0', 'not-claude-code 1.0']) {
    assert.deepEqual(pressApprove(form(client)), { action: 'cancel' }, String(client));
    assert.equal(isApproved(client, approvedConfirmation(claudeCode)), false, String(client));
    assert.equal(isApproved(client, { action: 'accept', content: { confirm: true } }), true, String(client));
  }
});

test('the confirmation is one required field with nothing filled in beforehand', () => {
  for (const client of [claudeCode, codex]) {
    assert.deepEqual(form(client).required, ['confirm']);
    assert.equal('default' in form(client).properties.confirm, false);
  }
});

test('only an explicit approval counts, never a form a client accepted without filling it in', () => {
  for (const decision of [undefined, { action: 'decline' }, { action: 'cancel' }, { action: 'accept' }, { action: 'accept', content: {} }, { action: 'accept', content: { confirm: 'Decline' } }, { action: 'accept', content: { confirm: false } }, { action: 'decline', content: { confirm: true } }, { action: 'decline', content: { confirm: 'Approve' } }]) {
    for (const client of [claudeCode, codex]) assert.equal(isApproved(client, decision), false, JSON.stringify(decision));
  }
  assert.equal(isApproved(claudeCode, { action: 'accept', content: { confirm: true } }), false);
});

test('an action asks each client in the form that reaches its person, and an Approve nobody pressed changes nothing', async t => {
  const demo = await application(); t.after(() => demo.close());
  const server = createMcpServer({ url: demo.url, version: 'test' });
  const note = async (name: string, answer: Record<string, unknown> = {}) => (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: {
    name: 'unfold_add_note', arguments: { id: '102', text: 'Use the rounding helper.' }, ...answer,
    _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name, version: '1' }, 'io.modelcontextprotocol/clientCapabilities': { elicitation: { form: {} } } },
  } }) as any).result;
  const answered = async (name: string) => {
    const asked = await note(name);
    return (await note(name, { requestState: asked.requestState, inputResponses: { confirm_action: pressApprove(asked.inputRequests.confirm_action.params.requestedSchema) } })).structuredContent;
  };
  assert.equal((await answered('claude-code')).done, true);
  const unasked = await answered('codex-mcp-client');
  assert.equal(unasked.done, false);
  assert.match(unasked.summary, /nothing was changed\. If your client never showed it to you, do it in Unfold: \S+#work\/102$/);
});
