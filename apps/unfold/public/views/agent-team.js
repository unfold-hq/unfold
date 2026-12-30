import { state, onForget, disconnect } from '../core/state.js';
import { api } from '../core/api.js';
import { renderHtml, notify } from '../core/dom.js';
import { fitsSeat, placeAfter, placedWords, placeOf, seatsOf, teamTitle } from '../core/agent-team.js';
import { lineEarlier, lineEarlierWords, lineGoneWords, lineReady, linesOf, lineWith, lineWords } from '../core/agent-lines.js';
import { fillIn, filledWords, placesOf } from '../core/agent-fill.js';
import { triedWords } from '../core/agent-trials.js';
import { readResults, resultsPath } from '../core/agent-scores.js';
import { dragCards } from '../core/dragging.js';
import { teamPage } from '../screens/agents/team.js';
import { shell } from '../shell.js';

const empty = () => ({ answer: null, placed: null, results: null, error: '', place: { tenant: '', project: '', team: '' }, picked: '', draft: null, said: '', about: 'steps', undo: null, busy: false, read: 0 });
const view = empty();
onForget(() => Object.assign(view, empty(), { read: view.read + 1 }));

const here = () => view.answer && view.placed ? placeOf(view.answer, view.placed, view.place) : null;
const seat = role => seatsOf(view.answer, here()).find(entry => entry.step.role === role);
const agentOf = id => view.answer.tenants.flatMap(tenant => tenant.agents).find(agent => agent.id === id) ?? null;

/** How to find the control that has the keyboard again once the screen is drawn anew. */
function heldControl() {
  const { id, dataset } = document.activeElement ?? {};
  const named = name => dataset[name] ? `[data-${name}="${CSS.escape(dataset[name])}"]` : '';
  return id ? `#${CSS.escape(id)}` : dataset?.action ? `#agent-team ${named('action')}${named('role')}${named('index')}` : '';
}

/** Draws the screen again and keeps the keyboard on the control it was on. */
function renderTeam(held = heldControl()) {
  renderHtml(shell(teamPage(view), { title: teamTitle(here()?.project), documentTitle: 'Team', subtitle: 'Who does each step of the work, unless you choose somebody else for one task.' }));
  if (held) document.querySelector(held)?.focus({ preventScroll: true });
}

async function loadTeam() {
  const read = ++view.read;
  view.error = '';
  try {
    const [answer, placed] = await Promise.all([api('/api/agents'), api('/api/agent-placements')]);
    if (read === view.read) Object.assign(view, { answer, placed });
  } catch (error) { if (error.status !== 401 && read === view.read) view.error = error.message; }
  if (read === view.read && state.view === 'agent-team') renderTeam();
}

/** Adds how each step goes to what is on the screen. The page works without it, so a failure stays silent. */
async function loadScores() {
  const at = here();
  if (!at?.team) return;
  const path = resultsPath(at), results = await api(path).then(readResults, () => null);
  if (state.view !== 'agent-team' || resultsPath(here()) !== path) return;
  view.results = results;
  renderTeam();
}

async function enterTeam({ project = '' } = {}) {
  disconnect();
  Object.assign(state, { session: null, view: 'agent-team' });
  if (project !== view.place.project) Object.assign(view, { results: null, draft: null, said: '', undo: null, place: { ...view.place, project, team: '' } });
  renderTeam();
  await loadTeam();
  await loadScores();
}

/**
 * Sends a change and draws the screen with its answer. The keyboard goes back to the control that made the change, or to
 * Undo or the title where that control is gone.
 */
async function change(send, done) {
  if (view.busy) return;
  const held = heldControl();
  Object.assign(view, { busy: true, read: view.read + 1 });
  renderTeam();
  try { Object.assign(view, { placed: { ...view.placed, ...await send() }, ...done }); }
  catch (error) { notify(error.message, true); }
  view.busy = false;
  if (state.view !== 'agent-team') return;
  renderTeam(held);
  if (held && document.activeElement === document.body) (document.querySelector('[data-said] [data-action="team-undo"]') ?? document.querySelector('#page-title'))?.focus({ preventScroll: true });
}

/** Saves who does which steps as one change, with who stood there and who was tried there kept for Undo. */
function save(places, said, { undoable = true } = {}) {
  const { tenant, project, team } = here(), before = places.map(({ role }) => { const { own, trial } = seat(role); return { role, agent: own ?? null, ...(trial?.here ? { trial: trial.id } : {}) }; });
  const undo = undoable ? () => save(before, before.length === 1 ? wordsFor(before[0]) : 'The steps are as they were, from the next task.', { undoable: false }) : null;
  return change(() => api('/api/agent-placements', { method: 'PUT', body: JSON.stringify({ tenant: tenant.tenant, project: project?.id ?? '', team, places }) }), { picked: '', said, about: 'steps', undo });
}

const wordsFor = ({ role, agent }) => { const { project } = here(); return placedWords({ role, project, agent: agent || project && agent === '' ? agentOf(agent) : project ? agentOf(seat(role).above) : null }); };
const place = (role, agent) => save([{ role, agent }], wordsFor({ role, agent }));

/** Starts, stops or goes on with a trial, and offers the opposite as Undo. */
function tryOut(role, asked, said, undo = null) {
  const { tenant, project, team } = here();
  return change(() => api('/api/agent-placements/trials', { method: 'PUT', body: JSON.stringify({ tenant: tenant.tenant, project: project?.id ?? '', team, role, ...asked }) }), { picked: '', said, about: 'steps', undo });
}

