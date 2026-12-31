import { escape } from '../core/dom.js';
import { elapsedTag } from '../core/elapsed.js';
import { compactCount, count, duration, modelName, money, plural } from '../core/format.js';
import { harnessMark, modelMark } from '../core/harnesses.js';
import { icon } from '../core/icons.js';
import { partTag } from './agent-pair.js';
import { dataAttrs, html, present } from './markup.js';

const shownSkills = 6;
const sources = { ploeg: 'From Ploeg', repository: 'From the repository' };
const span = seconds => seconds === null || seconds === undefined ? '' : duration(seconds) || '0 s';

/** A name an installation or a repository wrote for a machine, such as `ploeg-verify-before-handoff`, as words. */
export function readableName(name) {
  const words = String(name).replace(/^ploeg-/, '').replaceAll(/[-_]+/g, ' ').trim();
  return words ? `${words[0].toUpperCase()}${words.slice(1)}` : String(name);
}

const quiet = text => present(text) ? `<span class="agent-build-note">${escape(text)}</span>` : '';

function drawnPart({ name, mark = '', note, missing }) {
  return present(name) ? `<div class="agent-build-part">${mark}<span><strong>${escape(name)}</strong>${quiet(note)}</span></div>` : `<div class="agent-build-part is-unknown">${escape(missing ?? '')}</div>`;
}

const kind = (name, { about, change = '' }) => `<div class="agent-build-kind">${partTag(name)}${quiet(about)}${change}</div>`;

const chips = items => `<ul class="agent-build-chips">${items.map(({ name, take = '' }) => `<li>${escape(name)}${take}</li>`).join('')}</ul>`;

function drawnRest({ id, summary, items }) {
  return `<details class="agent-build-rest" id="${escape(id)}"><summary>${escape(summary)}${icon('chevron-down')}</summary>${chips(items)}</details>`;
}

function drawnInside({ label, items = [], rest, note, data }) {
  const about = present(note) || !items.length && !rest?.items.length ? quiet(note ?? 'None') : '';
  return `<div class="agent-build-inside"${dataAttrs(data)}>${present(label) ? `<span class="agent-build-inside-label">${escape(label)}</span>` : ''}<div class="agent-build-held">${about}${items.length ? chips(items) : ''}${rest?.items.length ? drawnRest(rest) : ''}</div></div>`;
}

function machine({ runsOn, ownHardware } = {}) {
  if (!runsOn) return '';
  return `<p class="agent-build-place">${icon(ownHardware ? 'monitor' : 'globe')}<span>on <strong>${escape(runsOn)}</strong></span>${quiet(ownHardware ? 'Your own hardware' : 'Outside your organisation')}</p>`;
}

const where = place => place?.runsOn ? place.ownHardware ? ' is-own' : ' is-outside' : '';

/**
 * @typedef {object} DrawnPart The harness or the model.
 * @property {string} [name] Escaped.
 * @property {string} [mark] HTML from `harnessMark` or `modelMark`.
 * @property {string} [note] Escaped.
 * @property {string} [missing] Said in place of a name; escaped.
 * @property {string} [about] What such a part does, beside its kind; escaped.
 * @property {string} [change] HTML of the button that changes it.
 * @property {Record<string, string>} [data] `data-*` attributes on its box.
 */

/**
 * How the parts of an agent are connected: the harness holds what it was given, LiteLLM is the line to the model, and
 * the model stands on the machine it runs on. A box with `data-wanted` or `data-over` shows that it takes what a person
 * drags.
 * @param {object} drawing
 * @param {DrawnPart} drawing.harness
 * @param {DrawnPart} drawing.model
 * @param {{ label?: string, items?: { name: string, take?: string }[], rest?: { id: string, summary: string, items: { name: string }[] }, note?: string, data?: Record<string, string> }[]} [drawing.inside] What the harness holds. `take` is the HTML of the button that takes an item out, `note` a sentence above the items or in their place, and `rest` the items a person opens.
 * @param {{ runsOn: string, ownHardware: boolean }|null} [drawing.place] The machine of the model.
 * @param {boolean} [drawing.gateway] Every call to the model goes through LiteLLM.
 * @returns {string}
 */
