import { escape } from './dom.js';
import { ownStepOf, runsOnComputerOf } from './own-computer-rules.js';
import { icon } from './icons.js';
import { button } from './ui.js';

export * from './own-computer-rules.js';

const toCluster = (id, busy) => button({ label: 'Run it on the cluster', icon: 'bot', size: 'sm', variant: 'ghost', action: 'work-own-to-cluster', data: { id }, disabled: busy });
const command = id => `<p><code class="mono">${escape(`/unfold:work ${id}`)}</code> ${button({ label: 'Copy', icon: 'copy', size: 'sm', action: 'linked-session-copy', data: { text: `/unfold:work ${id}` } })} <span class="meta">In Claude Code with the Unfold plugin.</span></p>`;

/** Where the agent works while it works on a person's computer, or ''. */
function runningThere(detail, userId) {
  const person = runsOnComputerOf(detail);
  if (!person) return '';
  const words = person === String(userId ?? '') ? 'The agent works on your computer, in closed containers. Keep it awake and online.' : `The agent works on the computer of ${person}, in closed containers.`;
  return `<p class="own-computer" data-state="running">${icon('monitor')} ${escape(words)}</p>`;
}

/**
 * The step of a Work Item that waits for a person's own computer: how they start it there, and a way to run it on the
 * cluster after all. Others read whom it waits for. While the agent works on a computer it says whose. '' for any other
 * step.
 * @param {object} detail A `GET /api/ploeg/work-items/<id>` response.
 * @param {{ userId?: string, userRole?: string, own?: { busy?: boolean, error?: string }|null }} model
 */
export function ownComputerMarkup(detail, { userId, userRole, own = null } = {}) {
  const { item } = detail, acts = Boolean(userId) && userRole !== 'viewer', step = ownStepOf(detail, acts ? userId : '');
  if (!step) return runningThere(detail, userId);
  const busy = Boolean(own?.busy);
  const failed = own?.error ? `<p class="take-over-error" role="alert">${escape(own.error)}</p>` : '';
  if (!step.mine) {
    const move = acts && !step.person ? `<p>${toCluster(item.id, busy)}</p>` : '';
    return `<div class="own-computer" data-state="others"><p>${escape(step.message || `The ${step.role || 'building'} step waits for the computer of ${step.person || 'the person it acts for'}.`)}</p>${move}${failed}</div>`;
  }
  return `<div class="own-computer" data-state="waiting"><p>${escape(`The ${step.role || 'building'} step runs on your computer. Press “Run it here” in the Unfold panel of Orca, or type:`)}</p>${command(item.id)}<p class="meta">${escape('The agent works in closed containers in Docker. It reaches what it reaches on the cluster, and nothing of yours. You follow it on this page.')}</p><p class="own-computer-actions">${toCluster(item.id, busy)}</p>${failed}</div>`;
}
