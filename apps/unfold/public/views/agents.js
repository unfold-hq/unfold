import { state, onForget, disconnect } from '../core/state.js';
import { api } from '../core/api.js';
import { $, renderHtml, notify } from '../core/dom.js';
import { agentBody, agentDraft, agentFailure, agentProblems, agentsPage, copiedDraft, isChanged, withPart } from '../core/agent-bench.js';
import { shell } from '../shell.js';
import { confirmAction, fieldError } from './dialogs.js';

const empty = () => ({ chosen: '', answer: null, error: '', drafts: new Map(), part: 'harness', said: { of: '', text: '' }, busy: false, read: 0 });
const view = empty();
onForget(() => Object.assign(view, empty(), { read: view.read + 1 }));

const address = (id = '') => `/api/agents${id ? `/${encodeURIComponent(id)}` : ''}`;
const everyAgent = () => view.answer?.tenants.flatMap(tenant => tenant.agents) ?? [];
const editable = () => view.answer?.tenants.filter(tenant => tenant.mayEdit).map(({ tenant }) => tenant) ?? [];

function opened() {
  if (view.chosen === 'new') return { key: 'new', agent: null };
  const agent = view.chosen ? everyAgent().find(entry => entry.id === view.chosen) ?? null : everyAgent()[0] ?? null;
  return { key: agent?.id ?? 'new', agent };
}

const saved = agent => agentDraft(agent, view.answer?.steps ?? [], editable()[0]);
const drafted = ({ key, agent }) => view.drafts.get(key) ?? saved(agent);

function model() {
  const open = opened(), draft = view.answer ? drafted(open) : null;
  return { ...view, agent: open.agent, chosen: view.chosen || (open.agent ? '' : 'new'), draft, changed: view.drafts.has(open.key), said: view.said.of === open.key ? view.said.text : '' };
}

/** Draws the screen again and keeps the keyboard where it was, on a control that has no id of its own too. */
function renderAgents() {
  const { id, dataset } = document.activeElement ?? {};
  const again = !id && dataset?.action ? `.agents [data-action="${CSS.escape(dataset.action)}"]${dataset.id ? `[data-id="${CSS.escape(dataset.id)}"]` : ''}` : '';
  renderHtml(shell(agentsPage(model()), { title: 'Agents', subtitle: 'An agent is a harness and a model, with what you give them. It does one step of a task.', ...(view.chosen ? { back: { label: 'Agents', href: '#agents' } } : {}) }));
  if (again) document.querySelector(again)?.focus({ preventScroll: true });
}

async function loadAgents() {
  const read = ++view.read;
  view.error = '';
  try { const answer = await api(address()); if (read === view.read) view.answer = answer; }
  catch (error) { if (error.status !== 401 && read === view.read) view.error = error.message; }
  if (read === view.read && state.view === 'agents') renderAgents();
}

async function enterAgents({ id = '' } = {}) {
  disconnect();
  Object.assign(state, { session: null, view: 'agents' });
  view.chosen = id;
  renderAgents();
  if (!view.answer) await loadAgents(); else void loadAgents();
}

function draftTo(change) {
  const open = opened(), draft = change(drafted(open));
  if (isChanged(draft, saved(open.agent))) view.drafts.set(open.key, draft); else view.drafts.delete(open.key);
  view.said = { of: '', text: '' };
}

function write(field) {
  const before = view.drafts.has(opened().key);
  draftTo(draft => ({ ...draft, [field.name]: field.value }));
  if (field.getAttribute('aria-invalid') === 'true') fieldError(field.form, field.id, agentProblems(drafted(opened()))[field.id]);
  if (before !== view.drafts.has(opened().key)) renderAgents();
}

function use({ dataset: { kind, key } }, options) {
  draftTo(draft => withPart(draft, kind, key, options));
  renderAgents();
}

const choose = kind => ({ dataset }) => {
  draftTo(draft => ({ ...draft, [kind]: dataset.id === 'all' ? null : draft[kind] ?? [] }));
  renderAgents();
};

function openPart({ dataset }) {
  view.part = dataset.id;
  renderAgents();
}

