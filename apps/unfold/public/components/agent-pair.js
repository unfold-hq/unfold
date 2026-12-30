import { escape } from '../core/dom.js';
import { harnessFacts, harnessMark, modelFacts, modelMark } from '../core/harnesses.js';
import { present } from './markup.js';

/**
 * What kind of part something is, such as **Harness**, so that nobody takes Claude Code for a model.
 * @param {string} text Escaped.
 * @returns {string}
 */
export const partTag = text => `<span class="part-tag">${escape(text)}</span>`;

const line = (kind, mark, name) => `<span class="agent-pair-line"><span class="agent-pair-kind">${kind}</span>${mark}<span>${escape(name)}</span></span>`;

const named = (kind, mark, name) => `<span class="part-named">${mark}<span><span class="part-named-kind">${kind}</span><strong>${escape(name)}</strong></span></span>`;

/**
 * A harness by itself, named for what it is.
 * @param {string} key The key Ploeg uses.
 * @returns {string}
 */
export const namedHarness = key => named('Harness', harnessMark(key), harnessFacts(key).name);

/**
 * A model by itself, named for what it is.
 * @param {string} name The gateway model, or '' for the one of the step.
 * @returns {string}
 */
export const namedModel = name => named('Model', modelMark(name), modelFacts(name).name);

/**
 * The harness and the model of an agent below each other.
 * @param {{ harness: string, model: string }} agent
 * @param {{ title?: string }} [options] `title` stands above them; escaped.
 * @returns {string}
 */
export function agentPair({ harness, model }, { title } = {}) {
  return `<span class="agent-pair">${present(title) ? `<strong class="agent-pair-name">${escape(title)}</strong>` : ''}${line('Harness', harnessMark(harness), harnessFacts(harness).name)}${line('Model', modelMark(model), modelFacts(model).name)}</span>`;
}
