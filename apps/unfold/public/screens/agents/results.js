import { pairAxes } from '../../core/agent-results.js';
import { agentScore, known, looks, pairScore, scoreWords, tally } from '../../core/agent-scores.js';
import { unfitFor } from '../../core/agent-steps.js';
import { placeOf, seatsOf, works } from '../../core/agent-team.js';
import { countOf, trialWords } from '../../core/agent-trials.js';
import { escape } from '../../core/dom.js';
import { listed, plural } from '../../core/format.js';
import { harnessFacts, modelFacts } from '../../core/harnesses.js';
import { agentPair, badge, button, callout, disclosure, emptyState, namedHarness, namedModel, note, page, score, scorePanel, scoreTable, segmented, skeleton, standing, toolbar } from '../../core/ui.js';
import { agentPages, placeBar, saidLine } from './places.js';
import { tryButton } from './trial.js';

/** The squares of a scale: how long each bar is, and which one is best when there is something to compare it with. */
function scaleOf(scores, look, fewest) {
  const { size, order } = looks[look], judged = scores.filter(entry => entry.tasks >= fewest && known(order(entry)));
  const best = Math.min(...judged.map(order)), most = look === 'right' ? 1 : Math.max(...judged.map(size));
  return { part: entry => most ? Math.max(0.02, size(entry) / most) : 0, best: entry => judged.includes(entry) && order(entry) === best && judged.some(other => order(other) !== best) };
}

const took = (entry, look) => ['right', 'time', 'cost'].filter(key => key !== look && (key === 'time' || known(looks[key].size(entry)))).map(key => key === 'right' ? tally(entry) : looks[key].text(entry)).join(', ');

function sofar({ score: entry, before, tried }) {
  if (entry.tasks) return ['Too few', tally(entry)];
  if (before) return ['Too early', `Version ${before.version}: ${tally(before)}`];
  if (entry.waiting) return ['Too early', `${plural(entry.waiting, 'task')} not judged yet`];
  if (tried?.compared) return ['Same verdict', `${tried.same} of ${tried.compared}`];
  return tried ? ['Too early', `Did ${tried.tasks} of ${tried.most} tasks`] : ['Not tried', 'No numbers yet'];
}

function square({ score: entry, before = null, why = '', used, tried = null, picked, key, label }, { look, scale, fewest }) {
  if (why && !entry.tasks && !before) return score({ value: 'Cannot do this', note: why, blocked: true });
  const enough = entry.tasks >= fewest, [value, words] = enough ? [looks[look].text(entry), took(entry, look)] : sofar({ score: entry, before, tried });
  return score({
    id: `result-${key}`, label, value, note: words, known: enough, share: enough && known(looks[look].size(entry)) ? scale.part(entry) : null, tone: look === 'right' ? 'success' : undefined, pressed: picked,
    badges: [scale.best(entry) ? badge({ label: looks[look].best, tone: 'success' }) : '', used ? badge({ label: 'In use' }) : '', tried ? badge({ label: 'On trial' }) : ''], action: 'result-pick', data: { id: key },
  });
}

function best(names, look, fewest) {
  if (names.length) return standing({ head: `${looks[look].best}: ${listed(names)}` });
  return standing({ head: 'Nothing stands out yet', sub: `Unfold compares agents that did at least ${fewest} tasks on the same step.` });
}

function agentTable({ agents, seats, results, look, picked }) {
  const { fewest } = results, scored = seats.map(({ step }) => agents.map(agent => agentScore(results, agent, step.role)));
  const scales = scored.map(column => scaleOf(column.map(({ score: entry }) => entry), look, fewest));
  const first = seats.flatMap(({ step }, column) => agents.filter((_, line) => scales[column].best(scored[column][line].score)).map(({ name }) => `${name} on ${step.name}`));
  const lines = agents.map((agent, line) => ({
    head: agentPair(agent, { title: agent.name }),
    scores: seats.map((seat, column) => {
      const { step } = seat, key = `${agent.id}.${step.role}`, tried = seat.trial?.agent.id === agent.id ? { ...countOf(results, seat.trial), most: seat.trial.tasks } : null;
      return square({ ...scored[column][line], why: unfitFor(agent, step), used: seat.agent?.id === agent.id && !seat.why && !seat.shared, tried, picked: picked === key, key, label: `${agent.name}, ${step.name}` }, { look, scale: scales[column], fewest });
    }),
  }));
  return { first, table: scoreTable({ label: 'Agents against steps', corner: 'Agent', columns: seats.map(({ step }) => ({ name: step.name })), rows: lines }) };
}

