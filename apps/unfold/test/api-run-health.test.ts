import assert from 'node:assert/strict';
import { test } from 'node:test';
import { application, request } from './api-support.ts';

test('the demo judges a running Run on its sample record, labelled demo', async t => {
  const api = await application('demo');
  t.after(() => api.close());
  const read = await request(api.url, '/api/ploeg/work-items/102/runs/51/health');
  assert.equal(read.status, 200, read.text);
  assert.equal(read.body.demo, true);
  assert.deepEqual([read.body.health, read.body.deciding], ['off_track', 'repeat']);
  assert.match(read.body.reason, /^The same command ran \d times/);
  const finished = await request(api.url, '/api/ploeg/work-items/105/runs/50/health');
  assert.equal(finished.status, 200, finished.text);
  assert.equal(finished.body.health, null);
});

test('Run health refuses another Work Item\'s Run and other methods', async t => {
  const api = await application('demo');
  t.after(() => api.close());
  assert.equal((await request(api.url, '/api/ploeg/work-items/102/runs/50/health')).status, 404);
  assert.equal((await request(api.url, '/api/ploeg/work-items/999999/runs/51/health')).status, 404);
  assert.equal((await request(api.url, '/api/ploeg/work-items/102/runs/51/health', { method: 'POST', body: {} })).status, 405);
});
