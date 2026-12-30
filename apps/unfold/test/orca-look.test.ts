import './trackers-support.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import type { WorkLook } from '../extensions/orca/src/contract.ts';
import { doneIn } from '../extensions/orca/src/look.ts';
import { atWork } from './orca-work-support.ts';
import type { OwnWorkCall } from './own-work-support.ts';
import { deadlineAfter } from './timeframes.ts';

type Json = Record<string, any>;
const at = (seconds: number) => new Date(Date.parse('2026-12-30T08:00:00Z') + seconds * 1000).toISOString();
const call = (seq: number, id: string, fields: Json) => ({ seq, at: at(seq), kind: 'tool_call', toolCallId: id, ...fields });
const output = (seq: number, id: string, text: string) => ({ seq, at: at(seq), kind: 'tool_output', toolCallId: id, text });
const course = [
  { seq: 1, at: at(1), kind: 'plan', plan: [{ content: 'Find where the total is made', status: 'completed' }, { content: 'Round per order', status: 'in_progress' }, { content: 'Test a refund', status: 'pending' }] },
  { seq: 2, at: at(2), kind: 'message', text: 'I look for where the total is made.' },
  call(3, 'a', { toolKind: 'read', title: 'Read src/order-total.ts', paths: ['src/order-total.ts'], status: 'completed' }),
  call(4, 'b', { toolKind: 'edit', title: 'Edit src/order-total.ts', paths: ['src/order-total.ts'], status: 'in_progress' }),
  output(5, 'b', 'edit src/order-total.ts\n@@ line 1: -1 +2 @@\n-const a = 1\n+const a = 2\n+const b = 3'),
  call(6, 'b', { status: 'completed' }),
  call(7, 'c', { toolKind: 'execute', title: 'Run the tests', input: 'npm test', status: 'in_progress' }),
];

const passed = ({ calls }: { calls: OwnWorkCall[] }, step: string) => calls.filter(({ path }) => path.endsWith(`/${step}`));

async function until<Answer>(look: () => Promise<Answer>, accepts: (answer: Answer) => boolean): Promise<Answer> {
  const deadline = deadlineAfter(10_000);
  for (;;) {
    const answer = await look();
    if (accepts(answer) || Date.now() > deadline) return answer;
    await delay(50);
  }
}

const told = ({ lines }: WorkLook) => lines.filter(({ kind }) => kind === 'told').map(({ by, text }) => ({ by, text }));

test('what an agent did reads as lines, with what it is at, the step of its plan and what it changed', () => {
  const now = doneIn([{ id: '1', entries: course, ended: null }]);
  assert.deepEqual(now.lines.map(({ kind, did, text, running, lines }) => [kind, did, text, running, lines]), [
    ['said', '', 'I look for where the total is made.', false, null],
    ['did', 'Read', 'src/order-total.ts', false, null],
    ['did', 'Changed', 'src/order-total.ts', false, { added: 2, removed: 1 }],
    ['did', 'Running', 'the tests', true, null],
  ]);
  assert.deepEqual([now.now, now.plan, now.changed], ['Running the tests', { number: 2, of: 3, text: 'Round per order' }, { files: ['src/order-total.ts'], added: 2, removed: 1 }]);
  assert.deepEqual(now.scene, { id: 'c4', kind: 'change', title: 'src/order-total.ts', lines: ['-const a = 1', '+const a = 2', '+const b = 3'], tone: 'neutral' });
  const tested = doneIn([{ id: '1', ended: null, entries: [...course, output(8, 'c', 'ok 1 - totals\n\n# pass 12\n# fail 0\n')] }]);
  assert.deepEqual([tested.scene!.kind, tested.scene!.title, tested.scene!.lines], ['output', 'npm test', ['ok 1 - totals', '# pass 12', '# fail 0']]);
  const ended = doneIn([{ id: '1', entries: course, ended: Date.parse(at(20)) }]);
  assert.deepEqual([ended.now, ended.plan, ended.lines.at(-1)!.running], ['', null, false]);
});

