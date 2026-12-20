import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { allowedDeletions, decide, deletedRecords, zonesCreated } from './dns-apply-guard.mjs';

const script = resolve(import.meta.dirname, 'dns-apply-guard.mjs');
const preview = (...corrections) => [
  '******************** Domain: unfoldhq.dev',
  `${corrections.length} corrections (cloudflare_redirects)`,
  ...corrections.map((correction, index) => `#${index + 1}: ${correction}`),
  `Done. ${corrections.length} corrections.`,
].join('\n');
const inSync = '******************** Domain: unfoldhq.dev\nDone. 0 corrections.\n';
const create = '+ CREATE docs.unfoldhq.dev AAAA 100:: ttl=1 proxy=true';
const modify = '± MODIFY _dmarc.unfoldhq.dev TXT "v=DMARC1; p=none" ttl=1 -> "v=DMARC1; p=reject" ttl=1';
const deleteApex = '- DELETE unfoldhq.dev TXT "google-site-verification=abc" ttl=1';
const deleteOld = '- DELETE old.unfoldhq.dev AAAA 100:: ttl=1 proxy=true';
const zone = 'Ensuring zone "unfoldhq.dev" exists in "cloudflare_redirects"';
const message = (...trailers) => ['fix(site): drop the stale records', '', 'Body text.', '', ...trailers, 'Co-Authored-By: Someone <someone@example.com>'].join('\n');

const passing = [
  ['an in-sync zone', inSync, '', 'in-sync'],
  ['a creation and a modification without any trailer', preview(create, modify), message(), 'apply'],
  ['an apex deletion named by its trailer', preview(deleteApex), message('DNS-Allow-Delete: unfoldhq.dev'), 'apply'],
  ['two deletions named in two commits of the range', preview(deleteApex, deleteOld, create), `${message('DNS-Allow-Delete: unfoldhq.dev')}\n\n${message('DNS-Allow-Delete: old.unfoldhq.dev')}`, 'apply'],
  ['a trailer key in another case', preview(deleteOld), message('dns-allow-delete: old.unfoldhq.dev'), 'apply'],
  ['coloured output', `\x1b[1m${preview(`\x1b[31m${deleteOld}\x1b[0m`)}\x1b[0m`, message('DNS-Allow-Delete: old.unfoldhq.dev'), 'apply'],
];

const failing = [
  ['a zone creation', preview(zone, create), message(), /create the zone unfoldhq\.dev/],
  ['a zone creation even when every deletion is allowed', preview(zone, deleteOld), message('DNS-Allow-Delete: old.unfoldhq.dev'), /create the zone/],
  ['a deletion without a trailer', preview(deleteOld), message(), /deletes old\.unfoldhq\.dev/],
  ['a deletion whose trailer names another record', preview(deleteOld), message('DNS-Allow-Delete: new.unfoldhq.dev'), /deletes old\.unfoldhq\.dev/],
  ['a deletion whose trailer names only the subdomain label', preview(deleteOld), message('DNS-Allow-Delete: old'), /deletes old\.unfoldhq\.dev/],
  ['an apex deletion whose trailer says @', preview(deleteApex), message('DNS-Allow-Delete: @'), /deletes unfoldhq\.dev/],
  ['the second of two deletions without a trailer', preview(deleteApex, deleteOld), message('DNS-Allow-Delete: unfoldhq.dev'), /deletes old\.unfoldhq\.dev/],
  ['a trailer that names two records on one line', preview(deleteOld), message('DNS-Allow-Delete: old.unfoldhq.dev unfoldhq.dev'), /deletes old\.unfoldhq\.dev/],
  ['a record named only in the prose of a message', preview(deleteOld), message().replace('Body text.', 'We remove old.unfoldhq.dev, see DNS-Allow-Delete.'), /deletes old\.unfoldhq\.dev/],
];

for (const [name, output, messages, verdict] of passing) {
  test(`the guard allows ${name}`, () => {
    assert.equal(decide(output, messages).verdict, verdict);
  });
}

for (const [name, output, messages, reason] of failing) {
  test(`the guard refuses ${name}`, () => {
    const { verdict, reasons } = decide(output, messages);
    assert.equal(verdict, 'refuse');
    assert.match(reasons.join('\n'), reason);
  });
}

test('the parsers read the names exactly as DNSControl prints them', () => {
  assert.deepEqual(deletedRecords(preview(create, deleteApex, modify, deleteOld)), ['unfoldhq.dev', 'old.unfoldhq.dev']);
  assert.deepEqual(zonesCreated(preview(zone)), ['unfoldhq.dev']);
  assert.deepEqual([...allowedDeletions(message('DNS-Allow-Delete: unfoldhq.dev', 'DNS-Allow-Delete:old.unfoldhq.dev'))], ['unfoldhq.dev', 'old.unfoldhq.dev']);
});

test('the command line writes apply=true only when it allows corrections, and exits 1 on a refusal', t => {
  const directory = mkdtempSync(join(tmpdir(), 'dns-apply-guard-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const run = (output, messages) => {
    const files = { preview: join(directory, 'preview.txt'), messages: join(directory, 'messages.txt'), output: join(directory, 'github-output') };
    writeFileSync(files.preview, output);
    writeFileSync(files.messages, messages);
    writeFileSync(files.output, '');
    const result = spawnSync(process.execPath, [script, files.preview, files.messages], { encoding: 'utf8', env: { PATH: process.env.PATH, GITHUB_OUTPUT: files.output } });
    return { status: result.status, stderr: result.stderr, output: readFileSync(files.output, 'utf8') };
  };
  assert.deepEqual(run(preview(create), message()), { status: 0, stderr: '', output: 'apply=true\n' });
  assert.deepEqual(run(inSync, ''), { status: 0, stderr: '', output: 'apply=false\n' });
  const refused = run(preview(deleteOld), message());
  assert.equal(refused.status, 1);
  assert.equal(refused.output, 'apply=false\n');
  assert.match(refused.stderr, /DNS-Allow-Delete: old\.unfoldhq\.dev/);
  assert.equal(spawnSync(process.execPath, [script], { encoding: 'utf8' }).status, 2);
});