export function agentParts({ harness, model, inside = [], place = null, gateway = true }) {
  const wire = `<p class="agent-build-wire">${gateway ? `<span title="Every call to the model goes through this gateway">${icon('link')}LiteLLM</span>` : ''}</p>`;
  return `<div class="agent-build-frame"><div class="agent-build-parts"><div class="agent-build-harness"${dataAttrs(harness.data)}>${kind('Harness', harness)}${drawnPart(harness)}${html(inside.map(drawnInside))}</div>${wire}<div class="agent-build-machine${where(place)}"><div class="agent-build-model"${dataAttrs(model.data)}>${kind('Model (LLM)', model)}${drawnPart(model)}</div>${machine(place ?? {})}</div></div></div>`;
}

const toolNames = equipment => [...new Set([...equipment.tools, ...equipment.plugins].map(entry => entry.name))];
const named = names => names.map(name => ({ name: readableName(name) }));

function given(label, names, id) {
  const shown = names.length > shownSkills + 1 ? shownSkills : names.length;
  return { label, items: named(names.slice(0, shown)), rest: { id, summary: `Show ${names.length - shown} more`, items: named(names.slice(shown)) } };
}

/** The skills an agent opened, with the ones it left closed behind one press; all it was given while nobody knows which it opened. */
function skillsOf({ equipment, skillUse, status }, id) {
  const names = equipment.skills.map(skill => skill.name);
  if (!skillUse || !names.length) return given('Skills', names, id);
  const { opened, closed } = skillUse;
  const soFar = status === 'current' ? ' so far' : '';
  const note = opened.length ? `Opened ${opened.length} of ${opened.length + closed.length}${soFar}` : `Opened none of its ${closed.length}${soFar}`;
  return { label: 'Skills', note, items: named(opened), rest: { id, summary: opened.length ? `Show the ${closed.length} it did not open` : 'Show them', items: named(closed) } };
}

function insideOf(agent, id) {
  const { equipment } = agent;
  if (agent.own) return [{ note: 'That person’s own agent, with its own skills and tools. Ploeg does not see them.' }];
  const observed = agent.observedSkills?.length ? given('Skills seen in the log', agent.observedSkills, `${id}-opened`) : null;
  if (equipment) {
    const held = [skillsOf(agent, `${id}-skills`), given('Tools', toolNames(equipment), `${id}-tools`)];
    if (observed && (!agent.skillUse || !equipment.skills.length)) held.push(observed);
    return held;
  }
  if (agent.waiting) return [];
  const note = 'No saved list of skills or tools. Older versions of Ploeg didn’t record it.';
  return [observed ? { ...observed, note } : { note }];
}

function modelNote(model) {
  if (model.ownPlan) return 'Chosen in that person’s own Claude plan';
  if (model.insteadOf) return `Stepped in for ${model.insteadOf}`;
  return modelName(model.gatewayName) === model.name ? '' : model.gatewayName;
}

function drawingOf(agent, id) {
  const version = agent.harness?.version;
  const { harness, model } = agent, later = 'Known once it starts', silent = 'Not reported';
  return agentParts({
    harness: harness ? { name: harness.name, mark: harnessMark(harness.key), note: version ? `Version ${version}` : '' } : { missing: agent.waiting ? later : silent },
    model: model ? { name: model.name, mark: modelMark(model.gatewayName || model.name), note: modelNote(model) } : { missing: agent.own ? 'Chosen in that person’s own app' : agent.waiting ? later : silent },
    inside: insideOf(agent, id), place: model, gateway: agent.gateway,
  });
}

