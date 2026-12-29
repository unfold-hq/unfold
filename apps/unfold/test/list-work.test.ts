import test from 'node:test';
import assert from 'node:assert/strict';
import { ListWork } from '../src/list-work.ts';
import type { ClientProject } from '../src/integration-store.ts';
import type { PloegItem } from '../src/ploeg.ts';
import type { User } from '../src/types.ts';

const project = { id: 'cp-0123456789ab', createdAt: '2026-12-24T10:00:00Z' } as ClientProject;
const user = { id: 'u1' } as User;
const task = (id: string, provider = 'clickup') => ({ id, provider, createdAt: `2026-12-24T11:00:0${id}Z` }) as PloegItem;

function desk(items: PloegItem[], scopes: Record<string, string>, lists = [{ provider: 'clickup', list: '777', name: 'Sprint 12' }]) {
  const recorded: [string, string, object][] = [];
  const asked: string[] = [];
  const refused = new Set<string>();
  const work = new ListWork({
    ploeg: {
      trackerTasks: async (_user, since) => { assert.equal(since, project.createdAt); return items; },
      workItemFacts: async id => {
        asked.push(id);
        if (refused.has(id)) throw new Error('Ploeg did not answer');
        return { workItem: { externalScope: scopes[id] } };
      },
    },
    projects: { recordWork: (id, workItem, from) => { recorded.push([id, workItem, from]); } },
    lists: () => lists,
  });
  return { work, recorded, asked, refused };
}

test('work from the Lists of a project becomes its work, and other work does not', async () => {
  const { work, recorded, asked } = desk([task('1'), task('2'), task('3', 'vikunja')], { 1: '777', 2: '778', 3: '777' });
  await work.record(user, project);
  assert.deepEqual(recorded, [[project.id, '1', { by: '', list: 'Sprint 12', at: '2026-12-24T11:00:01Z' }]]);
  assert.deepEqual(asked.sort(), ['1', '2'], 'work of another tracker cannot come from the List');
});

test('every version of a task from a List is work of the project, without asking Ploeg about it', async () => {
  const { work, recorded, asked } = desk([task('1'), { ...task('2', 'ploeg'), versionOf: '1' }, { ...task('3', 'ploeg'), versionOf: '9' }], { 1: '777' });
  await work.record(user, project);
  assert.deepEqual([recorded.map(([, id, from]) => [id, (from as { list: string }).list]), asked], [[['1', 'Sprint 12'], ['2', 'Sprint 12']], ['1']]);
});

test('Ploeg is asked once about each Work Item, and again only when it did not answer', async () => {
  const { work, asked, refused, recorded } = desk([task('1'), task('2')], { 1: '777', 2: '777' });
  refused.add('2');
  await work.record(user, project);
  refused.clear();
  await work.record(user, project);
  assert.deepEqual(asked.sort(), ['1', '2', '2']);
  assert.ok(recorded.some(([, id]) => id === '2'));
});

test('a project without a List asks Ploeg nothing', async () => {
  const { work, asked } = desk([task('1')], { 1: '777' }, []);
  await work.record(user, project);
  assert.deepEqual(asked, []);
});

test('one page view asks about a bounded number of Work Items, the newest first', async () => {
  const items = Array.from({ length: 40 }, (_, index) => ({ ...task('1'), id: String(index + 1) }));
  const { work, asked } = desk(items, {});
  await work.record(user, project);
  assert.equal(asked.length, 25);
  assert.equal(asked[0], '40');
});
