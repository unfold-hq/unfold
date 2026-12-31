import test from 'node:test';
import assert from 'node:assert/strict';
import { agentBody, agentDraft, agentFits, agentProblems, copiedDraft, isChanged, offeredParts, stuckWords, withPart } from '../public/core/agent-bench.js';
import { agentsPage } from '../public/screens/agents/agents.js';
import { benchPart } from '../public/screens/agents/bench.js';
import { agentTruth, harnessFacts, harnessesNotOffered, modelFacts } from '../public/core/harnesses.js';
import { setKnownModels } from '../public/core/run-profile.js';
import { buildsAlone, chosenSteps } from '../public/core/start-steps.js';
import { stepPickers } from '../public/screens/start-work/who.js';
import { chosenWorkers, requestFor, startBody } from '../public/core/start-work.js';
import { statusFacts } from '../public/screens/work/figures.js';
import { startWorkFacts } from '../public/screens/start-work/sheet.js';

const hostile = '"><img src=x onerror=alert(1)>';
const known = [{ names: ['glm-5.3-flash'], label: 'GLM-5.3 Flash', runsOn: 'Z.ai', ownHardware: false }, { names: ['qwen3.8-27b'], label: 'Qwen3.8 27B', runsOn: 'the office server', ownHardware: true }, { names: ['fast'], label: 'House model', runsOn: 'Z.ai', ownHardware: false }];
const money = { id: 'money', key: 'money', name: 'Money and rounding', contents: ['whole-cents', 'tax-per-line'] };
const style = { id: 'style', key: 'style', name: 'House style', contents: [] };
const build = { team: 'delivery', role: 'builder', name: 'Build', round: 1, writes: true, maxBudgetUsd: 3, harness: 'openhands', model: 'glm-5.3-flash', harnesses: [{ key: 'openhands', name: 'OpenHands' }, { key: 'claude-code', name: 'Claude Code' }], models: ['glm-5.3-flash', 'qwen3.8-27b'], skills: [money, style], tools: null };
const review = { ...build, role: 'reviewer', name: 'Review', round: 2, writes: false, harness: 'claude-code', harnesses: [{ key: 'claude-code', name: 'Claude Code' }], skills: [money] };
const agent = fields => ({ id: 'ag-0123456789ab', tenant: 'default', name: 'House builder', version: 2, harness: 'openhands', model: 'glm-5.3-flash', instructions: 'Keep it small.', skills: ['money'], tools: null, maxBudgetUsd: 2.5, maxMinutes: 60, createdAt: '2026-12-29T10:00:00Z', createdBy: 'Sam', updatedAt: '2026-12-29T11:00:00Z', updatedBy: 'Robin', ...fields });
const answer = (agents = [agent()], rest = {}) => ({ demo: false, tenants: [{ tenant: 'default', mayEdit: true, agents }], steps: [build, review], message: '', ...rest });
const page = (fields = {}) => agentsPage({ answer: answer(), error: '', chosen: '', agent: agent(), draft: agentDraft(agent(), [build]), changed: false, drafts: new Map(), part: 'harness', said: '', busy: false, ...fields });

test('every harness says that it is a program, who makes it and that the model is another choice', () => {
  setKnownModels(known);
  for (const key of ['openhands', 'acp/opencode', 'claude-code', 'acp/codex', 'acp/qwen-code', 'acp/pi']) {
    const { name, by, text, short } = harnessFacts(key);
    assert.ok(name && by && text && short.length === 2, key);
  }
  assert.match(harnessFacts('claude-code').text, /Here it uses the model you choose, which can be another one\./);
  assert.deepEqual(harnessFacts('house-agent'), { key: 'house-agent', name: 'house-agent', short: 'HO', by: 'Added by your installation', text: 'Runs an agent that your administrator set up.' });
  assert.deepEqual(harnessesNotOffered(['openhands', 'claude-code']).map(({ name }) => name), ['OpenCode', 'Codex', 'Qwen Code', 'Pi']);
});

