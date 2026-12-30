import test from 'node:test';
import assert from 'node:assert/strict';
import { plainTitle } from '../src/status.ts';

test('a title drops the Markdown backslash escapes a tracker or agent wrote, and keeps a lone backslash', () => {
  assert.equal(plainTitle('Write \\`docs/domains\\.md\\`: one page per domain'), 'Write `docs/domains.md`: one page per domain');
  assert.equal(plainTitle('C:\\Users\\ryan'), 'C:\\Users\\ryan');
});