test('looking over the shoulder of an agent reads on from the last look, and your words stop it so that a fresh one goes on', async t => {
  const { ask, ploeg } = await atWork(t);
  const run = ploeg.works('102');
  ploeg.transcripts[run]!.push(...course.slice(0, 3));
  const first = await ask('work-look', { id: '102' });
  assert.deepEqual([first.working, first.role, first.lines.length, first.say, first.title], [true, 'implementer', 2, 'correct', 'Prepare a regression investigation']);
  ploeg.transcripts[run]!.splice(0, 3, ...course.slice(3));
  const next = await ask('work-look', { id: '102' });
  assert.deepEqual([next.lines.length, next.now], [4, 'Running the tests'], 'what was read before is kept');

  await ask('work-say', { id: '102', text: ' Round per line. ', questionId: '' });
  assert.equal(passed(ploeg, 'take-over').length, 1);
  const stopping = await ask('work-look', { id: '102' });
  assert.deepEqual([told(stopping), stopping.say, stopping.state], [[{ by: '', text: 'Round per line.' }], 'later', 'Takes in what you said']);
  await assert.rejects(ask('work-say', { id: '102', text: 'And per order.', questionId: '' }), /still takes in what you said before/, 'one correction at a time');
  ploeg.parks('102');
  ploeg.works('102');
  const after = await until(() => ask('work-look', { id: '102' }), ({ role, now }) => role === 'implementer' && !now);
  assert.deepEqual([after.working, after.lines.map(({ kind }) => kind), after.plan], [true, ['said', 'did', 'did', 'did', 'told'], null], 'what the first agent did stays above the words the fresh one goes on with');
});

test('words are the answer while the agent waits for one, and only for the question that was on screen', async t => {
  const { ask, ploeg } = await atWork(t);
  ploeg.details['109'].questions = [{ id: 'q43-1', shiftId: '15', runId: '43', role: 'implementer', round: 3, to: 'person', text: 'Must it be 422?', answer: null, answeredBy: null, waitingForPerson: true }];
  const { say, question } = await ask('work-look', { id: '109' });
  assert.deepEqual([say, question?.text], ['answer', 'Must it be 422?']);
  await assert.rejects(ask('work-say', { id: '109', text: 'Yes, 422.', questionId: 'q42-1' }));
  assert.equal(passed(ploeg, 'answer').length, 0);
  await ask('work-say', { id: '109', text: 'Yes, 422.', questionId: 'q43-1' });
  assert.deepEqual(passed(ploeg, 'answer').map(({ path, body }) => [path, body.answer]), [['work-items/109/questions/q43-1/answer', 'Yes, 422.']]);
});

test('one message reaches every agent at work, and the project keeps it for the ones that start later', async t => {
  const { ask, ploeg, project } = await atWork(t);
  const { workItemId } = await ask('ticket-give', { source: 'board', id: '7', project, team: 'delivery', revision: '', doneWhen: '' });
  ploeg.works(workItemId);
  const { said, told } = await ask('project-tell', { id: project, text: ' Money is in cents. ' });
  assert.deepEqual([said, told, passed(ploeg, 'notes').map(({ path, body }) => [path, body.text])], ['', [workItemId], [[`work-items/${workItemId}/notes`, 'Money is in cents.']]]);
  assert.deepEqual((await ask('project', { id: project })).notes, ['Money is in cents.']);
  await assert.rejects(ask('project-tell', { id: project, text: 'x'.repeat(501) }), /under 500 characters/);
  await ask('work-say', { id: workItemId, text: 'Round per line.', questionId: '' });
  ploeg.parks(workItemId);
  const groups = await until(async () => (await ask('project', { id: project })).groups.map(({ key, rows }) => [key, rows.map(({ id }) => id)]), () => ploeg.details[workItemId]!.item.state === 'needs_human');
  assert.deepEqual(groups, [['working', [workItemId]]], 'an agent that stopped to take in your words does not wait for you');
});

test('words for work nobody is at wait for the next agent, and nobody can talk to finished work', async t => {
  const { ask, ploeg } = await atWork(t);
  assert.equal((await ask('work-look', { id: '104' })).say, 'note');
  await ask('work-say', { id: '104', text: 'Only European sources.', questionId: '' });
  assert.equal(passed(ploeg, 'notes')[0]!.body.text, 'Only European sources.');
  assert.equal((await ask('work-look', { id: '118' })).say, '');
  await assert.rejects(ask('work-say', { id: '118', text: 'One more thing', questionId: '' }), /nobody would read it/);
  await assert.rejects(ask('work-say', { id: '104', text: '  ', questionId: '' }), /Write something first/);
});
