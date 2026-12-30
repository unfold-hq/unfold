import { icon } from '../core/icons.js';
import { modelName, plural } from '../core/format.js';
import { elapsedTag } from '../core/elapsed.js';
import { harnessMark, modelMark } from '../core/harnesses.js';
import { button } from '../core/ui.js';
import { cx, escape, span, tokens, usd } from './parts.js';

const shownSkills = 6;
const sources = { ploeg: 'From Ploeg', repository: 'From the repository' };
const tag = text => `<span class="agent-tag">${escape(text)}</span>`;

/** A name an installation or a repository wrote for a machine, such as `ploeg-verify-before-handoff`, as words. */
export function readableName(name) {
  const words = String(name).replace(/^ploeg-/, '').replaceAll(/[-_]+/g, ' ').trim();
  return words ? `${words[0].toUpperCase()}${words.slice(1)}` : String(name);
}

function part(mark, name, note) {
  return `<div class="agent-part">${mark}<span><strong>${escape(name)}</strong>${note ? `<span class="meta">${escape(note)}</span>` : ''}</span></div>`;
}

const unknownPart = text => `<div class="agent-part is-unknown">${escape(text)}</div>`;
const chip = name => `<li>${escape(readableName(name))}</li>`;

function chips(label, names) {
  const rest = names.length - shownSkills;
  const list = names.length ? `<ul class="agent-chips">${names.slice(0, shownSkills).map(chip).join('')}${rest > 0 ? `<li class="is-more">${rest} more</li>` : ''}</ul>` : '<span class="meta">None</span>';
  return `<div class="agent-inside"><span class="agent-inside-label">${label}</span>${list}</div>`;
}

const toolNames = equipment => [...new Set([...equipment.tools, ...equipment.plugins].map(entry => entry.name))];

function inside(agent) {
  const { equipment } = agent;
  if (agent.own) return '<p class="agent-inside meta">That person’s own agent, with its own skills and tools. Ploeg does not see them.</p>';
  if (equipment) return `${chips('Skills', equipment.skills.map(skill => skill.name))}${chips('Tools', toolNames(equipment))}`;
  if (agent.waiting) return '';
  return '<p class="agent-inside meta">Which skills and tools it had was not recorded for this Run.</p>';
}

function harnessBox(agent) {
  const { harness } = agent;
  const what = harness ? part(harnessMark(harness.key), harness.name, harness.version ? `Version ${harness.version}` : '') : unknownPart(agent.waiting ? 'Known once it starts' : 'Not reported');
  return `<div class="agent-harness">${tag('Harness')}${what}${inside(agent)}</div>`;
}

function modelNote(model) {
  if (model.ownPlan) return 'Chosen in that person’s own Claude plan';
  if (model.insteadOf) return `Stepped in for ${model.insteadOf}`;
  return modelName(model.gatewayName) === model.name ? '' : model.gatewayName;
}

function machine(model) {
  if (!model?.runsOn) return '';
  const own = model.ownHardware;
  return `<p class="agent-place">${icon(own ? 'monitor' : 'globe')}<span>on <strong>${escape(model.runsOn)}</strong></span><span class="meta">${own ? 'Your own hardware' : 'Outside your organisation'}</span></p>`;
}

function modelBox(agent) {
  const { model } = agent;
  const unknown = agent.own ? 'Chosen in that person’s own app' : agent.waiting ? 'Known once it starts' : 'Not reported';
  const what = model ? part(modelMark(model.gatewayName || model.name), model.name, modelNote(model)) : unknownPart(unknown);
  return `<div class="${cx('agent-machine', model?.runsOn ? model.ownHardware ? 'is-own' : 'is-outside' : '')}"><div class="agent-model">${tag('Model (LLM)')}${what}</div>${machine(model)}</div>`;
}

const wire = agent => `<p class="agent-wire">${agent.gateway ? `<span title="Every call to the model goes through this gateway">${icon('link')}LiteLLM</span>` : ''}</p>`;