test('an agent says who does the work and who does the thinking, and whether the model is of the maker of the harness', () => {
  setKnownModels(known);
  assert.equal(agentTruth({ harness: 'claude-code', model: 'glm-5.3-flash' }), 'Claude Code does the work and GLM-5.3 Flash does the thinking. No Claude model is used.');
  assert.equal(agentTruth({ harness: 'claude-code', model: 'claude-sonnet-5-6' }), 'Claude Code does the work and Claude Sonnet 5.6 does the thinking. This agent does use a Claude model.');
  assert.equal(agentTruth({ harness: 'acp/codex', model: 'fast' }), 'Codex does the work and House model does the thinking.', 'a model Unfold cannot place is not said to be another one');
  assert.equal(agentTruth({ harness: 'openhands', model: 'glm-5.3-flash' }), 'OpenHands does the work and GLM-5.3 Flash does the thinking.');
  assert.equal(agentTruth({ harness: 'claude-code', model: '' }), 'Claude Code does the work. Each step keeps the model its Team gives it.');
  assert.deepEqual([modelFacts('qwen3.8-27b').by, modelFacts('qwen3.8-27b').text, modelFacts('other').text], ['Runs on the office server', 'Your own hardware does the thinking.', 'Runs where your model gateway sends it.']);
});

test('the bench offers what the steps of the Teams have, each once', () => {
  const offered = offeredParts([build, review]);
  assert.deepEqual([offered.harness, offered.model, offered.skills.map(({ id }) => id), offered.tools], [['openhands', 'claude-code'], ['', 'glm-5.3-flash', 'qwen3.8-27b'], ['money', 'style'], []]);
  const harness = benchPart({ part: 'harness', draft: agentDraft(agent({ harness: 'acp/pi' }), []), steps: [build] });
  assert.match(harness, /data-key="acp\/pi" aria-pressed="true"[\s\S]*data-key="openhands" aria-pressed="false"/, 'a harness no Team offers any more stays visible');
  assert.match(harness, /Harnesses your Teams do not offer[\s\S]*These are harnesses too, not models[\s\S]*OpenCode/);
  assert.match(benchPart({ part: 'model', draft: agentDraft(null, [build]), steps: [build] }), /data-key="" aria-pressed="true"[\s\S]*The step’s own model/);
  assert.match(benchPart({ part: 'skills', draft: agentDraft(agent(), [build]), steps: [build] }), /data-key="money" aria-pressed="true"[\s\S]*2 skills: whole-cents and tax-per-line\./);
  assert.match(benchPart({ part: 'tools', draft: agentDraft(agent(), [build]), steps: [build] }), /no tools to choose from/);
  const rules = benchPart({ part: 'rules', draft: { ...agentDraft(agent(), [build]), instructions: `</textarea>${hostile}` }, steps: [build] });
  assert.doesNotMatch(rules, /<img/);
});

test('a part goes into a draft once, a skill can go out again, and a drop never takes it out', () => {
  const draft = agentDraft(agent({ skills: null }), [build]);
  assert.equal(withPart(draft, 'harness', 'claude-code').harness, 'claude-code');
  assert.deepEqual(withPart(draft, 'skills', 'money').skills, ['money']);
  assert.deepEqual(withPart(withPart(draft, 'skills', 'money'), 'skills', 'money').skills, []);
  assert.deepEqual(withPart(withPart(draft, 'skills', 'money'), 'skills', 'money', { keep: true }).skills, ['money']);
  assert.equal(isChanged(withPart(draft, 'model', draft.model), draft), false);
  assert.deepEqual([copiedDraft(draft).id, copiedDraft(draft).name], ['', 'House builder copy']);
});

test('a draft is sent as Unfold reads it, and says what is wrong with it first', () => {
  const draft = agentDraft(agent(), [build]);
  assert.deepEqual(agentBody(draft, agent()), { updatedAt: '2026-12-29T11:00:00Z', name: 'House builder', harness: 'openhands', model: 'glm-5.3-flash', skills: ['money'], tools: null, instructions: 'Keep it small.', maxBudgetUsd: 2.5, maxMinutes: 60, whenStuck: '' });
  const fresh = agentDraft(null, [review, build], 'default');
  assert.deepEqual([fresh.harness, fresh.model, agentBody(fresh, null).tenant, agentBody(fresh, null).maxBudgetUsd], ['openhands', '', 'default', null], 'a new agent starts from the step that changes code');
  assert.deepEqual(Object.values(agentProblems(draft)), ['', '', '']);
  const wrong = agentProblems({ ...draft, name: ' ', maxBudgetUsd: '0', maxMinutes: '4' });
  assert.match(Object.values(wrong).join(' '), /Give the agent a name\. Write an amount of at least 0\.10, or leave it empty\. Write whole minutes from 5 to 1440, or leave it empty\./);
});

