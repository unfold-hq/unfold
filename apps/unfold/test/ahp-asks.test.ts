import test from 'node:test';
import assert from 'node:assert/strict';
import { askMarkdown, type ChatAskEntry } from '../src/ahp/asks.ts';
import type { Ask } from '../src/ask/types.ts';

const entry: ChatAskEntry = { askId: 'a', text: 'Why did it stop?', at: '2026-10-10T15:00:00.000Z', allowance: { remainingUsd: 4.58, limitUsd: 5, resetAt: '2026-11-01T00:00:00Z' } };
const ask = (fields: Partial<Ask>): Ask => ({ id: 'a', workItemId: '184', workItemTitle: 'README', askerId: 'demo-operator', askerName: 'Demo operator', audience: 'internal', question: 'Why did it stop?', answer: '', status: 'answered', demo: false, ploegAskId: 'p-1', model: 'ask-model', costUsd: null, costStatus: 'provisional', failure: null, source: 'model', intent: null, createdAt: '2026-10-10T15:00:00.000Z', answeredAt: '2026-10-10T15:00:00.000Z', ...fields });

test('an Ask reads as an Ask in the chat: its badge, the answer or why there is none, and its spend', () => {
  const answered = askMarkdown(ask({ answer: 'It stopped.', costUsd: 0.0123 }), entry);
  assert.match(answered, /^\*\*Ask\*\* · not sent to the team\n\nIt stopped\.\n\n\*US\$\s0,01 \(not final yet\) · US\$\s4,58 of US\$\s5,00 left this month, until 1 November\*$/);
  assert.match(askMarkdown(ask({ answer: 'It stopped.' }), entry), /\*cost not known yet · /);
  assert.match(askMarkdown(ask({ answer: 'It stopped.', ploegAskId: null, model: null, costUsd: 0, costStatus: 'settled', source: 'record', intent: 'why' }), entry), /\*Answered from the Work Item's record · no model call, nothing spent\*$/);
  assert.match(askMarkdown(ask({ answer: 'It stopped.', demo: true, costStatus: 'demo', ploegAskId: null, source: 'record' }), entry), /\*Demo · answered from the record · no model call, nothing spent\*$/);
  assert.match(askMarkdown(ask({ status: 'refused', demo: true, costStatus: 'demo', ploegAskId: null, failure: 'This is a demo: there is no model to ask, so nothing was asked or spent.' }), entry), /\*Demo · no model call, nothing spent\*$/);
  const refused = askMarkdown(ask({ status: 'refused', ploegAskId: null, costUsd: 0, costStatus: 'settled', failure: 'Ask Allowance used up. It resets on 1 November.' }), entry);
  assert.match(refused, /Not answered\. Ask Allowance used up\. It resets on 1 November\./);
  assert.match(refused, /Nothing was charged\. An administrator can raise the allowance\./);
  assert.match(askMarkdown(ask({ status: 'answering' }), entry), /the workbench stopped while it was asking/);
  assert.match(askMarkdown(undefined, entry), /no longer stored/);
});
