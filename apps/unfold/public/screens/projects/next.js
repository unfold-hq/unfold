import { waitNote } from '../../core/elapsed.js';
import { nextStep } from '../../core/project-links.js';
import { standing } from '../../components/index.js';

const waits = { guide: 'Unfold hands the guide to an agent.', lists: 'Unfold links the List to the Team.', removing: 'Unfold takes it off the project.' };

/**
 * The one step that is left to get work through a project, or '' while there is nothing to do or nothing read yet.
 * `busy` names the step that runs since `busySince`; with `setupOnly` the first task is no step, for a page that
 * already asks for it.
 */
export function nextMarkup(model, busy, busySince, { setupOnly = false } = {}) {
  const step = model.links ? nextStep(model) : null;
  if (!step || (setupOnly && step.connected)) return '';
  return standing({ id: 'project-next', head: step.title, sub: step.text, actions: busy ? '' : step.actions, extra: busy ? waitNote(waits[busy] ?? 'Unfold saves it.', busySince) : '' });
}
