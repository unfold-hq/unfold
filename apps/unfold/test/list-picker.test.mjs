import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freshPicker, listIdFrom, listPicker, onlyWayDown } from '../public/core/list-picker.js';

const level = scopes => ({ scopes, nextCursor: null });
const scope = (kind, id, name) => ({ kind, id, ref: `${kind}:${id}`, bindable: kind === 'list', browsable: kind !== 'list', untrusted: { name } });
const show = (picker, taken) => listPicker({ ...freshPicker('c1'), ...picker }, { top: 'ClickUp', taken });

test('a List link from ClickUp gives its id, and anything else is called out only once sent', () => {
  assert.equal(listIdFrom('901234567890'), '901234567890');
  assert.equal(listIdFrom(' https://app.clickup.com/9001/v/li/901234567890 '), '901234567890');
  assert.equal(listIdFrom('https://app.clickup.com/9001/v/li/901234567890?pr=1'), '901234567890');
  assert.equal(listIdFrom('https://app.clickup.com/9001/v/l/6-901234567890-1'), '901234567890');
  assert.equal(listIdFrom('https://app.clickup.com/t/86c0a1'), '');
  assert.doesNotMatch(show({ typing: true, typed: 'https://app.clickup.com/t/86c0a1' }), /does not lead to a List/);
  const refused = show({ typing: true, typed: 'https://app.clickup.com/t/86c0a1', refused: true });
  assert.match(refused, /That link does not lead to a List\./);
  assert.match(refused, /value="https:\/\/app\.clickup\.com\/t\/86c0a1"/);
  assert.match(refused, /aria-invalid="true"/);
});

test('the picker opens the only container itself and stops where there is something to choose', () => {
  const space = scope('space', '1', 'Delivery');
  assert.equal(onlyWayDown(level([space])), space);
  assert.equal(onlyWayDown(level([space, scope('space', '2', 'Design')])), null);
  assert.equal(onlyWayDown(level([scope('list', '777', 'Sprint 12')])), null);
  assert.equal(onlyWayDown({ scopes: [space], nextCursor: 'more' }), null);
  assert.equal(onlyWayDown(null), null);
});

test('a List that belongs to a project cannot be chosen again, and says which project has it', () => {
  const html = show({ level: level([scope('list', '777', 'Sprint 12'), scope('list', '778', 'Bugs'), scope('list', '779', '<b>Design</b>')]) }, new Map([['777', 'Web shop'], ['778', '']]));
  assert.match(html, /Sprint 12[\s\S]*In Web shop[\s\S]*Bugs[\s\S]*Added already/);
  assert.equal(html.match(/data-action="list-pick"/g).length, 1);
  assert.match(html, /data-id="779" data-name="&lt;b&gt;Design/);
  assert.doesNotMatch(html, /<b>/);
});

test('an empty place says what to share, and a tracker that cannot be read leaves the link', () => {
  assert.match(show({ level: level([]) }), /Share the List with it, then look again/);
  const failed = show({ error: 'ClickUp did not answer.' });
  assert.match(failed, /ClickUp did not answer\.[\s\S]*Link to the List[\s\S]*Try again/);
  assert.match(show({ typing: true }), /Choose from ClickUp instead/);
});

test('a container the picker opened itself is no step to go back to', () => {
  const html = show({ level: level([scope('list', '777', 'Sprint 12')]), trail: [{ name: 'Delivery', skipped: true }, { name: 'Web' }] });
  assert.equal(html.match(/data-action="list-level"/g).length, 1);
  assert.match(html, /data-depth="1"[\s\S]*Delivery[\s\S]*aria-current="location">Web/);
});
