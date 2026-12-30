import test from 'node:test';
import assert from 'node:assert/strict';
import { fitsSeat, placedWords, placeOf, seatsOf, teamTitle } from '../public/core/agent-team.js';
import { agentPages } from '../public/screens/agents/places.js';
import { listsNote, teamPage } from '../public/screens/agents/team.js';
import { setKnownModels } from '../public/core/run-profile.js';

setKnownModels([{ names: ['glm'], label: 'GLM-5.3 Flash', runsOn: 'Z.ai', ownHardware: false }, { names: ['kimi'], label: 'Kimi K3', runsOn: 'Moonshot AI', ownHardware: false }]);

const hostile = '"><img src=x onerror=alert(1)>';
const step = fields => ({ team: 'delivery', role: 'builder', name: 'Build', round: 1, writes: true, maxBudgetUsd: 3, harness: 'openhands', model: 'glm', harnesses: [{ key: 'openhands', name: 'OpenHands' }, { key: 'claude-code', name: 'Claude Code' }], models: ['glm', 'kimi'], skills: null, tools: null, ...fields });
const review = step({ role: 'reviewer', name: 'Review', round: 2, writes: false, harnesses: [{ key: 'claude-code', name: 'Claude Code' }], harness: 'claude-code' });
const house = { id: 'ag-000000000001', tenant: 'default', name: 'House builder', version: 1, harness: 'openhands', model: 'glm' };
const careful = { id: 'ag-000000000002', tenant: 'default', name: 'Careful reviewer', version: 3, harness: 'claude-code', model: 'kimi' };
const shop = { id: 'cp-000000000001', name: 'Shop', team: 'delivery', shared: false };
const answer = (fields = {}) => ({ demo: false, tenants: [{ tenant: 'default', mayEdit: true, agents: [house, careful] }], steps: [step(), review], message: '', ...fields });
const on = (role, agent, project = '') => ({ project, team: 'delivery', role, agent });
const placed = (placements = [], fields = {}) => ({ tenants: [{ tenant: 'default', mayEdit: true, placements, projects: [shop], ...fields }], lists: [] });
const everywhere = { tenant: '', project: '', team: '' }, inShop = { ...everywhere, project: shop.id };
const page = fields => teamPage({ answer: answer(), placed: placed(), error: '', place: everywhere, picked: '', said: '', undo: null, busy: false, ...fields });
const seats = (placements, place, fields) => { const at = placed(placements, fields); return seatsOf(answer(), placeOf(answer(), at, place)); };
const options = (html, role) => [...html.split(`data-team-seat="${role}"`)[1].split('</select>')[0].matchAll(/<option value="([^"]*)"( selected)?( disabled)?>([^<]*)/g)].map(([, value, selected, disabled, text]) => [value, text, Boolean(selected), Boolean(disabled)]);

test('a step of a project has who the project chose, else who stands there in every project, else what the Team has', () => {
  const both = [on('builder', house.id), on('reviewer', careful.id), on('builder', careful.id, shop.id), on('reviewer', '', shop.id)];
  assert.deepEqual(seats(both, everywhere).map(seat => seat.agent?.name), ['House builder', 'Careful reviewer']);
  assert.deepEqual(seats(both, inShop).map(seat => [seat.agent?.name, seat.own, seat.above]), [['Careful reviewer', careful.id, house.id], [undefined, '', careful.id]]);
  assert.deepEqual(seats([on('builder', house.id)], inShop).map(seat => [seat.agent?.name, seat.own]), [['House builder', undefined], [undefined, undefined]]);
});

test('only a step after the change is called a check of it, and a model nobody named is not called the same', () => {
  const tests = step({ role: 'tests', name: 'Tests', round: 0, writes: false });
  assert.doesNotMatch(page({ answer: answer({ steps: [tests, step(), review] }), placed: placed([on('reviewer', careful.id)]) }), /use the same model/);
  assert.match(page({ answer: answer({ steps: [tests, step(), review] }) }), /Build and Review use the same model/);
  assert.doesNotMatch(page({ answer: answer({ steps: [step({ model: '' }), { ...review, model: '' }] }) }), /use the same model/);
});