function figures(agent, now) {
  if (agent.waiting) return '';
  const working = agent.status === 'current';
  const list = [
    [working ? 'At work for' : 'Time', working ? elapsedTag(agent.startedAt, now) : escape(span(agent.seconds))],
    ['Tokens', agent.tokens === null ? '' : escape(tokens(agent.tokens))],
    ['Cost', agent.costUsd === null ? '' : escape(usd(agent.costUsd))],
  ].filter(([, value]) => value);
  return `<dl class="agent-figures">${list.map(([label, value]) => `<div><dt>${label}</dt><dd class="num">${value}</dd></div>`).join('')}</dl>`;
}

function sourceOf({ source, from }) {
  if (sources[source]) return sources[source];
  if (source === 'plugin') return from ? `From the plugin ${readableName(from)}` : 'From a plugin';
  return from ? `From ${readableName(from)}` : 'From your Team';
}

function group(title, items) {
  return items.length ? `<section><h5>${title}</h5><ul>${items.join('')}</ul></section>` : '';
}

const named = (name, note = '') => `<li><strong>${escape(readableName(name))}</strong>${note ? `<span class="meta">${escape(note)}</span>` : ''}</li>`;

function everything(agent, id) {
  const { equipment, limits } = agent;
  if (!equipment) return '';
  const most = [limits.usd === null ? '' : usd(limits.usd), limits.seconds === null ? '' : span(limits.seconds)].filter(Boolean).join(' and ');
  const rules = [...equipment.instructions.map(path => `<li><code data-private>${escape(path)}</code></li>`), most ? `<li>At most ${escape(most)} for one Run</li>` : ''].filter(Boolean);
  const body = [
    group('Skills', equipment.skills.map(skill => named(skill.name, sourceOf(skill)))),
    group('Tools', equipment.tools.map(tool => named(tool.name, tool.source === 'gateway' ? 'From the model gateway' : 'From your Team'))),
    group('Plugins', equipment.plugins.map(plugin => named(plugin.name, plugin.version ? `Version ${plugin.version}` : ''))),
    group('Rules', rules),
  ].join('');
  const missing = equipment.omitted ? `<p class="meta">${escape(plural(equipment.omitted, 'more item', 'more items'))} did not fit in the record.</p>` : '';
  return `<details class="agent-everything" id="${id}-everything"><summary>Everything it was given${icon('chevron-down')}</summary><div class="agent-record">${body}</div>${missing}</details>`;
}

/**
 * The agent a person opened in the row of steps: what it is built from, drawn as the parts are connected. The harness
 * holds its skills and tools, LiteLLM is the line to the model, and the model stands on the machine it runs on. Then
 * what the Run took, and everything it was given.
 * @param {object} agent A `workAgent` result.
 * @param {{ now: number, doing?: string, log?: boolean }} options `doing` is the line about what it is at now; `log` says that its Run is on the page.
 * @returns {string}
 */
export function agentCard(agent, { now, doing = '', log = true }) {
  const id = `work-agent-${escape(agent.runId)}`;
  const name = agent.made ? `<a href="#agents/${escape(agent.made.id)}">${escape(agent.made.name)}</a>` : escape(agent.role);
  const about = [agent.made ? agent.role : '', agent.task, agent.round ? `Round ${agent.round}` : '', agent.tries > 1 ? plural(agent.tries, 'try', 'tries') : ''].filter(Boolean).join(' · ');
  const said = [agent.did ? `<strong>${escape(agent.did)}.</strong>` : '', agent.why ? escape(agent.why) : ''].filter(Boolean).join(' ');
  const go = log && !agent.waiting ? button({ label: 'See what it did', icon: 'eye', size: 'sm', action: 'work-run', data: { id: agent.runId } }) : '';
  return `<section class="agent-open" id="work-agent" data-run="${escape(agent.runId)}" aria-labelledby="${id}"><header class="agent-open-head"><div><h4 class="agent-open-name" id="${id}">${name}</h4><p class="meta">${escape(about)}</p></div>${said ? `<p class="agent-open-did">${said}</p>` : ''}${go}</header>${doing}<div class="agent-build">${harnessBox(agent)}${wire(agent)}${modelBox(agent)}</div><footer class="agent-open-foot">${figures(agent, now)}${everything(agent, id)}</footer></section>`;
}
