import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { nextAlpha, render, checkedFiles } from './desktop-alpha.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const page = JSON.parse(read('apps/site/src/data/desktop-alpha.json'));
const cask = read('Casks/unfold-desktop@alpha.rb');
const bucket = JSON.parse(read('bucket/unfold-desktop-alpha.json'));
const release = tag_name => ({ tag_name, draft: false, prerelease: true, published_at: '2026-12-31T12:00:00Z' });
const candidate = release('v9999.1.0-alpha.10');
const asset = (name, data) => ({
  name, state: 'uploaded', size: data.length,
  browser_download_url: 'https://github.com/unfold-hq/unfold-client/releases/download/' + candidate.tag_name + '/' + name,
  digest: 'sha256:' + createHash('sha256').update(data).digest('hex'),
});
const names = ['mac-arm64.zip', 'windows.exe', 'linux.AppImage', 'linux.deb', 'linux.rpm']
  .map(suffix => 'Unfold-Desktop-9999.1.0-alpha.10-' + suffix);
names.push('unfold-remote-9999.1.0-alpha.10-arm64-v8a.apk');
candidate.assets = names.map(name => asset(name, name));
const sums = candidate.assets.map(a => a.digest.slice(7) + '  ' + a.name).join('\n') + '\n';
candidate.assets.push(asset('SHA256SUMS', sums));

test('only newer published alphas qualify in numeric order', () => {
  const others = ['v0.1.0-alpha.1', 'v0.1.0-rc.1', 'v0.5.0', 'v0.1.0-alpha.09', 'v0.1.0-alpha.1x'].map(release);
  others.push({ ...candidate, draft: true }, { ...candidate, prerelease: false }, { ...candidate, published_at: null });
  assert.equal(nextAlpha(others, '0.1.0-alpha.1'), undefined);
  assert.equal(nextAlpha([release('v0.1.0-alpha.9'), release('v0.1.0-alpha.10')], '0.1.0-alpha.1').tag_name, 'v0.1.0-alpha.10');
});

test('reject incomplete, mismatched and redirected assets', () => {
  for (const change of [a => a.pop(), a => a.splice(2, 1), a => a.push(a[0]), a => a[1].state = 'new',
    a => a[0].digest = a[1].digest, a => a[0].browser_download_url = 'https://example.org/a']) {
    const bad = structuredClone(candidate);
    change(bad.assets);
    assert.throws(() => checkedFiles(bad, sums));
  }
  assert.throws(() => checkedFiles(candidate, sums + 'x'));
});

test('verify the Mac disk image without changing the Homebrew ZIP', () => {
  const withImage = structuredClone(candidate);
  const image = asset(names[0].replace('.zip', '.dmg'), 'disk image');
  const manifest = sums + image.digest.slice(7) + '  ' + image.name + '\n';
  withImage.assets.pop();
  withImage.assets.push(image, asset('SHA256SUMS', manifest));
  const result = render(withImage, manifest, structuredClone(page), cask, structuredClone(bucket));
  assert(result.cask.includes(candidate.assets[0].digest.slice(7)));
  assert(result.page.files[0].url.endsWith('mac-arm64.zip'));
  image.digest = candidate.assets[0].digest;
  assert.throws(() => checkedFiles(withImage, manifest));
  withImage.assets.splice(-2, 1);
  assert.throws(() => checkedFiles(withImage, manifest));
});

test('generate matching package, website and checksum references', () => {
  const result = render(candidate, sums, structuredClone(page), cask, structuredClone(bucket));
  assert.equal(result.page.version, '9999.1.0-alpha.10');
  assert.equal(result.page.version, result.bucket.version);
  assert(result.cask.includes('version "' + result.page.version + '"'));
  assert(result.cask.includes(result.page.files[0].sha256));
  assert.equal(result.bucket.architecture['64bit'].hash, result.page.files[1].sha256);
  assert.equal(result.bucket.architecture['64bit'].url, candidate.assets[1].browser_download_url + '#/installer.7z');
  for (const a of candidate.assets.filter(a => !a.name.endsWith('.apk'))) assert(JSON.stringify(result.page).includes(a.browser_download_url));
  assert.equal(nextAlpha([candidate], result.page.version), undefined);
});
