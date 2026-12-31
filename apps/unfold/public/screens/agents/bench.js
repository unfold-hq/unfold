import { agentFits, limits, offeredParts, parts, stuckWords } from '../../core/agent-bench.js';
import { escape } from '../../core/dom.js';
import { listed, plural, relativeWords } from '../../core/format.js';
import { agentTruth, harnessFacts, harnessMark, harnessesNotOffered, modelFacts, modelMark } from '../../core/harnesses.js';
import { modelPlace } from '../../core/run-profile.js';
import { agentParts, button, callout, cluster, columns, disclosure, dl, field, form, iconButton, menu, note, pickTile, pickTiles, row, rows, section, segmented, stack, toolbar } from '../../core/ui.js';

const hints = {
  harness: 'A harness is the program that does the work. It opens files, runs commands and edits code. Press one, or drag it into the drawing.',
  model: 'A model (LLM) does the thinking. You choose it apart from the harness. Press one, or drag it into the drawing.',
  skills: 'What it knows how to do. Press what it needs, or drag it into the drawing.',
  tools: 'What it can reach. Press what it needs, or drag it into the drawing.',
  rules: 'What it must watch for, and when it stops. These hold for this agent in every Team.',
};
const kinds = { harness: 'Harness', model: 'Model' };
const offerWords = {
  skills: { label: 'Skills it gets', action: 'agent-skills', unit: 'skill', none: 'Your Teams have no skills to choose from. An administrator adds a skill source in Ploeg.' },
  tools: { label: 'Tools it gets', action: 'agent-tools', unit: 'tool', none: 'Your Teams have no tools to choose from. An administrator adds an MCP server in Ploeg.' },
};
const inForm = { agentField: true };

const changeButton = kind => button({ label: 'Change', size: 'sm', variant: 'ghost', action: 'agent-part', data: { id: kind }, ariaLabel: `Change the ${kind}` });

function insidePart(kind, label, draft, offers, locked) {
  const chosen = draft[kind], name = id => offers.find(offer => offer.id === id)?.name ?? id;
  const take = id => locked ? '' : iconButton({ icon: 'x', label: `Take ${name(id)} out`, size: 'xs', action: 'agent-use', data: { kind, key: id } });
  return { label, items: (chosen ?? []).map(id => ({ name: name(id), take: take(id) })), note: chosen ? 'None' : 'Everything the step has', data: { slot: kind } };
}

function insideRules(draft, others) {
  const next = others.find(({ id }) => id === draft.whenStuck);
  const items = [draft.instructions.trim() ? 'Instructions of its own' : '', draft.maxBudgetUsd ? `At most US$ ${draft.maxBudgetUsd}` : '', draft.maxMinutes ? `At most ${draft.maxMinutes} min` : '', next ? `${next.name} goes on when it gets stuck` : ''].filter(Boolean);
  return { label: 'Rules', items: items.map(name => ({ name })), note: 'As the Team has them' };
}

/** The agent drawn as its parts are connected. A person who may change it can drag parts into the drawing. */
function drawing(draft, steps, others, { locked = false } = {}) {
  const harness = harnessFacts(draft.harness), model = modelFacts(draft.model), offered = offeredParts(steps);
  return agentParts({
    harness: { name: harness.name, mark: harnessMark(draft.harness), note: harness.by, about: 'Does the work', change: locked ? '' : changeButton('harness'), data: { slot: 'harness' } },
    model: { name: model.name, mark: modelMark(draft.model), note: draft.model && modelPlace(draft.model) ? '' : model.by, about: 'Does the thinking', change: locked ? '' : changeButton('model'), data: { slot: 'model' } },
    inside: [insidePart('skills', 'Skills', draft, offered.skills, locked), insidePart('tools', 'Tools', draft, offered.tools, locked), insideRules(draft, others)],
    place: modelPlace(draft.model),
  });
}

