import assert from 'node:assert/strict';
import test from 'node:test';
import type { FactsPullRequest } from '../src/cards/facts.ts';
import { pathRules } from '../src/review/path-rules.ts';
import { standing, type PullRequestBeside, type PullRequestFit } from '../src/review/merge-order.ts';
import { changesBeside, type WaitingChange } from '../src/review/same-files.ts';
import { fitsBeside } from '../src/review/service.ts';
import { lookFirst } from '../src/review/look-first.ts';
import { fitsWords, goesAfter } from '../public/core/look-first.js';
import { reviewProof } from '../public/core/review-proof.js';
import { lookFirstPart } from '../public/screens/work/look.js';

const beside = (number: number, extra: Partial<PullRequestBeside> = {}): PullRequestBeside => ({ number, url: `https://git.example/shop/pulls/${number}`, head: `head-${number}`, shared: ['src/cart.ts'], conflicts: [], goesFirst: false, ...extra });
const fit = (number: number, others: PullRequestBeside[], extra: Partial<PullRequestFit> = {}): PullRequestFit => ({ headSha: `head-${number}`, checkedAt: '2026-12-30T08:00:00Z', untried: 0, beside: others, ...extra });
const conflicts = ['src/cart.ts'];
const fitted = (number: number, tried?: PullRequestFit) => ({ number, headSha: `head-${number}`, fit: tried });

test('a pull request stands to another one as the newest trial of these two commits says, whichever of the two holds it', () => {
  assert.deepEqual(standing(fitted(2, fit(2, [beside(1, { conflicts, goesFirst: true })])), fitted(1)), { order: 'after', conflicts });
  assert.deepEqual(standing(fitted(1), fitted(2, fit(2, [beside(1, { conflicts, goesFirst: true })]))), { order: 'before', conflicts });
  assert.deepEqual(standing(fitted(2, fit(2, [beside(1, { conflicts })])), fitted(1)), { order: 'before', conflicts });
  assert.deepEqual(standing(fitted(1), fitted(2, fit(2, [beside(1)]))), { order: 'fits', conflicts: [] });
  const older = fit(1, [beside(2, { conflicts })]), newer = fit(2, [beside(1)], { checkedAt: '2026-12-30T09:00:00Z' });
  assert.equal(standing(fitted(1, older), fitted(2, newer)).order, 'fits');
  assert.equal(standing(fitted(2, newer), fitted(1, older)).order, 'fits');
});

test('a trial of an older commit of either pull request says nothing, and that never reads as "fits"', () => {
  const tried = fit(2, [beside(1)]);
  assert.equal(standing({ number: 2, headSha: 'moved', fit: tried }, fitted(1)).order, 'unknown');
  assert.equal(standing(fitted(2, tried), { number: 1, headSha: 'moved' }).order, 'unknown');
  assert.equal(standing(fitted(2), fitted(1)).order, 'unknown');
  assert.equal(standing(fitted(2, fit(2, [beside(3)])), fitted(1)).order, 'unknown', 'another pull request was tried, not this one');
});

const open = (number: number, ...paths: string[]) => ({ forge: 'gitlab', owner: 'example', repo: 'shop', url: `https://git.example/example/shop/-/merge_requests/${number}`, number, baseBranch: 'main', state: 'open', headSha: `head-${number}`, changedPaths: { headSha: `head-${number}`, truncated: false, capturedAt: '2026-12-30T08:00:00Z', paths: paths.map(path => ({ path, status: 'modified' })) } }) as unknown as FactsPullRequest;
const waiting = (number: number, paths: string[], tried?: PullRequestFit): WaitingChange => ({ workItemId: `w${number}`, title: `Work ${number}`, number, pullRequest: open(number, ...paths), fit: tried });
const rules = pathRules(undefined);

test('a conflict counts in any file, a shared document only when it conflicts, and a colleague’s pull request too', () => {
  const mine = open(5, 'src/cart.ts', 'docs/cart.md');
  const others = [waiting(1, ['docs/cart.md']), waiting(2, ['docs/cart.md']), waiting(3, ['src/cart.ts']), waiting(4, ['src/cart.ts'])];
  const tried = fit(5, [beside(1), beside(2, { conflicts: ['docs/cart.md'], goesFirst: true }), beside(3), beside(9, { conflicts }), beside(10)]);
  const found = changesBeside(mine, others, rules, tried);
  assert.deepEqual(found.map(({ change, order, same }) => [change.workItemId, change.number, order, same]), [
    ['w2', 2, 'after', ['docs/cart.md']], ['w3', 3, 'fits', ['src/cart.ts']], ['w4', 4, 'unknown', ['src/cart.ts']], ['', 9, 'before', ['src/cart.ts']],
  ]);
  assert.equal(found[3].change.url, 'https://git.example/shop/pulls/9');
});

