import './trackers-support.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Unfold } from '../extensions/acp-agent/lib/unfold.mjs';
import { askedOf, Changes, editsIn, placesOf, reasonFor } from '../extensions/orca/src/changes.ts';
import type { ChangePlace } from '../extensions/orca/src/contract.ts';
import { workToOpen } from '../public/core/open-in.js';
import { branch, forgeAndClone, git } from './orca-support.ts';
import { atWork } from './orca-work-support.ts';

type Json = Record<string, any>;
const item = { id: '105', title: 'Round half cents', state: 'awaiting_review', target: { owner: 'example', repo: 'order-service', baseBranch: 'main' }, latestShift: { branch }, pullRequest: { url: 'https://github.com/example/order-service/pull/7' } };
const change = workToOpen({ item, shifts: [{ branch }], runs: [], checkpoints: [] })!;
const at = (seconds: number) => Date.parse('2026-12-30T08:00:00Z') + seconds * 1000;
const said = (seq: number, text: string) => ({ seq, at: new Date(at(seq)).toISOString(), kind: 'message', text });
const edited = (seq: number, path: string, ...lines: string[]) => [
  { seq, at: new Date(at(seq)).toISOString(), kind: 'tool_call', toolCallId: `e${seq}`, toolKind: 'edit', title: `Edit ${path}`, paths: [path], status: 'in_progress' },
  { seq: seq + 1, at: new Date(at(seq + 1)).toISOString(), kind: 'tool_output', toolCallId: `e${seq}`, text: `edit ${path}\n@@ line 1: -0 +${lines.length} @@\n${lines.map(line => `+${line}`).join('\n')}` },
  { seq: seq + 2, at: new Date(at(seq + 2)).toISOString(), kind: 'tool_call', toolCallId: `e${seq}`, status: 'completed' },
];
const place = (path: string, ...lines: string[]): Pick<ChangePlace, 'path' | 'lines'> => ({ path, lines: lines.map(text => ({ kind: 'is', text })) });

async function commit(folder: string, files: Record<string, string>, message: string) {
  for (const [path, text] of Object.entries(files)) { await mkdir(dirname(join(folder, path)), { recursive: true }); await writeFile(join(folder, path), text); git(folder, 'add', path); }
  git(folder, 'commit', '-q', '-m', message);
}

/** A forge where the agent changed, added, moved and removed files on its branch, while another change went into main. */
async function changed(forge: string) {
  await commit(forge, { 'src/total.ts': 'export const total = (lines) =>\n  Math.round(sum(lines) * 1.21)\n', 'src/old name.ts': Array.from({ length: 12 }, (_, line) => `export const part${line} = ${line}`).join('\n'), 'src/gone.ts': 'export const gone = true\n' }, 'feat: totals');
  git(forge, 'switch', '-q', branch);
  git(forge, 'reset', '-q', '--hard', 'main');
  await rename(join(forge, 'src/old name.ts'), join(forge, 'src/néw name.ts'));
  await rm(join(forge, 'src/gone.ts'));
  git(forge, 'add', '-A');
  await commit(forge, { 'src/total.ts': 'export const total = (lines) =>\n  sum(lines.map((line) => Math.round(line * 1.21)))\n', 'test/total.test.ts': 'test(\'three lines\', () => {})\n', 'package-lock.json': '{ "lockfileVersion": 3 }\n', 'read me.md': '# Totals\n', 'logo.png': '\0\u0001binary' }, 'fix: round per line');
  git(forge, 'switch', '-q', 'main');
  await commit(forge, { 'src/other.ts': 'export const other = 1\n' }, 'feat: something else');
}

