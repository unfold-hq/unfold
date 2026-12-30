import { unfitFor, untriedFor } from '../../core/agent-steps.js';
import { countOf, trialDone, trialWords } from '../../core/agent-trials.js';
import { escape } from '../../core/dom.js';
import { button, cluster, note, stack } from '../../core/ui.js';

const price = step => step.writes ? 'Each of them is a second version, with its own cost.' : 'Each of them costs this step twice.';

/** The trial on a step, with a way to stop it, or to put the agent there once it had its tasks. '' where nobody is tried. */
export function trialPart({ step, trial }, { results, project, mayEdit, busy }) {
  if (!trial) return '';
  const count = countOf(results, trial), done = trialDone(trial, count), { agent } = trial, why = unfitFor(agent, step), data = { role: step.role };
  const said = why ? `${agent.name} is not tried now. ${why}` : trialWords(trial, step, count);
  return `<div data-trial>${stack([
    note({ html: `<strong>On trial:</strong> ${escape(said)}${done || why ? '' : ` ${price(step)}`}` }),
    trial.here || !project ? '' : note({ html: 'Tried in <a href="#agents/team">every project</a>.' }),
    cluster([
      done && !why && mayEdit ? button({ label: `Put ${agent.name} here`, size: 'sm', action: 'team-put', data: { ...data, agent: agent.id }, disabled: busy }) : '',
      mayEdit && trial.here ? button({ label: done ? 'Close' : 'Stop', size: 'sm', action: 'team-trial-stop', data, disabled: busy, ariaLabel: `${done ? 'Close' : 'Stop'} the trial of ${agent.name}` }) : '',
    ]),
  ], { gap: 'sm' })}</div>`;
}

/**
 * The button that tries the agent a person picked next to who does the step, or why that cannot be. '' where Ploeg cannot
 * do it, or somebody is on trial there. `action` is what the screen calls it.
 */
export function tryButton({ step, agent, trial }, picked, { action, busy }) {
  if (!step.trials || trial) return '';
  const why = untriedFor(picked, step);
  return why ? note({ text: why }) : button({ label: `Try it next to ${agent?.name ?? 'the Team’s own'}`, size: 'sm', action, data: { role: step.role, agent: picked.id }, disabled: busy });
}
