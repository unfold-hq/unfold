import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';

import { readDesktopRelease } from './desktop-release.ts';

const file = (system: string, more = {}) => ({
  system,
  url: `https://github.com/unfold-hq/unfold-client/releases/download/v1.5.0/Unfold-Desktop-1.5.0-${system}`,
  bytes: 268_129_528,
  sha256: 'a'.repeat(64),
  ...more,
});

const release = (more = {}) => ({
  version: '1.5.0',
  build: 3,
  date: '2027-01-04T10:00:00Z',
  files: [file('linux'), file('windows'), file('mac', { signed: true })],
  channels: [
    { name: 'Homebrew', command: 'brew install --cask unfold-hq/tap/unfold-desktop' },
    { name: 'Google Play', url: 'https://play.google.com/store/apps/details?id=example' },
  ],
  ...more,
});

describe('the release of Unfold Desktop', () => {
  test('has the Mac first, and says which files give no warning', () => {
    const { version, date, files, channels } = readDesktopRelease(release());
    assert.deepEqual([version, date], ['1.5.0', '2027-01-04']);
    assert.deepEqual(
      files.map(({ system, signed }) => [system, signed]),
      [
        ['mac', true],
        ['windows', false],
        ['linux', false],
      ],
    );
    assert.equal(channels.length, 2);
  });

  test('says for which system a channel is, and what its file weighs', () => {
    const { channels } = readDesktopRelease(
      release({
        channels: [
          { name: 'Scoop', system: 'windows', command: 'scoop install unfold-desktop' },
          { name: 'Fedora', ...file('linux') },
        ],
      }),
    );
    assert.deepEqual(channels, [
      { name: 'Scoop', system: 'windows', command: 'scoop install unfold-desktop' },
      {
        name: 'Fedora',
        system: 'linux',
        url: file('linux').url,
        file: { bytes: 268_129_528, sha256: 'a'.repeat(64) },
      },
    ]);
  });

  test('may leave the channels out', () => {
    assert.deepEqual(readDesktopRelease(release({ channels: undefined })).channels, []);
  });

  for (const [what, given] of Object.entries({
    'something that is no release': 'Not found',
    'a release without files': release({ files: [] }),
    'two files for one system': release({ files: [file('mac'), file('mac')] }),
    'a system without words on the page': release({ files: [file('android')] }),
    'a legacy installer': release({
      files: [file('mac', { url: 'https://unfoldhq.dev/desktop/download/old.zip' })],
    }),
    'another repository': release({
      files: [file('mac', { url: 'https://github.com/other/app/releases/download/v1/a.zip' })],
    }),
    'a file on another host': release({ files: [file('mac', { url: 'https://example.com/a' })] }),
    'a file without encryption': release({
      files: [file('mac', { url: 'http://unfoldhq.dev/a' })],
    }),
    'a half checksum': release({ files: [file('mac', { sha256: 'abc' })] }),
    'a file without a size': release({ files: [file('mac', { bytes: 0 })] }),
    'a channel that leads nowhere': release({ channels: [{ name: 'winget' }] }),
    'a channel for a system without words on the page': release({
      channels: [{ name: 'F-Droid', system: 'android', url: 'https://example.com/a' }],
    }),
    'a channel with a file and half its checksum': release({
      channels: [{ name: 'Fedora', ...file('linux', { sha256: 'abc' }) }],
    }),
    'a script as an address': release({ channels: [{ name: 'x', url: 'javascript:alert(1)' }] }),
  }))
    test(`refuses ${what}`, () => assert.throws(() => readDesktopRelease(given)));
});
