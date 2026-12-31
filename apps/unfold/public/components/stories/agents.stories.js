import { harnessFacts, harnessMark, modelFacts, modelMark } from '../../core/harnesses.js';
import { agentPair, agentParts, badge, button, cluster, field, fieldRow, iconButton, namedHarness, namedModel, note, partTag, pickTile, pickTiles, rows, score, scorePanel, scoreTable, stack, statusLine, stepFlow } from '../index.js';
import { meta, story } from './shared.js';

export default meta('Agents people make', {
  about: 'An agent is a harness and a model, with what a person gives them. The two always stand beside their kind, so that nobody takes Claude Code for a model.',
  uses: ['agentParts', 'agentPair', 'partTag', 'namedHarness', 'namedModel', 'pickTile', 'pickTiles', 'stepFlow', 'fieldRow', 'score', 'scoreTable', 'scorePanel'],
});

const house = { harness: 'openhands', model: 'glm-5.3-flash' }, strong = { harness: 'claude-code', model: 'claude-sonnet-5-6' }, careful = { harness: 'claude-code', model: 'kimi-k3' };
const change = button({ label: 'Change', size: 'sm', variant: 'ghost', action: 'story' });
const take = name => iconButton({ label: `Take ${name} out`, icon: 'x', size: 'sm', action: 'story' });
const harnessPart = key => ({ name: harnessFacts(key).name, mark: harnessMark(key), note: harnessFacts(key).by, about: 'Does the work', change });
const modelPart = key => ({ name: modelFacts(key).name, mark: modelMark(key), about: 'Does the thinking', change });

export const WhatAnAgentIsMadeOf = story(() => agentParts({
  harness: harnessPart('claude-code'), model: modelPart('claude-sonnet-5-6'), place: { runsOn: 'Anthropic', ownHardware: false },
  inside: [{ label: 'Skills', items: ['Money and rounding', 'House style'].map(name => ({ name, take: take(name) })) }, { label: 'Tools', note: 'Everything the step has' }, { label: 'Rules', items: [{ name: 'At most 100 min' }] }],
}));
const many = ['Forms', 'Invoices', 'Mail', 'Order flow', 'Queue jobs', 'Search', 'Translations'].map(name => ({ name }));
export const WhatItOpened = story(() => stack([
  agentParts({ harness: harnessPart('claude-code'), model: modelPart('claude-sonnet-5-6'), inside: [{ label: 'Skills', note: 'Opened 2 of 9', items: [{ name: 'Money and rounding' }, { name: 'Testing' }], rest: { id: 'story-closed-skills', summary: 'Show the 7 it did not open', items: many } }, { label: 'Tools', items: [{ name: 'Issue tracker' }] }] }),
  agentParts({ harness: harnessPart('openhands'), model: modelPart('glm-5.3-flash'), inside: [{ label: 'Skills', items: many.slice(0, 3), rest: { id: 'story-more-skills', summary: 'Show 4 more', items: many.slice(3) } }] }),
], { gap: 'lg' }));
export const OnYourOwnHardware = story(() => agentParts({
  harness: harnessPart('acp/pi'), model: modelPart('qwen3.8-27b'), place: { runsOn: 'the office server', ownHardware: true }, inside: [{ label: 'Skills', note: 'Everything the step has' }],
}));
export const TakesWhatYouDrag = story(() => agentParts({ harness: { ...harnessPart('openhands'), data: { wanted: '' } }, model: modelPart('kimi-k3'), inside: [{ label: 'Skills', note: 'Drop a skill here', data: { wanted: '' } }] }));
export const InALine = story(() => cluster([agentPair(house, { title: 'House builder' }), agentPair(strong, { title: 'Strong builder' }), agentPair({ harness: 'openhands', model: '' })], { gap: 'lg' }));
export const ByThemselves = story(() => cluster([partTag('Harness'), namedHarness('claude-code'), partTag('Model'), namedModel('kimi-k3')], { gap: 'lg' }));

const tileOf = (key, pressed) => { const { name, by, text } = harnessFacts(key); return pickTile({ kind: 'Harness', mark: harnessMark(key), title: name, by, text, pressed, draggable: true, action: 'story' }); };
export const PartsToChooseFrom = story(() => pickTiles([tileOf('acp/opencode', false), tileOf('claude-code', true), tileOf('openhands', false)], { label: 'Harnesses' }));
export const AgentsToChooseFrom = story(() => pickTiles([['House builder', house], ['Strong builder', strong]].map(([title, agent], index) => pickTile({ title, body: agentPair(agent), pressed: index === 1, draggable: true, action: 'story' })), { label: 'Your agents' }));

