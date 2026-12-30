import { escape } from './dom.js';
import { button, callout, demoNote, emptyState, segmented, skeleton } from './ui.js';
import { plural } from './format.js';
import { unfitFor } from './agent-steps.js';
import { placeBar, placeOf, seatsOf, works } from './agent-team.js';
import { countOf, trialWords, tryButton } from './agent-trials.js';
import { agentScore, known, looks, pairScore, scoreWords, tally } from './agent-scores.js';
import { agentPair, harnessFacts, harnessMark, modelFacts, modelMark } from './harnesses.js';

/** The squares of a scale: how long each bar is, and which one is best when there is something to compare it with. */
function scaleOf(scores, look, fewest) {
  const { size, order } = looks[look], judged = scores.filter(score => score.tasks >= fewest && known(order(score)));
  const best = Math.min(...judged.map(order)), most = look === 'right' ? 1 : Math.max(...judged.map(size));
  return { part: score => most ? Math.max(0.02, size(score) / most) : 0, best: score => judged.includes(score) && order(score) === best && judged.some(other => order(other) !== best) };
}

const took = (score, look) => ['right', 'time', 'cost'].filter(key => key !== look && (key === 'time' || known(looks[key].size(score)))).map(key => key === 'right' ? tally(score) : looks[key].text(score)).join(', ');
const bar = (part, look) => `<svg class="result-bar" data-look="${look}" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect width="${Math.round(part * 100)}" height="6"/></svg>`;

function square({ score, before = null, why = '', used, tried = null, picked, key, label }, { look, scale, fewest }) {
  if (why && !score.tasks && !before) return `<span class="result is-out"><span class="result-big">Cannot do this</span><span class="result-small">${escape(why)}</span></span>`;
  const enough = score.tasks >= fewest, tags = [scale.best(score) ? `<span class="result-tag is-best">${looks[look].best}</span>` : '', used ? '<span class="result-tag">In use</span>' : '', tried ? '<span class="result-tag">On trial</span>' : ''].join('');
  const small = enough ? took(score, look) : score.tasks ? tally(score) : before ? `Version ${before.version}: ${tally(before)}` : score.waiting ? `${plural(score.waiting, 'task')} not judged yet` : tried?.compared ? `${tried.same} of ${tried.compared}` : tried ? `Did ${tried.tasks} of ${tried.most} tasks` : 'No numbers yet';
  const big = enough ? looks[look].text(score) : score.tasks ? 'Too few' : !score.waiting && !before && tried?.compared ? 'Same verdict' : score.waiting || before || tried ? 'Too early' : 'Not tried';
  return `<button type="button" class="result${enough ? ' has-numbers' : ''}" id="result-${escape(key)}" data-action="result-pick" data-id="${escape(key)}" aria-pressed="${picked}"><span class="sr-only">${escape(label)}: </span>${tags ? `<span class="result-tags">${tags}</span>` : ''}<span class="result-big">${escape(big)}</span>${enough && known(looks[look].size(score)) ? bar(scale.part(score), look) : ''}<span class="result-small">${escape(small)}</span></button>`;
}