test('the page says which harness and model do each step, where that comes from, and that two steps think with one model', () => {
  const html = page({ placed: placed([on('reviewer', careful.id)]) });
  assert.match(html, /Review<\/h2>[\s\S]*Claude Code[\s\S]*Kimi K3[\s\S]*In every project, unless a project has its own/);
  assert.match(html, /Build<\/h2>[\s\S]*OpenHands[\s\S]*GLM-5\.3 Flash[\s\S]*Nobody chose an agent for this step/);
  assert.doesNotMatch(html, /use the same model/);
  assert.match(page(), /Build and Review use the same model, GLM-5\.3 Flash\./);
  const project = page({ placed: placed([on('reviewer', careful.id), on('builder', house.id, shop.id)]), place: inShop });
  assert.match(project, /Only in Shop[\s\S]*Use no agent of its own[\s\S]*The same as in every project/);
  assert.match(page({ placed: placed([on('reviewer', careful.id), on('reviewer', '', shop.id)]), place: inShop }), /Shop leaves this step to the Team[\s\S]*Use what every project has/);
  assert.deepEqual([teamTitle(null), teamTitle(shop)], ['Team for every project', 'Team for Shop']);
});

test('a step says who goes on when its agent gets stuck, and when nobody can', () => {
  const strong = { ...careful, id: 'ag-000000000003', name: 'Strong builder' }, next = { ...house, whenStuck: strong.id };
  const shown = (fields, agents = [next, strong]) => page({ answer: answer({ tenants: [{ tenant: 'default', mayEdit: true, agents }], steps: [step({ handOver: true, ...fields })] }), placed: placed([on('builder', house.id)]) });
  assert.match(shown(), /When it gets stuck, Strong builder goes on\./);
  assert.match(shown({ models: ['glm'] }), /When it gets stuck, the task waits for you: Strong builder cannot do this step\./);
  for (const html of [shown({ handOver: false }), shown({}, [house, strong]), shown({ harnesses: [] })]) assert.doesNotMatch(html, /When it gets stuck/);
});

test('a step offers who can do it, what holds above it, and shows who cannot without letting anybody choose them', () => {
  assert.deepEqual(options(page(), 'reviewer'), [['follow', 'As the Team has it', true, false], [careful.id, 'Careful reviewer', false, false], [house.id, 'House builder', false, true]]);
  const above = page({ placed: placed([on('reviewer', careful.id)]), place: inShop });
  assert.deepEqual(options(above, 'reviewer').slice(0, 2), [['follow', 'As every project: Careful reviewer', true, false], ['team', 'As the Team has it', false, false]]);
  const gone = page({ placed: placed([on('reviewer', house.id)]) });
  assert.match(gone, /The Team does not offer OpenHands for this step\. Until you choose another agent, the step works as the Team has it\./);
  assert.deepEqual(options(gone, 'reviewer').at(-1), [house.id, 'House builder', true, false]);
});

test('an agent somebody pressed can be put where it fits, and dragging takes the same steps', () => {
  const html = page({ picked: house.id });
  assert.match(html, /aria-pressed="true"><span class="pick-tile-name"><span><strong>House builder/);
  assert.match(html, /data-action="team-put" data-role="builder"/);
  assert.doesNotMatch(html, /data-action="team-put" data-role="reviewer"/);
  assert.match(html, /House builder cannot do this\. The Team does not offer OpenHands for this step\./);
  const [build, reviews] = seats([on('builder', house.id)], everywhere);
  assert.deepEqual([fitsSeat(build, house), fitsSeat(build, careful), fitsSeat(reviews, house), fitsSeat(undefined, house)], [false, true, false, false]);
});

test('Unfold can fill the steps in for somebody who may change them, once the results are read', () => {
  const results = { fewest: 5, agents: [], pairs: [] };
  assert.match(page({ results }), /<select id="team-fill" data-team-fill><option value="" selected>Choose what matters<\/option><option value="safe">Fewest mistakes/);
  assert.match(page(), /id="team-fill" disabled/);
  assert.doesNotMatch(page({ results, placed: placed([], { mayEdit: false }) }) + page({ results, answer: answer({ tenants: [{ tenant: 'default', mayEdit: true, agents: [] }] }) }), /team-fill/);
});

