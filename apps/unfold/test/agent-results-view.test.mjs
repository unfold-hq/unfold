import test from 'node:test';
import assert from 'node:assert/strict';
import { pairAxes, resultsTitle } from '../public/core/agent-results.js';
import { agentScore, readResults, scoreWords } from '../public/core/agent-scores.js';
import { resultsPage } from '../public/screens/agents/results.js';
import { standingScore } from '../public/screens/agents/team.js';
import { setKnownModels } from '../public/core/run-profile.js';

setKnownModels([{ names: ['glm'], label: 'GLM-5.3 Flash', runsOn: 'Z.ai', ownHardware: false }, { names: ['kimi'], label: 'Kimi K3', runsOn: 'Moonshot AI', ownHardware: false }]);

const hostile = '"><img src=x onerror=alert(1)>';
const claude = { key: 'claude-code', name: 'Claude Code' }, openhands = { key: 'openhands', name: 'OpenHands' };
const step = fields => ({ team: 'delivery', role: 'builder', name: 'Build', round: 1, writes: true, maxBudgetUsd: 3, harness: 'openhands', model: 'glm', harnesses: [openhands, claude], models: ['glm', 'kimi'], skills: null, tools: null, ...fields });
const review = step({ role: 'reviewer', name: 'Review', round: 2, writes: false, harnesses: [claude], harness: 'claude-code' });
const house = { id: 'ag-000000000001', tenant: 'default', name: 'House builder', version: 2, harness: 'openhands', model: 'glm' };
const careful = { id: 'ag-000000000002', tenant: 'default', name: 'Careful reviewer', version: 3, harness: 'claude-code', model: 'kimi' };
const shop = { id: 'cp-000000000001', name: 'Shop', team: 'delivery', shared: false };
const answer = agents => ({ demo: false, tenants: [{ tenant: 'default', mayEdit: true, agents }], steps: [step(), review], message: '' });
const placed = (placements = [], fields = {}) => ({ tenants: [{ tenant: 'default', mayEdit: true, placements, projects: [shop], ...fields }], lists: [] });
const score = (tasks, right, fields = {}) => ({ tasks, right, waiting: 0, seconds: 900, costUsd: 0.4, ...fields });
const ofAgent = (agent, role, version, numbers) => ({ agent: agent.id, role, version, ...numbers }), ofPair = (harness, model, role, numbers) => ({ harness, model, role, ...numbers });
const results = (agents = [], pairs = [], fields = {}) => ({ demo: false, days: 30, fewest: 5, truncated: false, namesAgents: true, agents, pairs, ...fields });
const everywhere = { tenant: '', project: '', team: '' };
const page = ({ agents = [house, careful], ...fields } = {}) => resultsPage({ answer: answer(agents), placed: placed(), results: results(), error: '', place: everywhere, kind: 'agents', look: 'right', step: '', picked: '', said: '', undo: null, busy: false, ...fields });
const squareOf = (html, key) => html.split(`id="result-${key}"`)[1].split('</button>')[0];

test('each agent has a square for each step, with how often it was right and what a task takes', () => {
  const html = page({ results: results([ofAgent(house, 'builder', 2, score(10, 8)), ofAgent(careful, 'builder', 3, score(10, 6)), ofAgent(careful, 'reviewer', 3, score(3, 3))]) });
  assert.match(squareOf(html, `${house.id}.builder`), /Best[\s\S]*8 of 10[\s\S]*rect width="80"[\s\S]*15 min/);
  assert.doesNotMatch(squareOf(html, `${careful.id}.builder`), /Best/);
  assert.match(squareOf(html, `${careful.id}.reviewer`), /Too few[\s\S]*3 of 3 right/);
  assert.match(html, /Cannot do this[\s\S]*The Team does not offer OpenHands for this step\./);
  assert.doesNotMatch(html, /style=/);
});

test('a step before the change shows what it took and says that nothing judges it', () => {
  const unjudged = (done, fields) => score(0, 0, { unjudged: done, ...fields });
  const numbers = readResults(results([ofAgent(house, 'builder', 2, unjudged(7)), ofAgent(careful, 'builder', 3, unjudged(9, { seconds: 60 }))])), key = `${house.id}.builder`;
  const html = page({ results: numbers, picked: key });
  assert.match(squareOf(html, key), /Not judged[\s\S]*15 min, US\$\s0,40/);
  assert.doesNotMatch(squareOf(html, key), /<rect|Best|null|NaN/);
  assert.match(html, /Did 7 tasks\. This step comes before the change, so nothing after it shows whether its work was right\. A task typically takes 15 min/);
  assert.match(squareOf(page({ results: numbers, look: 'time' }), `${careful.id}.builder`), /Fastest[\s\S]*1 min[\s\S]*US\$\s0,40/);
  assert.match(page({ results: readResults(results([ofAgent(house, 'builder', 1, unjudged(9))])), picked: key }), /Version 1: 9 tasks[\s\S]*Version 1 did 9 tasks\./);
  const standing = standingScore(numbers, house, { harness: 'openhands', model: 'glm' }, 'builder');
  assert.match(standing, /Time[\s\S]*Cost/);
  assert.doesNotMatch(standing, /Right first time/);
});

test('time and cost put the lowest first, and an unknown cost is never a cheap one', () => {
  const both = results([ofAgent(house, 'builder', 2, score(10, 8, { seconds: 1800, costUsd: null })), ofAgent(careful, 'builder', 3, score(10, 6, { seconds: 600, costUsd: 1.2 }))]);
  assert.match(squareOf(page({ results: both, look: 'time' }), `${careful.id}.builder`), /Fastest[\s\S]*10 min[\s\S]*rect width="33"/);
  const cost = page({ results: both, look: 'cost' });
  assert.match(squareOf(cost, `${house.id}.builder`), /Not reported/);
  assert.doesNotMatch(cost, /Cheapest/);
});

