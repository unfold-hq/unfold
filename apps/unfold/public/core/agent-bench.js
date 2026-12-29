import { escape } from './dom.js';
import { button, callout, demoNote, disclosure, emptyState, iconButton, section, segmented, skeleton, budgetInput } from './ui.js';
import { amountText, listed, parseAmount, plural, relativeWords } from './format.js';
import { icon } from './icons.js';
import { goesOnAfter, unfitFor } from './agent-steps.js';
import { agentPair, agentTruth, harnessFacts, harnessMark, harnessesNotOffered, modelFacts, modelMark } from './harnesses.js';

/** What a person can give an agent, in the order they choose it. */
export const parts = Object.freeze([['harness', 'Harness'], ['model', 'Model'], ['skills', 'Skills'], ['tools', 'Tools'], ['rules', 'Rules']]);
const limits = { instructions: 4000, leastUsd: 0.1, leastMinutes: 5, mostMinutes: 1440 };
const words = {
  Harness: 'The program that does the work. It opens files, runs commands and edits code.',
  'Model (LLM)': 'Does the thinking. You choose it apart from the harness.',
  'Skills and tools': 'What it knows how to do, and what it can reach.',
  Rules: 'What it must watch for, and when it stops.',
};
const hints = {
  harness: 'Press one, or drag it to Harness.', model: 'Press one, or drag it to Model.',
  skills: 'Press what it needs, or drag it to Skills.', tools: 'Press what it needs, or drag it to Tools.', rules: 'These hold for this agent in every Team.',
};

const offerWords = {
  skills: { label: 'Skills it gets', action: 'agent-skills', unit: 'skill', none: 'Your Teams have no skills to choose from. An administrator adds a skill source in Ploeg.' },
  tools: { label: 'Tools it gets', action: 'agent-tools', unit: 'tool', none: 'Your Teams have no tools to choose from. An administrator adds an MCP server in Ploeg.' },
};

const uniqueBy = (list, key) => [...new Map(list.map(entry => [key(entry), entry])).values()];

/** Everything the steps of the Teams give an agent to choose from, each once. */
export function offeredParts(steps) {
  const offers = kind => uniqueBy(steps.flatMap(step => step[kind] ?? []), offer => offer.id);
  return { harness: [...new Set(steps.flatMap(step => step.harnesses.map(({ key }) => key)))], model: ['', ...new Set(steps.flatMap(step => step.models))], skills: offers('skills'), tools: offers('tools') };
}

/** What the form of an agent starts with: what it has, or for a new one the harness of the first step that changes code. */
export function agentDraft(agent, steps, tenant = '') {
  if (!agent) {
    const step = steps.find(entry => entry.writes) ?? steps[0];
    return { id: '', tenant, name: '', harness: step?.harness ?? '', model: '', skills: null, tools: null, instructions: '', maxBudgetUsd: '', maxMinutes: '', whenStuck: '' };
  }
  const { id, name, harness, model, skills, tools, instructions, maxBudgetUsd, maxMinutes, whenStuck = '' } = agent;
  return { id, tenant: agent.tenant, name, harness, model, skills, tools, instructions, maxBudgetUsd: maxBudgetUsd === null ? '' : amountText(maxBudgetUsd), maxMinutes: maxMinutes === null ? '' : String(maxMinutes), whenStuck };
}

/** A new draft with everything of another one, under a name of its own. */
export const copiedDraft = draft => ({ ...draft, id: '', name: `${draft.name} copy`.trim() });

/** Whether a draft says something else than what was saved. */
export const isChanged = (draft, saved) => JSON.stringify(draft) !== JSON.stringify(saved);

/** What a draft is sent as. */
export function agentBody(draft, agent) {
  const { name, harness, model, skills, tools, instructions, whenStuck } = draft;
  const number = (text, read) => String(text).trim() ? read(text) : null;
  return {
    ...(agent ? { updatedAt: agent.updatedAt } : draft.tenant ? { tenant: draft.tenant } : {}), name: name.trim(), harness, model, skills, tools, instructions: instructions.trim(),
    maxBudgetUsd: number(draft.maxBudgetUsd, parseAmount), maxMinutes: number(draft.maxMinutes, Number), whenStuck,
  };
}

