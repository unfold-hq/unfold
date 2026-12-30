import './storage-support.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { projectTalk, talkButtons, talkTabs, talkTurns } from '../public/screens/projects/talk.js';
import { talkKnows, talkWork } from '../public/screens/projects/beside.js';
import { waitsHere } from '../public/core/project-waits.js';
import { byId, words } from './markup-support.mjs';

const project = fields => ({ id: 'cp-0123456789ab', name: 'Webshop', goal: '', brief: '', targets: ['shop'], files: [], notes: [], ...fields });
const work = fields => ({ id: '109', title: 'Refund once', state: 'queued', waitsFor: '', team: 'delivery', repository: 'example/shop', pullRequestUrl: '', startedAt: '2026-12-24T11:00:00Z', startedBy: 'Sam', list: '', agent: '', versionOf: '', ...fields });
const detail = (fields, rest) => ({ project: project(fields), mayEdit: true, work: [], started: rest?.work?.length ?? 0, workError: '', ...rest });
const offer = fields => ({ kind: 'offer', id: 'of-0123456789ab', label: 'Start', title: 'Gift wrapping', brief: 'Let people wrap a gift.', facts: 'example/shop · at most $5.00 for one attempt', text: 'Start it?', state: 'open', said: '', workItemId: '', ...fields });
const turn = fields => ({ id: 't1', at: '2026-12-24T11:00:00Z', text: 'Add gift wrapping', state: 'complete', doing: '', parts: [], ...fields });
const conversation = (turns, rest) => ({ turns, older: false, answering: false, mayTalk: true, demo: false, ...rest });
const shown = (turns, rest) => talkTurns({ conversation: conversation(turns, rest) });
const hostile = '"><img src=x onerror=alert(1)>';

test('an empty conversation asks what should change, and a viewer only reads', () => {
  assert.match(shown([]), /What should change\?/);
  assert.doesNotMatch(projectTalk({ detail: detail(), conversation: conversation([], { mayTalk: false }) }), /data-form="talk"/);
  assert.match(projectTalk({ detail: detail(), conversation: conversation([]), draft: 'half a <sentence' }), /<textarea id="talk-text"[^>]*>half a &lt;sentence<\/textarea>/, 'an unsent message is still there');
});

test('an offer shows what starts, where, what it may cost and what the agents read, with one button to start it', () => {
  const open = shown([turn({ parts: [offer()] })]);
  assert.equal(words(byId(open, 'card-of-0123456789ab')), 'Gift wrapping example/shop · at most $5.00 for one attempt Let people wrap a gift. Exactly what happens Start it? Start No');
  assert.match(open, /data-action="offer-yes"[^>]*data-offer="of-0123456789ab"[\s\S]*data-action="offer-no"/);
  assert.doesNotMatch(open, /offer-all/, 'one piece of work needs one button');
  assert.doesNotMatch(shown([turn({ text: 'Let people wrap a gift.', parts: [offer()] })]).split('id="card-')[1], /Let people wrap a gift\./, 'words the person just wrote are not repeated');
  const long = shown([turn({ parts: [offer({ brief: 'x'.repeat(400) })] })]);
  assert.match(long, /What the agents read/);
});

test('several pieces of work start together, and one that was pressed cannot be pressed again', () => {
  const two = shown([turn({ parts: [offer(), offer({ id: 'of-1' }), offer({ id: 'of-2', title: '', text: 'Keep this rule' })] })]);
  assert.match(two, /data-action="offer-all"[^>]*data-turn="t1"[^>]*>[\s\S]*?Start all 2/, 'a rule to keep is not work');
  const settled = shown([turn({ parts: [offer({ state: 'done', said: 'Work Item 7 is queued.', workItemId: '7' }), offer({ state: 'failed', said: 'No budget left.' }), offer({ state: 'left' }), offer({ state: 'doing' })] })]);
  assert.doesNotMatch(settled, /offer-yes|offer-no|offer-all/);
  assert.match(settled, /Work Item 7 is queued\.[\s\S]*href="#work\/7"[\s\S]*No budget left\.[\s\S]*You said no\./);
});

test('news links to its work and says what the agent asks, and a failed answer offers the form when nothing is ready', () => {
  assert.match(shown([turn({ text: '', parts: [{ kind: 'news', workItemId: '7', title: 'Gift wrapping', state: 'needs_human', waitsFor: 'Paper or box?' }] })]), /href="#work\/7">Gift wrapping[\s\S]*Paper or box\?/);
  const problem = { kind: 'problem', code: 'cannot_start', text: 'No repository is ready.' };
  assert.match(shown([turn({ parts: [problem] })]), /No repository is ready\.[\s\S]*data-action="talk-form"[^>]*data-turn="t1"/);
  assert.doesNotMatch(shown([turn({ parts: [problem, offer()] })]), /talk-form/);
});

