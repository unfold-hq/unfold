import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { directWaits } from '../public/core/refine-scope.js';
import { toMake } from '../public/core/refine-tickets.js';
import { ticketsPage } from '../public/screens/refine/tickets.js';
import { RefinementStore } from '../src/refinement/store.ts';
import { blankStory } from '../src/refinement/refiner.ts';
import type { Refinement, Story } from '../src/refinement/types.ts';
import { clickupBoardStandIn } from './clickup-board-stand-in.ts';
import { application, login, request } from './api-support.ts';

const story = (number: number, title: string, more: Partial<Story> = {}): Story => ({ ...blankStory(`st-${number}`, 'e-1'), title, role: 'planner', want: `to work with ${title}`, soThat: 'nobody types it twice', acceptance: ['It is there', 'It stays there'], evidence: [{ path: 'app/index.html', quote: title }], state: 'approved', written: true, approvedBy: 'po', ...more });
const choice = { provider: 'clickup', project: '777', type: '1001', values: { 'f-client': 'o-acme', 'f-order': 'order', 'labels:f-area': 'l-web' }, epicInTitle: true };

async function planned(t: TestContext) {
  const clickup = await clickupBoardStandIn();
  const app = await application('live', config => {
    config.links = { clickup: { apiUrl: clickup.url, appUrl: clickup.url } };
    config.refiner = { baseUrl: 'http://model.invalid', keyEnv: 'NO_KEY', model: 'm', readChars: 100_000, outputTokens: 4000, timeoutSeconds: 30, parallel: 1 };
  });
  t.after(async () => { await app.close(); await clickup.close(); });
  const { cookie } = await login(app.url);
  const call = (method: string, path: string, body?: object) => request(app.url, path, { method, cookie, csrf: true, ...(body ? { body } : {}) });
  const { id } = (await call('POST', '/api/refinements', { name: 'Planner' })).body.refinement;
  const store = new RefinementStore(app.app.store.db);
  const change = (next: (refinement: Refinement) => Refinement) => store.save(next(store.get(id)!));
  change(refinement => ({ ...refinement, stage: 'stories', epics: [{ id: 'e-1', title: 'Planning', outcome: '' }], stories: [story(1, 'Week view', { dependsOn: ['st-2'] }), story(2, 'Visits'), ...Array.from({ length: 9 }, (_, index) => story(index + 3, `Screen ${index + 3}`)), story(12, 'Not decided', { state: 'proposed' })] }));
  const link = () => call('PUT', '/api/links/clickup', { token: clickup.token });
  const board = `/api/refinements/${id}/board`;
  const put = (stories: string[], more: object = {}) => call('POST', board, { ...choice, stories, ...more });
  const all = async (stories: string[]) => { for (let left = 1; left;) { const { status, body } = await put(stories); assert.equal(status, 200, JSON.stringify(body)); left = body.left; } return store.get(id)!; };
  return { app, call, clickup, id, store, change, link, board, put, all };
}
const every = Array.from({ length: 11 }, (_, index) => `st-${index + 1}`);

test('approved Stories become one ticket each, in build order, with what every ticket shares and what it waits on', async t => {
  const { call, clickup, link, board, all, id } = await planned(t);
  assert.deepEqual((await call('GET', board)).body.providers.map((entry: { provider: string; linked: boolean }) => [entry.provider, entry.linked]), [['clickup', false]]);
  assert.equal((await call('GET', `${board}?provider=clickup&project=777`)).body.error.code, 'setup_unlinked');
  await link();
  const { shape } = (await call('GET', `${board}?provider=clickup&project=777`)).body;
  assert.deepEqual([shape.name, shape.path, shape.status, shape.elsewhere], ['Backlog planner', ['Clients', 'Planner'], 'backlog', ['Owner']]);
  assert.deepEqual(shape.fields.map((field: { id: string; kind: string; required: boolean }) => [field.id, field.kind, field.required]), [['f-client', 'choice', true], ['f-hours', 'choice', false], ['f-order', 'number', false], ['labels:f-area', 'choice', false]]);
  assert.deepEqual(shape.types, [{ id: '1001', name: 'Change request' }, { id: '1002', name: 'Bug' }]);

  const refinement = await all(every);
  assert.deepEqual(clickup.tasks.map(task => task.name), ['Planning: Visits', 'Planning: Week view', ...Array.from({ length: 9 }, (_, index) => `Planning: Screen ${index + 3}`)]);
  const [first, second] = clickup.tasks;
  assert.equal(first.custom_item_id, 1001);
  assert.deepEqual(first.custom_fields, [{ id: 'f-client', value: 'o-acme' }, { id: 'f-order', value: 1 }, { id: 'f-area', value: ['l-web'] }]);
  assert.equal(second.custom_fields![1].value, 2);
  assert.equal('assignees' in first, false);
  assert.equal('time_estimate' in first, false, 'no estimate, so no hours');
  assert.match(first.markdown_content, /- \[ \] It stays there/);
  assert.match(first.markdown_content, /app\/index\.html: "Visits"/);
  assert.match(first.markdown_content, new RegExp(`/#refine/${id}/stories/st-2\\)$`));
  assert.deepEqual(clickup.waits, [[second.id, first.id]]);
  assert.equal(refinement.board!.tickets.length, 11);
  await all(every);
  assert.deepEqual([clickup.tasks.length, clickup.waits.length], [11, 1], 'asking again makes nothing twice');
});