async function save(_, form) {
  const open = opened(), draft = drafted(open), problems = agentProblems(draft);
  const wrong = Object.keys(problems).find(id => problems[id]);
  if (wrong) {
    if (wrong !== 'agent-name' && view.part !== 'rules') { view.part = 'rules'; renderAgents(); }
    const shown = $('.agent-bench') ?? form;
    for (const [id, message] of Object.entries(problems)) fieldError(shown, id, message);
    document.getElementById(wrong)?.focus();
    return;
  }
  view.busy = true;
  renderAgents();
  let agent;
  try { ({ agent } = await api(address(open.agent?.id), { method: open.agent ? 'PATCH' : 'POST', body: JSON.stringify(agentBody(draft, open.agent)) })); }
  catch (error) {
    view.busy = false;
    if (state.view !== 'agents') { notify(error.message, true); return; }
    renderAgents();
    $('#agent-failure').innerHTML = agentFailure(error);
    return;
  }
  Object.assign(view, { busy: false, said: { of: agent.id, text: savedWords(open.agent, agent) } });
  view.drafts.delete(open.key);
  await loadAgents();
  if (!open.agent && state.view === 'agents') location.hash = `agents/${agent.id}`;
}

function savedWords(before, after) {
  if (!before) return 'Made. Choose it at a step when you start work.';
  return before.version === after.version ? 'Saved.' : `Saved as version ${after.version}. Work that started with version ${before.version} keeps it.`;
}

async function undo({ dataset }) {
  view.drafts.delete(opened().key);
  if (dataset.reload) await loadAgents(); else renderAgents();
}

function copy() {
  const draft = copiedDraft(drafted(opened()));
  const put = () => { view.drafts.set('new', draft); location.hash = 'agents/new'; };
  if (view.drafts.has('new')) confirmAction('Replace the agent you were making?', 'You have a new agent that is not saved yet. The copy takes its place.', 'Replace it', put); else put();
}

function remove() {
  const { agent } = opened();
  confirmAction(`Remove ${agent.name}?`, 'Nobody can put it on a step any more. Work that started with it keeps running.', 'Remove agent', async () => {
    await api(address(agent.id), { method: 'DELETE' });
    view.drafts.delete(agent.id);
    notify(`Removed ${agent.name}.`);
    await loadAgents();
    location.hash = 'agents';
  }, { tone: 'danger' });
}

let held = null;
const slotUnder = event => held && state.view === 'agents' ? event.target.closest?.(`[data-slot="${CSS.escape(held.kind)}"]`) : null;
const mark = slot => { for (const each of document.querySelectorAll('[data-slot][data-over]')) if (each !== slot) each.removeAttribute('data-over'); slot?.setAttribute('data-over', ''); };

globalThis.document?.addEventListener('dragstart', event => {
  const card = event.target.closest?.('.part-card');
  if (!card) return;
  held = { ...card.dataset };
  event.dataTransfer.setData('text/plain', card.querySelector('strong').textContent);
  event.dataTransfer.effectAllowed = 'copy';
  document.querySelector(`[data-slot="${CSS.escape(held.kind)}"]`)?.setAttribute('data-wanted', '');
});
globalThis.document?.addEventListener('dragover', event => {
  const slot = slotUnder(event);
  if (held) mark(slot);
  if (!slot) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
});
globalThis.document?.addEventListener('drop', event => {
  if (!slotUnder(event)) return;
  event.preventDefault();
  use({ dataset: held }, { keep: true });
});
globalThis.document?.addEventListener('dragend', () => {
  held = null;
  mark(null);
  document.querySelector('[data-slot][data-wanted]')?.removeAttribute('data-wanted');
});

/**
 * Agents (`#agents`, `#agents/new` and `#agents/<id>`): where people make an agent from a harness and a model, with
 * skills, tools, instructions and limits. A change that is not saved stays until the person saves it, undoes it or signs out.
 */
export default {
  id: 'agents',
  match: hash => { const match = /^agents(?:\/(new|ag-[0-9a-f]{12}))?$/.exec(hash); return match ? (match[1] ? { id: match[1] } : {}) : null; },
  enter: enterAgents,
  render: renderAgents,
  actions: { 'agent-part': openPart, 'agent-use': control => use(control), 'agent-skills': choose('skills'), 'agent-tools': choose('tools'), 'agent-undo': undo, 'agent-copy': copy, 'agent-remove': remove, 'agents-reload': loadAgents },
  inputs: { '[data-agent-field]': write },
  forms: { agent: save },
};