test('a project that several harnesses build has nobody on the step that changes code', () => {
  const html = page({ placed: placed([on('builder', house.id)], { projects: [{ ...shop, shared: true }] }), place: inShop });
  assert.match(html, /Every harness of Shop builds each task/);
  assert.doesNotMatch(html, /data-team-seat="builder"|use the same model/);
  assert.match(html, /data-team-seat="reviewer"/);
});

test('the Lists say whether their tasks get these agents, and why not', () => {
  const list = (name, fields = {}) => ({ id: name, name, project: shop.id, follows: true, text: '', ...fields });
  assert.match(listsNote([list('Website')]), /Tasks of Website get these agents too\./);
  const behind = listsNote([list('Website', { follows: false, text: `Only an administrator changes ${hostile}` }), list('App')]);
  assert.match(behind, /Tasks of Website do not get these agents yet[\s\S]*data-action="team-lists"/);
  assert.doesNotMatch(behind, /<img/);
  assert.equal(listsNote([list('Website', { project: 'cp-000000000009' })], { project: shop }), '');
  assert.match(listsNote(null), /Ploeg does not answer/);
});

test('a change is said below the part of the page it is about, with one way back', () => {
  const steps = [step({ byLabel: true })], parts = about => page({ answer: answer({ steps }), said: 'Somebody does it.', undo: () => {}, about }).split('<section class="section" id="team-lines"');
  const [before, after] = parts('steps');
  assert.match(before, /<div role="status" data-said>.*Somebody does it\..*data-action="team-undo"/);
  assert.match(after, /<div role="status" data-said><\/div>/);
  assert.match(parts('lines')[1], /Somebody does it\..*data-action="team-undo"/);
  assert.doesNotMatch(parts('lines')[0], /team-undo/);
});

test('people who may only look see who does each step and no control', () => {
  const html = page({ placed: placed([on('reviewer', careful.id)], { mayEdit: false }) });
  assert.match(html, /<strong>Careful reviewer<\/strong>/);
  assert.doesNotMatch(html, /<select|data-action="team-(?!reload)|draggable/);
});

test('names are text, a page without steps or agents says what to do, and a change says from when it holds', () => {
  const agents = [{ ...house, name: hostile }];
  const html = page({ answer: answer({ tenants: [{ tenant: 'default', mayEdit: true, agents }] }), placed: placed([on('builder', house.id, shop.id)], { projects: [{ ...shop, name: hostile }] }), place: inShop, picked: house.id, said: hostile });
  assert.doesNotMatch(html, /<img/);
  assert.match(page({ answer: answer({ steps: [], message: 'Ploeg needs an update.' }) }), /Ploeg needs an update\./);
  assert.match(page({ answer: answer({ tenants: [{ tenant: 'default', mayEdit: true, agents: [] }] }) }), /Make an agent first/);
  assert.match(page({ place: { ...everywhere, project: 'cp-0000000000ff' } }), /This project is gone/);
  assert.match(page({ error: 'Down' }), /Could not read who does each step[\s\S]*Down/);
  assert.equal(placedWords({ role: 'reviewer', agent: careful, project: null }), 'Careful reviewer does Review in every project, from the next task. Work that started keeps its agents.');
  assert.equal(placedWords({ role: 'reviewer', agent: null, project: shop }), 'Review works as the Team has it in Shop, from the next task. Work that started keeps its agents.');
});

test('a person with several Teams or Tenants chooses which they look at, and a project of one Team shows that one', () => {
  const steps = [step(), step({ team: 'docs', role: 'writer', name: 'Writer' })];
  const two = { tenants: [...placed([], { projects: [shop, { ...shop, id: 'cp-000000000002', name: 'Docs', team: '' }] }).tenants, { tenant: 'acme', mayEdit: false, placements: [], projects: [] }], lists: [] };
  const html = page({ answer: answer({ steps }), placed: two });
  assert.match(html, /id="team-tenant"[\s\S]*acme[\s\S]*id="team-team"[\s\S]*docs/);
  assert.deepEqual([placeOf(answer({ steps }), two, inShop).teams, placeOf(answer({ steps }), two, { ...inShop, project: 'cp-000000000002', team: 'docs' }).team], [['delivery'], 'docs']);
  assert.match(agentPages('agent-team'), /href="#agents\/team" aria-current="page"/);
});