function startTrial({ dataset: { role } }) {
  const agent = agentOf(view.picked), { step } = seat(role);
  return tryOut(role, { agent: agent.id }, triedWords.start(agent, step, here().project), () => tryOut(role, { agent: null }, triedWords.stop(agent)));
}

function stopTrial({ dataset: { role } }) {
  const { trial: { id, agent } } = seat(role);
  return tryOut(role, { agent: null }, triedWords.stop(agent), () => tryOut(role, { trial: id }, triedWords.goOn(agent)));
}

/** Saves the lines for tickets with a label, with the ones that were there kept for Undo. */
function saveLines(lines, said, { undoable = true } = {}) {
  const at = here(), { own } = linesOf(at);
  const undo = undoable ? () => saveLines(own, 'The lines are as they were, from the next ticket.', { undoable: false }) : null;
  return change(() => api('/api/agent-placements/lines', { method: 'PUT', body: JSON.stringify({ tenant: at.tenant.tenant, project: at.project?.id ?? '', team: at.team, lines }) }), { draft: null, said, about: 'lines', undo });
}

const teamAgents = () => view.answer.tenants.find(({ tenant }) => tenant === here().tenant.tenant)?.agents ?? [];
const wordsOn = line => lineWords(line, view.answer.steps.filter(({ team }) => team === here().team), teamAgents());

/**
 * Takes a change to a line: the label it is for, or who does one of its steps. A new line waits until it says enough.
 * The save starts once the keyboard is on the next field, so that drawing the screen again leaves it there.
 */
function writeLine({ dataset, value }) {
  const { own } = linesOf(here()), index = Number(dataset.teamLine), before = own[index] ?? view.draft;
  const line = dataset.role ? lineWith(before, dataset.role, value) : { ...before, label: value.trim() };
  if (!own[index]) view.draft = line;
  if (own[index] || lineReady(line)) setTimeout(() => saveLines(own[index] ? own.with(index, line) : [...own, line], wordsOn(line)));
}

function addLine() {
  Object.assign(view, { draft: { label: '', agents: {} }, said: '', undo: null });
  renderTeam();
  document.querySelector(`#line-${linesOf(here()).own.length}-label`)?.focus();
}

function removeLine({ dataset }) {
  const { own } = linesOf(here()), line = own[Number(dataset.index)];
  if (line) return saveLines(own.filter(entry => entry !== line), lineGoneWords(line));
  view.draft = null;
  renderTeam();
}

function tryEarlier({ dataset }) {
  const { own } = linesOf(here()), index = Number(dataset.index);
  return saveLines(lineEarlier(own, index), lineEarlierWords(own[index]));
}

/** Puts agents on the steps by how the work went, for what the person says matters most. */
function fill({ value: goal }) {
  if (!goal || !view.results) return;
  const at = here(), agents = teamAgents();
  const filled = fillIn({ seats: seatsOf(view.answer, at), agents, results: view.results }, goal), places = placesOf(filled.chosen);
  const said = filledWords(filled, { changed: places.length > 0, project: at.project, fewest: view.results.fewest, goal });
  if (places.length) void save(places, said); else { Object.assign(view, { said, about: 'steps', undo: null }); renderTeam(); }
}

const chosen = { follow: null, team: '' };
const choose = field => void place(field.dataset.teamSeat, field.value in chosen ? chosen[field.value] : field.value);
const pick = ({ dataset }) => { view.picked = view.picked === dataset.id ? '' : dataset.id; renderTeam(); };

function goTo(field) {
  const { address, place } = placeAfter(view.place, field.dataset.teamPlace, field.value, 'team');
  Object.assign(view, { results: null, draft: null, said: '', undo: null, picked: '', place });
  if (address) location.hash = address; else { renderTeam(); void loadScores(); }
}

dragCards({
  card: '.pick-tile', slot: '[data-seat]', when: () => state.view === 'agent-team' && !view.busy,
  fits: (held, slot) => fitsSeat(seat(slot.dataset.seat), agentOf(held.id)), drop: (held, slot) => void place(slot.dataset.seat, held.id),
});

/**
 * Team (`#agents/team` for every project, `#agents/team/<project id>` for one): which agent stands on each step of the
 * work of a Team. A choice is saved at once and holds from the next task; Undo puts back who stood there.
 */
export default {
  id: 'agent-team',
  match: hash => { const match = /^agents\/team(?:\/(cp-[0-9a-f]{12}))?$/.exec(hash); return match ? (match[1] ? { project: match[1] } : {}) : null; },
  enter: enterTeam,
  render: () => renderTeam(),
  actions: {
    'team-pick': pick, 'team-put': ({ dataset }) => place(dataset.role, dataset.agent), 'team-try': startTrial, 'team-trial-stop': stopTrial, 'team-reset': ({ dataset }) => place(dataset.role, null),
    'team-undo': () => view.undo?.(), 'team-reload': loadTeam,
    'team-line-add': addLine, 'team-line-remove': removeLine, 'team-line-earlier': tryEarlier,
    'team-lists': () => change(() => api('/api/agent-placements/lists', { method: 'POST' }), {}),
  },
  changes: { '[data-team-fill]': fill, '[data-team-seat]': choose, '[data-team-place]': goTo, '[data-team-line]': writeLine },
};
