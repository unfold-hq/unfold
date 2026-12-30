import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentBuild } from '../public/components/agent-build.js';
import { openedSkills, skillUse } from '../public/core/opened-skills.js';
import { openAgent, workAgents } from '../public/core/work-agents.js';
import { workSteps } from '../public/core/work-steps.js';
import { fixtureEquipment, scenarios } from '../public/live/fixtures.js';
import { stepRows } from '../public/screens/work/steps.js';
import { byId, words } from './markup-support.mjs';

const call = (seq, title, input = '', extra = {}) => ({ seq, at: '2026-12-30T10:00:00Z', kind: 'tool_call', toolCallId: `c${seq}`, title, toolKind: 'other', status: 'completed', input, paths: [], clipped: false, ...extra });
const transcript = (entries, data = {}) => ({ entries, trimmed: false, data: { available: true, hasMore: false, ...data } });
const given = names => names.map(name => ({ name, source: 'repository' }));
const use = (entries, names = ['forms', 'mail', 'testing']) => skillUse(given(names), transcript(entries));

test('each harness opens a skill in its own way, and all of them count', () => {
  assert.deepEqual(use([call(1, 'Skill', '{"skill":"webgrip:testing"}')]), { opened: ['testing'], closed: ['forms', 'mail'] });
  assert.deepEqual(use([call(1, 'skill', '{"name":"mail"}')]).opened, ['mail']);
  assert.deepEqual(use([call(1, 'Skill', 'forms')]).opened, ['forms']);
  assert.deepEqual(use([call(1, 'terminal', '{"kind":"InvokeSkillAction","name":"forms"}')]).opened, ['forms']);
  assert.deepEqual(use([call(1, 'Read', '', { paths: ['/work/shop/.claude/skills/mail/SKILL.md'] })]).opened, ['mail']);
  assert.deepEqual(use([call(1, 'cat .agents/skills/testing/SKILL.md | head -40')]).opened, ['testing']);
});

test('a skill counts once, a failed call and other work do not count', () => {
  assert.deepEqual(use([call(1, 'Skill', 'forms'), call(2, 'Read', '', { paths: ['skills/Forms/SKILL.md'] })]).opened, ['Forms']);
  assert.deepEqual(use([call(1, 'Skill', 'forms', { status: 'failed' }), call(2, 'Read', '', { paths: ['docs/forms.md'] }), call(3, 'npm test')]), { opened: [], closed: ['forms', 'mail', 'testing'] });
  assert.deepEqual(openedSkills([]), []);
});

test('nobody says what was opened while the transcript is missing or incomplete', () => {
  for (const unread of [null, undefined, { entries: [], trimmed: false, data: null }, transcript([], { available: false }), transcript([], { hasMore: true }), { ...transcript([]), trimmed: true }]) assert.equal(skillUse(given(['forms']), unread), null);
});

function builder(names, skillUse, status = 'done') {
  const { detail, now } = scenarios.firstTry.input();
  const run = { ...detail.runs[0], harness: 'claude-code', configuredModel: 'claude-sonnet-5-6', equipment: { ...fixtureEquipment, skills: given(names) } };
  const changed = { ...detail, demo: false, runs: [run] };
  const agent = { ...openAgent(workAgents(workSteps(changed, null, now).steps, changed)), status, skillUse };
  return { changed, now, html: agentBuild(agent, { id: 'work-agent', now }) };
}

test('a long list of skills opens in place, and nothing is only a number', () => {
  const names = Array.from({ length: 20 }, (_, index) => `skill-${index + 1}`);
  const { html } = builder(names, null);
  const rest = byId(html, 'work-agent-1-skills');
  assert.match(rest, /^<details class="agent-build-rest"/);
  assert.match(words(rest), /^Show \d+ more /);
  for (const name of names) assert.match(html, new RegExp(`>${name.replace('-', ' ')}<`, 'i'));
});

test('the harness says which skills the agent opened, with the others one press away', () => {
  assert.match(words(builder(['forms', 'mail', 'testing'], { opened: ['forms'], closed: ['mail', 'testing'] }).html), /Skills Opened 1 of 3 Forms Show the 2 it did not open Mail Testing/);
  assert.match(words(builder(['forms', 'mail'], { opened: [], closed: ['forms', 'mail'] }).html), /Skills Opened none of its 2 Show them Forms Mail/);
  assert.match(words(builder(['forms', 'mail'], { opened: ['forms'], closed: ['mail'] }, 'current').html), /Opened 1 of 2 so far/);
  const all = builder(['forms'], { opened: ['forms'], closed: [] }).html;
  assert.match(words(all), /Opened 1 of 1 Forms/);
  assert.doesNotMatch(all, /work-agent-1-skills/, 'nothing is left to open');
});

test('the steps of a Work Item read it from the transcript of the agent that is open', () => {
  const { changed, now } = builder(['forms', 'mail'], null);
  const read = new Map([[changed.runs[0].id, transcript([call(1, 'Skill', 'forms')])]]);
  assert.match(words(stepRows(changed, { now, transcripts: read })), /Opened 1 of 2 so far Forms Show the 1 it did not open Mail/);
  assert.doesNotMatch(words(stepRows(changed, { now })), /Opened/);
});
