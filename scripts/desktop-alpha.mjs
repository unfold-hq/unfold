import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const repo = 'unfold-hq/unfold-client';
const site = 'apps/site/src/data/desktop-alpha.json';
const brew = 'Casks/unfold-desktop@alpha.rb';
const scoop = 'bucket/unfold-desktop-alpha.json';
const desktop = ['mac-arm64.zip', 'windows.exe', 'linux.AppImage', 'linux.deb', 'linux.rpm'];
const pattern = /^v(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})-alpha\.([1-9]\d{0,8})$/;

export function nextAlpha(releases, current) {
  const key = tag => pattern.exec(tag).slice(1).map(Number);
  const compare = (a, b) => key(a).reduce((diff, n, i) => diff || n - key(b)[i], 0);
  assert(pattern.test('v' + current));
  return releases.filter(r => r.draft === false && r.prerelease === true && r.published_at &&
    pattern.test(r.tag_name) && compare(r.tag_name, 'v' + current) > 0)
    .sort((a, b) => compare(b.tag_name, a.tag_name))[0];
}

export function checkedFiles(release, sums) {
  const { tag_name: tag, assets } = release;
  assert(pattern.test(tag));
  const version = tag.slice(1);
  function asset(name) {
    const matches = assets.filter(a => a.name === name);
    assert.equal(matches.length, 1, name);
    const [a] = matches;
    assert(a.size > 0 && a.state === 'uploaded', name);
    assert.equal(a.browser_download_url, 'https://github.com/' + repo + '/releases/download/' + tag + '/' + name);
    return a;
  }
  const checksum = asset('SHA256SUMS');
  assert.equal(checksum.digest, 'sha256:' + createHash('sha256').update(sums).digest('hex'));
  const names = desktop.map(s => 'Unfold-Desktop-' + version + '-' + s);
  names.push('unfold-remote-' + version + '-arm64-v8a.apk');
  const dmg = 'Unfold-Desktop-' + version + '-mac-arm64.dmg';
  if (assets.some(a => a.name === dmg)) names.push(dmg);
  const lines = sums.trim().split(/\r?\n/);
  assert.equal(lines.length, names.length);
  const files = names.map(name => {
    const a = asset(name);
    assert.match(a.digest, /^sha256:[a-f0-9]{64}$/);
    const sha256 = a.digest.slice(7);
    assert(lines.includes(sha256 + '  ' + name), name);
    return { sha256, bytes: a.size, url: a.browser_download_url };
  });
  return { files, sumsUrl: checksum.browser_download_url };
}

export function render(release, sums, page, cask, bucket) {
  const { files, sumsUrl } = checkedFiles(release, sums);
  const version = release.tag_name.slice(1);
  assert(nextAlpha([release], page.version));
  assert.equal(page.version, bucket.version);
  assert(cask.includes('version "' + page.version + '"'));
  const [mac, windows, linux, deb, rpm] = files;
  page.version = bucket.version = version;
  page.date = new Date(release.published_at).toISOString().slice(0, 10);
  page.files = Object.entries({ mac, windows, linux }).map(([system, f]) => ({ system, ...f }));
  for (const [name, data] of [['Debian / Ubuntu', deb], ['Fedora', rpm], ['SHA256SUMS', { url: sumsUrl }]]) {
    Object.assign(page.channels.find(channel => channel.name === name), data);
  }
  cask = cask.replace(/^  version ".*"$/m, '  version "' + version + '"')
    .replace(/^  sha256 ".*"$/m, '  sha256 "' + mac.sha256 + '"');
  assert(cask.includes('sha256 "' + mac.sha256 + '"'));
  const win = bucket.architecture['64bit'];
  win.url = windows.url + '#/installer.7z';
  win.hash = windows.sha256;
  return { page, cask, bucket };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = path => readFileSync(path, 'utf8');
  const page = JSON.parse(read(site));
  const releases = JSON.parse(execFileSync('gh', ['api', 'repos/' + repo + '/releases?per_page=50'], { maxBuffer: 8e6 }));
  const release = nextAlpha(releases, page.version);
  if (!release) {
    console.log('Already current: ' + page.version);
  } else {
    const sums = execFileSync('gh', ['release', 'download', release.tag_name, '-R', repo, '-p', 'SHA256SUMS', '-O', '-'], { encoding: 'utf8' });
    const output = render(release, sums, page, read(brew), JSON.parse(read(scoop)));
    writeFileSync(site, JSON.stringify(output.page, null, 2) + '\n');
    writeFileSync(brew, output.cask);
    writeFileSync(scoop, JSON.stringify(output.bucket, null, 2) + '\n');
    console.log('Prepared ' + release.tag_name);
  }
}
