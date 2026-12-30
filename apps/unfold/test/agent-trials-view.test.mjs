import test from 'node:test';
import assert from 'node:assert/strict';
import { placeOf, seatsOf } from '../public/core/agent-team.js';
import { resultsPage } from '../public/screens/agents/results.js';
import { teamPage } from '../public/screens/agents/team.js';
import { stepPickers } from '../public/screens/start-work/who.js';
import { trialWords } from '../public/core/agent-trials.js';
import { setKnownModels } from '../public/core/run-profile.js';

setKnownModels([{ names: ['glm'], label: 'GLM-5.3 Flash', runsOn: 'Z.ai', ownHardware: false }]);

const harnesses = [{ key: 'openhands', name: 'OpenHands' }];
const step = fields => ({ team: 'delivery', role: 'builder', name: 'Build', round: 1, writes: true, maxBudgetUsd: 3, harness: 'openhands', model: 'glm', harnesses, models: ['glm'], skills: null, tools: null, trials: true, ...fields });
const review = step({ role: 'reviewer', name: 'Review', round: 2, writes: false });
const agent = (id, name, harness = 'openhands') => ({ id: `ag-00000000000${id}`, tenant: 'default', name, version: 1, harness, model: 'glm' });
const house = agent(1, 'House builder'), strong = agent(2, 'Strong <b>builder</b>'), codex = agent(3, 'Codex one', 'codex');
const shop = { id: 'cp-000000000001', name: 'Shop', team: 'delivery', shared: false };
const trial = (role, who, project = '', id = 'tr-000000000001') => ({ id, project, team: 'delivery', role, agent: who.id, tasks: 5, startedAt: '2026-12-29T10:00:00Z' });
const count = (tasks, fields = {}) => ({ trial: 'tr-000000000001', tasks, compared: 0, same: 0, merged: 0, ...fields });
const results = (...trials) => ({ demo: false, days: 30, fewest: 5, truncated: false, namesAgents: true, agents: [], pairs: [], trials });
const answer = steps => ({ demo: false, tenants: [{ tenant: 'default', mayEdit: true, agents: [house, strong, codex] }], steps: steps ?? [step(), review], message: '' });
const placed = (trials = [], placements = [{ project: '', team: 'delivery', role: 'builder', agent: house.id }], fields = {}) => ({ tenants: [{ tenant: 'default', mayEdit: true, placements, trials, projects: [shop], ...fields }], lists: [] });
const page = ({ trials, placements, fields, project = '', steps, ...rest } = {}) => teamPage({ answer: answer(steps), placed: placed(trials, placements, fields), results: null, error: '', place: { tenant: '', project, team: '' }, picked: '', said: '', undo: null, busy: false, ...rest });
const part = html => html.split('<div data-trial>')[1]?.split('</li>')[0] ?? '';
const text = html => html.replaceAll(/<[^>]+>/g, ' ').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll(/\s+/g, ' ').trim();

test('an agent somebody picked can be put on a step or tried next to who does it', () => {
  const picked = page({ picked: strong.id });
  assert.equal([...picked.matchAll(/data-action="team-try"/g)].length, 2);
  assert.match(text(picked), /Put Strong <b>builder<\/b> here Try it next to House builder/);
  assert.match(text(picked), /Try it next to the Team’s own/);
  assert.doesNotMatch(picked, /Strong <b>/);
  assert.equal([...page({ picked: strong.id, trials: [trial('builder', strong)] }).matchAll(/data-action="team-try"/g)].length, 1, 'one trial on a step');
  assert.doesNotMatch(page({ picked: codex.id }), /team-try/, 'not on a step it cannot do');
  assert.doesNotMatch(page({ picked: strong.id, steps: [step({ trials: false })] }), /team-try/, 'not with a Ploeg that cannot');
  const uncapped = page({ picked: strong.id, steps: [{ ...review, maxBudgetUsd: null }] });
  assert.doesNotMatch(uncapped, /team-try/);
  assert.match(uncapped, /no limit on what this step may cost/);
});