/** What is wrong with a draft, by the id of its field. */
export function agentProblems(draft) {
  const usd = String(draft.maxBudgetUsd).trim(), minutes = String(draft.maxMinutes).trim();
  return {
    'agent-name': draft.name.trim() ? '' : 'Give the agent a name.',
    'agent-usd': !usd || parseAmount(usd) >= limits.leastUsd ? '' : 'Write an amount of at least 0.10, or leave it empty.',
    'agent-minutes': !minutes || (Number.isInteger(Number(minutes)) && Number(minutes) >= limits.leastMinutes && Number(minutes) <= limits.mostMinutes) ? '' : `Write whole minutes from ${limits.leastMinutes} to ${limits.mostMinutes}, or leave it empty.`,
  };
}

/** A draft after a person used one part in it. A harness and a model replace the one there is; a skill or a tool goes in, or out when it was in. */
export function withPart(draft, kind, key, { keep = false } = {}) {
  if (kind === 'harness' || kind === 'model') return { ...draft, [kind]: key };
  const chosen = draft[kind] ?? [];
  if (!chosen.includes(key)) return { ...draft, [kind]: [...chosen, key] };
  return keep ? draft : { ...draft, [kind]: chosen.filter(entry => entry !== key) };
}

/** Where an agent can work: the steps that take its harness and model, by Team, or why none does. */
export function agentFits(draft, steps) {
  if (!steps.length) return { fits: false, text: '' };
  const able = steps.filter(step => !unfitFor(draft, step));
  if (!able.length) return { fits: false, text: `No step takes this agent. ${[...new Set(steps.map(step => unfitFor(draft, step)))].slice(0, 1).join('')}` };
  const teams = [...new Set(able.map(step => step.team))];
  const names = team => listed([...new Set(able.filter(step => step.team === team).map(step => step.name))]);
  return { fits: true, text: `It can do ${listed(teams.map(team => `${names(team)} in ${team}`))}.` };
}

const introduction = () => `<dl class="agent-words">${Object.entries(words).map(([term, text]) => `<div><dt>${escape(term)}</dt><dd>${escape(text)}</dd></div>`).join('')}</dl>`;

function agentRow(agent, { agent: open, drafts, steps }) {
  const unfit = steps.length && !agentFits(agent, steps).fits;
  const note = drafts.has(agent.id) ? 'Not saved yet' : unfit ? 'No step takes it' : '';
  return `<li><a class="agent-row" href="#agents/${escape(agent.id)}" id="agent-row-${escape(agent.id)}"${agent.id === open?.id ? ' aria-current="true"' : ''}><strong class="agent-row-name">${escape(agent.name)}</strong>${agentPair(agent)}${note ? `<span class="agent-row-note">${note}</span>` : ''}</a></li>`;
}

function agentsNav(model) {
  const { tenants, mayMake } = model;
  const held = tenants.filter(tenant => tenant.agents.length), list = tenant => `<ul class="agent-list">${tenant.agents.map(agent => agentRow(agent, model)).join('')}</ul>`;
  const lists = held.length < 2 ? held.map(list).join('') : held.map(tenant => `<h2 class="agent-tenant">${escape(tenant.tenant)}</h2>${list(tenant)}`).join('');
  return `<nav class="agents-nav" aria-label="Your agents">${lists || '<p class="meta">No agents yet.</p>'}${mayMake ? button({ label: 'New agent', icon: 'plus', href: '#agents/new' }) : ''}</nav>`;
}

function slot(kind, label, mark, facts, draft, locked) {
  return `<div class="agent-slot" data-slot="${kind}" data-kind="${kind}"><span class="agent-tag">${label}</span><span class="agent-slot-fill">${mark(draft[kind])}<span><strong>${escape(facts.name)}</strong><span class="meta">${escape(facts.by)}</span></span></span>${locked ? '' : button({ label: 'Change', size: 'sm', variant: 'ghost', action: 'agent-part', data: { id: kind }, ariaLabel: `Change the ${kind}` })}</div>`;
}

function tray(kind, label, draft, offers, locked) {
  const chosen = draft[kind];
  const name = id => offers.find(offer => offer.id === id)?.name ?? id;
  const chips = (chosen ?? []).map(id => `<li class="agent-chip"><span>${escape(name(id))}</span>${locked ? '' : iconButton({ icon: 'x', label: `Take ${name(id)} out`, size: 'xs', action: 'agent-use', data: { kind, key: id } })}</li>`).join('');
  const body = chips ? `<ul class="agent-chips">${chips}</ul>` : `<span class="meta">${chosen ? 'None' : 'Everything the step has'}</span>`;
  return `<div class="agent-tray" data-slot="${kind}" data-kind="${kind}"><span class="agent-tag">${label}</span>${body}</div>`;
}

