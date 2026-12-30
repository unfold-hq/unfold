import { state, onForget, disconnect } from '../core/state.js';
import { api } from '../core/api.js';
import { renderHtml, notify } from '../core/dom.js';
import { placeAfter, placedWords, placeOf, seatsOf } from '../core/agent-team.js';
import { resultsTitle } from '../core/agent-results.js';
import { triedWords } from '../core/agent-trials.js';
import { readResults, resultsPath } from '../core/agent-scores.js';
import { resultsPage } from '../screens/agents/results.js';
import { shell } from '../shell.js';

const empty = () => ({ answer: null, placed: null, results: null, error: '', place: { tenant: '', project: '', team: '' }, kind: 'agents', look: 'right', step: '', picked: '', said: '', undo: null, busy: false, read: 0 });
const view = empty();
onForget(() => Object.assign(view, empty(), { read: view.read + 1 }));

const here = () => view.answer && view.placed ? placeOf(view.answer, view.placed, view.place) : null;
const shown = () => state.view === 'agent-results';

/** Draws the screen again and keeps the keyboard on the control it was on. */
function renderResults() {
  const { id, dataset } = document.activeElement ?? {};
  const again = id ? `#${CSS.escape(id)}` : dataset?.action ? `#agent-results [data-action="${CSS.escape(dataset.action)}"]${dataset.id ? `[data-id="${CSS.escape(dataset.id)}"]` : ''}` : '';
  renderHtml(shell(resultsPage(view), { title: resultsTitle(here()?.project), documentTitle: 'Results', subtitle: 'How the work went on each step. Press a square to see more, and to use it.' }), { keepFolds: true });
  if (again) document.querySelector(again)?.focus({ preventScroll: true });
}

/** Reads the results of the place that is shown. An answer for another place that comes in late is dropped. */
async function loadResults(read) {
  const at = here();
  if (!at?.team) return;
  const results = readResults(await api(resultsPath(at)));
  if (read === view.read) view.results = results;
}

async function load({ everything }) {
  const read = ++view.read;
  view.error = '';
  try {
    if (everything) {
      const [answer, placed] = await Promise.all([api('/api/agents'), api('/api/agent-placements')]);
      if (read !== view.read) return;
      Object.assign(view, { answer, placed });
      if (shown()) renderResults();
    }
    await loadResults(read);
  } catch (error) { if (error.status !== 401 && read === view.read) view.error = error.message; }
  if (read === view.read && shown()) renderResults();
}
const loadAll = () => load({ everything: true });

async function enterResults({ project = '' } = {}) {
  disconnect();
  Object.assign(state, { session: null, view: 'agent-results' });
  if (project !== view.place.project) Object.assign(view, { results: null, picked: '', said: '', undo: null, place: { ...view.place, project, team: '' } });
  renderResults();
  await loadAll();
}

const show = change => { Object.assign(view, { picked: '', ...change }); renderResults(); };

/** Opens or closes a square, and keeps it in view above the panel that says more about it. */
function pick(id) {
  show({ picked: view.picked === id ? '' : id });
  document.getElementById(`result-${id}`)?.scrollIntoView({ block: 'nearest' });
}

async function goTo(field) {
  const { address, place } = placeAfter(view.place, field.dataset.resultsPlace, field.value, 'results');
  if (address) { view.place = { ...place, project: view.place.project }; location.hash = address; return; }
  show({ place, results: null, said: '', undo: null });
  await load({ everything: false });
}

const seat = role => seatsOf(view.answer, here()).find(({ step }) => step.role === role);
const shownPlace = () => { const { tenant, project, team } = here(); return { tenant: tenant.tenant, project: project?.id ?? '', team }; };

/** Sends a change and shows what `done` says about it. The keyboard goes to Undo when the control that made it is gone. */
async function change(send, done) {
  if (view.busy) return;
  view.busy = true;
  renderResults();
  try {
    view.placed = await send();
    Object.assign(view, done());
  } catch (error) { notify(error.message, true); }
  view.busy = false;
  if (!shown()) return;
  renderResults();
  if (document.activeElement === document.body) document.querySelector('[data-said] [data-action="result-undo"]')?.focus({ preventScroll: true });
}

function put(role, agent, { trial: again, undoable = true } = {}) {
  const { own = null, trial } = seat(role), { project } = here(), place = shownPlace();
  const undo = undoable ? () => put(role, own, { trial: trial?.here ? trial.id : '', undoable: false }) : null;
  return change(() => api('/api/agent-placements', { method: 'PUT', body: JSON.stringify({ ...place, places: [{ role, agent, ...(again ? { trial: again } : {}) }] }) }), () => ({ said: placedWords({ role, agent: seat(role).agent, project }), undo }));
}

const tryOut = (role, agent, done) => { const place = shownPlace(); return change(() => api('/api/agent-placements/trials', { method: 'PUT', body: JSON.stringify({ ...place, role, agent }) }), done); };

function startTrial({ dataset: { role, agent: id } }) {
  const { step } = seat(role), { project, tenant } = here(), agent = view.answer.tenants.find(entry => entry.tenant === tenant.tenant).agents.find(entry => entry.id === id);
  return tryOut(role, id, () => ({ said: triedWords.start(agent, step, project), undo: () => tryOut(role, null, () => ({ said: triedWords.stop(agent), undo: null })) }));
}

/**
 * Results (`#agents/results` for every project, `#agents/results/<project id>` for one): how each agent did on each step
 * of a Team, or each harness with each model on one step, with a way to put the better one on the step or to try it there.
 */
export default {
  id: 'agent-results',
  match: hash => { const match = /^agents\/results(?:\/(cp-[0-9a-f]{12}))?$/.exec(hash); return match ? (match[1] ? { project: match[1] } : {}) : null; },
  enter: enterResults,
  render: renderResults,
  actions: {
    'results-kind': ({ dataset }) => show({ kind: dataset.id }), 'results-look': ({ dataset }) => { view.look = dataset.id; renderResults(); }, 'results-step': ({ dataset }) => show({ step: dataset.id }),
    'result-pick': ({ dataset }) => pick(dataset.id), 'result-put': ({ dataset }) => put(dataset.role, dataset.agent),
    'result-try': startTrial, 'result-undo': () => view.undo(), 'results-reload': loadAll,
  },
  changes: { '[data-results-place]': goTo },
};
