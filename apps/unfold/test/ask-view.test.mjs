import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askDialogMarkup } from '../public/screens/work/dialogs.js';
import { workMarkup } from '../public/screens/work/detail.js';
import { ploegDemo } from '../src/ploeg-demo.ts';

const at = '2026-10-10T10:00:00Z';
const detail = (demo = false) => ({ item: { id: '42', state: 'leased', title: 'Fix Safari login' }, demo });
const ask = (extra = {}) => ({ id: 'a1', workItemId: '42', workItemTitle: 'Fix Safari login', askerId: 'owner', askerName: 'Ryan', audience: 'internal', question: 'How far is it?', answer: 'It is being worked on now.', status: 'answered', demo: false, ploegAskId: 'p1', model: 'glm', costUsd: 0.0011, costStatus: 'settled', failure: null, createdAt: at, answeredAt: at, ...extra });

test('the Ask card says the agents never see the question and shows each Ask with its cost', () => {
  const html = askMarkup(detail(), { asks: { items: [ask()], demo: false, error: '' }, askBusy: false });
  assert.match(html, /The agents do not see your question and it does not change the work/);
  assert.match(html, /Ask Allowance/);
  assert.match(html, /data-action="work-ask-open"/);
  assert.doesNotMatch(html, /<form/);
  assert.match(html, /<strong>Ryan<\/strong> asked: How far is it\?/);
  assert.match(html, /It is being worked on now\./);
  assert.match(html, /Cost <span class="num money"/);
});

test('questions and answers are escaped, never rendered as markup', () => {
  const html = askMarkup(detail(), { asks: { items: [ask({ question: '<img src=x onerror=alert(1)>', answer: '<script>alert(2)</script>' })], demo: false, error: '' } });
  assert.doesNotMatch(html, /<img src=x|<script>/);
  assert.match(html, /&lt;script&gt;/);
});

test('not-final, unknown, refused and demo Asks each say what they are', () => {
  const html = askMarkup(detail(), { asks: { items: [
    ask({ id: 'a', costStatus: 'provisional', costUsd: null }),
    ask({ id: 'b', status: 'failed', costStatus: 'unknown', costUsd: null, answer: '', failure: 'Ploeg did not admit the question.' }),
    ask({ id: 'c', status: 'refused', costStatus: 'settled', costUsd: 0, answer: '', failure: 'Ask Allowance used up. It resets on 1 November.' }),
  ], demo: false, error: '' } });
  assert.match(html, /Cost not known yet/);
  assert.match(html, /Nothing charged/);
  assert.doesNotMatch(html, /pending|not reported/i);
  assert.match(html, /Ask Allowance used up\. It resets on 1 November\./);
  const demo = askMarkup(detail(true), { asks: { items: [ask({ demo: true, costStatus: 'demo', costUsd: null })], demo: true, error: '' } });
  assert.match(demo, /This is a demo: answers come from fixed rules/);
  assert.match(demo, /Demo answer · no model call/);
  assert.doesNotMatch(demo, /Ask Allowance/);
});

test('while an Ask is answered its question is shown first as Answering', () => {
  const html = askMarkup(detail(), { asks: { items: [ask()], demo: false, error: '' }, askBusy: true, askDraft: 'Why did it <stop>?' });
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /<ol[^>]*><li class="work-ask-item"><p class="work-ask-question"><strong>You<\/strong> asked: Why did it &lt;stop&gt;\?<\/p><p class="work-ask-answer" aria-busy="true">Answering…/);
});

test('the Ask dialog says the agents never see the question and limits it to 2000 characters', () => {
  const html = askDialogMarkup(detail());
  assert.match(html, /data-form="work-ask" data-id="42"/);
  assert.match(html, /maxlength="2000" required/);
  assert.match(html, /The agents do not see your question/);
  assert.match(askDialogMarkup(detail(true)), /no model call and no spend/);
});

test('the Work Item page shows the Ask card under the status', () => {
  const demoDetail = { ...structuredClone(ploegDemo.details['119']), demo: true, fetchedAt: at };
  const html = workMarkup({ lane: 'all', team: '', loading: false, refreshing: false, loadingMore: false, detailId: '119', detail: demoDetail, detailError: null, listHref: '#work', canCancel: true, sessions: [], reviewFacts: {}, now: Date.parse(at), asks: { items: [], demo: true, error: '' } });
  assert.match(html, /id="work-ask"/);
});

test('Now lists your questions with the first line of each answer, linking to the Work Item', async () => {
  const { asksCard } = await import('../public/now.js');
  const html = asksCard({ asks: { asks: [ask({ answer: 'Waiting for review.\nMore detail.' }), ask({ id: 'a2', status: 'refused', answer: '', failure: 'Ask Allowance used up. It resets on 1 November.' })], more: true } });
  assert.match(html, /Your questions/);
  assert.match(html, /href="#work\/42"/);
  assert.match(html, /Fix Safari login · <time/);
  assert.match(html, /Waiting for review\.<\/span>/);
  assert.doesNotMatch(html, /More detail/);
  assert.match(html, /Ask Allowance used up/);
  assert.match(html, /Older Asks are on their Work Items/);
  assert.match(asksCard({ asks: { asks: [], more: false } }), /You have not asked anything yet/);
  assert.match(asksCard({ asks: { error: 'Down.' } }), /role="alert">Down\./);
});

