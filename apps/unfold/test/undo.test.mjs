import test from 'node:test';
import assert from 'node:assert/strict';
import { mergedChange, undoStart } from '../public/core/undo.js';
import { revertLink, undoOffer } from '../public/screens/work/undo.js';

const url = 'https://forge.example/example/webshop/-/merge_requests/4';
const merged = (item = {}, more = {}) => ({
  item: { state: 'done', title: 'A discount\n for regulars', team: 'delivery', pullRequest: { number: 4, url, mergedAt: '2026-12-24T16:02:00Z', baseBranch: 'main' }, target: { forge: 'gitlab', owner: 'example', repo: 'webshop', baseBranch: 'main' }, ...item },
  events: [], ...more,
});

test('only a merged change with a number can be undone', () => {
  assert.deepEqual(mergedChange(merged()), { number: 4, url, base: 'main', mergedOn: '2026-12-24', forge: 'gitlab' });
  for (const item of [{ state: 'awaiting_review' }, { pullRequest: null }, { pullRequest: { number: 4, url, mergedAt: null } }, { pullRequest: { url, mergedAt: '2026-12-24T16:02:00Z' } }]) {
    assert.equal(mergedChange(merged(item)), null);
    assert.equal(undoOffer(merged(item)), '');
    assert.equal(undoStart(merged(item)), null);
  }
  assert.equal(mergedChange(null), null);
});

test('the offer names what agents do, and the quicker way for who may merge', () => {
  const html = undoOffer(merged());
  assert.match(html, /Wrong after all\? Agents can take this change out again and keep what was merged later\. You review it before it goes in\./);
  assert.match(html, /<strong>Revert<\/strong> on <a href="https:\/\/forge\.example\/example\/webshop\/-\/merge_requests\/4"[^>]*>pull request #4 in GitLab/);
  assert.match(html, /data-action="work-undo"/);
  const forgejo = undoOffer(merged({ target: { forge: 'forgejo', owner: 'example', repo: 'webshop', baseBranch: 'main' } }));
  assert.doesNotMatch(forgejo, /quicker/, 'a forge without a Revert button gets no advice to press it');
  assert.match(forgejo, /work-undo/);
});

test('the new work goes to the same Team and repository, and asks for the words by which a revert is recognised', () => {
  const { brief, ...rest } = undoStart(merged());
  assert.deepEqual(rest, { title: 'Undo: A discount for regulars', team: 'delivery', repository: 'example/webshop', baseBranch: 'main' });
  assert.match(brief, /^Why it has to go: \n/);
  assert.match(brief, /pull request #4 \(“A discount for regulars”, merged into main on 2026-12-24\) out of main again/);
  assert.match(brief, /`git revert` \(with `-m 1` when it is a merge commit\), not by bringing back older files, so that everything merged after it stays/);
  assert.match(brief, /title of the new pull request with “Revert”, and write “This reverts merge request !4\.” in its description/);
  assert.match(brief, /\n\nDone when:\n- main does again/);
  assert.match(undoStart(merged({ target: { forge: 'github', owner: 'example', repo: 'webshop', baseBranch: 'main' } })).brief, /write “Reverts #4\.” in its description/);
});

test('a reverted change names the pull request that did it, with a link beside its own', () => {
  assert.match(revertLink(merged({}, { revertedBy: { number: 12, mergedAt: null } })), /^<a href="https:\/\/forge\.example\/example\/webshop\/-\/merge_requests\/12"[^>]*>pull request #12</);
  assert.equal(revertLink(merged({ pullRequest: { number: 4, url: 'javascript:alert(4)' } }, { revertedBy: { number: 12, mergedAt: null } })), 'pull request #12');
  assert.equal(revertLink(merged()), 'a later pull request');
});
