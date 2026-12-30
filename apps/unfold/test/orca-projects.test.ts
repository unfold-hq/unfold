import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { ProjectOffer, ProjectView } from '../extensions/orca/src/contract.ts';
import type { PluginOptions } from '../extensions/orca/src/worker.ts';
import { application } from './api-support.ts';
import { fakeOrca, plugin } from './orca-support.ts';
import { deadlineAfter } from './timeframes.ts';

const demoProject = 'Order service (example)';
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const offersIn = (project: ProjectView) => project.turns.flatMap(turn => turn.parts).filter((part): part is ProjectOffer => part.kind === 'offer');

/** The network, with a model that needs a few looks for its answer. */
function slowly(looks: number): typeof fetch {
  let left = looks;
  return async (input, init) => {
    const response = await fetch(input, init);
    if (!String(input).endsWith('/conversation') || left-- <= 0) return response;
    return new Response(JSON.stringify({ ...await response.json(), answering: true }), { status: response.status, headers: { 'content-type': 'application/json' } });
  };
}

async function atTheDemo(t: test.TestContext, options: PluginOptions = {}) {
  const orca = fakeOrca(), server = await application('demo');
  t.after(() => server.close());
  const started = await plugin(t, orca, { answerEveryMs: 5, ...options });
  await started.ask('connect', { server: server.url });
  const { projects } = await started.ask('state');
  return { ...started, orca, server, shop: projects.find(entry => entry.name === demoProject)! };
}

async function answered(orca: ReturnType<typeof fakeOrca>, said: ProjectView): Promise<ProjectView> {
  if (!said.answering) return said;
  const deadline = deadlineAfter(10_000);
  while (Date.now() < deadline) {
    const project = orca.posted.filter(({ event }) => event === 'project').map(({ payload }) => payload as ProjectView).findLast(({ answering }) => !answering);
    if (project) return project;
    await delay(5);
  }
  assert.fail('the panel never heard the answer');
}

test('a project shows its work by what it needs, with the question an agent asked, and what every agent knows', async t => {
  const { ask, server, shop } = await atTheDemo(t);
  assert.equal(shop.waiting, 2);
  const project = await ask('project', { id: shop.id });
  assert.deepEqual([project.name, project.page, project.mayTalk, project.answering], [demoProject, `${server.url}/#projects/${shop.id}`, true, false]);
  assert.deepEqual(project.groups.map(group => group.key).slice(0, 2), ['waiting', 'review']);
  assert.ok(project.groups[0].rows.some(row => row.waitsFor && row.title && row.at), JSON.stringify(project.groups[0]));
  assert.ok(project.goal);
});

test('a message comes back as work that is ready, and a press or a no goes to Unfold with the text the person read', async t => {
  const { ask, orca, server, shop } = await atTheDemo(t);
  const text = 'Customers can pay with a gift card.';
  const project = await answered(orca, await ask('project-say', { id: shop.id, text }));
  const [offer] = offersIn(project);
  assert.deepEqual([project.turns.at(-1)!.text, offer.title, offer.state], [text, 'Customers can pay with a gift card', 'open']);
  const refused = await ask('project-decide', { id: shop.id, offer: offer.id, yes: true, agreed: 'What I read' });
  assert.equal(offersIn(refused)[0].state, 'failed', 'the demo starts no agents');
  const [record] = server.app.store.actionRecords({ limit: 1 });
  assert.equal(record.confirmation?.endsWith(sha('What I read')), true, 'the record says which text the person agreed to');
  orca.posted.length = 0;
  const second = offersIn(await answered(orca, await ask('project-say', { id: shop.id, text: 'Prices show VAT.' }))).at(-1)!;
  assert.equal(offersIn(await ask('project-decide', { id: shop.id, offer: second.id, yes: false, agreed: '' })).at(-1)!.state, 'left');
});

test('an open panel hears by itself how the answer comes along', async t => {
  const { ask, orca, shop } = await atTheDemo(t, { fetch: slowly(3) });
  const said = await ask('project-say', { id: shop.id, text: 'Prices show VAT.' });
  assert.equal(said.answering, true);
  const project = await answered(orca, said);
  assert.equal(offersIn(project).length, 1);
  assert.deepEqual(orca.posted.filter(({ event }) => event === 'project').map(({ payload }) => payload.answering), [true, false], 'and it stops looking once the answer is there');
});

test('an Unfold without conversations says that it is too old', async t => {
  const missing: typeof fetch = async (input, init) => String(input).endsWith('/conversation') ? new Response(JSON.stringify({ error: { code: 'project_not_found', message: 'No such project.' } }), { status: 404, headers: { 'content-type': 'application/json' } }) : fetch(input, init);
  const { ask, shop } = await atTheDemo(t, { fetch: missing });
  await assert.rejects(ask('project', { id: shop.id }), /too old to talk about a project here/);
});
