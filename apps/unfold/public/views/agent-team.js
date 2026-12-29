import { state, onForget, disconnect } from '../core/state.js';
import { api } from '../core/api.js';
import { renderHtml, notify } from '../core/dom.js';
import { agentPages, fitsSeat, placeAfter, placedWords, placeOf, seatsOf, teamPage, teamTitle } from '../core/agent-team.js';
import { fillIn, filledWords, placesOf } from '../core/agent-fill.js';
import { readResults, resultsPath } from '../core/agent-scores.js';
import { dragCards } from '../core/dragging.js';
import { shell } from '../shell.js';

const empty = () => ({ answer: null, placed: null, results: null, error: '', place: { tenant: '', project: '', team: '' }, picked: '', said: '', undo: null, busy: false, read: 0 });
const view = empty();
onForget(() => Object.assign(view, empty(), { read: view.read + 1 }));

const here = () => view.answer && view.placed ? placeOf(view.answer, view.placed, view.place) : null;
const seat = role => seatsOf(view.answer, here()).find(entry => entry.step.role === role);
const agentOf = id => view.answer.tenants.flatMap(tenant => tenant.agents).find(agent => agent.id === id) ?? null;

/** Draws the screen again and keeps the keyboard on the control it was on. */
function renderTeam() {
  const { id, dataset } = document.activeElement ?? {};
  const again = id ? `#${CSS.escape(id)}` : dataset?.action ? `.team [data-action="${CSS.escape(dataset.action)}"]${dataset.role ? `[data-role="${CSS.escape(dataset.role)}"]` : ''}` : '';
  renderHtml(shell(agentPages('agent-team') + teamPage(view), { title: teamTitle(here()?.project), documentTitle: 'Team', subtitle: 'Who does each step of the work, unless you choose somebody else for one task.' }));
  if (again) document.querySelector(again)?.focus({ preventScroll: true });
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
  if (project !== view.place.project) Object.assign(view, { results: null, said: '', undo: null, place: { ...view.place, project, team: '' } });
  renderTeam();
  await loadTeam();
  await loadScores();
}

async function change(send, done) {
  if (view.busy) return;
  Object.assign(view, { busy: true, read: view.read + 1 });
  renderTeam();
  try { Object.assign(view, { placed: { ...view.placed, ...await send() }, ...done }); }
  catch (error) { notify(error.message, true); }
  view.busy = false;
  if (state.view === 'agent-team') renderTeam();
}

/** Saves who does which steps as one change, with who stood there kept for Undo. */
function save(places, said, { undoable = true } = {}) {
  const { tenant, project, team } = here(), undo = undoable ? places.map(({ role }) => ({ role, agent: seat(role).own ?? null })) : null;
  return change(() => api('/api/agent-placements', { method: 'PUT', body: JSON.stringify({ tenant: tenant.tenant, project: project?.id ?? '', team, places }) }), { picked: '', said, undo });
}

const wordsFor = ({ role, agent }) => { const { project } = here(); return placedWords({ role, project, agent: agent || project && agent === '' ? agentOf(agent) : project ? agentOf(seat(role).above) : null }); };
const place = (role, agent) => save([{ role, agent }], wordsFor({ role, agent }));
const undo = () => save(view.undo, view.undo.length === 1 ? wordsFor(view.undo[0]) : 'The steps are as they were, from the next task.', { undoable: false });

/** Puts agents on the steps by how the work went, for what the person says matters most. */
function fill({ value: goal }) {
  if (!goal || !view.results) return;
  const at = here(), agents = view.answer.tenants.find(({ tenant }) => tenant === at.tenant.tenant).agents;
  const filled = fillIn({ seats: seatsOf(view.answer, at), agents, results: view.results }, goal), places = placesOf(filled.chosen);
  const said = filledWords(filled, { changed: places.length > 0, project: at.project, fewest: view.results.fewest, goal });
  if (places.length) void save(places, said); else { Object.assign(view, { said, undo: null }); renderTeam(); }
}

const chosen = { follow: null, team: '' };
const choose = field => void place(field.dataset.teamSeat, field.value in chosen ? chosen[field.value] : field.value);
const pick = ({ dataset }) => { view.picked = view.picked === dataset.id ? '' : dataset.id; renderTeam(); };

function goTo(field) {
  const { address, place } = placeAfter(view.place, field.dataset.teamPlace, field.value, 'team');
  Object.assign(view, { results: null, said: '', undo: null, picked: '', place });
  if (address) location.hash = address; else { renderTeam(); void loadScores(); }
}

dragCards({
  card: '.team-agent', slot: '[data-seat]', when: () => state.view === 'agent-team' && !view.busy,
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
  render: renderTeam,
  actions: {
    'team-pick': pick, 'team-put': ({ dataset }) => place(dataset.role, view.picked), 'team-reset': ({ dataset }) => place(dataset.role, null),
    'team-undo': undo, 'team-reload': loadTeam,
    'team-lists': () => change(() => api('/api/agent-placements/lists', { method: 'POST' }), {}),
  },
  changes: { '[data-team-fill]': fill, '[data-team-seat]': choose, '[data-team-place]': goTo },
};