function figures(agent, now) {
  if (agent.waiting) return '';
  const working = agent.status === 'current';
  const list = [
    [working ? 'At work for' : 'Time', working ? elapsedTag(agent.startedAt, now) : escape(span(agent.seconds))],
    [agent.usage?.toolCalls != null ? 'Tool calls' : 'Calls in log', agent.usage?.toolCalls != null || agent.observedCalls ? escape(count(agent.usage?.toolCalls ?? agent.observedCalls)) : ''],
    ['Turns', agent.usage?.turns == null ? '' : escape(count(agent.usage.turns))],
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

const recorded = (name, note = '') => `<li><strong>${escape(readableName(name))}</strong>${note ? `<span class="agent-build-note">${escape(note)}</span>` : ''}</li>`;

function statistics(agent, id) {
  if (agent.waiting) return '';
  const usage = agent.usage ?? {};
  const kinds = Object.entries(usage.toolCallsByKind ?? {}).sort(([, a], [, b]) => b - a);
  const versions = [
    agent.made && [agent.made.name, agent.made.version],
    agent.harnessVersion && [agent.harness?.name || 'Harness', agent.harnessVersion],
    agent.harnessAgent?.version && [agent.harnessAgent.name, agent.harnessAgent.version],
    agent.ploegdVersion && ['Ploeg', agent.ploegdVersion],
  ].filter(Boolean);
  const tokens = [['Input tokens', usage.inputTokens], ['Output tokens', usage.outputTokens], ['Cached input', usage.cacheReadInputTokens]].filter(([, value]) => value != null);
  const row = ([name, value]) => `<li><span>${escape(name)}</span><strong class="num">${escape(value)}</strong></li>`;
  const totals = entries => entries.map(([name, value]) => row([name, count(value)]));
  const body = [
    group('Tool calls by kind', totals(kinds)),
    group('Token counts', totals(tokens)),
    group('Reported versions', versions.map(row)),
  ].join('');
  return body ? `<details class="agent-build-everything" id="${id}-statistics"><summary>Run statistics${icon('chevron-down')}</summary><div class="agent-build-record agent-build-stats">${body}</div></details>` : '';
}

function everything(agent, id) {
  const { equipment, limits } = agent;
  if (!equipment) return '';
  const most = [limits.usd === null ? '' : money(limits.usd), limits.seconds === null ? '' : span(limits.seconds)].filter(Boolean).join(' and ');
  const rules = [...equipment.instructions.map(path => `<li><code data-private>${escape(path)}</code></li>`), most ? `<li>At most ${escape(most)} for one Run</li>` : ''].filter(Boolean);
  const body = [
    group('Skills', equipment.skills.map(skill => recorded(skill.name, sourceOf(skill)))),
    group('Tools', equipment.tools.map(tool => recorded(tool.name, tool.source === 'gateway' ? 'From the model gateway' : 'From your Team'))),
    group('Plugins', equipment.plugins.map(plugin => recorded(plugin.name, plugin.version ? `Version ${plugin.version}` : ''))),
    group('Rules', rules),
  ].join('');
  const missing = equipment.omitted ? `<p class="agent-build-note">${escape(plural(equipment.omitted, 'more item', 'more items'))} did not fit in the record.</p>` : '';
  return `<details class="agent-build-everything" id="${id}-everything"><summary>Everything it was given${icon('chevron-down')}</summary><div class="agent-build-record">${body}</div>${missing}</details>`;
}

/**
 * What an agent is built from, drawn as its parts are connected: the harness holds its skills and tools, LiteLLM is the
 * line to the model, and the model stands on the machine it runs on. Under that what the Run took and everything it was
 * given. A part nobody reported says so.
 * @param {object} agent A `workAgent` result. Its `skillUse`, when the transcript was read, says which skills it opened.
 * @param {{ id: string, now?: number, doing?: string, actions?: string }} options `id` is the id of the block, `doing` the line, as markup, about what the agent is at now, and `actions` the markup of its buttons.
 * @returns {string}
 */
export function agentBuild(agent, { id, now = Date.now(), doing = '', actions = '' }) {
  const own = `${escape(id)}-${escape(agent.runId)}`;
  const name = agent.made ? `<a href="#agents/${escape(agent.made.id)}">${escape(agent.made.name)}</a>` : escape(agent.role);
  const about = [agent.made ? agent.role : '', agent.task, agent.round ? `Round ${agent.round}` : '', agent.tries > 1 ? plural(agent.tries, 'try', 'tries') : ''].filter(Boolean).join(' · ');
  const said = [agent.did ? `<strong>${escape(agent.did)}.</strong>` : '', agent.why ? escape(agent.why) : ''].filter(Boolean).join(' ');
  return `<section class="agent-build" id="${escape(id)}" data-run="${escape(agent.runId)}" aria-labelledby="${own}"><header class="agent-build-head"><div><h3 class="agent-build-name" id="${own}">${name}</h3><p class="agent-build-note">${escape(about)}</p></div>${said ? `<p class="agent-build-did">${said}</p>` : ''}${actions ? `<div class="agent-build-actions">${actions}</div>` : ''}</header>${doing}${drawingOf(agent, own)}<footer class="agent-build-foot">${figures(agent, now)}${statistics(agent, own)}${everything(agent, own)}</footer></section>`;
}