test('an agent says which steps it can do, or why none takes it', () => {
  assert.equal(agentFits({ harness: 'claude-code', model: '' }, [build, review, { ...review, team: 'web' }]).text, 'It can do Build and Review in delivery and Review in web.');
  assert.deepEqual(agentFits({ harness: 'acp/pi', model: '' }, [build]), { fits: false, text: 'No step takes this agent. The Team does not offer Pi for this step.' });
  assert.deepEqual(agentFits({ harness: 'acp/pi', model: '' }, []), { fits: false, text: '' });
});

test('the screen names the harness and the model of every agent and marks what is not saved', () => {
  setKnownModels(known);
  const second = agent({ id: 'ag-ffffffffffff', name: 'Reviewer', harness: 'acp/pi', model: '' });
  const shown = page({ answer: answer([agent(), second]), drafts: new Map([['ag-0123456789ab', {}]]), changed: true });
  assert.match(shown, /Harness<\/span>[\s\S]*OpenHands[\s\S]*Model<\/span>[\s\S]*GLM-5\.3 Flash[\s\S]*Reviewer[\s\S]*No step takes it/);
  assert.match(shown, /House builder[\s\S]*Not saved yet[\s\S]*Reviewer/);
  assert.match(shown, /id="agent-row-ag-0123456789ab" aria-current="true"/);
  assert.match(shown, /data-action="agent-undo"/);
  assert.match(shown, /Version 2 · changed by Robin/);
  assert.doesNotMatch(page({ answer: answer([agent({ name: hostile, updatedBy: hostile })]), agent: agent({ name: hostile, updatedBy: hostile }), draft: agentDraft(agent({ name: hostile }), []) }), /<img/);
});

test('a person chooses who goes on when an agent gets stuck, and reads what that costs and where it does not hold', () => {
  const steps = [build, review].map(step => ({ ...step, handOver: true })), strong = agent({ id: 'ag-00000000000b', name: `Strong ${hostile}`, harness: 'claude-code' });
  const chosen = { ...agentDraft(agent({ harness: 'claude-code' }), steps), whenStuck: strong.id }, form = (draft, others = [strong]) => benchPart({ part: 'rules', draft, steps, others });
  assert.match(form(agentDraft(agent(), steps)), /<option value="" selected>Ask me<\/option><option value="ag-00000000000b">Hand over to Strong &quot;[\s\S]*The task stops and waits for you\./);
  assert.match(form(chosen), /<option value="ag-00000000000b" selected>/);
  assert.doesNotMatch(form(chosen), /<img/);
  assert.equal(stuckWords(chosen, steps, [{ ...strong, name: 'Strong' }]), 'Strong goes on once, on the same branch, and that costs another step. When that one gets stuck too, the task waits for you.');
  assert.match(stuckWords(chosen, steps, [{ ...strong, name: 'Strong', harness: 'openhands' }]), /Strong cannot do Review, so there the task waits for you at once\.$/);
  assert.doesNotMatch(form(chosen, []), /When it gets stuck/, 'there is nobody else to choose');
  assert.doesNotMatch(benchPart({ part: 'rules', draft: chosen, steps: [build, review], others: [strong] }), /When it gets stuck/, 'an older Ploeg cannot hand over');
  const both = answer([agent({ whenStuck: strong.id }), strong], { steps });
  assert.match(page({ answer: both, part: 'rules' }), /Hand over to Strong/);
  assert.doesNotMatch(page({ answer: both, part: 'rules' }), /Hand over to House builder/);
  assert.match(page({ answer: { ...both, tenants: [{ ...both.tenants[0], mayEdit: false }] }, agent: both.tenants[0].agents[0], draft: agentDraft(both.tenants[0].agents[0], steps) }), /<dt>When it gets stuck<\/dt><dd>Strong [^<]* goes on<\/dd>/);
});

