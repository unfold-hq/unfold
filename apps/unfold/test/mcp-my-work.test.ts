import test from 'node:test';
import assert from 'node:assert/strict';
import type { HandOff } from '../src/handoffs.ts';
import { createMcpServer } from '../src/mcp.ts';
import type { ShownPreparedStart } from '../src/prepared-starts.ts';
import { ploegDemo } from '../src/ploeg-demo.ts';

type Json = Record<string, any>;
const base = 'https://unfold.example.test';
const checkout = { id: 'cp-00000000000a', name: 'Checkout' };
const item = (id: string, state: string, fields: Json = {}) => ({ ...ploegDemo.items[0], id, state, title: `Work ${id}`, question: undefined, latestShift: null, spentUsd: 0.5, pullRequestUrl: '', ...fields }) as unknown as NonNullable<HandOff['workItem']>;
const started = (id: string, state: string, project: typeof checkout | null = checkout, fields: Json = {}): HandOff => ({ id: Number(id), at: `2026-12-25T10:00:${id.slice(-2)}Z`, channel: 'mcp:Claude 1.0', prepared: null, team: 'delivery', origin: { kind: 'started', project }, workItem: item(id, state, fields), note: '' });
const waiting: HandOff = { id: 1, at: '2026-12-25T09:00:00Z', channel: 'browser', prepared: null, team: 'delivery', origin: { kind: 'task', sourceId: 'board', sourceName: 'Board', taskId: '17' }, workItem: null, note: 'Ploeg has not listed a Work Item for this hand-off yet.' };

const prepared = (id: string, project: typeof checkout | null = checkout): ShownPreparedStart => ({ id, title: 'Round half up', brief: 'Make totals round half up.', project, target: 'order-service', repository: 'example/order-service', team: 'delivery', agent: null, channel: 'mcp:claude-code 2.1.296', preparedAt: '2026-12-25T10:04:00Z', workItemId: '' });

function served(handoffs: HandOff[], demo = false, starts: ShownPreparedStart[] | null = []) {
  const asked: string[] = [];
  const fetcher = (async (input: string | URL) => {
    const path = String(input).slice(base.length);
    const send = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (path === '/api/prepared-starts') return starts ? send(200, { starts }) : send(404, { error: { code: 'not_found', message: 'No such address.' } });
    asked.push(path);
    return send(200, { handoffs, demo, fetchedAt: '2026-12-25T10:05:00Z' });
  }) as typeof fetch;
  const server = createMcpServer({ url: base, fetch: fetcher, principal: 'op-1', role: 'viewer' });
  const myWork = async (args: Json = {}) => (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'unfold_my_work', arguments: args } }) as Json).result.structuredContent as Json;
  return { asked, myWork };
}

test('one call says how everything a person handed over is going, what needs them first', async () => {
  const { asked, myWork } = served([started('112', 'active'), started('111', 'done'), started('110', 'awaiting_review', checkout, { pullRequestUrl: 'https://forge.example/pulls/7' }), started('109', 'needs_human'), waiting]);
  const answer = await myWork();
  assert.deepEqual(asked, ['/api/handoffs?limit=20']);
  assert.deepEqual(answer.work.map((entry: Json) => [entry.standing, entry.workItem?.id ?? null, entry.app, entry.project, entry.task]), [
    ['needs_you', '109', 'Claude', checkout, null],
    ['ready_for_review', '110', 'Claude', checkout, null],
    ['in_progress', '112', 'Claude', checkout, null],
    ['not_picked_up', null, 'the browser', null, 'board/17'],
    ['finished', '111', 'Claude', checkout, null],
  ]);
  assert.match(answer.summary, /^5 handed over: 1 needs you, 1 has a pull request ready for review, 1 is queued or being worked on, 1 is not picked up yet, 1 is finished\. The last one handed over, Work Item 112, is queued or being worked on\. Work Item 109: \S/);
  assert.doesNotMatch(answer.summary, /Work 109/, 'a title is text of someone else, so it stays out of the summary');
  assert.equal(answer.work[0].workItem.untrusted.title, 'Work 109');
  assert.equal(answer.work[1].workItem.pullRequestUrl, 'https://forge.example/pulls/7');
  assert.equal(answer.work[3].note, waiting.note);
});

