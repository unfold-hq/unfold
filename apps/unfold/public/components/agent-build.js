import { escape } from '../core/dom.js';
import { elapsedTag } from '../core/elapsed.js';
import { compactCount, duration, modelName, money, plural } from '../core/format.js';
import { harnessMark, modelMark } from '../core/harnesses.js';
import { icon } from '../core/icons.js';

const shownSkills = 6;
const sources = { ploeg: 'From Ploeg', repository: 'From the repository' };
const span = seconds => seconds === null || seconds === undefined ? '' : duration(seconds) || '0 s';
const tag = text => `<span class="agent-build-tag">${escape(text)}</span>`;

/** A name an installation or a repository wrote for a machine, such as `ploeg-verify-before-handoff`, as words. */
export function readableName(name) {
  const words = String(name).replace(/^ploeg-/, '').replaceAll(/[-_]+/g, ' ').trim();
  return words ? `${words[0].toUpperCase()}${words.slice(1)}` : String(name);
}

function part(mark, name, note) {
  return `<div class="agent-build-part">${mark}<span><strong>${escape(name)}</strong>${note ? `<span class="agent-build-note">${escape(note)}</span>` : ''}</span></div>`;
}

const unknownPart = text => `<div class="agent-build-part is-unknown">${escape(text)}</div>`;
const chip = name => `<li>${escape(readableName(name))}</li>`;

function chips(label, names) {
  const rest = names.length - shownSkills;
  const list = names.length ? `<ul class="agent-build-chips">${names.slice(0, shownSkills).map(chip).join('')}${rest > 0 ? `<li class="is-more">${rest} more</li>` : ''}</ul>` : '<span class="agent-build-note">None</span>';
  return `<div class="agent-build-inside"><span class="agent-build-inside-label">${label}</span>${list}</div>`;
}

const toolNames = equipment => [...new Set([...equipment.tools, ...equipment.plugins].map(entry => entry.name))];

function inside(agent) {
  const { equipment } = agent;
  if (agent.own) return '<p class="agent-build-inside agent-build-note">That person’s own agent, with its own skills and tools. Ploeg does not see them.</p>';
  if (equipment) return `${chips('Skills', equipment.skills.map(skill => skill.name))}${chips('Tools', toolNames(equipment))}`;
  if (agent.waiting) return '';
  return '<p class="agent-build-inside agent-build-note">Which skills and tools it had was not recorded for this Run.</p>';
}

function harnessBox(agent) {
  const { harness } = agent;
  const what = harness ? part(harnessMark(harness.key), harness.name, harness.version ? `Version ${harness.version}` : '') : unknownPart(agent.waiting ? 'Known once it starts' : 'Not reported');
  return `<div class="agent-build-harness">${tag('Harness')}${what}${inside(agent)}</div>`;
}

function modelNote(model) {
  if (model.ownPlan) return 'Chosen in that person’s own Claude plan';
  if (model.insteadOf) return `Stepped in for ${model.insteadOf}`;
  return modelName(model.gatewayName) === model.name ? '' : model.gatewayName;
}

function machine(model) {
  if (!model?.runsOn) return '';
  const own = model.ownHardware;
  return `<p class="agent-build-place">${icon(own ? 'monitor' : 'globe')}<span>on <strong>${escape(model.runsOn)}</strong></span><span class="agent-build-note">${own ? 'Your own hardware' : 'Outside your organisation'}</span></p>`;
}

function modelBox(agent) {
  const { model } = agent;
  const unknown = agent.own ? 'Chosen in that person’s own app' : agent.waiting ? 'Known once it starts' : 'Not reported';
  const what = model ? part(modelMark(model.gatewayName || model.name), model.name, modelNote(model)) : unknownPart(unknown);
  return `<div class="agent-build-machine${model?.runsOn ? model.ownHardware ? ' is-own' : ' is-outside' : ''}"><div class="agent-build-model">${tag('Model (LLM)')}${what}</div>${machine(model)}</div>`;
}

const wire = agent => `<p class="agent-build-wire">${agent.gateway ? `<span title="Every call to the model goes through this gateway">${icon('link')}LiteLLM</span>` : ''}</p>`;