test('who may not change agents reads them, and an empty list says who makes one', () => {
  const reader = { ...answer(), tenants: [{ tenant: 'default', mayEdit: false, agents: [agent()] }] };
  const shown = page({ answer: reader });
  assert.doesNotMatch(shown, /<form|data-action="agent-use"|New agent/);
  assert.match(shown, /Keep it small\.[\s\S]*Your account can look and not change/);
  assert.match(page({ answer: { ...reader, tenants: [{ ...reader.tenants[0], agents: [] }] }, agent: null, draft: null }), /No agents yet[\s\S]*An operator or administrator makes one here/);
  assert.match(page({ answer: answer([]), agent: null, chosen: 'new', draft: agentDraft(null, [build]) }), /Make the agent/);
  assert.match(page({ answer: answer([]), agent: null, chosen: 'ag-0123456789ab' }), /This agent is gone/);
  assert.match(page({ answer: answer([agent()], { steps: [], message: 'This Ploeg cannot put an agent on a step yet.' }) }), /No step can take an agent yet[\s\S]*This Ploeg cannot/);
  assert.match(page({ error: 'Ploeg is gone.' }), /Could not read the agents[\s\S]*agents-reload/);
});

const team = { id: 'delivery', roles: ['builder', 'reviewer'], steps: [build, review], agents: { own: ['OpenHands'], choices: [{ key: 'claude-code', name: 'Claude Code', keeps: [] }], most: 2 } };
const offered = [{ id: 'ag-1', version: 2, name: 'House builder', harness: 'openhands', model: '', targets: ['shop'] }, { id: 'ag-2', version: 1, name: 'Reviewer', harness: 'claude-code', model: 'glm-5.3-flash', targets: ['shop'] }];
const options = { teams: [team], targets: [{ key: 'shop', repository: 'example/webshop', baseBranch: 'main' }], projects: [], agents: offered, message: '' };
const draft = fields => ({ brief: 'Round once.', title: 'Round once', project: null, team: '', target: '', agents: null, steps: {}, files: [], ...fields });

test('starting work offers every step the agents that can do it, and names the two that share a model', () => {
  setKnownModels(known);
  const shown = startWorkFacts({ options, draft: draft({ steps: { builder: 'ag-1', reviewer: 'ag-2' } }) });
  assert.match(shown, /Who does each step[\s\S]*Build<[\s\S]*Default: OpenHands with GLM-5\.3 Flash[\s\S]*value="ag-1" selected>House builder: OpenHands with GLM-5\.3 Flash[\s\S]*Changes code\./);
  assert.match(shown, /Review<[\s\S]*value="ag-2" selected>Reviewer: Claude Code with GLM-5\.3 Flash[\s\S]*Cannot do this step[\s\S]*value="ag-1" disabled[\s\S]*Only reads\./);
  assert.match(shown, /House builder does Build and Reviewer does Review\. Build and Review use the same model, GLM-5\.3 Flash\./);
  assert.doesNotMatch(shown, /start-work-agent/, 'an agent that builds leaves no other harness to choose');
  assert.match(startWorkFacts({ options: { ...options, agents: [] }, draft: draft() }), /href="#agents\/new">Make an agent/);
  assert.doesNotMatch(startWorkFacts({ options: { ...options, teams: [{ ...team, steps: undefined }] }, draft: draft() }), /Who does each step/, 'an older Ploeg takes no agent on a step');
});

test('a start sends the agents a person sees, and one that is gone, unfit or elsewhere is left out', () => {
  const where = { team: 'delivery', target: 'shop' }, steps = { builder: 'ag-1', reviewer: 'ag-2' };
  const workers = chosenWorkers(options, draft({ steps }), where, null);
  const placed = [{ role: 'builder', agent: 'ag-1', version: 2 }, { role: 'reviewer', agent: 'ag-2', version: 1 }];
  assert.deepEqual(workers, { builders: [''], steps: placed, overrules: false, computerStep: null, runsOn: '' });
  const body = startBody(draft({ steps }), where, null, workers.builders, workers.steps);
  assert.deepEqual([body.steps, 'agent' in body, 'versions' in body], [placed, false, false]);
  assert.equal('steps' in startBody(draft(), where, null), false);
  const first = requestFor(null, body, () => 'one');
  assert.equal(requestFor(first, { ...body, steps: [placed[0]] }, () => 'two').id, 'two', 'another agent is another request');
  assert.deepEqual(chosenSteps(team, offered, { steps: { builder: 'gone', reviewer: 'ag-1' } }, 'shop'), []);
  assert.deepEqual(chosenSteps(team, offered, { steps }, 'elsewhere'), []);
  assert.equal(buildsAlone(team, [placed[1]]), false);
});