test('a change fits beside the open ones only when every one of them was tried', () => {
  const mine = open(5, 'src/cart.ts');
  const read = (tried: PullRequestFit | undefined, others: WaitingChange[]) => fitsBeside(mine, tried, changesBeside(mine, others, rules, tried));
  const tried = fit(5, [beside(1)]);
  assert.deepEqual(read(tried, [waiting(1, ['src/cart.ts'])]), { beside: 1, at: tried.checkedAt, changedFor: [] });
  assert.deepEqual(read(fit(5, []), []), { beside: 0, at: tried.checkedAt, changedFor: [] });
  assert.equal(read(tried, [waiting(1, ['src/cart.ts']), waiting(2, ['src/cart.ts'])]), null, 'one more waits that nobody tried');
  assert.deepEqual(read(fit(5, [beside(1)], { asked: [1] }), [])?.changedFor, [1], 'its agent changed its own work for that one');
  assert.equal(read(fit(5, [beside(1)], { untried: 1 }), []), null);
  assert.equal(read(fit(5, [beside(1, { conflicts })]), []), null);
  assert.equal(read(tried, [waiting(1, ['src/cart.ts']), waiting(6, ['src/cart.ts'], fit(6, [beside(5, { conflicts, goesFirst: true })]))]), null, 'a later one found the conflict');
  assert.equal(read(fit(5, [beside(1)], { headSha: 'older' }), []), null);
  assert.equal(read(undefined, []), null);
});

const points = (tried: PullRequestFit, others: WaitingChange[]) => {
  const mine = open(5, 'src/cart.ts', 'test/cart.test.ts');
  return lookFirst({ task: 'Round the total', files: [{ path: 'src/cart.ts', status: 'modified' }, { path: 'test/cart.test.ts', status: 'modified' }], lines: 5, ci: 'success', remarks: [], rules, beside: changesBeside(mine, others, rules, tried) });
};
const shown = (found: ReturnType<typeof points>) => lookFirstPart({ data: { points: found.map(entry => ({ ...entry, paths: [] })), files: 2, truncated: false }, error: null }, { id: '5', address: 'https://git.example/example/shop/-/merge_requests/5' });

test('a reviewer reads which change goes in first, and that is the first thing to look at', () => {
  const found = points(fit(5, [beside(1, { conflicts, goesFirst: true }), beside(2), beside(9, { conflicts, url: 'https://git.example/example/shop/-/merge_requests/9' })]), [waiting(1, ['src/cart.ts']), waiting(2, ['src/cart.ts'])]);
  assert.deepEqual(found.map(({ kind, title }) => [kind, title]), [
    ['goes_after', 'Another change in the same file goes in first'], ['goes_before', 'Merge this before another change in the same file'], ['fits_beside', 'Fits with another change in the same file'],
  ]);
  assert.equal(found[0].detail, 'It conflicts with this one. Merge it first; then this one has to be brought up to date.');
  const html = shown(found);
  assert.equal(html.match(/data-tone="attention"/g)?.length, 1, 'only the change that has to wait asks for attention');
  assert.match(html, /href="#work\/w1"[^]*merge request !1/);
  assert.match(html, /href="https:\/\/git\.example\/example\/shop\/-\/merge_requests\/9"[^>]*>Merge request !9/, 'a colleague’s has no Work Item, so its own address is the link');
});

test('the short proof says that another change goes first, or that it fits', () => {
  const merge = { key: 'clean', title: 'No conflicts with main', detail: '' };
  const row = (entry: object) => reviewProof({ review: { verdict: null, findings: [] }, merge, after: goesAfter(entry), fits: fitsWords(entry) }).find(({ key }) => key === 'merge')!;
  assert.deepEqual([row({ data: { points: [{ kind: 'goes_after' }], fits: null } }).tone, row({ data: { points: [{ kind: 'goes_after' }], fits: null } }).answer], ['attention', 'Another change goes first']);
  assert.equal(row({ data: { points: [], fits: { beside: 2, at: '2026-12-30T08:00:00Z' } } }).evidence, 'No conflicts with main. Fits with the other open changes.');
  assert.equal(row({ data: { points: [], fits: null } }).evidence, 'No conflicts with main.');
  assert.match(fitsWords({ data: { fits: { beside: 0, at: '' } } })!.detail, /no other open change was in the same files/);
  assert.match(fitsWords({ data: { fits: { beside: 1, at: '', changedFor: [4] } } })!.detail, /It first conflicted with #4, and the agent changed its own work until both fit\.$/);
  assert.match(fitsWords({ data: { fits: { beside: 2, at: '', changedFor: [4, 6] } } })!.detail, /with #4, #6, and the agent changed its own work until all of them fit\.$/);
  assert.equal(fitsWords(null), null);
});
