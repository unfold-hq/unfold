import assert from 'node:assert/strict';
import { test } from 'node:test';
import { workView } from '../public/live/work-view.js';
import { workInputOf } from '../public/live/work-fixtures.js';
import { talkPart } from '../public/screens/work/talk.js';
import { words } from './markup-support.mjs';

const at = '2026-10-10T10:00:00Z';
const ask = (extra = {}) => ({ id: 'a1', workItemId: '42', workItemTitle: 'Fix Safari login', askerId: 'owner', askerName: 'Ryan', audience: 'internal', question: 'How far is it?', answer: 'It is being worked on now.', status: 'answered', demo: false, ploegAskId: 'p1', model: 'glm', costUsd: 0.0011, costStatus: 'settled', failure: null, createdAt: at, answeredAt: at, ...extra });
const closed = workView(workInputOf('review', { origin: 'tracker' }));
const talk = (asks, options) => talkPart(closed, { asks: { items: [], ...asks }, viewer: { id: 'sam' }, ...options });
const allowance = { limitUsd: 2, settledUsd: 0.01, heldUsd: 0.02, remainingUsd: 1.97, resetAt: '2026-11-01T00:00:00Z', askCount: 2, askBudgetUsd: 0.02, asksEnabled: true };
const record = ask({ id: 'r1', source: 'record', intent: 'stopped', costUsd: 0, costStatus: 'settled', ploegAskId: null, model: null });

test('a question stands with who asked it, its answer and what it cost, and the field says that the agents do not see it', () => {
  const html = talk({ items: [ask()] });
  assert.match(words(html), /Ryan .* How far is it\? Unfold It is being worked on now\. Cost < US\$\s0,01\./);
  assert.match(words(html), /The agents do not see this\./);
  assert.match(html, /data-form="work-ask"[^]*<textarea[^>]*maxlength="2000"/);
  assert.doesNotMatch(words(talk({ items: [ask()] }, { viewer: { id: 'owner' } })), /Ryan/, 'your own question carries no name');
});

test('questions and answers are escaped, never rendered as markup', () => {
  const html = talk({ items: [ask({ question: '<img src=x onerror=alert(1)>', answer: '<script>alert(2)</script>' })] });
  assert.doesNotMatch(html, /<img src=x|<script>/);
  assert.match(html, /&lt;script&gt;/);
});

test('an unknown cost, a refusal and an answer of the demo each say what they are', () => {
  assert.match(words(talk({ items: [ask({ costStatus: 'provisional', costUsd: null })] })), /Cost not known yet/);
  assert.match(words(talk({ items: [ask({ status: 'failed', costStatus: 'unknown', costUsd: null, answer: '', failure: 'Ploeg did not admit the question.' })] })), /Ploeg did not admit the question\. Cost not known yet/);
  assert.match(words(talk({ items: [ask({ status: 'refused', costStatus: 'settled', costUsd: 0, answer: '', failure: 'Ask Allowance used up. It resets on 1 November.' })] })), /Ask Allowance used up\. It resets on 1 November\. Nothing charged/);
  const demo = words(talk({ items: [ask({ demo: true, costStatus: 'demo', costUsd: null })], demo: true }));
  assert.match(demo, /Demo answer, no model call/);
  assert.match(demo, /In the demo the answers come from fixed rules\./);
  assert.doesNotMatch(demo, /Ask Allowance/);
});

test('while a question is answered it already stands in the conversation', () => {
  const html = talk({ items: [ask()] }, { draft: 'Why did it <stop>?' });
  assert.match(words(html), /Why did it <stop>\? Unfold Answering…/);
  assert.match(html, /<p aria-busy="true">Answering…<\/p>/);
});

test('only the last three questions stand open, the older ones behind a line that counts them', () => {
  const html = talk({ items: [5, 4, 3, 2, 1].map(n => ask({ id: `a${n}`, question: `Question ${n}?` })) });
  assert.match(words(html), /2 earlier questions .*Question 1\? .*Question 2\? .*Question 3\? .*Question 4\? .*Question 5\?/);
  assert.doesNotMatch(html, /<details[^>]* open/);
});

test('the Session steering box points to Ask on its Work Item', async () => {
  const { askPointer } = await import('../public/screens/session/steer.js');
  assert.match(askPointer({ execution: { workItemId: '184' } }), /href="#work\/184">Ask about this work<\/a> on its Work Item\. The agents never see a question asked there\./);
  assert.equal(askPointer({}), '');
  assert.equal(askPointer({ execution: { workItemId: 'x"><script>' } }), '');
});

test('the field says what is left of the allowance, and that the record stays free once it is used up', () => {
  assert.match(words(talk({ allowance })), /What the record cannot answer comes out of the US\$\s1,97 left of your Team’s US\$\s2,00 this month\./);
  assert.match(words(talk({ allowance: { ...allowance, remainingUsd: 0.01 } })), /Your Team’s Ask Allowance is used up until 1 Nov 2026; what the record answers is free/);
});

test('a Team without a model for questions can still ask, and is not told that its allowance ran out', () => {
  const html = talk({ items: [record], allowance: { ...allowance, asksEnabled: false } });
  assert.match(words(html), /Your Team has no model for questions the record cannot answer\./);
  assert.doesNotMatch(words(html), /used up|this month/);
  assert.match(html, /data-form="work-ask"/);
  assert.doesNotMatch(html, /data-action="work-ask-model"/, 'the model is not offered where there is none');
});

test('an answer from the record says it made no model call and offers to ask the model anyway', () => {
  const html = talk({ items: [record, ask({ id: 'm1', source: 'model' })] });
  assert.match(words(html), /Answered from the record, no model call/);
  assert.deepEqual([...html.matchAll(/data-action="work-ask-model" data-id="([^"]+)"/g)].map(match => match[1]), ['r1']);
  assert.doesNotMatch(talk({ items: [record], allowance: { ...allowance, remainingUsd: 0 } }), /work-ask-model/);
  const demo = talk({ items: [{ ...record, demo: true, costStatus: 'demo', costUsd: null }], demo: true });
  assert.match(words(demo), /Answered from the record, no model call/);
  assert.doesNotMatch(demo, /work-ask-model/);
});

test('a question that failed says why, offers to ask again when that may help, and a cost that can still change says so', () => {
  const html = talk({ items: [
    ask({ id: 'f1', status: 'failed', answer: '', failureCode: 'timeout', retryable: true, failure: 'The model took longer than a minute, so Unfold stopped waiting.', costStatus: 'provisional', costUsd: 0.0004 }),
    ask({ id: 'f2', status: 'failed', answer: '', failureCode: 'key_rejected', retryable: false, failure: 'The model gateway refused the key.', costStatus: 'provisional', costUsd: null }),
    ask({ id: 'c1', answer: 'It changed the login form and', cutOff: true }),
  ] });
  assert.match(html, /data-action="work-ask-again" data-id="f1"/);
  assert.doesNotMatch(html, /data-action="work-ask-again" data-id="f2"/, 'asking again cannot fix a refused key');
  assert.match(words(html), /Cost < US\$\s0,01, not final yet/);
  assert.match(words(html), /may be cut off/);
});