test('the Session steering box points to Ask on its Work Item', async () => {
  const { askPointer } = await import('../public/views/session.js');
  assert.match(askPointer({ execution: { workItemId: '184' } }), /href="#work\/184">Ask about this work<\/a> on its Work Item\. The agents never see a question asked there\./);
  assert.equal(askPointer({}), '');
  assert.equal(askPointer({ execution: { workItemId: 'x"><script>' } }), '');
});

test('the Ask card shows what is left of the allowance, and disables asking once it is used up', () => {
  const allowance = { limitUsd: 2, settledUsd: 0.01, heldUsd: 0.02, remainingUsd: 1.97, resetAt: '2026-11-01T00:00:00Z', askCount: 2, askBudgetUsd: 0.02, asksEnabled: true };
  const html = askMarkup(detail(), { asks: { items: [], allowance, demo: false, error: '' } });
  assert.match(html, /US\$ 1,97<\/span> of US\$ 2,00 left this month · resets on 1 November/);
  assert.doesNotMatch(html, /data-action="work-ask-open"[^>]*disabled/);
  assert.match(html, /<section class="card work-empty-section" id="work-ask"/, 'nobody asked yet, so it is one row');
  const empty = askMarkup(detail(), { asks: { items: [], allowance: { ...allowance, remainingUsd: 0.01 }, demo: false, error: '' } });
  assert.match(empty, /Your Team&#39;s Ask Allowance is used up\. It resets on 1 November\./);
  assert.match(empty, /disabled/);
});

test('a Team without a model for questions can still ask a standing question, and is not told that its allowance ran out', () => {
  const allowance = { limitUsd: 2, settledUsd: 0, heldUsd: 0, remainingUsd: 2, resetAt: '2026-11-01T00:00:00Z', askCount: 0, askBudgetUsd: 0.02, asksEnabled: false };
  const html = askMarkup(detail(), { asks: { items: [ask({ id: 'r1', source: 'record', intent: 'stopped', costUsd: 0, costStatus: 'settled', ploegAskId: null, model: null })], allowance, demo: false, error: '' } });
  assert.match(html, /Your Team has no model for other questions, so those get no answer\./);
  assert.doesNotMatch(html, /used up|left this month|paid from your Team/);
  assert.doesNotMatch(html, /data-action="work-ask-open"[^>]*disabled/);
  assert.doesNotMatch(html, /data-action="work-ask-model"/, 'the model is not offered where there is none');
  const dialog = askDialogMarkup(detail(), { recordOnly: true });
  assert.match(dialog, /Your Team has no model for other questions\./);
  assert.doesNotMatch(dialog, /askModel|Ask Allowance/);
});

test('an answer from the record says it made no model call and offers to ask the model anyway', () => {
  const record = ask({ id: 'r1', source: 'record', intent: 'stopped', costUsd: 0, costStatus: 'settled', ploegAskId: null, model: null });
  const html = askMarkup(detail(), { asks: { items: [record, ask({ id: 'm1', source: 'model' })], demo: false, error: '' }, askBusy: false });
  assert.match(html, /Answered from the record · no model call/);
  assert.equal((html.match(/data-action="work-ask-model"/g) || []).length, 1);
  assert.match(html, /data-action="work-ask-model" data-id="r1"/);
  assert.match(html, /answered from the record for free/);
  const usedUp = askMarkup(detail(), { asks: { items: [record], demo: false, error: '', allowance: { limitUsd: 2, remainingUsd: 0, askBudgetUsd: 0.02, asksEnabled: true, resetAt: '2026-11-01T00:00:00Z' } }, askBusy: false });
  assert.doesNotMatch(usedUp, /work-ask-model/);
  const demo = askMarkup(detail(true), { asks: { items: [{ ...record, demo: true, costStatus: 'demo', costUsd: null }], demo: true, error: '' } });
  assert.match(demo, /Answered from the record · no model call/);
  assert.doesNotMatch(demo, /work-ask-model/);
});

test('the Ask dialog offers to ask the model even for a standing question, except in the demo', () => {
  assert.match(askDialogMarkup(detail()), /name="askModel" value="true"/);
  assert.match(askDialogMarkup(detail()), /answered from the record for free/);
  assert.doesNotMatch(askDialogMarkup(detail(true)), /askModel/);
});

test('a failed Ask says why, offers to ask again when that may help, and a provisional cost shows its amount', () => {
  const html = askMarkup(detail(), { asks: { items: [
    ask({ id: 'f1', status: 'failed', answer: '', failureCode: 'timeout', retryable: true, failure: 'The model took longer than a minute, so Unfold stopped waiting. Try again; a shorter question helps.', costStatus: 'provisional', costUsd: 0.0004 }),
    ask({ id: 'f2', status: 'failed', answer: '', failureCode: 'key_rejected', retryable: false, failure: 'The model gateway refused the key.', costStatus: 'provisional', costUsd: null }),
    ask({ id: 'c1', answer: 'It changed the login form and', cutOff: true }),
  ], demo: false, error: '' }, askBusy: false });
  assert.match(html, /class="work-ask-failure" role="note" data-status="failed" data-code="timeout"/);
  assert.match(html, /data-action="work-ask-again" data-id="f1"/);
  assert.doesNotMatch(html, /data-action="work-ask-again" data-id="f2"/, 'asking again cannot fix a refused key');
  assert.match(html, /Cost <span class="num money" title="US\$\s0,0004">&lt;\sUS\$\s0,01<\/span> · not final yet/);
  assert.match(html, /Cost not known yet/);
  assert.match(html, /may be cut off/);
  assert.match(askDialogMarkup(detail(), { question: 'Why <this>?' }), /<textarea[^>]*>Why &lt;this&gt;\?<\/textarea>/);
});