test('a branch is read against where it left the branch it goes into, whatever its files are called', async t => {
  const { workspaces, forge, clone } = await forgeAndClone(t);
  await changed(forge);
  const read = await workspaces.change(change);
  assert.deepEqual([read.project, read.commit], ['p-1', git(forge, 'rev-parse', branch)]);
  assert.deepEqual(read.files.map(({ path, was, state, text }) => [path, was, state, text]).toSorted(), [
    ['logo.png', '', 'added', false], ['package-lock.json', '', 'added', true], ['read me.md', '', 'added', true], ['src/gone.ts', '', 'removed', true],
    ['src/néw name.ts', 'src/old name.ts', 'moved', true], ['src/total.ts', '', 'changed', true], ['test/total.test.ts', '', 'added', true],
  ], 'what went into main meanwhile is not part of it');
  const [total] = placesOf(await read.patch(read.files.filter(({ path }) => path === 'src/total.ts')));
  assert.deepEqual(total, { id: 'src/total.ts:0', path: 'src/total.ts', at: 2, cut: 0, lines: [
    { kind: 'around', text: 'export const total = (lines) =>' },
    { kind: 'was', text: '  Math.round(sum(lines) * 1.21)' },
    { kind: 'is', text: '  sum(lines.map((line) => Math.round(line * 1.21)))' },
  ] });
  git(clone, 'config', 'diff.noprefix', 'true');
  const notes = placesOf(await read.patch(read.files.filter(({ path }) => path === 'read me.md')));
  assert.deepEqual(notes.map(({ path, lines }) => [path, lines]), [['read me.md', [{ kind: 'is', text: '# Totals' }]]], 'also with a space in the name, and whatever the person set for Git');
  await assert.rejects(workspaces.change({ ...change, baseBranch: '--output=x' }), /cannot be read safely/);
  await assert.rejects(workspaces.change({ ...change, baseBranch: '' }), /does not know which branch this goes into/);
});

test('several changes of one clone can be read at once, also when the branch they go into moved', async t => {
  const { workspaces, forge } = await forgeAndClone(t);
  await changed(forge);
  for (const message of ['feat: one more', 'feat: and another']) {
    await commit(forge, { 'src/other.ts': `export const other = '${message}'\n` }, message);
    const reads = await Promise.allSettled(Array.from({ length: 8 }, () => workspaces.change(change)));
    assert.deepEqual(reads.flatMap(read => read.status === 'rejected' ? [String(read.reason)] : []), []);
  }
});

test('a place tells what the agent said before it, and which words of a person its Run went on with', () => {
  const edits = editsIn([
    { startedAt: at(0), ended: at(20), entries: [said(1, 'I round per line.'), ...edited(2, '/work/src/total.ts', '  round(line)'), said(6, 'Now the refund.'), ...edited(7, '/work/src/refund.ts', '  negate(line)')] },
    { startedAt: at(60), ended: at(90), entries: [said(61, 'Cents, not floats.'), ...edited(62, '/work/src/total.ts', '  cents(line)')] },
  ], [{ by: '', text: 'Money is in cents.', at: at(40) }]);
  assert.deepEqual(reasonFor(place('src/total.ts', '  round(line)'), edits), { said: 'I round per line.', told: null });
  assert.deepEqual(reasonFor(place('src/total.ts', '    cents(line)'), edits), { said: 'Cents, not floats.', told: { by: '', text: 'Money is in cents.', at: at(40) } });
  assert.deepEqual(reasonFor(place('src/refund.ts', 'reformatted afterwards'), edits), { said: 'Now the refund.', told: null }, 'a file that changed once has one reason');
  assert.equal(reasonFor(place('src/total.ts', 'reformatted afterwards'), edits), null, 'nothing is made up about a file that changed more than once');
  assert.equal(reasonFor(place('rc/total.ts', '  round(line)'), edits), null);
});

test('every condition of the task stands there, with how it shows where the agents or a browser say so', () => {
  const detail = { item: { description: 'Fix it.\n\n## Done when\n\n- The total equals the invoice.\n- A refund works.' } };
  const proof = { criteria: [{ doneWhen: 'the total equals the invoice', proof: 'Three lines in the cart', where: '/cart', result: 'shown', picture: 'criterion-1' }, { doneWhen: 'The button names the amount' }] };
  assert.deepEqual(askedOf(detail, proof).map(({ text, where, result, picture }) => [text, where, result, picture]), [['the total equals the invoice', '/cart', 'shown', 'criterion-1'], ['A refund works.', '', '', ''], ['The button names the amount', '', '', '']]);
  assert.deepEqual(askedOf(detail, null).map(({ text }) => text), ['The total equals the invoice.', 'A refund works.']);
});

