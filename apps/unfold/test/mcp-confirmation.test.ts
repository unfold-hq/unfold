import assert from 'node:assert/strict';
import test from 'node:test';
import { approvedConfirmation, confirmationForm, isApproved } from '../src/mcp-confirmation.ts';

type Field = { type: string; enum?: string[] };

const pressApprove = (form: { properties: Record<string, Field>; required: string[] }) => {
  const content = Object.fromEntries(Object.entries(form.properties).flatMap(([key, field]) => {
    const approving = field.enum?.find(choice => /^(once|accept|approve|allow)$/i.test(choice));
    return approving ? [[key, approving]] : [];
  }));
  return form.required.every(key => Object.hasOwn(content, key)) ? { action: 'accept', content } : { action: 'cancel' };
};

test('a cockpit with only an Approve button can fill the confirmation in, so the person gets to see it', () => {
  const form = confirmationForm('Do it?', 'Approve carries out exactly what the message says');
  assert.deepEqual(pressApprove(form), approvedConfirmation);
  assert.equal(isApproved(pressApprove(form)), true);
});

test('the confirmation is one required choice with nothing chosen beforehand', () => {
  const { properties: { confirm }, required } = confirmationForm('Do it?', 'Approve carries out exactly what the message says');
  assert.deepEqual(confirm.enum, ['Approve', 'Decline']);
  assert.equal('default' in confirm, false);
  assert.deepEqual(required, ['confirm']);
});

test('only an explicit approval counts, never a form a client accepted without filling it in', () => {
  for (const decision of [undefined, { action: 'decline' }, { action: 'cancel' }, { action: 'accept' }, { action: 'accept', content: {} }, { action: 'accept', content: { confirm: 'Decline' } }, { action: 'accept', content: { confirm: true } }, { action: 'decline', content: { confirm: 'Approve' } }]) assert.equal(isApproved(decision), false, JSON.stringify(decision));
});
