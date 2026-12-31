import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withBriefs } from '../public/core/start-tasks.js';

const row = (id, extra = {}) => ({ id: String(id), title: `Task ${id}`, status: 'open', description: '', titleOnly: true, ...extra });

test('the first tasks of a list that carries only titles are read one by one, and no more than six', async () => {
  const asked = [];
  const read = async path => {
    asked.push(path);
    if (path.endsWith('/2')) throw new Error('The tracker did not answer.');
    return { ...row(path.split('/').at(-1), { description: 'Done when it works.' }), titleOnly: undefined };
  };
  const rows = [row(1), row(2), row(3, { status: 'closed' }), row(4, { titleOnly: false, description: 'Known.' }), ...[5, 6, 7, 8, 9].map(id => row(id))];
  const lists = await withBriefs(new Map([['bakery shop', { tasks: rows }]]), read);
  const { tasks } = lists.get('bakery shop');
  assert.deepEqual(asked, [1, 2, 5, 6, 7, 8].map(id => `/api/task-sources/bakery%20shop/tasks/${id}`));
  assert.deepEqual(tasks.map(task => task.id), rows.map(task => task.id), 'the tracker’s order stays');
  assert.equal(tasks[0].description, 'Done when it works.');
  assert.equal(tasks[1], rows[1], 'a task that does not answer stays as it was');
  assert.equal(tasks.at(-1).titleOnly, true);
});
