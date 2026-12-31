import test from 'node:test';
import assert from 'node:assert/strict';
import { lineEarlier, lineEarlierWords, lineGoneWords, lineReady, linesOf, lineWith, lineWords } from '../public/core/agent-lines.js';
import { linesSection } from '../public/screens/agents/lines.js';

const hostile = '"><img src=x onerror=alert(1)>';
const claude = { key: 'claude-code', name: 'Claude Code' }, openhands = { key: 'openhands', name: 'OpenHands' };
const build = { team: 'delivery', role: 'builder', name: 'Build', writes: true, harnesses: [openhands, claude], models: ['glm', 'kimi'], skills: [], tools: [], byLabel: true };
const review = { ...build, role: 'reviewer', name: 'Review', writes: false, harnesses: [claude] };
const house = { id: 'ag-000000000001', name: 'House builder', harness: 'openhands', model: 'glm' };
const strong = { id: 'ag-000000000002', name: 'Strong builder', harness: 'claude-code', model: 'kimi' };
const shop = { id: 'cp-000000000001', name: 'Shop', team: 'delivery', shared: false };
const payments = { label: 'payments', agents: { builder: strong.id, reviewer: strong.id } }, text = { label: 'Text', agents: { builder: house.id } };
const at = (lines = [], fields = {}) => ({ tenant: { lines }, project: null, team: 'delivery', ...fields });
const everywhere = (...lines) => ({ project: '', team: 'delivery', lines });
const inShop = (...lines) => ({ project: shop.id, team: 'delivery', lines });
const list = { project: shop.id };
const section = (fields = {}) => linesSection({ at: at([everywhere(payments, text)]), steps: [build, review], agents: [house, strong], lists: [list], mayEdit: true, busy: false, demo: false, ...fields });
const rows = html => html.split('<li class="field-row"').slice(1);
const options = (html, id) => [...html.split(`id="${id}"`)[1].split('</select>')[0].matchAll(/<option value="([^"]*)"( selected)?( disabled)?>([^<]*)/g)].map(([, value, selected, disabled, name]) => [value, name, Boolean(selected), Boolean(disabled)]);

test('a place has its own lines first, and below them those of every project for the labels it has none for', () => {
  const lines = [everywhere(payments, text), inShop({ ...text, label: 'PAYMENTS ' }), { ...everywhere(text), team: 'docs' }];
  assert.deepEqual(linesOf(at(lines)), { own: [payments, text], above: [] });
  assert.deepEqual(linesOf(at(lines, { project: shop })), { own: [{ ...text, label: 'PAYMENTS ' }], above: [text] });
  assert.deepEqual(linesOf({ tenant: {}, project: null, team: 'delivery' }), { own: [], above: [] });
});

test('each line says its label and who does each step, with who cannot do a step out of reach', () => {
  const html = section(), [first, second] = rows(html);
  assert.match(first, /id="line-0-label"[^>]*value="payments"/);
  assert.deepEqual(options(first, 'line-0-builder'), [['', 'As above', false, false], [house.id, 'House builder', false, false], [strong.id, 'Strong builder', true, false]]);
  assert.deepEqual(options(second, 'line-1-reviewer'), [['', 'As above', true, false], [strong.id, 'Strong builder', false, false], [house.id, 'House builder', false, true]]);
  assert.doesNotMatch(first, /team-line-earlier/);
  assert.match(second, /aria-label="Try the line for Text earlier" data-action="team-line-earlier" data-index="1"/);
  assert.match(html, /The first line whose label a ticket carries decides\. All other work goes to the agents above\./);
  assert.doesNotMatch(html, /has no List yet|have? a List yet/);
  const misfit = section({ at: at([everywhere({ label: 'text', agents: { reviewer: house.id } })]) });
  assert.match(misfit, /The Team does not offer OpenHands for this step\. Until you choose another agent, Review goes to the agent above\./);
  assert.deepEqual(options(misfit, 'line-0-reviewer').at(-1), [house.id, 'House builder', true, false]);
});