test('a ticket waits only on what no other ticket it waits on brings along', async t => {
  const { clickup, link, change, put, all } = await planned(t);
  await link();
  change(refinement => ({ ...refinement, stories: [story(1, 'Setup'), story(2, 'Rights', { dependsOn: ['st-1'] }), story(3, 'Visits', { dependsOn: ['st-2', 'st-1'] }), story(4, 'Hours', { dependsOn: ['st-3', 'st-1', 'st-2'] })] }));
  await all(['st-1', 'st-3', 'st-4']);
  const [setup, visits, hours] = clickup.tasks;
  assert.deepEqual(clickup.waits, [[visits.id, setup.id], [hours.id, visits.id]]);
  await all(['st-2']);
  const { left, links } = (await put(['st-2'])).body;
  assert.deepEqual([left, links], [0, { set: 3, of: 3 }]);
  assert.deepEqual(directWaits([story(1, 'a', { dependsOn: ['st-2'] }), story(2, 'b', { dependsOn: ['st-1', 'st-9'] })]).get('st-2'), ['st-1'], 'a circle ends at the one that stands first');
});

test('a few Stories can go first, and the wait is set when the other ticket is there', async t => {
  const { clickup, link, all } = await planned(t);
  await link();
  await all(['st-1']);
  assert.deepEqual([clickup.tasks.length, clickup.waits.length], [1, 0]);
  await all(['st-2']);
  assert.deepEqual(clickup.waits, [[clickup.tasks[0].id, clickup.tasks[1].id]]);
});

test('a field offers every value and a lost ticket is found again when both stand past the fiftieth', async t => {
  const { call, clickup, link, board, put, all } = await planned(t);
  await link();
  clickup.fields.push({ id: 'f-project', name: 'Project', type: 'drop_down', type_config: { options: Array.from({ length: 60 }, (_, index) => ({ id: `o-${index + 1}`, name: `Project ${index + 1}` })) } });
  const { shape } = (await call('GET', `${board}?provider=clickup&project=777`)).body;
  assert.equal(shape.fields.find((field: { id: string }) => field.id === 'f-project').options.at(-1).name, 'Project 60');
  clickup.answers.push('lose');
  assert.equal((await put(['st-1'])).status, 502);
  clickup.tasks.unshift(...Array.from({ length: 60 }, (_, index) => ({ id: `86z${index}`, list: '777', name: 'Made by somebody else', markdown_content: '', created: Date.now() })));
  await all(['st-1']);
  assert.equal(clickup.tasks.length, 61, 'the ticket is not made twice');
});

test('a ticket whose answer never came is found again, and a refused one is made anew', async t => {
  const { clickup, link, put, all, store, id } = await planned(t);
  await link();
  clickup.answers.push('lose');
  assert.equal((await put(['st-1', 'st-10'])).status, 502);
  assert.equal(clickup.tasks.length, 1);
  assert.equal(store.get(id)!.board!.tickets[0].id, '');
  await all(['st-1', 'st-10']);
  assert.equal(clickup.tasks.length, 2);
  assert.deepEqual(new Set(store.get(id)!.board!.tickets.map(ticket => ticket.id)), new Set(clickup.tasks.map(task => task.id)));
  clickup.answers.push('refuse');
  const refused = await put(['st-3']);
  assert.deepEqual([refused.body.error.code, /does not let your account/.test(refused.body.error.message)], ['refinement_board_refused', true]);
  assert.equal(store.get(id)!.board!.tickets.length, 2);
  clickup.answers.push('limit');
  assert.equal((await put(['st-3'])).body.error.code, 'task_rate_limited');
  await all(['st-3']);
  assert.equal(clickup.tasks.length, 3);
});