function partCard(kind, { key, name, by, text }, pressed, mark = '') {
  const tag = { harness: 'Harness', model: 'Model' }[kind];
  return `<button type="button" class="part-card" id="part-${kind}-${escape(key.replaceAll(/[^A-Za-z0-9-]/g, '-') || 'own')}" draggable="true" data-action="agent-use" data-kind="${kind}" data-key="${escape(key)}" aria-pressed="${pressed}">${tag ? `<span class="agent-tag">${tag}</span>` : ''}<span class="part-card-head">${mark}<span><strong>${escape(name)}</strong>${by ? `<span class="meta">${escape(by)}</span>` : ''}</span></span><span class="part-card-text">${escape(text)}</span></button>`;
}

const cards = list => `<div class="part-cards">${list.join('')}</div>`;

function harnessCards(draft, offered) {
  const others = harnessesNotOffered(offered);
  const known = others.map(({ key, name, by, text }) => `<li class="part-known">${harnessMark(key)}<span><strong>${escape(name)}</strong> <span class="meta">${escape(by)}</span><br>${escape(text)}</span></li>`).join('');
  return cards(offered.map(key => partCard('harness', harnessFacts(key), draft.harness === key, harnessMark(key)))) + (others.length ? disclosure({ id: 'agent-other-harnesses', summary: 'Harnesses your Teams do not offer', plain: true, body: `<p class="meta">These are harnesses too, not models. An administrator adds one to a Team in Ploeg.</p><ul class="part-known-list">${known}</ul>` }) : '');
}

const holds = ({ contents }, unit) => contents.length ? `${plural(contents.length, unit)}: ${listed(contents.length > 6 ? [...contents.slice(0, 5), `${contents.length - 5} more`] : contents)}.` : '';

function offerCards(kind, draft, offers) {
  const { label, action, unit, none } = offerWords[kind];
  if (!offers.length) return `<p class="meta">${none}</p>`;
  const some = Array.isArray(draft[kind]);
  const choice = segmented({ label, action, items: [{ id: 'all', label: 'Everything the step has', selected: !some }, { id: 'some', label: 'Only what I choose', selected: some }] });
  return `${choice}${cards(offers.map(offer => partCard(kind, { key: offer.id, name: offer.name, by: '', text: holds(offer, unit) }, some && draft[kind].includes(offer.id))))}`;
}

/** What happens when an agent gets stuck, in full sentences: who goes on, and on which of its steps a person is asked all the same. */
export function stuckWords(draft, steps, agents) {
  const next = agents.find(agent => agent.id === draft.whenStuck);
  if (!next) return 'The task stops and waits for you.';
  const alone = [...new Set(steps.filter(step => !unfitFor(draft, step) && !goesOnAfter(draft, step, agents)).map(step => step.name))];
  return `${next.name} goes on once, on the same branch, and that costs another step. When that one gets stuck too, the task waits for you.${alone.length ? ` ${next.name} cannot do ${listed(alone)}, so there the task waits for you at once.` : ''}`;
}

function stuckField(draft, steps, agents) {
  if (!steps.some(step => step.handOver) || !agents.length) return '';
  const options = [['', 'Ask me'], ...agents.map(({ id, name }) => [id, `Hand over to ${name}`])].map(([id, text]) => `<option value="${escape(id)}"${id === draft.whenStuck ? ' selected' : ''}>${escape(text)}</option>`).join('');
  return `<div class="field agent-rules-wide"><label class="field-label" for="agent-stuck">When it gets stuck</label><select id="agent-stuck" name="whenStuck" aria-describedby="agent-stuck-hint" data-agent-field>${options}</select><p class="field-hint" id="agent-stuck-hint" aria-live="polite">${escape(stuckWords(draft, steps, agents))}</p></div>`;
}