test('a start takes the agents that stand on the steps, until the person chooses', () => {
  const where = { team: 'delivery', target: 'shop' };
  const standing = { delivery: [{ role: 'builder', agent: 'ag-1', version: 2 }, { role: 'reviewer', agent: 'ag-2', version: 1 }] };
  const project = { id: 'cp-1', team: 'delivery', agent: '', versions: [], targets: ['shop'], revision: 'r1', standing };
  const sent = (fields, from = project) => { const workers = chosenWorkers(options, draft(fields), where, from); const body = startBody(draft(fields), where, from, workers.builders, workers.steps, workers.overrules); return [body.steps?.map(({ role, agent }) => `${role} ${agent}`), body.agent, body.versions]; };
  assert.deepEqual(sent({}), [['builder ag-1', 'reviewer ag-2'], undefined, undefined]);
  assert.deepEqual(sent({ steps: { builder: '' } }), [['reviewer ag-2'], undefined, undefined], 'the person leaves Build to the Team');
  assert.deepEqual(sent({ steps: { builder: '', reviewer: '' } }), [[], undefined, undefined], 'a start says so when nobody does a step, or the ones that stand there would');
  assert.deepEqual(sent({}, { ...project, versions: ['claude-code'] }), [['reviewer ag-2'], undefined, ['claude-code']], 'several harnesses of the project build it');
  assert.deepEqual(chosenWorkers({ ...options, standing }, draft(), where, null).steps.length, 2, 'work outside a project has the agents of every project');
  assert.deepEqual(sent({}, { ...project, standing: {} }), [undefined, undefined, undefined]);
});

test('several harnesses each build the task, so only the steps that read take an agent', () => {
  const where = { team: 'delivery', target: 'shop' };
  const several = draft({ agents: ['', 'claude-code'], steps: { builder: 'ag-1', reviewer: 'ag-2' } });
  assert.deepEqual(chosenWorkers(options, several, where, null), { builders: ['', 'claude-code'], steps: [{ role: 'reviewer', agent: 'ag-2', version: 1 }], overrules: false, computerStep: null, runsOn: '' });
  assert.match(stepPickers({ team, agents: offered, chosen: [], target: 'shop', builders: ['', 'claude-code'] }), /Build: each harness you ticked does this step itself\.[\s\S]*data-start-step="reviewer"/);
  assert.match(stepPickers({ team, agents: offered, chosen: [], target: 'shop', builders: ['claude-code'] }), /Default: Claude Code with/, 'the default follows the harness of the whole task');
});

test('a Work Item says which agent somebody put on a step, and nothing when nobody did', () => {
  setKnownModels(known);
  const detail = roles => ({ demo: false, item: { id: '7', state: 'queued', ...(roles ? { roles } : {}) }, runs: [], shifts: [] });
  const fact = roles => statusFacts(detail(roles), null).find(({ id }) => id === 'agents').facts.find(({ label }) => label === 'Chosen for the steps');
  const shown = fact([{ role: 'builder', harness: 'claude-code', model: 'glm-5.3-flash', agent: { id: 'ag-0123456789ab', version: 2, name: `House ${hostile}` } }, { role: 'reviewer', harness: 'acp/pi', model: null, agent: null }]);
  assert.match(shown.meansHtml, /Build: <a href="#agents\/ag-0123456789ab">House [\s\S]*\(Claude Code with GLM-5\.3 Flash\)[\s\S]*Review: Pi/);
  assert.doesNotMatch(shown.meansHtml, /<img/);
  assert.equal(fact(), undefined);
});
