import test from 'node:test';
import assert from 'node:assert/strict';
import { messageSender } from '../public/core/linked-inbox.js';
import { conversationPart, sentPart } from '../public/screens/linked-session/talk.js';

const session = { id: 'abcd1234-session', mine: true };
const messages = [
  { id: '2', kind: 'ci', text: 'CI went red on <b>184</b>.', createdAt: '2026-10-24T09:59:00.000Z', createdBy: 'Unfold', fromOwner: false, deliveredAt: null },
  { id: '1', kind: 'person', text: 'Rebase\nfirst', createdAt: '2026-10-24T09:50:00.000Z', createdBy: 'ryan', fromOwner: true, deliveredAt: '2026-10-24T09:51:00.000Z' },
];

test('the Messages part lists what Unfold sent with its delivery state, escaped, and the conversation offers its owner a place to write', () => {
  const html = sentPart({ session, messages });
  const write = conversationPart({ session, conversation: null });
  assert.match(write, /Send to this session/);
  assert.match(write, /data-form="linked-session-message" data-id="abcd1234-session"/);
  assert.match(write, /maxlength="2000"/);
  assert.match(html, /Waiting[\s\S]*Unfold · CI notice[\s\S]*Delivered[\s\S]*ryan · you/);
  assert.doesNotMatch(html, /<b>184/);
  assert.equal(sentPart({ session: { ...session, mine: false }, messages }), '', 'someone else’s session shows no messages');
  assert.match(sentPart({ session, messages: [] }), /No messages yet/);
  assert.match(conversationPart({ session, conversation: null, draft: { message: 'half <typed>' } }), />half &lt;typed&gt;<\/textarea>/, 'a draft survives a re-render');
  assert.match(sentPart({ session, messages: null }), /Loading…/);
  assert.match(sentPart({ session, messages: null, messagesError: 'Unfold is down' }), /Unfold is down/);
  assert.equal(messageSender({ kind: 'person', createdBy: 'admin', fromOwner: false }), 'admin · administrator');
});
