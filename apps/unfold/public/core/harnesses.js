import { escape } from './dom.js';
import { agentName } from './agents.js';
import { modelLabel, modelPlace } from './run-profile.js';

const facts = Object.freeze({
  openhands: { short: 'OH', by: 'OpenHands project, open source', text: 'Works through a task in small steps: change something, run it, look at the result, go on. Made to use any model.' },
  'openhands-agent-server': { short: 'OH', by: 'OpenHands project, open source', text: 'The same OpenHands, run through its own server instead of its command line.' },
  'acp/openhands': { short: 'OH', by: 'OpenHands project, open source', text: 'The same OpenHands, reached through the Agent Client Protocol.' },
  'acp/opencode': { short: 'OC', by: 'Anomaly, open source', text: 'A coding agent for the terminal that belongs to no model maker. Made to switch between models.' },
  'claude-code': { short: 'CC', by: 'Anthropic', text: 'Uses Claude when you install it yourself. Here it uses the model you choose, which can be another one.' },
  'claude-environment': { short: 'CE', by: 'Anthropic', text: 'Claude Code in an environment of your own Claude plan. It uses the Claude model you set there, not one you choose here.' },
  'own-computer': { short: 'ME', by: 'The person who starts the work', text: 'A person does the step on their own computer, with the agent and the subscription they have there.' },
  'acp/codex': { short: 'CX', by: 'OpenAI, open source', text: 'Uses a GPT model when you install it yourself. Here it uses the model you choose, which can be another one.' },
  'acp/qwen-code': { short: 'QC', by: 'Qwen team at Alibaba, open source', text: 'Made for the Qwen models. Here it uses the model you choose, which can be another one.' },
  'acp/pi': { short: 'PI', by: 'Earendil Works, open source', text: 'Kept small on purpose: it can read, edit, write and run commands, and leaves the rest to skills.' },
  'acp/goose': { short: 'GO', by: 'Agentic AI Foundation, open source', text: 'A general agent for code and other work, made to use any model.' },
  'acp/hermes': { short: 'HE', by: 'Nous Research, open source', text: 'A general agent that is made to use any model, not only the Hermes models of its maker.' },
});
const introduced = ['openhands', 'acp/opencode', 'claude-code', 'acp/codex', 'acp/qwen-code', 'acp/pi'];
const makers = { 'claude-code': 'Claude', 'acp/codex': 'GPT', 'acp/qwen-code': 'Qwen' };
const families = ['Claude', 'GPT', 'Qwen', 'GLM', 'Kimi', 'DeepSeek', 'Mistral', 'Gemini', 'Gemma', 'Llama', 'MiniMax'];

/**
 * What a harness is, for somebody who never heard of it: its name, two letters for its mark, who makes it and what it
 * does. A harness Unfold does not know keeps the name Ploeg gives it.
 * @param {string} key The key Ploeg uses, such as `claude-code` or `acp/opencode`.
 */
export function harnessFacts(key) {
  const name = agentName(key);
  return { key, name, short: name.slice(0, 2).toUpperCase(), by: 'Added by your installation', text: 'Runs an agent that your administrator set up.', ...facts[key] };
}

/** The harnesses worth explaining although no Team offers them, so people see that these are programs and not models. */
export function harnessesNotOffered(offered) { return introduced.filter(key => !offered.includes(key)).map(harnessFacts); }

const familyOf = name => families.find(family => `${name} ${modelLabel(name)}`.toLowerCase().includes(family.toLowerCase())) ?? '';

/** What a gateway model is called, its family and where it runs. '' stands for the model a step has from its Team. */
export function modelFacts(name) {
  if (!name) return { key: '', name: 'The step’s own model', short: '·', family: '', by: 'Set by the Team', text: 'Each step keeps the model its Team gives it.' };
  const label = modelLabel(name), family = familyOf(name), place = modelPlace(name);
  const by = place ? `Runs ${place.ownHardware ? 'on' : 'at'} ${place.runsOn}` : label === name ? '' : name;
  return { key: name, name: label, short: label.slice(0, 1).toUpperCase(), family, by, text: !place ? 'Runs where your model gateway sends it.' : place.ownHardware ? 'Your own hardware does the thinking.' : 'Reached through your model gateway.' };
}

/**
 * Who does what in an agent, in one or two sentences. A harness named after a model maker also says whether a model of
 * that maker is used, because people expect it to be; it stays silent about a model Unfold cannot place.
 */
export function agentTruth({ harness, model }) {
  const { name } = harnessFacts(harness), maker = makers[harness];
  if (!model) return `${name} does the work. Each step keeps the model its Team gives it.`;
  const family = familyOf(model), base = `${name} does the work and ${modelLabel(model)} does the thinking.`;
  if (!maker || !family) return base;
  return `${base} ${family === maker ? `This agent does use a ${maker} model.` : `No ${maker} model is used.`}`;
}

/** The mark of a harness: a square with two letters. A model has a round one, so the two never look alike. */
export const harnessMark = key => `<span class="part-mark is-harness" data-maker="${escape(harnessFacts(key).short)}" aria-hidden="true">${escape(harnessFacts(key).short)}</span>`;
/** The mark of a model: a circle with one letter. */
export const modelMark = name => `<span class="part-mark is-model" data-maker="${escape(modelFacts(name).family)}" aria-hidden="true">${escape(modelFacts(name).short)}</span>`;

/** The harness and the model of an agent, each named for what it is. */
export function agentPair({ harness, model }) {
  const line = (kind, mark, name) => `<span class="agent-pair-line"><span class="agent-pair-kind">${kind}</span>${mark}<span>${escape(name)}</span></span>`;
  return `<span class="agent-pair">${line('Harness', harnessMark(harness), harnessFacts(harness).name)}${line('Model', modelMark(model), modelFacts(model).name)}</span>`;
}
