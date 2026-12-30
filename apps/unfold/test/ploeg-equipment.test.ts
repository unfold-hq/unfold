import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runEquipment } from '../src/ploeg-equipment.ts';

const given = {
  skills: [{ name: 'test-first', source: 'registry', from: 'house-style', digest: 'sha256:1f' }, { name: 'database-migrations', source: 'repository', from: '.agents/skills' }],
  tools: [{ name: 'issue-tracker', source: 'registry' }, { name: 'docs', source: 'gateway' }],
  plugins: [{ name: 'writing', version: '1.4.0' }, { name: 'review' }],
  instructions: ['AGENTS.md'],
  omitted: 2,
};

test('what an agent was given is read as Ploeg records it, without the digests', () => {
  assert.deepEqual(runEquipment(given), { equipment: { ...given, skills: [{ name: 'test-first', source: 'registry', from: 'house-style' }, { name: 'database-migrations', source: 'repository', from: '.agents/skills' }] } });
});

test('a Ploeg that does not record it leaves it out instead of saying that there was nothing', () => {
  for (const missing of [undefined, null, 'skills', []]) assert.deepEqual(runEquipment(missing), {});
  assert.deepEqual(runEquipment({}), { equipment: { skills: [], tools: [], plugins: [], instructions: [], omitted: 0 } });
});

test('an entry that is not understood is left out and never breaks the Work Item', () => {
  const { equipment } = runEquipment({ skills: [null, 'test-first', { name: '', source: 'ploeg' }, { name: 'later', source: 'a-later-source' }, { name: 'x'.repeat(300), source: 'ploeg' }, { name: 'kept', source: 'ploeg', from: 7 }], tools: 'none', plugins: [{ version: '1' }], instructions: [4, ' AGENTS.md '], omitted: -1 });
  assert.deepEqual(equipment, { skills: [{ name: 'kept', source: 'ploeg' }], tools: [], plugins: [], instructions: ['AGENTS.md'], omitted: 0 });
  assert.equal(runEquipment({ skills: Array.from({ length: 900 }, (_, index) => ({ name: `s${index}`, source: 'ploeg' })) }).equipment?.skills.length, 200);
});