test('a project narrows the answer to the work started in it, by id or name', async () => {
  const { asked, myWork } = served([started('112', 'active'), started('111', 'needs_human', { id: 'cp-00000000000b', name: 'Shop' }), started('110', 'needs_human', null), started('109', 'done'), waiting]);
  const narrowed = await myWork({ project: 'checkout' });
  assert.deepEqual([narrowed.work.map((entry: Json) => entry.workItem.id), narrowed.summary], [['112', '109'], '2 handed over in Checkout: 1 is queued or being worked on, 1 is finished. The last one handed over, Work Item 112, is queued or being worked on.']);
  const newest = await myWork({ project: checkout.id, limit: 1 });
  assert.deepEqual([newest.work.map((entry: Json) => entry.workItem.id), newest.summary], [['112'], 'The newest 1 handed over in Checkout: 1 is queued or being worked on.']);
  assert.equal((await myWork({ project: 'Payments' })).summary, 'You handed nothing over in Payments yet.');
  assert.deepEqual(new Set(asked), new Set(['/api/handoffs?limit=50']), 'the newest 50 are looked through, whatever the limit');
});

test('the revision stays the same until something changed, and the demo says it is one', async () => {
  const first = await served([started('112', 'active')]).myWork();
  assert.equal((await served([started('112', 'active')]).myWork()).revision, first.revision);
  assert.notEqual((await served([started('112', 'awaiting_review')]).myWork()).revision, first.revision);
  assert.match((await served([started('112', 'active')], true).myWork()).summary, /illustrative demo/);
  assert.equal((await served([]).myWork()).summary, 'You handed nothing over yet.');
});

test('what an AI client prepared is listed with the link where the person starts it, also for a project alone', async () => {
  const starts = [prepared('ps-00000000000a'), prepared('ps-00000000000b', null)];
  const links = starts.map(start => `${base}/#start/${start.id}`);
  const all = await served([], false, starts).myWork();
  assert.equal(all.summary, `You handed nothing over yet. 2 starts wait for the person to press Start work: ${links.join(' ')}`);
  assert.deepEqual(all.waitsForYes[0], { link: links[0], preparedAt: '2026-12-25T10:04:00Z', app: 'Claude Code', team: 'delivery', repository: 'example/order-service', project: checkout, untrusted: { title: 'Round half up' } });
  assert.equal((await served([], false, starts).myWork({ project: 'Checkout' })).summary, `You handed nothing over in Checkout yet. One start waits for the person to press Start work: ${links[0]}`);
  assert.deepEqual((await served([started('112', 'active')], false, null).myWork()).waitsForYes, [], 'an Unfold from before prepared starts still answers');
});

test('work the person started from a link an AI client gave them is that client’s, and says which link it was', async () => {
  const start = { id: 'ps-00000000000a', channel: 'mcp:claude-code 2.1.300' };
  const answer = await served([{ ...started('113', 'queued'), channel: 'browser', prepared: start }, started('112', 'needs_human')]).myWork();
  assert.deepEqual(answer.work.map((entry: Json) => [entry.workItem.id, entry.app, entry.startLink]), [['112', 'Claude', null], ['113', 'Claude Code', `${base}/#start/${start.id}`]]);
  assert.match(answer.summary, /The last one handed over, Work Item 113, is queued or being worked on\. Work Item 112: \S/);
});

test('the link the person got leads to the Work Item it became, and says when they still have to press Start work', async () => {
  const link = (id: string) => `${base}/#start/${id}`;
  const starts: Record<string, string> = { 'ps-00000000000a': '184', 'ps-00000000000b': '' };
  const fetcher = (async (input: string | URL) => {
    const path = String(input).slice(base.length);
    const id = path.split('/').at(-1)!;
    const answers = path.startsWith('/api/prepared-starts/') ? { start: { id, workItemId: starts[id] } } : { item: { ...ploegDemo.items[0], id }, shifts: [], runs: [], events: [] };
    return new Response(JSON.stringify(answers), { headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  const server = createMcpServer({ url: base, fetch: fetcher, principal: 'op-1', role: 'viewer' });
  const read = async (id: string) => (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'unfold_get_work', arguments: { id } } }) as Json).result;
  assert.equal((await read(link('ps-00000000000a'))).structuredContent.item.id, '184');
  assert.equal((await read('ps-00000000000a')).structuredContent.item.id, '184');
  const waits = await read(link('ps-00000000000b'));
  assert.equal(waits.isError, true);
  assert.match(waits.content[0].text, /Nothing started yet: the person has not pressed Start work on https:\/\/unfold\.example\.test\/#start\/ps-00000000000b/);
});
