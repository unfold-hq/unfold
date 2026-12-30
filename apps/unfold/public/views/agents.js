import { state, onForget, disconnect } from '../core/state.js';
import { api } from '../core/api.js';
import { $, renderHtml, notify } from '../core/dom.js';
import { agentBody, agentDraft, agentProblems, copiedDraft, isChanged, withPart } from '../core/agent-bench.js';
import { dragCards } from '../core/dragging.js';
import { listed } from '../core/format.js';
import { agentsPage } from '../screens/agents/agents.js';
import { agentFailure } from '../screens/agents/bench.js';
import { shell } from '../shell.js';
import { confirmAction, fieldError } from './dialogs.js';

const empty = () => ({ chosen: '', answer: null, error: '', drafts: new Map(), part: 'harness', wanted: null, said: { of: '', text: '' }, busy: false, read: 0 });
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
  const again = !id && dataset?.action ? `#agents [data-action="${CSS.escape(dataset.action)}"]${dataset.id ? `[data-id="${CSS.escape(dataset.id)}"]` : ''}` : '';
  renderHtml(shell(agentsPage(model()), { title: 'Agents', subtitle: 'An agent is a harness and a model, with what you give them. It does one step of a task.', ...(view.chosen ? { back: { label: 'Agents', href: '#agents' } } : {}) }), { keepFolds: true });
  if (again) document.querySelector(again)?.focus({ preventScroll: true });
}

/** Starts a new agent from the harness and the model of a result, and keeps what the person had filled in already. */
function startWanted() {
  if (!view.wanted || !view.answer) return;
  const agent = { ...view.drafts.get('new') ?? saved(null), ...view.wanted };
  Object.assign(view, { wanted: null, part: 'skills' });
  view.drafts.set('new', agent);
  history.replaceState(null, '', '#agents/new');
}

async function loadAgents() {
  const read = ++view.read;
  view.error = '';
  try { const answer = await api(address()); if (read === view.read) view.answer = answer; startWanted(); }
  catch (error) { if (error.status !== 401 && read === view.read) view.error = error.message; }
  if (read === view.read && state.view === 'agents') renderAgents();
}

async function enterAgents({ id = '', harness = '', model = '' } = {}) {
  disconnect();
  Object.assign(state, { session: null, view: 'agents' });
  Object.assign(view, { chosen: id, wanted: harness ? { harness, model } : null });
  startWanted();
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
  draftTo(draft => ({ ...draft, [field.name]: field.value, ...(field.name === 'tenant' ? { whenStuck: '' } : {}) }));
  if (field.getAttribute('aria-invalid') === 'true') fieldError(field.form, field.id, agentProblems(drafted(opened()))[field.id]);
  if (before !== view.drafts.has(opened().key) || ['tenant', 'whenStuck'].includes(field.name)) renderAgents();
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
    const shown = $('form[data-form="agent"]') ?? form;
    for (const [id, message] of Object.entries(problems)) fieldError(shown, id, message);
    document.getElementById(wrong)?.focus();
    return;
  }
  view.busy = true;
  renderAgents();
  let agent, lists;
  try { ({ agent, lists } = await api(address(open.agent?.id), { method: open.agent ? 'PATCH' : 'POST', body: JSON.stringify(agentBody(draft, open.agent)) })); }
  catch (error) {
    view.busy = false;
    if (state.view !== 'agents') { notify(error.message, true); return; }
    renderAgents();
    $('#agent-failure').innerHTML = agentFailure(error);
    return;
  }
  Object.assign(view, { busy: false, said: { of: agent.id, text: savedWords(open.agent, agent, lists) } });
  view.drafts.delete(open.key);
  await loadAgents();
  if (!open.agent && state.view === 'agents') location.hash = `agents/${agent.id}`;
}

function savedWords(before, after, lists) {
  if (!before) return 'Made. Put it on a step under Team, or choose it when you start work.';
  const behind = (lists ?? []).some(list => !list.follows) ? ' Some Lists do not have this change yet: see Team.' : '';
  if (before.version === after.version) return `Saved.${behind}`;
  return `Saved as version ${after.version}. Work that started with version ${before.version} keeps it.${behind}`;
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
  const { agent } = opened(), helped = everyAgent().filter(({ whenStuck }) => whenStuck === agent.id).map(({ name }) => name);
  const asks = helped.length ? ` ${listed(helped)} then ${helped.length === 1 ? 'waits' : 'wait'} for you when stuck.` : '';
  confirmAction(`Remove ${agent.name}?`, `It leaves every step it stands on, and nobody can choose it any more.${asks} Work that started with it keeps running.`, 'Remove agent', async () => {
    await api(address(agent.id), { method: 'DELETE' });
    view.drafts.delete(agent.id);
    notify(`Removed ${agent.name}.`);
    await loadAgents();
    location.hash = 'agents';
  }, { tone: 'danger' });
}

dragCards({
  card: '.pick-tile', slot: '[data-slot]', when: () => state.view === 'agents',
  fits: (held, slot) => held.kind === slot.dataset.slot, drop: held => use({ dataset: held }, { keep: true }),
});

/**
 * Agents (`#agents`, `#agents/new`, `#agents/new/<harness>/<model>` and `#agents/<id>`): where people make an agent from a harness and a model, with
 * skills, tools, instructions and limits. A change that is not saved stays until the person saves it, undoes it or signs out.
 */
export default {
  id: 'agents',
  match: hash => {
    const pair = /^agents\/new\/([^/]{1,200})\/([^/]{1,400})$/.exec(hash), match = /^agents(?:\/(new|ag-[0-9a-f]{12}))?$/.exec(hash);
    if (pair) return { id: 'new', harness: decodeURIComponent(pair[1]), model: decodeURIComponent(pair[2]) };
    return match ? (match[1] ? { id: match[1] } : {}) : null;
  },
  enter: enterAgents,
  render: renderAgents,
  actions: { 'agent-part': openPart, 'agent-use': control => use(control), 'agent-skills': choose('skills'), 'agent-tools': choose('tools'), 'agent-undo': undo, 'agent-copy': copy, 'agent-remove': remove, 'agents-reload': loadAgents },
  inputs: { '[data-agent-field]': write },
  forms: { agent: save },
};