const table = (label, head, rows, wide = '') => `<div class="table-wrap results-table" tabindex="0" role="region" aria-label="${escape(label)}"><table class="results"${wide}><thead><tr>${head.join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
const cell = (head, inside) => `<td><span class="result-step" aria-hidden="true">${escape(head)}</span>${inside}</td>`;

function agentTable({ agents, seats, results, look, picked }) {
  const { fewest } = results, scored = seats.map(({ step }) => agents.map(agent => agentScore(results, agent, step.role)));
  const scales = scored.map(column => scaleOf(column.map(({ score }) => score), look, fewest));
  const rows = agents.map((agent, row) => `<tr><th scope="row"><strong class="agent-row-name">${escape(agent.name)}</strong>${agentPair(agent)}</th>${seats.map((seat, column) => {
    const { step } = seat, key = `${agent.id}.${step.role}`;
    return cell(step.name, square({ ...scored[column][row], why: unfitFor(agent, step), used: seat.agent?.id === agent.id && !seat.why && !seat.shared, tried: seat.trial?.agent.id === agent.id ? { ...countOf(results, seat.trial), most: seat.trial.tasks } : null, picked: picked === key, key, label: `${agent.name}, ${step.name}` }, { look, scale: scales[column], fewest }));
  }).join('')}</tr>`);
  return table('Agents against steps', ['<th scope="col">Agent</th>', ...seats.map(({ step }) => `<th scope="col">${escape(step.name)}</th>`)], rows);
}

const pairKey = (harness, model) => `${harness}.${model}`;

/** The harnesses and the models worth a row and a column for a step: what the Team offers there, and what did any work. */
export function pairAxes({ pairs }, step) {
  const tried = pairs.filter(entry => entry.role === step.role);
  const axis = (offered, kind) => [...new Set([...offered, ...tried.map(entry => entry[kind])])];
  return { harnesses: axis(step.harnesses.map(({ key }) => key), 'harness'), models: axis(step.models, 'model') };
}

function pairTable({ seat, results, look, picked }) {
  const { step } = seat, { harnesses, models } = pairAxes(results, step), now = works(seat);
  const score = (harness, model) => pairScore(results, { harness, model }, step.role), scale = scaleOf(harnesses.flatMap(harness => models.map(model => score(harness, model))), look, results.fewest);
  const rows = harnesses.map(harness => `<tr><th scope="row"><span class="result-axis">${harnessMark(harness)}<span><span class="meta">Harness</span><strong>${escape(harnessFacts(harness).name)}</strong></span></span></th>${models.map(model => {
    const key = pairKey(harness, model), name = modelFacts(model).name;
    return cell(name, square({ score: score(harness, model), used: !seat.shared && now.harness === harness && now.model === model, picked: picked === key, key, label: `${harnessFacts(harness).name} with ${name}` }, { look, scale, fewest: results.fewest }));
  }).join('')}</tr>`);
  const head = models.map(model => `<th scope="col"><span class="result-axis">${modelMark(model)}<span><span class="meta">Model</span><strong>${escape(modelFacts(model).name)}</strong></span></span></th>`);
  return table(`Harnesses against models for ${step.name}`, ['<td class="meta">Harness down, model across</td>', ...head], rows, ' data-wide');
}

const panel = (title, text, action = '') => `<section class="result-more" aria-live="polite"><div><h2>${escape(title)}</h2><p>${escape(text)}</p></div>${action}</section>`;

function agentPanel({ agents, seats, results, picked, project, mayEdit, busy }) {
  const seat = seats.find(({ step }) => agents.some(agent => `${agent.id}.${step.role}` === picked)), agent = agents.find(({ id }) => picked.startsWith(`${id}.`));
  if (!seat || !agent) return '';
  const { score, before } = agentScore(results, agent, seat.step.role), used = seat.agent?.id === agent.id && !seat.why, free = mayEdit && !used && !seat.shared && !unfitFor(agent, seat.step);
  const place = project ? `in ${project.name}` : 'in every project';
  const count = seat.trial?.agent.id === agent.id ? countOf(results, seat.trial) : null, judged = score.tasks || score.waiting || before || !count?.tasks ? scoreWords(score, { before, fewest: results.fewest }) : '';
  const words = [judged, used ? `It does this step now ${place}.` : '', count ? `On trial: ${trialWords(seat.trial, seat.step, count)}` : ''];
  return panel(`${agent.name}, ${seat.step.name}`, words.filter(Boolean).join(' '), free ? `<div class="result-more-actions">${button({ label: `Use it ${place}`, size: 'sm', action: 'result-put', data: { role: seat.step.role, agent: agent.id }, disabled: busy })}${tryButton(seat, agent, { action: 'result-try', busy })}</div>` : '');
}

function pairPanel({ agents, seat, results, picked, mayEdit }) {
  const { harnesses, models } = pairAxes(results, seat.step), [harness, model] = harnesses.flatMap(key => models.map(name => [key, name])).find(pair => pairKey(...pair) === picked) ?? [];
  if (!harness) return '';
  const made = agents.find(agent => agent.harness === harness && agent.model === model), offered = !unfitFor({ harness, model }, seat.step);
  const link = made ? button({ label: `Open ${made.name}`, href: `#agents/${made.id}` }) : mayEdit && offered ? button({ label: 'Make an agent of these two', href: `#agents/new/${encodeURIComponent(harness)}/${encodeURIComponent(model)}` }) : '';
  const who = made ? ` ${made.name} uses them.` : offered ? '' : ` ${unfitFor({ harness, model }, seat.step)}`;
  return panel(`${harnessFacts(harness).name} with ${modelFacts(model).name}, ${seat.step.name}`, `${scoreWords(pairScore(results, { harness, model }, seat.step.role), { fewest: results.fewest })}${who}`, link);
}

