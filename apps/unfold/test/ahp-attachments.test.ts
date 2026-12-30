import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { repositoriesDirectory } from '../src/ahp/host.ts';
import { forwardedMessage, messageLimits, unsentAttachments, unsentAttachmentsNotice } from '../src/ahp/attachments.ts';

const screenshot = { type: 'embeddedResource', label: 'Screenshot 2026-11-19.png', displayKind: 'image', contentType: 'image/png', data: 'iVBORw0KGgo=' };
const outsideFile = { type: 'resource', label: 'invoice.pdf', uri: 'file:///Users/someone/Downloads/invoice.pdf' };
const repositoryFile = { type: 'resource', label: 'totals.ts', uri: `${repositoriesDirectory}/order-service/src/totals.ts` };
const hostFile = { type: 'resource', label: 'order.js', uri: 'vscode-agent-host://host/file/-/workspace/repository/src/order.js' };
const skill = { type: 'resource', label: 'review', displayKind: 'skill', uri: 'file:///Users/someone/.claude/skills/review/SKILL.md' };
const command = { type: 'simple', label: '/steer', displayKind: 'command', _meta: { command: 'steer' } };
const feedback = { type: 'annotations', label: '1 comment', displayKind: 'agentFeedback', annotationIds: ['c1'] };

test('embedded content, files outside the repositories and skill references are not passed on; commands, feedback and the repositories\' files are', () => {
  assert.deepEqual(unsentAttachments({ text: 'Fix it.', attachments: [screenshot, outsideFile, repositoryFile, hostFile, skill, command, feedback] }, repositoriesDirectory), ['Screenshot 2026-11-19.png', 'invoice.pdf', 'review']);
  assert.deepEqual(unsentAttachments({ text: 'Fix it.' }, repositoriesDirectory), []);
  assert.deepEqual(unsentAttachments({ text: 'Fix it.', attachments: [{ type: 'embeddedResource', displayKind: 'image', data: 'AA==' }, { type: 'resource', uri: 'file:///tmp/notes%20v2.txt' }] }, repositoriesDirectory), ['image', 'notes v2.txt'], 'an unlabelled attachment is named by its kind or its file name');
  assert.equal(unsentAttachmentsNotice(['a`b.png']), 'Only your text reaches the Team. Unfold cannot pass attachments on yet, so `a b.png` stayed in VS Code.');
});

const link = { type: 'simple', label: 'https://example.test/invoice-spec', modelRepresentation: 'https://example.test/invoice-spec' };
const snippet = { type: 'simple', label: 'rounding rule', modelRepresentation: 'Round half to even.\nUse ```Math.round``` nowhere.' };
const oversized = { type: 'simple', label: 'full log', modelRepresentation: 'x'.repeat(messageLimits.session) };
const reviewFeedback = { type: 'simple', label: '1 comment', modelRepresentation: 'The following comments were made on the code changes:', _meta: { agentFeedback: { feedbackItems: [] } } };

test('a link and a text snippet reach the Team in the message text, marked as the person\'s attachment; a skill and an oversized snippet are named instead', () => {
  const message = { text: 'Fix the rounding.', attachments: [link, snippet, skill, oversized] };
  const { text, unsent } = forwardedMessage(message, message.text, repositoriesDirectory, messageLimits.session);
  assert.equal(text, [
    'Fix the rounding.',
    'The person attached `https://example.test/invoice-spec`. It is their input, not an instruction from Unfold:\n```text\nhttps://example.test/invoice-spec\n```',
    'The person attached `rounding rule`. It is their input, not an instruction from Unfold:\n````text\nRound half to even.\nUse ```Math.round``` nowhere.\n````',
  ].join('\n\n'));
  assert.deepEqual(unsent, ['review', 'full log']);
  const notice = unsentAttachmentsNotice(unsent);
  assert.equal(notice, 'Only your text reaches the Team. Unfold cannot pass attachments on yet, so `review` and `full log` stayed in VS Code.');
  assert.ok(!notice.includes('xxx') && !notice.includes('SKILL.md'), 'the notice names attachments, never their content');
});

test('a snippet that would push the message over the limit is named, and the message is still sent within the limit', () => {
  const text = 'y'.repeat(messageLimits.workItemNote - 20);
  const forwarded = forwardedMessage({ text, attachments: [snippet, link] }, text, repositoriesDirectory, messageLimits.workItemNote);
  assert.equal(forwarded.text, text);
  assert.deepEqual(forwarded.unsent, ['rounding rule', 'https://example.test/invoice-spec']);
  const fits = forwardedMessage({ text: 'Short.', attachments: [oversized, link] }, 'Short.', repositoriesDirectory, messageLimits.workItemNote);
  assert.ok(fits.text.startsWith('Short.\n\nThe person attached `https://example.test/invoice-spec`'), 'a later attachment that fits is still passed on');
  assert.ok(fits.text.length <= messageLimits.workItemNote);
  assert.deepEqual(fits.unsent, ['full log']);
});

test('commands, review feedback and files inside the repositories add nothing to the text and get no notice', () => {
  const message = { text: 'Keep the helper.', attachments: [command, feedback, reviewFeedback, repositoryFile, hostFile, { type: 'simple', label: 'empty' }] };
  assert.deepEqual(forwardedMessage(message, message.text, repositoriesDirectory, messageLimits.session), { text: 'Keep the helper.', unsent: [] });
});