test('a new line stands below the others until it has a label and an agent', () => {
  const html = section({ draft: { label: '', agents: {} } });
  assert.equal(rows(html).length, 3);
  assert.match(rows(html)[2], /id="line-2-label"[\s\S]*aria-label="Remove the new line"[\s\S]*Unfold saves the line once it has a label and an agent\./);
  assert.doesNotMatch(html, /team-line-add/);
  assert.match(section(), /data-action="team-line-add"/);
  assert.deepEqual([{ label: ' ', agents: { builder: house.id } }, { label: 'text', agents: {} }, text].map(lineReady), [false, false, true]);
});

test('a project shows which lines of every project hold there, and that a ticket needs a List to have a label', () => {
  const lines = [everywhere(payments, text), inShop({ label: 'text', agents: { builder: strong.id } })];
  assert.match(section({ at: at(lines, { project: shop }) }), /After these come the lines of <a href="#agents\/team">every project<\/a>: payments\./);
  assert.match(section({ at: at([everywhere(payments, text)], { project: shop }) }), /Here hold the lines of <a href="#agents\/team">every project<\/a>: payments and Text\./);
  const elsewhere = [{ project: 'cp-000000000009' }];
  assert.match(section({ at: at([], { project: shop }), lists: elsewhere }), /<a href="#projects\/cp-000000000001\/settings">Shop<\/a> has no List yet/);
  assert.match(section({ lists: [] }), /no <a href="#projects">project<\/a> has a List yet/);
  for (const html of [section({ lists: elsewhere }), section({ lists: null }), section({ lists: [], demo: true })]) assert.doesNotMatch(html, /List yet/);
});

test('where several harnesses build each task, a line leaves the building step alone', () => {
  const html = section({ at: at([inShop(payments)], { project: { ...shop, shared: true } }) });
  assert.doesNotMatch(html, /line-0-builder/);
  assert.match(html, /line-0-reviewer/);
});

test('nothing about labels shows before Ploeg can tell them apart, before there is an agent, or to a reader without lines', () => {
  const older = { ...build, byLabel: false };
  for (const fields of [{ steps: [older] }, { agents: [] }, { mayEdit: false, at: at() }, { steps: [{ ...build, team: 'docs' }] }]) assert.equal(section(fields), '');
  const reader = section({ mayEdit: false });
  assert.match(reader, /payments<[\s\S]*Strong builder does Build and Review/);
  assert.doesNotMatch(reader, /<input|<select|<button/);
});

test('labels and names are text, and nothing can be pressed while a change is on its way', () => {
  const agents = [{ ...house, name: hostile }, strong], lines = [everywhere({ label: hostile, agents: { builder: house.id } }, text)];
  for (const mayEdit of [true, false]) assert.doesNotMatch(section({ at: at(lines, { project: { ...shop, name: hostile } }), agents, mayEdit, lists: [] }) + section({ at: at(lines), agents, mayEdit }), /<img/);
  const busy = section({ busy: true });
  assert.equal(busy.match(/<(?:input|select|button)\b[^>]*>/g).filter(tag => !/ disabled/.test(tag)).length, 0);
});

test('a change to the lines keeps the others and says from when it holds', () => {
  assert.deepEqual(lineWith(payments, 'builder', ''), { label: 'payments', agents: { reviewer: strong.id } });
  assert.deepEqual(lineWith(text, 'reviewer', strong.id), { label: 'Text', agents: { builder: house.id, reviewer: strong.id } });
  assert.deepEqual(lineEarlier([payments, text, { ...text, label: 'docs' }], 2).map(({ label }) => label), ['payments', 'docs', 'Text']);
  assert.equal(lineWords({ label: 'Text', agents: { builder: house.id, reviewer: strong.id } }, [build, review], [house, strong]), 'Tickets with the label Text: House builder does Build and Strong builder does Review, from the next one.');
  assert.equal(lineGoneWords(text), 'Tickets with the label Text go to the agents above, from the next one.');
  assert.equal(lineEarlierWords(text), 'The line for Text is tried earlier, from the next ticket.');
});