const who = (id, value) => field({ id, label: 'Who does this step', labelHidden: true, type: 'select', value, options: ['House builder', 'Strong builder', 'Careful reviewer'] });
export const WhoDoesEachStep = story(() => stepFlow([
  { title: 'Build', note: 'Changes code', body: [who('flow-build', 'House builder'), agentPair(house)] },
  { title: 'Review', note: 'Only reads', body: [who('flow-review', 'Careful reviewer'), agentPair(careful), note({ text: 'In every project, unless a project has its own' })] },
], { label: 'Steps of delivery' }));
export const AStepThatTakesWhatYouDrag = story(() => stepFlow([
  { title: 'Tests', note: 'Only reads', body: agentPair(careful) }, { title: 'Build', note: 'Changes code', body: agentPair(house), data: { wanted: '' } },
  { title: 'Review', note: 'Only reads', body: agentPair(careful), data: { over: '' } }, { title: 'Security', note: 'Only reads', body: agentPair(careful) },
], { label: 'Steps of four Rounds' }));

const line = (id, label, actions, notes) => fieldRow({ fields: [field({ id: `${id}-label`, label: 'Label', value: label }), field({ id: `${id}-build`, label: 'Build', type: 'select', value: 'Strong builder', options: ['As above', 'Strong builder'] }), field({ id: `${id}-review`, label: 'Review', type: 'select', value: 'As above', options: ['As above', 'Careful reviewer'] })], actions, notes });
const remove = button({ label: 'Remove', size: 'sm', variant: 'ghost', action: 'story' });
export const LinesToFillIn = story(() => rows([
  line('line-one', 'payments', remove),
  line('line-two', 'text', [button({ label: 'Try earlier', size: 'sm', variant: 'ghost', action: 'story' }), remove], statusLine({ tone: 'attention', text: 'The Team does not offer OpenHands for this step.' })),
], { ordered: true, framed: true }));

const known = (id, label, value, share, note, extra = {}) => score({ id, label, value, note, share, known: true, action: 'story', ...extra });
const untried = (id, label) => score({ id, label, value: 'Not tried', note: 'No numbers yet', action: 'story' });
export const HowItWent = story(() => stack([
  scoreTable({
    label: 'Results of your agents', corner: 'Agent', columns: [{ name: 'Build' }, { name: 'Review' }],
    rows: [
      { head: agentPair(house, { title: 'House builder' }), scores: [known('score-a', 'House builder, Build', '9 of 14', 0.64, '19 min'), score({ id: 'score-b', label: 'House builder, Review', value: 'Cannot do this', note: 'The Team does not offer OpenHands for this step.', blocked: true })] },
      { head: agentPair(strong, { title: 'Strong builder' }), scores: [known('score-c', 'Strong builder, Build', '9 of 10', 0.9, '16 min', { tone: 'success', badges: [badge({ label: 'Best', tone: 'success', size: 'sm' })], pressed: true }), untried('score-d', 'Strong builder, Review')] },
    ],
  }),
  scorePanel({ title: 'Strong builder, Build', text: 'Right first time in 9 of 10 tasks. A task typically takes 16 min here.', actions: button({ label: 'Use it in every project', size: 'sm', action: 'story' }) }),
], { gap: 'lg' }));
export const ManyColumns = story(() => {
  const models = ['glm-5.3-flash', 'kimi-k3', 'qwen3.8-27b', 'claude-sonnet-5-6'];
  const lineOf = (harness, at) => ({ head: namedHarness(harness), scores: models.map((model, index) => (index + at) % 3 ? untried(`pair-${harness}-${index}`, model) : known(`pair-${harness}-${index}`, model, `${7 + at} of 10`, 0.7 + at / 10, '14 min')) });
  return scoreTable({ label: 'Results of harnesses and models', corner: 'Harness down, model across', columns: models.map(model => ({ name: modelFacts(model).name, head: namedModel(model) })), rows: ['openhands', 'claude-code'].map(lineOf) });
});