function figures(agent, now) {
  if (agent.waiting) return '';
  const working = agent.status === 'current';
  const list = [
    [working ? 'At work for' : 'Time', working ? elapsedTag(agent.startedAt, now) : escape(span(agent.seconds))],
    ['Tokens', agent.tokens === null ? '' : escape(compactCount(agent.tokens))],
    ['Cost', agent.costUsd === null ? '' : escape(money(agent.costUsd))],
  ].filter(([, value]) => value);
  return `<dl class="agent-build-figures">${list.map(([label, value]) => `<div><dt>${label}</dt><dd class="num">${value}</dd></div>`).join('')}</dl>`;
}

function sourceOf({ source, from }) {
  if (sources[source]) return sources[source];
  if (source === 'plugin') return from ? `From the plugin ${readableName(from)}` : 'From a plugin';
  return from ? `From ${readableName(from)}` : 'From your Team';
}

function group(title, items) {
  return items.length ? `<section><h4>${title}</h4><ul>${items.join('')}</ul></section>` : '';
}

const named = (name, note = '') => `<li><strong>${escape(readableName(name))}</strong>${note ? `<span class="agent-build-note">${escape(note)}</span>` : ''}</li>`;

function everything(agent, id) {
  const { equipment, limits } = agent;
  if (!equipment) return '';
  const most = [limits.usd === null ? '' : money(limits.usd), limits.seconds === null ? '' : span(limits.seconds)].filter(Boolean).join(' and ');
  const rules = [...equipment.instructions.map(path => `<li><code data-private>${escape(path)}</code></li>`), most ? `<li>At most ${escape(most)} for one Run</li>` : ''].filter(Boolean);
  const body = [
    group('Skills', equipment.skills.map(skill => named(skill.name, sourceOf(skill)))),
    group('Tools', equipment.tools.map(tool => named(tool.name, tool.source === 'gateway' ? 'From the model gateway' : 'From your Team'))),
    group('Plugins', equipment.plugins.map(plugin => named(plugin.name, plugin.version ? `Version ${plugin.version}` : ''))),
    group('Rules', rules),
  ].join('');
  const missing = equipment.omitted ? `<p class="agent-build-note">${escape(plural(equipment.omitted, 'more item', 'more items'))} did not fit in the record.</p>` : '';
  return `<details class="agent-build-everything" id="${id}-everything"><summary>Everything it was given${icon('chevron-down')}</summary><div class="agent-build-record">${body}</div>${missing}</details>`;
}

/**
 * What an agent is built from, drawn as its parts are connected: the harness holds its skills and tools, LiteLLM is the
 * line to the model, and the model stands on the machine it runs on. Under that what the Run took and everything it was
 * given. A part nobody reported says so.
 * @param {object} agent A `workAgent` result.
 * @param {{ id: string, now?: number, doing?: string, actions?: string }} options `id` is the id of the block, `doing` the line, as markup, about what the agent is at now, and `actions` the markup of its buttons.
 * @returns {string}
 */
export function agentBuild(agent, { id, now = Date.now(), doing = '', actions = '' }) {
  const own = `${escape(id)}-${escape(agent.runId)}`;
  const name = agent.made ? `<a href="#agents/${escape(agent.made.id)}">${escape(agent.made.name)}</a>` : escape(agent.role);
  const about = [agent.made ? agent.role : '', agent.task, agent.round ? `Round ${agent.round}` : '', agent.tries > 1 ? plural(agent.tries, 'try', 'tries') : ''].filter(Boolean).join(' · ');
  const said = [agent.did ? `<strong>${escape(agent.did)}.</strong>` : '', agent.why ? escape(agent.why) : ''].filter(Boolean).join(' ');
  return `<section class="agent-build" id="${escape(id)}" data-run="${escape(agent.runId)}" aria-labelledby="${own}"><header class="agent-build-head"><div><h3 class="agent-build-name" id="${own}">${name}</h3><p class="agent-build-note">${escape(about)}</p></div>${said ? `<p class="agent-build-did">${said}</p>` : ''}${actions ? `<div class="agent-build-actions">${actions}</div>` : ''}</header>${doing}<div class="agent-build-parts">${harnessBox(agent)}${wire(agent)}${modelBox(agent)}</div><footer class="agent-build-foot">${figures(agent, now)}${everything(agent, own)}</footer></section>`;
}