function truth(draft, steps) {
  const { fits, text } = agentFits(draft, steps), words = agentTruth(draft);
  return `<div aria-live="polite">${text && !fits ? callout({ tone: 'attention', title: words, body: `<p>${escape(text)}</p>` }) : note({ text: [words, text].filter(Boolean).join(' ') })}</div>`;
}

const tileId = (kind, key) => `part-${kind}-${key.replaceAll(/[^A-Za-z0-9-]/g, '-') || 'own'}`;
const partTile = (kind, { key, name, by, text }, pressed, mark = '') => pickTile({ id: tileId(kind, key), kind: kinds[kind], mark, title: name, by, text, pressed, draggable: true, action: 'agent-use', data: { kind, key } });

function harnessTiles(draft, offered) {
  const others = harnessesNotOffered(offered);
  const known = rows(others.map(({ key, name, by, text }) => row({ lead: harnessMark(key), title: name, text, meta: escape(by) })), { framed: true });
  return stack([
    pickTiles(offered.map(key => partTile('harness', harnessFacts(key), draft.harness === key, harnessMark(key))), { label: 'Harnesses' }),
    others.length ? disclosure({ id: 'agent-other-harnesses', summary: 'Harnesses your Teams do not offer', plain: true, body: [note({ text: 'These are harnesses too, not models. An administrator adds one to a Team in Ploeg.' }), known] }) : '',
  ]);
}

const holds = ({ contents }, unit) => contents.length ? `${plural(contents.length, unit)}: ${listed(contents.length > 6 ? [...contents.slice(0, 5), `${contents.length - 5} more`] : contents)}.` : '';

function offerTiles(kind, draft, offers) {
  const { label, action, unit, none } = offerWords[kind];
  if (!offers.length) return note({ text: none });
  const some = Array.isArray(draft[kind]);
  return stack([
    toolbar(segmented({ label, action, items: [{ id: 'all', label: 'Everything the step has', selected: !some }, { id: 'some', label: 'Only what I choose', selected: some }] })),
    pickTiles(offers.map(offer => partTile(kind, { key: offer.id, name: offer.name, text: holds(offer, unit) }, some && draft[kind].includes(offer.id))), { label: label.split(' ')[0] }),
  ]);
}

function stuckField(draft, steps, others) {
  if (!steps.some(step => step.handOver) || !others.length) return '';
  const options = [{ value: '', label: 'Ask me' }, ...others.map(({ id, name }) => ({ value: id, label: `Hand over to ${name}` }))];
  return field({ id: 'agent-stuck', name: 'whenStuck', label: 'When it gets stuck', type: 'select', value: draft.whenStuck, options, hintHtml: `<span aria-live="polite">${escape(stuckWords(draft, steps, others))}</span>`, data: inForm });
}

function ruleFields(draft, steps, others) {
  return stack([
    field({ id: 'agent-instructions', name: 'instructions', label: 'What it must watch for', type: 'textarea', rows: 4, maxlength: limits.instructions, value: draft.instructions, hint: 'It reads this at every step it does, next to the task. Never put a password or key here.', data: inForm }),
    columns([
      field({ id: 'agent-usd', name: 'maxBudgetUsd', label: 'Cost of one step, at most', type: 'money', value: draft.maxBudgetUsd, hint: 'Empty: what the Team lets the step cost. An agent never gets more than that.', data: inForm }),
      field({ id: 'agent-minutes', name: 'maxMinutes', label: 'Minutes for one step, at most', inputmode: 'numeric', autocomplete: 'off', value: draft.maxMinutes, hint: 'Empty: the time the Team has. Ploeg stops the step when the time is up.', data: inForm }),
    ], { min: 'sm' }),
    stuckField(draft, steps, others),
  ]);
}

/** What a person can choose for one kind of part, or the fields of the rules. */
export function benchPart({ part, draft, steps, others = [] }) {
  const offered = offeredParts(steps);
  const kept = kind => draft[kind] && !offered[kind].includes(draft[kind]) ? [draft[kind], ...offered[kind]] : offered[kind];
  if (part === 'harness') return harnessTiles(draft, kept('harness'));
  if (part === 'model') return pickTiles(kept('model').map(key => partTile('model', modelFacts(key), draft.model === key, modelMark(key))), { label: 'Models' });
  return part === 'rules' ? ruleFields(draft, steps, others) : offerTiles(part, draft, offered[part]);
}