test('while an answer is on its way the page says what happens and offers to stop it', () => {
  const going = conversation([turn({ state: 'active', doing: 'Read a Work Item' })], { answering: true });
  assert.match(talkTurns({ conversation: going }), /role="status"[\s\S]*Read a Work Item…/);
  assert.match(talkButtons({ conversation: going }), /talk-stop/);
  assert.doesNotMatch(talkButtons({ conversation: going }), /type="submit"/);
  assert.match(talkButtons({ conversation: conversation([]) }), /type="submit"/);
});

test('work stands by what it needs, with what waits for a person first and what the agent asked', () => {
  const list = [work({ state: 'done', title: 'Old thing' }), work({ id: '1', title: 'Busy thing' }), work({ id: '2', state: 'awaiting_review', title: 'Read me', pullRequestUrl: 'https://git.example.test/pulls/4' }), work({ id: '3', state: 'needs_human', title: 'Stuck thing', waitsFor: 'Paper or box?' })];
  const coordination = { messages: [{ state: 'proposed' }, { state: 'sent' }] };
  const page = talkWork({ detail: detail({}, { work: list }), coordination });
  assert.match(words(page), /Waiting on you 2 Stuck thing Paper or box\? .*1 answer between agents to look at Ready for review 1 Read me .*Working 1 Busy thing Queued .*Done 1 Old thing/);
  assert.match(page, /href="#projects\/cp-0123456789ab\/settings"[^>]*>1 answer between agents[\s\S]*https:\/\/git\.example\.test\/pulls\/4/);
  assert.equal(waitsHere(list, coordination), 3);
  assert.match(talkTabs({ detail: detail({}, { work: list }), coordination, tab: 'work' }), /aria-pressed="true"[^>]*>Work<span class="count">3</);
});

test('a row names who started it or its List, the agent of a version, and its repository only among several', () => {
  const page = (fields, rest) => talkWork({ detail: detail(fields, { work: [work(rest)] }) });
  assert.match(page({}, {}), /Started by Sam</);
  assert.match(page({}, { list: 'Sprint 12', startedBy: '' }), /From Sprint 12</);
  assert.match(page({}, { agent: 'claude-code' }), /Claude Code/);
  assert.doesNotMatch(page({}, {}), /example\/shop/);
  assert.match(page({ targets: ['shop', 'orders'] }, {}), /example\/shop/);
  assert.doesNotMatch(page({}, { pullRequestUrl: 'javascript:alert(1)' }), /javascript:/);
});

test('work a person cannot see is counted, and an unread Ploeg is said', () => {
  assert.match(talkWork({ detail: detail() }), /Nothing yet\./);
  assert.match(talkWork({ detail: detail({}, { started: 2 }) }), /The work here is done by Teams you are not in\./);
  assert.match(talkWork({ detail: detail({}, { started: 1, workError: 'Ploeg could not be read.' }) }), /Ploeg could not be read\./);
  const many = Array.from({ length: 8 }, (_, index) => work({ id: String(index), state: 'done' }));
  assert.match(talkWork({ detail: detail({}, { work: many, started: 40 }) }), /35 more, older or of Teams you are not in\./);
});

test('what every agent knows is there to read, and only an editor changes it', () => {
  const fields = { goal: 'Sell more', brief: 'Amounts are **cents**.', files: [{ id: 'pf-1', name: 'terms.md', bytes: 1200 }], notes: [{ id: 'pn-1', text: 'Prices show VAT.', by: 'Sam', at: '' }] };
  const page = talkKnows({ detail: detail(fields) });
  assert.match(page, /Sell more[\s\S]*<strong>cents<\/strong>[\s\S]*terms\.md[\s\S]*Prices show VAT\.[\s\S]*data-action="note-remove"[^>]*data-note="pn-1"/);
  assert.doesNotMatch(talkKnows({ detail: detail(fields, { mayEdit: false }) }), /note-remove|project-edit/);
  assert.match(talkKnows({ detail: detail() }), /Nothing yet\./);
});

test('text people and agents wrote never becomes markup', () => {
  const fields = { goal: hostile, brief: hostile, files: [{ id: hostile, name: hostile, bytes: 1 }], notes: [{ id: hostile, text: hostile, by: hostile }] };
  const parts = [{ kind: 'said', text: hostile }, offer({ id: hostile, title: hostile, brief: hostile, facts: hostile, text: hostile, said: hostile }), offer({ state: 'done', said: hostile, workItemId: hostile }), { kind: 'news', workItemId: hostile, title: hostile, state: hostile, waitsFor: hostile }, { kind: 'problem', code: '', text: hostile }];
  const page = projectTalk({ detail: detail(fields, { work: [work({ id: hostile, title: hostile, waitsFor: hostile, startedBy: hostile, repository: hostile, agent: hostile })] }), conversation: conversation([turn({ id: hostile, text: hostile, doing: hostile, state: 'active', parts })]), draft: hostile, tab: 'talk' });
  assert.doesNotMatch(page, /<img/);
});
