import assert from 'node:assert/strict';
import test from 'node:test';
import { changeRequest, siblingRequest } from '../public/core/change-request.js';

test('a change carries the name, the sign and the place its forge gives it', () => {
  assert.deepEqual(changeRequest('https://gitlab.test/acme/team/shop/-/merge_requests/7'), { noun: 'merge request', name: 'merge request !7', short: 'MR !7', title: 'Merge request !7', at: 'in GitLab' });
  assert.deepEqual(changeRequest('https://github.com/acme/shop/pull/7/files'), { noun: 'pull request', name: 'pull request #7', short: 'PR #7', title: 'Pull request #7', at: 'on GitHub' });
  assert.equal(changeRequest('https://forge.test/acme/shop/pulls/7').at, 'on forge.test');
});

test('without a usable address a change is a pull request on the forge, with the number Ploeg reported', () => {
  assert.deepEqual([changeRequest('', 7).name, changeRequest(null).name, changeRequest('javascript:alert(1)', 7).at], ['pull request #7', 'pull request', 'on the forge']);
});

test('another change of the same repository is named the way its neighbour is', () => {
  assert.deepEqual([siblingRequest('https://gitlab.test/acme/shop/-/merge_requests/7', 12).name, siblingRequest('https://github.com/acme/shop/pull/7', '12').name, siblingRequest('', 12).name], ['merge request !12', 'pull request #12', 'pull request #12']);
});