test('a change is read in the order people read one, and a big picture comes in pieces', async t => {
  const { forge, workspaces } = await forgeAndClone(t);
  await changed(forge);
  const logged: string[] = [], bytes = Buffer.alloc(1_500_000, 7), asked: string[] = [];
  const unfold = {
    base: 'https://unfold.example.com', workItemLink: (id: string) => `https://unfold.example.com/#work/${id}`,
    async get(path: string) {
      if (path.endsWith('/look-first')) return { points: [{ title: 'Changes what money is', detail: 'Check the cents.', paths: [{ path: 'src/total.ts', url: null }] }] };
      if (path.endsWith('/change-proof')) throw new Error('Ploeg is away');
      return {};
    },
    async file(path: string) { asked.push(path); return { type: 'image/png', bytes }; },
  } as unknown as Unfold;
  const changes = new Changes(workspaces, { entries: async () => [] }, message => logged.push(message));
  const detail = { item: { ...item, team: 'delivery', description: 'Done when the total equals the invoice.' }, runs: [], shifts: [], events: [], questions: [] };
  const read = await changes.read(unfold, detail, undefined, { id: 'me', role: 'maintainer' }, change);
  assert.deepEqual(read.files.map(({ path, kind }) => [path, kind]), [['src/total.ts', 'code'], ['src/gone.ts', 'code'], ['src/néw name.ts', 'code'], ['test/total.test.ts', 'test'], ['read me.md', 'text'], ['logo.png', 'made'], ['package-lock.json', 'made']]);
  assert.deepEqual(read.places.map(({ path }) => path), ['src/total.ts', 'src/gone.ts', 'test/total.test.ts', 'read me.md'], 'nobody walks what a tool wrote');
  assert.deepEqual([read.into, read.project, read.problem, read.left, read.say, read.shown, read.asked.map(({ text }) => text)], ['main', 'p-1', '', 0, 'back', null, ['The total equals the invoice.']]);
  assert.deepEqual(logged, ['The pictures of the change were not read: Ploeg is away']);

  const pieces: string[] = [];
  let from = 0;
  do { const piece = await changes.picture(unfold, { id: '105', commit: 'abcdef1', name: 'before', from }); pieces.push(piece.data); from = piece.next; } while (from);
  assert.deepEqual([Buffer.concat(pieces.map(piece => Buffer.from(piece, 'base64'))).equals(bytes), pieces.length, asked], [true, 3, ['/api/ploeg/work-items/105/change-proof/abcdef1/before']], 'it is fetched once');
  await assert.rejects(changes.picture(unfold, { id: '105', commit: '../x', name: 'before', from: 0 }), /no such picture/);
});

test('a change that waits for review can be read and sent back with what is not right yet', async t => {
  const { ask, ploeg } = await atWork(t);
  const read = await ask('work-change', { id: '105' });
  assert.deepEqual([read.id, read.reviewable, read.say, read.places, read.problem !== ''], ['105', true, 'back', [], true]);
  const sent = () => (ploeg.calls as Json[]).filter(({ path }) => path.endsWith('/requeue')).map(({ path, body }) => [path, body.expectedState, body.note]);
  await ask('work-say', { id: '105', text: 'src/total.ts:12: also for a refund.', questionId: '' });
  assert.deepEqual(sent(), [['work-items/105/requeue', 'awaiting_review', 'src/total.ts:12: also for a refund.']]);
  const { actions } = await ask('work', { id: '118' });
  assert.equal(actions.some(({ kind }) => kind === 'send-back'), false);
});