const pairKey = (harness, model) => `${harness}.${model}`;
const pairName = (harness, model) => `${harnessFacts(harness).name} with ${modelFacts(model).name}`;

function pairTable({ seat, results, look, picked }) {
  const { step } = seat, { fewest } = results, { harnesses, models } = pairAxes(results, step), now = works(seat);
  const pairs = harnesses.map(harness => models.map(model => ({ harness, model, score: pairScore(results, { harness, model }, step.role) })));
  const scale = scaleOf(pairs.flat().map(pair => pair.score), look, fewest);
  const lines = pairs.map((across, line) => ({
    head: namedHarness(harnesses[line]),
    scores: across.map(({ harness, model, score: entry }) => square({ score: entry, used: !seat.shared && now.harness === harness && now.model === model, picked: picked === pairKey(harness, model), key: pairKey(harness, model), label: pairName(harness, model) }, { look, scale, fewest })),
  }));
  const first = pairs.flat().filter(pair => scale.best(pair.score)).map(({ harness, model }) => `${pairName(harness, model)} on ${step.name}`);
  return { first, table: scoreTable({ label: `Harnesses against models for ${step.name}`, corner: 'Harness down, model across', columns: models.map(model => ({ name: modelFacts(model).name, head: namedModel(model) })), rows: lines }) };
}

function agentPanel({ agents, seats, results, picked, project, mayEdit, busy }) {
  const seat = seats.find(({ step }) => agents.some(agent => `${agent.id}.${step.role}` === picked)), agent = agents.find(({ id }) => picked.startsWith(`${id}.`));
  if (!seat || !agent) return '';
  const { score: entry, before } = agentScore(results, agent, seat.step.role), used = seat.agent?.id === agent.id && !seat.why, free = mayEdit && !used && !seat.shared && !unfitFor(agent, seat.step);
  const place = project ? `in ${project.name}` : 'in every project';
  const count = seat.trial?.agent.id === agent.id ? countOf(results, seat.trial) : null, judged = entry.tasks || entry.waiting || before || !count?.tasks ? scoreWords(entry, { before, fewest: results.fewest }) : '';
  const words = [judged, used ? `It does this step now ${place}.` : '', count ? `On trial: ${trialWords(seat.trial, seat.step, count)}` : ''];
  return scorePanel({
    title: `${agent.name}, ${seat.step.name}`, text: words.filter(Boolean).join(' '),
    actions: free ? [button({ label: `Use it ${place}`, size: 'sm', action: 'result-put', data: { role: seat.step.role, agent: agent.id }, disabled: busy }), tryButton(seat, agent, { action: 'result-try', busy })] : '',
  });
}

function pairPanel({ agents, seat, results, picked, mayEdit }) {
  const { harnesses, models } = pairAxes(results, seat.step), [harness, model] = harnesses.flatMap(key => models.map(name => [key, name])).find(pair => pairKey(...pair) === picked) ?? [];
  if (!harness) return '';
  const made = agents.find(agent => agent.harness === harness && agent.model === model), unfit = unfitFor({ harness, model }, seat.step);
  const link = made ? button({ label: `Open ${made.name}`, size: 'sm', href: `#agents/${made.id}` }) : mayEdit && !unfit ? button({ label: 'Make an agent of these two', size: 'sm', href: `#agents/new/${encodeURIComponent(harness)}/${encodeURIComponent(model)}` }) : '';
  const who = made ? `${made.name} uses them.` : unfit;
  return scorePanel({ title: `${pairName(harness, model)}, ${seat.step.name}`, text: [scoreWords(pairScore(results, { harness, model }, seat.step.role), { fewest: results.fewest }), who].filter(Boolean).join(' '), actions: link });
}