function rules(draft, steps, agents) {
  const field = (id, label, control, hint) => `<div class="field"><label class="field-label" for="${id}">${label}</label>${control}<p class="field-hint" id="${id}-hint">${hint}</p><p class="field-error" data-error-for="${id}" id="${id}-error" hidden></p></div>`;
  return `<div class="agent-rules"><div class="field agent-rules-wide"><label class="field-label" for="agent-instructions">What it must watch for</label><textarea id="agent-instructions" name="instructions" rows="4" maxlength="${limits.instructions}" aria-describedby="agent-instructions-hint" data-agent-field>${escape(draft.instructions)}</textarea><p class="field-hint" id="agent-instructions-hint">It reads this at every step it does, next to the task. Never put a password or key here.</p></div>${
    field('agent-usd', 'Cost of one step, at most', budgetInput({ id: 'agent-usd', name: 'maxBudgetUsd', value: draft.maxBudgetUsd, required: false, attrs: 'aria-describedby="agent-usd-hint agent-usd-error" data-agent-field' }), 'Empty: what the Team lets the step cost. An agent never gets more than that.')}${
    field('agent-minutes', 'Minutes for one step, at most', `<input id="agent-minutes" name="maxMinutes" type="text" inputmode="numeric" autocomplete="off" value="${escape(draft.maxMinutes)}" aria-describedby="agent-minutes-hint agent-minutes-error" data-agent-field>`, 'Empty: the time the Team has. Ploeg stops the step when the time is up.')}${stuckField(draft, steps, agents)}</div>`;
}

/** The cards of one kind of part, or the rules. */
export function benchPart({ part, draft, steps, others = [] }) {
  const offered = offeredParts(steps);
  const kept = kind => draft[kind] && !offered[kind].includes(draft[kind]) ? [draft[kind], ...offered[kind]] : offered[kind];
  if (part === 'harness') return harnessCards(draft, kept('harness'));
  if (part === 'model') return cards(kept('model').map(key => partCard('model', modelFacts(key), draft.model === key, modelMark(key))));
  return part === 'rules' ? rules(draft, steps, others) : offerCards(part, draft, offered[part]);
}

function benchFoot({ agent, changed, said, busy }) {
  const save = button({ label: busy ? 'Saving…' : agent ? 'Save' : 'Make the agent', variant: 'primary', type: 'submit', id: 'agent-save', busy });
  const undo = changed && agent ? button({ label: 'Undo', variant: 'ghost', action: 'agent-undo' }) : '';
  const more = agent ? `<span class="agent-foot-more">${button({ label: 'Make a copy', icon: 'copy', variant: 'ghost', action: 'agent-copy' })}${button({ label: 'Remove', icon: 'trash', variant: 'danger-ghost', action: 'agent-remove' })}</span>` : '';
  return `<div id="agent-failure" role="alert"></div><div class="agent-foot">${save}${undo}<span class="agent-said" role="status">${escape(said || (changed && agent ? 'Not saved yet.' : ''))}</span>${more}</div>${agent ? `<p class="meta">Version ${agent.version} · changed by ${escape(agent.updatedBy)} ${escape(relativeWords(agent.updatedAt))}</p>` : '<p class="meta">Then put it on a step under Team, or choose it when you start work.</p>'}`;
}

const othersOf = (draft, tenants) => (tenants.find(({ tenant }) => tenant === draft.tenant)?.agents ?? []).filter(({ id }) => id !== draft.id);

const tenantField = (draft, tenants) => tenants.length < 2 ? '' : `<div class="field"><label class="field-label" for="agent-tenant">Tenant</label><select id="agent-tenant" name="tenant" data-agent-field>${tenants.map(tenant => `<option value="${escape(tenant)}"${tenant === draft.tenant ? ' selected' : ''}>${escape(tenant)}</option>`).join('')}</select></div>`;

const heart = (draft, steps, locked) => {
  const fits = agentFits(draft, steps), offered = offeredParts(steps);
  return `<div class="agent-slots">${slot('harness', 'Harness', harnessMark, harnessFacts(draft.harness), draft, locked)}<span class="agent-plus" aria-hidden="true">${icon('plus')}</span>${slot('model', 'Model (LLM)', modelMark, modelFacts(draft.model), draft, locked)}</div>
    <p class="agent-truth" aria-live="polite">${escape(agentTruth(draft))}${fits.text ? ` <span${fits.fits ? '' : ' data-tone="attention"'}>${escape(fits.text)}</span>` : ''}</p>
    <div class="agent-trays">${tray('skills', 'Skills', draft, offered.skills, locked)}${tray('tools', 'Tools', draft, offered.tools, locked)}</div>`;
};

