import { state } from '../core/state.js';
import { api } from '../core/api.js';
import { notify } from '../core/dom.js';
import { track } from '../core/flags.js';
import { retryTogetherMarkup, retryTogetherNotice, startTogether } from '../core/retry-together.js';
import { openPloegDialog, reloadPloegView } from './ploeg-common.js';

let chosen = null;

function onScreen() {
  const lanes = state.ploeg?.available ? Object.values(state.ploeg.lanes || {}).flatMap(page => page.items) : [];
  return state.view === 'work' ? lanes : state.now.data?.waiting || [];
}

function open(element) {
  const ids = new Set((element.dataset.ids || '').split(' '));
  const entries = onScreen().filter((item, index, all) => ids.has(String(item.id)) && all.findIndex(other => other.id === item.id) === index);
  if (!entries.length) return;
  chosen = { entries, demo: state.bootstrap?.mode === 'demo', busy: false };
  const dialog = openPloegDialog(retryTogetherMarkup(entries, chosen));
  dialog.addEventListener('close', () => { document.getElementById(element.id)?.focus({ preventScroll: true }); }, { once: true });
}

const restart = entry => api(`/api/ploeg/work-items/${encodeURIComponent(entry.id)}/requeue`, { method: 'POST', body: JSON.stringify({ commandId: crypto.randomUUID(), expectedState: entry.state }) });

async function submit(_data, form) {
  if (!chosen || chosen.busy) return;
  const run = chosen;
  const { entries, demo } = run;
  const dialog = form.closest('dialog');
  const show = options => { if (chosen === run && dialog.open && dialog.querySelector('[data-form="retry-together"]')) dialog.innerHTML = retryTogetherMarkup(run.entries, { demo, ...options }); };
  run.busy = true;
  show({ busy: true });
  const result = await startTogether(entries, restart, { report: done => show({ busy: true, done }) });
  run.busy = false;
  track('now.retry_together');
  const left = [...result.refused.map(({ entry }) => entry), ...result.untried];
  if (left.length) {
    run.entries = left;
    show({ result });
    if (!dialog.open) notify(`Started ${result.started.length} of ${entries.length}. ${result.refused[0].message}`, true);
  } else {
    if (chosen === run && dialog.querySelector('[data-form="retry-together"]')) dialog.close();
    notify(retryTogetherNotice(result.started, demo));
  }
  if (result.started.length) await reloadPloegView();
}

/** Try all again on a group of Work Items that one cause stopped, on Now and on Work. */
export default { id: 'retry-together', actions: { 'retry-together': open }, forms: { 'retry-together': submit } };