test('nothing goes on a board without approval, a required value or a List that exists', async t => {
  const { clickup, link, put, call, board, all, store, id } = await planned(t);
  await link();
  assert.equal((await put(['st-12'])).body.error.code, 'refinement_story_unapproved');
  assert.match((await put(['st-1'], { values: {} })).body.error.message, /Client/);
  assert.equal((await put(['st-1'], { values: { 'f-client': 'gone' } })).body.error.code, 'refinement_board_invalid');
  assert.equal((await put(['st-1'], { type: '5' })).body.error.code, 'refinement_board_invalid');
  assert.equal((await put([])).body.error.code, 'refinement_board_invalid');
  assert.equal((await put(['st-1'], { project: 'x/../y' })).body.error.code, 'refinement_board_invalid');
  assert.equal((await put(['st-1'], { project: '999' })).status, 404);
  assert.equal(clickup.tasks.length, 0);
  await all(['st-1']);
  assert.deepEqual((await call('DELETE', board)).body.refinement.board.tickets, []);
  await all(['st-1']);
  assert.equal(clickup.tasks.length, 2, 'starting over makes a new ticket');
  assert.equal(store.get(id)!.board!.tickets.length, 1);
});

test('the preview says what goes along, what stays behind and that hours are missing', () => {
  const refinement = { id: 'rf-0123456789ab', language: 'en', epics: [{ id: 'e-1', title: 'Planning', outcome: '' }], questions: [], essence: null, stories: [story(1, 'Week view', { dependsOn: ['st-2'] }), story(2, 'Visits')] } as unknown as Refinement;
  const shape = { name: 'Backlog', path: ['Clients'], status: 'backlog', archived: false, fields: [{ id: 'f', name: 'Client', kind: 'choice', required: true, options: [{ id: 'o', name: 'Acme' }] }], types: [], elsewhere: [] };
  const tickets = { providers: [{ provider: 'clickup', label: 'ClickUp', linked: true, levels: [{ kind: 'list', label: 'List' }] }], provider: 'clickup', project: '1', error: '', steps: [], shape, type: '', values: {} as Record<string, string>, unfolded: new Set<string>(), epicInTitle: false, off: new Set(['st-2']), hours: { 'st-2': 6 }, busy: false, waiting: false, failure: '', unlinked: false, of: 0 };
  const page = ticketsPage({ refinement, mayEdit: true, tickets, open: new Set() });
  assert.match(page, /Waits on “Visits”, which gets no ticket now/);
  assert.match(page, /There is no estimate yet/);
  assert.match(page, /Choose a value for Client first/);
  assert.match(page, /nobody is assigned/);
  assert.deepEqual(toMake(refinement, new Set()), ['st-2', 'st-1']);
  assert.match(ticketsPage({ refinement, mayEdit: true, tickets: { ...tickets, values: { f: 'o' }, off: new Set(), hours: { 'st-1': 4, 'st-2': 6 } }, open: new Set() }), /They go to [^<]*Backlog[^]*Make 2 tickets/);
  assert.match(ticketsPage({ refinement, mayEdit: true, tickets: { ...tickets, off: new Set(), hours: { 'st-1': 5.5 } }, open: new Set() }), /5,5 hours/, 'in the numbers of the page');
  assert.match(ticketsPage({ refinement: { ...refinement, stories: [] }, mayEdit: true, tickets, open: new Set() }), /No approved stories yet/);
  assert.doesNotMatch(page, /stay in Unfold/);
  const known = { ...refinement, materials: [{ path: 'Client notes/Ledger.md', source: { name: 'Client notes' } }], stories: [story(1, 'Week view', { evidence: [{ path: 'Client notes/Ledger.md', quote: 'every night' }] }), story(2, 'Visits')] } as unknown as Refinement;
  const warned = ticketsPage({ refinement: known, mayEdit: true, tickets: { ...tickets, off: new Set() }, open: new Set(['tickets-example']) });
  assert.match(warned, /1 story rests on Client notes[^]*#refine\/rf-0123456789ab\/stories\/st-1/);
  assert.doesNotMatch(warned, /every night|Ledger/);
  const unlinked = { ...tickets, project: '', providers: [{ ...tickets.providers[0]!, linked: false }] };
  assert.match(ticketsPage({ refinement, mayEdit: true, tickets: unlinked, open: new Set() }), /Link your ClickUp account first[^]*data-action="tickets-link"[^]*data-provider="clickup"/);
});

test('an address that is no valid encoding is an unknown refinement and no fault', async t => {
  const { call } = await planned(t);
  assert.equal((await call('GET', '/api/refinements/%ff/board')).status, 404);
});
