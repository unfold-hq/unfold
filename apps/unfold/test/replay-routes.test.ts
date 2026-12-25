import assert from 'node:assert/strict';
import test from 'node:test';
import { unroutedApiPaths } from '../scripts/record-replay.ts';

test('the hosted replay answers or refuses every API path the browser calls', async () => {
  assert.deepEqual(await unroutedApiPaths(), [], 'add each path to public/replay/routes.js');
});