const othersOf = (draft, tenants) => (tenants.find(({ tenant }) => tenant === draft.tenant)?.agents ?? []).filter(({ id }) => id !== draft.id);

function nameFields(draft, agent, tenants) {
  const name = field({ id: 'agent-name', name: 'name', label: 'Name', value: draft.name, maxlength: 80, autocomplete: 'off', required: true, placeholder: 'House builder', width: 'md', data: inForm });
  const tenant = agent || tenants.length < 2 ? '' : field({ id: 'agent-tenant', name: 'tenant', label: 'Tenant', type: 'select', value: draft.tenant, options: tenants, width: 'md', data: inForm });
  return tenant ? columns([name, tenant]) : name;
}

function benchEnd({ agent, changed, said, busy }) {
  const status = `<span role="status">${escape(said || (changed && agent ? 'Not saved yet.' : ''))}</span>`;
  return {
    actions: [
      button({ label: busy ? 'Saving…' : agent ? 'Save' : 'Make the agent', variant: changed || !agent ? 'primary' : 'secondary', type: 'submit', id: 'agent-save', busy }),
      changed && agent ? button({ label: 'Undo', variant: 'ghost', action: 'agent-undo' }) : '',
      agent ? menu({ id: 'agent-more', items: [button({ label: 'Make a copy', icon: 'copy', variant: 'ghost', action: 'agent-copy' }), button({ label: 'Remove', icon: 'trash', variant: 'danger-ghost', action: 'agent-remove' })] }) : '',
    ],
    noteHtml: `${status} ${agent ? `Version ${agent.version} · changed by ${escape(agent.updatedBy)} ${escape(relativeWords(agent.updatedAt))}` : 'Then put it on a step under Team, or choose it when you start work.'}`,
  };
}

/** The form that makes or changes one agent. */
export function agentBench(model) {
  const { draft, agent, steps, part, tenants, editableTenants } = model, others = othersOf(draft, tenants);
  const choices = stack([
    toolbar(segmented({ label: 'Parts', action: 'agent-part', items: parts.map(([id, label]) => ({ id, label, selected: id === part })) })),
    note({ text: hints[part] }), benchPart({ part, draft, steps, others }),
  ]);
  return form({
    name: 'agent', label: agent ? agent.name : 'New agent', novalidate: true, ...benchEnd(model),
    fields: [nameFields(draft, agent, editableTenants), drawing(draft, steps, others), truth(draft, steps), choices, '<div id="agent-failure" role="alert"></div>'],
  });
}

/** An agent for somebody who may look and not change. */
export function agentReading({ agent, draft, steps, tenants }) {
  const others = othersOf(draft, tenants), next = others.find(({ id }) => id === draft.whenStuck);
  const facts = [['What it must watch for', draft.instructions], ['Cost of one step, at most', draft.maxBudgetUsd ? `US$ ${draft.maxBudgetUsd}` : ''], ['Minutes for one step, at most', draft.maxMinutes], ['When it gets stuck', next ? `${next.name} goes on` : '']].filter(([, value]) => value);
  return section({ id: 'agent-reading', title: agent.name, body: stack([drawing(draft, steps, others, { locked: true }), truth(draft, steps), facts.length ? dl(facts.map(([term, value]) => [term, escape(value)])) : '', note({ text: `Version ${agent.version}. Your account can look and not change.` })]) });
}

/** Above the buttons: why Unfold did not save the agent. */
export const agentFailure = ({ message, code }) => callout({ tone: 'danger', title: 'Not saved', body: `<p>${escape(message)}</p>`, actions: code === 'agent_changed' ? cluster(button({ label: 'Drop my change and reload', size: 'sm', action: 'agent-undo', data: { reload: true } })) : '' });