test('a trial says what it does, how far it is and what it costs, and ends with a choice', () => {
  const builds = (...counts) => text(part(page({ trials: [trial('builder', strong)], results: counts.length ? results(...counts) : null })));
  assert.match(builds(), /On trial: Strong <b>builder<\/b> also builds the next 5 tasks\. You merge the best one\. Each of them is a second version, with its own cost\. Stop$/);
  assert.match(builds(count(2, { merged: 1 })), /also builds 5 tasks, 2 so far\. You merge the best one\. You merged its version once\./);
  assert.match(builds(count(5, { merged: 3 })), /On trial: Strong <b>builder<\/b> built 5 tasks too\. You merged its version 3 times\. Put Strong <b>builder<\/b> here Close$/);
  const reads = (...counts) => text(part(page({ trials: [trial('reviewer', strong)], results: results(...counts) })));
  assert.match(reads(), /also reviews the next 5 tasks\. Its verdict is kept, and does not count\. Each of them costs this step twice\. Stop$/);
  assert.match(reads(count(3, { compared: 2, same: 1 })), /also reviews 5 tasks, 3 so far\. .* Its verdict was the same in 1 of 2\./);
  assert.match(reads(count(6, { compared: 6, same: 6 })), /reviewed 5 tasks too\. Its verdict was the same in 6 of 6\./);
  assert.match(trialWords({ agent: { name: 'One' }, tasks: 5 }, { name: 'Tests', writes: false }, null), /^One also does Tests for the next 5 tasks\./);
});

test('a project shows the trial of every project where it chose nobody itself, and stops only its own', () => {
  const [seat] = seatsOf(answer(), placeOf(answer(), placed([trial('builder', strong)]), { tenant: '', project: shop.id, team: '' }));
  assert.deepEqual([seat.trial.agent.name, seat.trial.here], [strong.name, false]);
  const inShop = fields => part(page({ project: shop.id, trials: [trial('builder', strong)], ...fields }));
  assert.match(inShop(), /Tried in <a href="#agents\/team">every project<\/a>/);
  assert.doesNotMatch(inShop(), /team-trial-stop/);
  assert.equal(inShop({ placements: [{ project: shop.id, team: 'delivery', role: 'builder', agent: '' }] }), '', 'the project chose for itself');
  assert.match(inShop({ trials: [trial('builder', strong), trial('builder', house, shop.id, 'tr-000000000002')], placements: [] }), /House builder also builds[^]*team-trial-stop/);
  assert.equal(inShop({ fields: { projects: [{ ...shop, shared: true }] } }), '', 'several harnesses build each task there');
  assert.equal(part(page({ trials: [trial('builder', house)] })), '', 'nobody is tried next to itself');
  assert.doesNotMatch(part(page({ trials: [trial('builder', strong)], fields: { mayEdit: false } })), /<button/);
  assert.match(part(page({ trials: [trial('builder', codex)] })), /Codex one is not tried now\. The Team does not offer/);
});

test('the results show who is on trial and what came of it', () => {
  const squares = (picked, ...counts) => resultsPage({ answer: answer(), placed: placed([trial('reviewer', strong)]), results: results(...counts), error: '', place: { tenant: '', project: '', team: '' }, kind: 'agents', look: 'right', step: '', picked, said: '', undo: null, busy: false });
  assert.match(text(squares('', count(2))), /On trial Too early Did 2 of 5 tasks/);
  assert.match(text(squares('', count(5, { compared: 5, same: 4 }))), /On trial Same verdict 4 of 5/);
  assert.match(text(squares(`${strong.id}.reviewer`, count(2, { compared: 2, same: 2 }))), /On trial: Strong <b>builder<\/b> also reviews 5 tasks, 2 so far\. Its verdict is kept, and does not count\. Its verdict was the same in 2 of 2\./);
  assert.doesNotMatch(squares(`${strong.id}.reviewer`, count(2)), /Nobody tried/);
  assert.match(squares(`${strong.id}.reviewer`), /Nobody tried this here yet/);
});

test('the start form says who is tried on this task too, while the usual agent does the step', () => {
  const agents = [house, strong].map(entry => ({ ...entry, targets: ['shop'] })), team = { steps: [step(), review] };
  const form = fields => stepPickers({ team, agents, chosen: [{ role: 'builder', agent: house.id }], target: 'shop', standing: [{ role: 'builder', agent: house.id }], trying: [{ role: 'builder', agent: strong.id, tasks: 5 }, { role: 'reviewer', agent: strong.id, tasks: 5 }], ...fields });
  assert.match(text(form()), /on trial here\. Until it had its 5 tasks, it does this step of yours too, as a second version with its own cost\./);
  assert.match(text(form()), /it does this step of yours too, and its verdict does not count\./);
  assert.doesNotMatch(text(form({ chosen: [] })), /second version/, 'the person left the step to the Team');
  assert.doesNotMatch(text(form({ builders: ['openhands'] })), /second version/, 'the person named the harness');
  assert.doesNotMatch(form(), /<b>/);
});