test('a changed agent starts again, and the page still says how the version before it did', () => {
  const before = ofAgent(house, 'builder', 1, score(9, 7)), numbers = results([before]);
  assert.deepEqual(agentScore(numbers, house, 'builder').before, before);
  const html = page({ results: numbers, picked: `${house.id}.builder` });
  assert.match(squareOf(html, `${house.id}.builder`), /Too early[\s\S]*Version 1: 7 of 9 right/);
  assert.match(html, /No task was judged with this version yet\. Version 1 was right first time in 7 of 9 tasks\./);
});

test('a picked square says it in sentences and lets somebody who may put the agent on the step', () => {
  const numbers = results([ofAgent(careful, 'reviewer', 3, score(12, 11))]), picked = `${careful.id}.reviewer`;
  assert.match(page({ results: numbers, picked }), /Right first time in 11 of 12 tasks\. A task typically takes 15 min and US\$\s0,40 here\.[\s\S]*data-action="result-put"[^>]*>[\s\S]*Use it in every project/);
  assert.match(page({ results: numbers, picked, place: { ...everywhere, project: shop.id } }), /Use it in Shop/);
  assert.doesNotMatch(page({ results: numbers, picked, placed: placed([], { mayEdit: false }) }), /result-put/);
  const used = page({ results: numbers, picked, placed: placed([{ project: '', team: 'delivery', role: 'reviewer', agent: careful.id }]) });
  assert.match(used, /In use[\s\S]*It does this step now in every project\./);
  assert.doesNotMatch(used, /result-put/);
});

test('harness and model are two axes, with what the Team offers and what did work here before', () => {
  const numbers = results([], [ofPair('openhands', 'glm', 'builder', score(11, 8)), ofPair('opencode', 'old', 'builder', score(6, 2))]);
  assert.deepEqual(pairAxes(numbers, step()), { harnesses: ['openhands', 'claude-code', 'opencode'], models: ['glm', 'kimi', 'old'] });
  const html = page({ results: numbers, kind: 'pairs', picked: 'claude-code.kimi' });
  assert.match(html, /Harness<\/span><strong>OpenHands[\s\S]*Model|Model<\/span><strong>GLM-5\.3 Flash/);
  assert.match(squareOf(html, 'openhands.glm'), /In use[\s\S]*8 of 11/);
  assert.match(html, /Nobody tried this here yet\. Careful reviewer uses them\.[\s\S]*href="#agents\/ag-000000000002"/);
  assert.match(page({ results: numbers, kind: 'pairs', picked: 'claude-code.glm' }), /href="#agents\/new\/claude-code\/glm"/);
  assert.doesNotMatch(page({ results: numbers, kind: 'pairs', picked: 'opencode.old' }), /#agents\/new\//);
});

test('a step says how it goes with who stands there, and with its harness and model while the agent has too few tasks', () => {
  const pair = { harness: 'openhands', model: 'glm' }, both = results([ofAgent(house, 'builder', 2, score(2, 2))], [ofPair('openhands', 'glm', 'builder', score(11, 8))]);
  assert.match(standingScore(both, house, pair, 'builder'), /8 of 11[\s\S]*This is OpenHands with GLM-5\.3 Flash, whoever used them: House builder has too few tasks yet\./);
  assert.doesNotMatch(standingScore(both, null, pair, 'builder'), /whoever used them/);
  assert.match(standingScore(results([ofAgent(house, 'builder', 2, score(6, 5))]), house, pair, 'builder'), /5 of 6/);
  assert.deepEqual([standingScore(results(), house, pair, 'builder'), standingScore(null, house, pair, 'builder')], ['', '']);
});

test('work that is not judged yet, too few tasks and missing numbers are said as they are', () => {
  const words = (fields, before = null) => scoreWords(score(0, 0, fields), { before, fewest: 5 });
  assert.equal(words({ waiting: 2 }), 'No task was judged yet. 2 tasks wait for the next step or the merge.');
  assert.equal(words({}), 'Nobody tried this here yet.');
  assert.equal(scoreWords(score(1, 1, { seconds: null, costUsd: null }), { fewest: 5 }), 'Right first time in 1 of 1 task. That is too few to say much: wait for 5.');
  assert.match(page({ results: results([], [], { truncated: true }) }), /the oldest is left out/);
  const older = results([], [], { namesAgents: false });
  assert.match(page({ results: older }), /Your Ploeg does not say yet which agent did a step/);
  assert.doesNotMatch(page({ results: older, kind: 'pairs' }) + page(), /does not say yet/);
});

test('without agents, steps or an answer the page says what to do, and a name never becomes markup', () => {
  assert.match(page({ agents: [] }), /You have no agents yet[\s\S]*#agents\/new/);
  assert.match(page({ error: hostile }), /Could not read the results[\s\S]*results-reload/);
  assert.match(page({ place: { ...everywhere, project: 'cp-000000000009' } }), /This project is gone/);
  const html = page({ agents: [{ ...house, name: hostile }], picked: `${house.id}.builder`, results: results([], [ofPair(hostile, hostile, 'builder', score(6, 2))]) }) + page({ kind: 'pairs', results: results([], [ofPair(hostile, hostile, 'builder', score(6, 2))]), error: '' });
  assert.doesNotMatch(html, /<img/);
  assert.deepEqual([resultsTitle(null), resultsTitle(shop)], ['Results for every project', 'Results for Shop']);
});