const among = (options, chosen) => options.map(([id, label]) => ({ id, label, selected: id === chosen }));

function said({ said: text, undo, busy }) { return `<div class="team-said" role="status">${text ? `<p>${escape(text)}</p>${undo ? button({ label: 'Undo', size: 'sm', variant: 'ghost', action: 'result-undo', disabled: busy }) : ''}` : ''}</div>`; }

/** What the page is called: every project, or the one that is shown. */
export const resultsTitle = project => project ? `Results for ${project.name}` : 'Results for every project';

/**
 * The Results screen: how each agent did on each step, or each harness with each model on one step. `model` holds what
 * the Team screen has too (`answer`, `placed`, `place`, `said`, `undo`, `busy`), `results` as `GET /api/agent-results`
 * gives them, `kind` (`agents` or `pairs`), the `look`, the `step` of the second table and the square somebody `picked`.
 */
export function resultsPage({ answer, placed, results, error, place, kind, look, step: role, picked, busy, ...rest }) {
  if (error) return emptyState({ icon: 'alert', tone: 'danger', title: 'Could not read the results', body: `<p>${escape(error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', action: 'results-reload' }) });
  if (!answer || !placed) return skeleton({ rows: 4 });
  const at = placeOf(answer, placed, place), { tenant, project } = at;
  if (place.project && !project) return emptyState({ icon: 'folder', title: 'This project is gone', body: '<p>Its results went with it.</p>', actions: button({ label: 'Every project', href: '#agents/results' }) });
  if (answer.message || !at.team) return callout({ tone: 'attention', title: 'No step can take an agent yet', body: `<p>${escape(answer.message || 'You are in no Team with steps.')}</p>` });
  const agents = answer.tenants.find(entry => entry.tenant === tenant.tenant)?.agents ?? [], seats = seatsOf(answer, at), seat = seats.find(({ step }) => step.role === role) ?? seats[0];
  const bars = `<div class="results-bars">${segmented({ label: 'Table', action: 'results-kind', items: among([['agents', 'Your agents'], ['pairs', 'Harness and model']], kind) })}${segmented({ label: 'Show', action: 'results-look', items: among(Object.entries(looks).map(([id, { name }]) => [id, name]), look) })}</div>`;
  const context = { agents, seats, seat, results, look, picked, project, mayEdit: tenant.mayEdit, busy };
  const unnamed = results?.namesAgents === false ? callout({ tone: 'info', title: 'Your Ploeg does not say yet which agent did a step', body: '<p>Results per agent count from its next update. Harness and model counts all work already.</p>' }) : '';
  const ofAgents = () => agents.length ? `${unnamed}${agentTable(context)}${agentPanel(context)}` : emptyState({ icon: 'bot', title: 'You have no agents yet', body: '<p>Harness and model shows how the steps go as your Team has them.</p>', actions: button({ label: 'New agent', icon: 'plus', href: '#agents/new' }) });
  const ofPairs = () => `${segmented({ label: 'Step', action: 'results-step', items: among(seats.map(({ step }) => [step.role, step.name]), seat.step.role) })}${pairTable(context)}${pairPanel(context)}`;
  const body = !results ? skeleton({ rows: 4 }) : kind === 'pairs' ? ofPairs() : ofAgents();
  return `<div class="team">${answer.demo ? demoNote('Example numbers · no agent ran, no model was called and nothing was spent') : ''}${placeBar({ tenants: placed.tenants, ...at }, 'results')}${bars}${body}${said({ ...rest, busy })}
    <p class="meta">Right first time means that the next step sent nothing back. For the last step it means that nobody changed anything before the merge. A step before the change is not judged. Time and cost are what one task takes on the step, repairs included. Older than ${results?.days ?? 30} days does not count.${results?.truncated ? ' There is more work than Unfold reads at once, so the oldest is left out.' : ''}</p></div>`;
}
