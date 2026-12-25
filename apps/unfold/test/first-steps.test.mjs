import assert from 'node:assert/strict';
import { test } from 'node:test';
import { connectRequest, firstStepOffer, firstWork, nothingYet, readFirstStep } from '../public/core/first-steps.js';

const project = (id, updatedAt, extra = {}) => ({ id, name: id, isDefault: false, updatedAt, targets: [], ...extra });
const options = (extra = {}) => ({ repositories: [], forges: [{ kind: 'gitlab', state: 'absent' }], manage: true, ...extra });
const links = (extra = {}) => ({ manage: true, unread: false, team: { id: 'web', spendCap: { usd: 50, period: 'day' }, guideUsd: 2 }, repositories: [{ key: 'shop', name: 'acme/shop', state: 'ready' }], lists: [], ...extra });
const list = state => ({ name: 'Bakery', member: 'Ploeg', state });

/** What Unfold answers on each address, with the addresses that were asked. */
function served(answers) {
  const asked = [];
  return { asked, read: async path => { asked.push(path); if (!(path in answers)) throw new Error(`Nothing serves ${path}`); return answers[path]; } };
}

const withProject = (linked, detail = {}) => served({
  '/api/client-projects': { tenants: [{ projects: [project('own', '2026-12-25', { isDefault: true }), project('old', '2026-12-01'), project('new', '2026-12-24')] }] },
  '/api/client-projects/new': { project: project('new', '2026-12-24'), mayEdit: true, started: 0, ...detail },
  '/api/client-projects/new/links': links(linked),
});
const without = answer => served({ '/api/client-projects': { tenants: [{ projects: [project('own', '2026-12-25', { isDefault: true })] }] }, '/api/client-projects/options': answer });

const stepFrom = ({ read }, { hasTasks = false, mayStart = true } = {}) => readFirstStep({ read, hasTasks, mayStart });

test('without a project the first step is to make one, and says whether there is code to choose', async () => {
  assert.deepEqual(await stepFrom(without(options())), { stage: 'connect', offered: false, manage: true });
  assert.equal((await stepFrom(without(options({ forges: [{ kind: 'gitlab', state: 'works' }] })))).offered, true);
  assert.equal((await stepFrom(without(options({ manage: false, forges: [{ kind: 'gitlab', state: 'works' }] })))).offered, false, 'only somebody who may add repositories chooses from a connected account');
  assert.equal((await stepFrom(without(options({ manage: false, repositories: [{ key: 'shop' }] })))).offered, true);
  const colleague = async state => (await stepFrom(without(options({ manage: false, forges: [{ kind: 'gitlab', state: 'works', you: { state } }] })))).offered;
  assert.deepEqual([await colleague('unlinked'), await colleague('linked'), await colleague('nothing')], [true, true, false], 'a colleague chooses the repositories they maintain');
});

test('an installation that takes its tasks from the configuration needs no project', async () => {
  const unfold = without(options());
  assert.equal(await stepFrom(unfold, { hasTasks: true }), null);
  assert.deepEqual(unfold.asked, ['/api/client-projects']);
});

test('with a project the first step is the one its page names, for the project somebody changed last', async () => {
  const step = await stepFrom(withProject({ repositories: [{ key: 'shop', name: 'acme/shop', state: 'needs_guide' }] }));
  assert.deepEqual([step.stage, step.id, step.title], ['project', 'new', 'Get acme/shop ready for agents']);
  assert.equal((await stepFrom(withProject({ lists: [list('works')] }))).stage, 'task');
  assert.equal((await stepFrom(withProject({ lists: [list('waiting')] }))).stage, 'project');
  assert.equal(await stepFrom(withProject()), null, 'a project without a List is ready for Start work');
  assert.equal(await stepFrom(withProject({ lists: [list('works')] }, { started: 1 })), null);
  assert.equal(await stepFrom(withProject({ unread: true })), null, 'Ploeg not answering is no step to take');
});

test('with nothing left to connect the first work is an own task, else a sentence', () => {
  assert.deepEqual(firstStepOffer(firstWork({ hasTasks: true, mayStart: true })).href, '#tasks');
  assert.deepEqual(firstStepOffer(firstWork({ hasTasks: false, mayStart: true })).action, 'start-work');
  assert.equal(firstWork({ hasTasks: false, mayStart: false }), null);
});

test('nothing happened yet only when every list was read and is empty', () => {
  const empty = { demo: false, waiting: [], active: [], refused: [], running: [], recent: [], errors: {} };
  assert.equal(nothingYet(empty), true);
  assert.equal(nothingYet(null), false);
  assert.equal(nothingYet({ ...empty, demo: true }), false);
  assert.equal(nothingYet({ ...empty, recent: [{ id: '1' }] }), false);
  assert.equal(nothingYet({ ...empty, errors: { recent: 'Ploeg did not answer.' } }), false);
});

test('the message for an administrator holds the address and takes the worry away', () => {
  const message = connectRequest('https://unfold.test/#projects/new');
  assert.match(message, /https:\/\/unfold\.test\/#projects\/new$/, 'nothing sticks to the address');
  assert.match(message, /never merge/);
});
