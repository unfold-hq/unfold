import assert from 'node:assert/strict';
import test from 'node:test';
import { unrecordedRoutes, unroutedApiPaths } from '../scripts/record-replay.ts';

test('the hosted replay answers or refuses every API path the browser calls', async () => {
  assert.deepEqual(await unroutedApiPaths(), [], 'add each path to public/replay/routes.js');
});

test('the recording holds an answer for every page the replay shows', async () => {
  const theDemoHasNone = { savedCardThemes: ['/api/card-themes/:id', '/api/card-themes/:id/versions', '/api/card-themes/:id/versions/:id'], secondPageOfALane: ['/api/ploeg/work-items'], workWithSeveralAgents: ['/api/ploeg/work-items/:id/versions'] };
  assert.deepEqual((await unrecordedRoutes()).sort(), Object.values(theDemoHasNone).flat().sort(), 'read each new path in recordViews of scripts/record-replay.ts');
});