const among = (options, chosen) => options.map(([id, label]) => ({ id, label, selected: id === chosen }));

function counted({ days = 30, truncated = false } = {}) {
  return [
    truncated ? note({ text: 'There is more work than Unfold reads at once, so the oldest is left out.' }) : '',
    disclosure({ id: 'results-counted', summary: 'How Unfold counts this', plain: true, body: [
      '<p>Right first time means that the next step sent nothing back. For the last step it means that nobody changed anything before the merge. A step before the change is not judged.</p>',
      `<p>Time and cost are what one task takes on the step, repairs included. Older than ${days} days does not count.</p>`,
    ] }),
  ];
}

function body({ answer, placed, results, error, place, kind, look, step: role, picked, busy, said, undo }) {
  if (error) return emptyState({ icon: 'alert', tone: 'danger', title: 'Could not read the results', body: `<p>${escape(error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', action: 'results-reload' }) });
  if (!answer || !placed) return skeleton({ rows: 4 });
  const at = placeOf(answer, placed, place), { tenant, project } = at, pairs = kind === 'pairs';
  if (place.project && !project) return emptyState({ icon: 'folder', title: 'This project is gone', body: '<p>Its results went with it.</p>', actions: button({ label: 'Every project', href: '#agents/results' }) });
  if (answer.message || !at.team) return callout({ tone: 'attention', title: 'No step can take an agent yet', body: `<p>${escape(answer.message || 'You are in no Team with steps.')}</p>` });
  const agents = answer.tenants.find(entry => entry.tenant === tenant.tenant)?.agents ?? [], seats = seatsOf(answer, at), seat = seats.find(({ step }) => step.role === role) ?? seats[0];
  const context = { agents, seats, seat, results, look, picked, project, mayEdit: tenant.mayEdit, busy };
  const top = toolbar([
    ...placeBar({ tenants: placed.tenants, ...at }, 'results'),
    segmented({ label: 'Table', action: 'results-kind', items: among([['agents', 'Your agents'], ['pairs', 'Harness and model']], kind) }),
    segmented({ label: 'Show', action: 'results-look', items: among(Object.entries(looks).map(([id, { name }]) => [id, name]), look) }),
    pairs ? segmented({ label: 'Step', action: 'results-step', items: among(seats.map(({ step }) => [step.role, step.name]), seat.step.role) }) : '',
  ]);
  if (!results) return [top, skeleton({ rows: 4 })];
  if (!pairs && !agents.length) return [top, emptyState({ icon: 'bot', title: 'You have no agents yet', body: '<p>Harness and model shows how the steps go as your Team has them.</p>', actions: button({ label: 'New agent', icon: 'plus', href: '#agents/new' }) })];
  const { first, table } = pairs ? pairTable(context) : agentTable(context);
  const unnamed = !pairs && results.namesAgents === false ? callout({ title: 'Your Ploeg does not say yet which agent did a step', body: '<p>Results per agent count from its next update. Harness and model counts all work already.</p>' }) : '';
  return [top, best(first, look, results.fewest), unnamed, table, pairs ? pairPanel(context) : agentPanel(context), saidLine({ said, undo, busy }, 'result-undo'), ...counted(results)];
}

/**
 * The Results screen: how each agent did on each step, or each harness with each model on one step. `model` holds what
 * the Team screen has too (`answer`, `placed`, `place`, `said`, `undo`, `busy`), `results` as `GET /api/agent-results`
 * gives them, `kind` (`agents` or `pairs`), the `look`, the `step` of the second table and the square somebody `picked`.
 */
export const resultsPage = model => page([agentPages('agent-results'), body(model)], { id: 'agent-results' });
