import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { findForge, forges } from '../src/forges.ts';

const digest = (algorithm: string, path: string) => createHash(algorithm).update(path).digest('hex');

test('each forge links a person to the changed file on its own page of a pull request, and to nothing for another address', () => {
  const link = (kind: string, address: string) => findForge(kind)!.changedFileUrl(address, 'src/total.ts');
  assert.equal(link('forgejo', 'https://forge.example/acme/shop/pulls/7'), `https://forge.example/acme/shop/pulls/7/files#diff-${digest('sha1', 'src/total.ts')}`);
  assert.equal(link('github', 'https://github.com/acme/shop/pull/7'), `https://github.com/acme/shop/pull/7/files#diff-${digest('sha256', 'src/total.ts')}`);
  assert.equal(link('gitlab', 'https://gitlab.example/acme/shop/-/merge_requests/7'), `https://gitlab.example/acme/shop/-/merge_requests/7/diffs#${digest('sha1', 'src/total.ts')}`);
  for (const { kind } of forges) for (const address of ['https://forge.example/acme/shop', 'javascript:alert(1)/7', 'https://forge.example/acme/shop/pulls/7?tab=files']) assert.equal(link(kind, address), null, `${kind} ${address}`);
});

test('each forge is asked for the account of a token at its own address, with the token only in a header', () => {
  const asked = Object.fromEntries(forges.map(forge => [forge.kind, forge.accountRequest('https://forge.example/', 'secret-token')]));
  assert.deepEqual(asked, {
    forgejo: { url: 'https://forge.example/api/v1/user', headers: { authorization: 'token secret-token' } },
    github: { url: 'https://forge.example/api/v3/user', headers: { authorization: 'Bearer secret-token' } },
    gitlab: { url: 'https://forge.example/api/v4/user', headers: { 'private-token': 'secret-token' } },
  });
  assert.equal(findForge('github')!.accountRequest('https://github.com', 'secret-token').url, 'https://api.github.com/user');
  assert.equal(findForge('subversion'), undefined);
});
