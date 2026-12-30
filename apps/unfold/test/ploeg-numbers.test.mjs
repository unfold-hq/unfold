import test from 'node:test';
import assert from 'node:assert/strict';
import { cursorAbove, newestFirst, placeOf, readableNumbers, typedNumber } from '../public/core/ploeg-numbers.js';
import { mergeFeed, newerEvents } from '../public/core/ploeg-feed.js';
import { freshRuns, sortRuns } from '../public/core/runs-list.js';
import { placeOf as serverPlaceOf } from '../src/ploeg-ids.ts';
import { readPloegCursor } from '../src/ploeg-cursor.ts';
import { searchPalette } from '../public/core/search.js';

const second = own => String(10n ** 12n + BigInt(own));
const event = (id, at) => ({ id: String(id), at: `2026-12-30T10:${String(at).padStart(2, '0')}:00Z`, action: 'work_item.admitted', workItemId: '7', team: 'delivery' });

test('a number of another Ploeg reads as its place and its own number, and everything else stays as it is', () => {
  assert.equal(readableNumbers(`Work Item #${second(109)} waits, Work Item #109 too`), 'Work Item #2-109 waits, Work Item #109 too');
  assert.equal(readableNumbers(`Run ${20n * 10n ** 12n + 7n}`), 'Run 21-7');
  for (const kept of ['1767100000000', '2026-12-30', '1000000000000', '0.1000000000109', '1000000000109.5', '91000000000109123']) assert.equal(readableNumbers(kept), kept);
});

test('a person finds work by the number they read', () => {
  assert.deepEqual(['109', '#109', '2-109', '#21-7', '1-109', '2-0', '2026-12', 'x'].map(typedNumber), ['109', '109', second(109), String(20n * 10n ** 12n + 7n), null, null, null, null]);
  const found = searchPalette('2-109', []);
  assert.equal(found.flatMap(group => group.results).at(0).entry.hash, `work/${second(109)}`);
});

test('the browser and the server agree about whose number an id is and what a cursor says', () => {
  for (const id of ['1', '999999999999', second(1), String(3n * 10n ** 12n + 5n)]) assert.equal(placeOf(id), serverPlaceOf(id));
  assert.equal(cursorAbove(['41', '40']), '42');
  assert.equal(cursorAbove([]), null);
  assert.deepEqual([...readPloegCursor(cursorAbove(['40', second(7), '41']))], [[0, '42'], [1, second(8)]]);
});

test('lists over several Ploegs go by time, and one Ploeg by its own numbers', () => {
  const one = [event(3, 1), event(9, 0)];
  assert.deepEqual([...one].sort(newestFirst(one, row => row.at)).map(row => row.id), ['9', '3']);
  const runs = sortRuns([{ id: '9', state: 'finished', startedAt: event(1, 5).at }, { id: second(2), state: 'finished', startedAt: event(1, 9).at }, { id: '10', state: 'running', startedAt: event(1, 1).at }]);
  assert.deepEqual(runs.map(run => run.id), ['10', second(2), '9']);
});

test('news from one Ploeg is news, also when the other Ploeg has higher numbers', () => {
  const feed = { events: [event(second(5), 5), event(21, 4)], nextCursor: null };
  const page = { events: [event(22, 6), event(second(5), 5), event(21, 4)], nextCursor: `0:21,1:${second(5)}` };
  assert.deepEqual(newerEvents(feed, page), { events: [event(22, 6)], gap: false });
  assert.deepEqual([mergeFeed(feed, page, 'newer').added, mergeFeed(feed, page, 'newer').events.map(entry => entry.id)], [1, ['22', second(5), '21']]);
  const view = { runs: [{ id: second(5) }, { id: '21' }, { id: '3' }], nextBefore: '0:3' };
  assert.deepEqual(freshRuns(view, { runs: [{ id: '22' }, { id: '21' }], nextBefore: '0:21,1:9' }).runs.map(run => run.id), ['22', '21', second(5), '3']);
});