/** The form that makes or changes one agent. */
export function agentBench(model) {
  const { draft, agent, steps, part, tenants, editableTenants } = model;
  return `<form class="agent-bench" data-form="agent" novalidate aria-label="${escape(agent ? agent.name : 'New agent')}">
    <div class="agent-names"><div class="field"><label class="field-label" for="agent-name">Name</label><input id="agent-name" name="name" maxlength="80" autocomplete="off" required value="${escape(draft.name)}" aria-describedby="agent-name-error" data-agent-field placeholder="House builder"><p class="field-error" data-error-for="agent-name" id="agent-name-error" hidden></p></div>${agent ? '' : tenantField(draft, editableTenants)}</div>
    ${heart(draft, steps, false)}
    <div class="agent-parts"><div class="agent-parts-head">${segmented({ label: 'Parts', action: 'agent-part', items: parts.map(([id, label]) => ({ id, label, selected: id === part })) })}<span class="meta">${escape(hints[part])}</span></div>${benchPart({ part, draft, steps, others: othersOf(draft, tenants) })}</div>
    ${benchFoot(model)}</form>`;
}

function agentReading({ agent, steps, tenants }) {
  const draft = agentDraft(agent, steps), next = othersOf(draft, tenants).find(({ id }) => id === draft.whenStuck);
  const facts = [agent.instructions ? ['What it must watch for', agent.instructions] : null, draft.maxBudgetUsd ? ['Cost of one step, at most', `US$ ${draft.maxBudgetUsd}`] : null, draft.maxMinutes ? ['Minutes for one step, at most', draft.maxMinutes] : null, next ? ['When it gets stuck', `${next.name} goes on`] : null].filter(Boolean);
  return `<section class="agent-bench" aria-labelledby="agent-reading"><h2 class="agent-reading-name" id="agent-reading">${escape(agent.name)}</h2>${heart(draft, steps, true)}${facts.length ? `<dl class="agent-facts">${facts.map(([term, value]) => `<dt>${term}</dt><dd>${escape(value)}</dd>`).join('')}</dl>` : ''}<p class="meta">Version ${agent.version}. Your account can look and not change.</p></section>`;
}

/** Above the buttons: why Unfold did not save the agent. */
export const agentFailure = ({ message, code }) => callout({ tone: 'danger', title: 'Not saved', body: `<p>${escape(message)}</p>`, actions: code === 'agent_changed' ? button({ label: 'Drop my change and reload', size: 'sm', action: 'agent-undo', data: { reload: true } }) : '' });

/**
 * The Agents screen: what an agent is, the agents there are and the one that is open. `model` is `{ answer, error,
 * chosen, agent, draft, changed, drafts, part, said, busy }`, with `answer` as `GET /api/agents` gives it.
 */
export function agentsPage(model) {
  const { answer, error, agent, draft } = model;
  if (error) return emptyState({ icon: 'alert', tone: 'danger', title: 'Could not read the agents', body: `<p>${escape(error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', action: 'agents-reload' }) });
  if (!answer) return skeleton({ rows: 4 });
  const { tenants, steps, message } = answer;
  const editableTenants = tenants.filter(tenant => tenant.mayEdit).map(({ tenant }) => tenant);
  const full = { ...model, tenants, steps, editableTenants, mayMake: editableTenants.length > 0 };
  const mayEdit = agent ? editableTenants.includes(agent.tenant) : editableTenants.length > 0;
  const missing = message ? callout({ tone: 'attention', title: 'No step can take an agent yet', body: `<p>${escape(message)}</p>` }) : '';
  const gone = model.chosen && model.chosen !== 'new' && !agent;
  const open = gone ? emptyState({ icon: 'bot', title: 'This agent is gone', body: '<p>Somebody removed it. Work it did stays as it is.</p>' }) : mayEdit && draft ? agentBench(full) : agent ? agentReading({ agent, steps, tenants }) : emptyState({ icon: 'bot', title: 'No agents yet', body: '<p>An operator or administrator makes one here.</p>' });
  return `<div class="agents" data-open="${Boolean(model.chosen)}">${answer.demo ? demoNote('Example agents, models and skills · no agent runs and no model is called') : ''}${introduction()}${missing}<div class="agents-make">${agentsNav(full)}${open}</div></div>`;
}
