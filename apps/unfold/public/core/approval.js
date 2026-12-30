import { api } from './api.js';
import { escape } from './dom.js';
import { waitNote } from './elapsed.js';
import { onForget } from './state.js';
import { button, cluster, stack } from '../components/index.js';

const lookEveryMs = 2000;
const nobodyApproved = {
  expired: name => `Nobody approved Unfold in ${name} within five minutes. Try again.`,
  denied: name => `${name} says the approval was declined. Nothing changed.`,
};
const reasonOf = error => String(error.message || 'That did not work. Try again in a minute.');

let current = null;

/** The approval a person is giving now for `key`, such as a GitLab connection or their own account, or null. */
export const approvalFor = key => current?.key === key ? current : null;

/** What the page says while a person approves Unfold at the provider. `cancel` names the action that stops it. */
export function approvalMarkup({ name, request, since, opened }, cancel) {
  if (!request) return waitNote(`Asking ${name} for a page to approve Unfold.`, since);
  const where = opened ? `${name} opened in a new tab. Choose` : `Open ${name}, choose`;
  return `<div id="approval">${stack([
    `<p>${escape(where)} <strong>Authorize</strong> and then <strong>Confirm</strong> there. This page goes on by itself.</p>`,
    `<p class="meta">${escape(name)} shows the code <strong class="num">${escape(request.code)}</strong>. If it shows another one, do not approve.</p>`,
    cluster([button({ id: 'approval-open', label: opened ? `Open ${name} again` : `Open ${name}`, href: request.url, external: true, size: 'sm', variant: opened ? 'secondary' : 'primary' }), button({ label: 'Cancel', size: 'sm', variant: 'ghost', ...cancel })]),
    waitNote('Waiting for your approval.', since),
  ])}</div>`;
}

/** Stops waiting and withdraws what was approved but not used. */
export function cancelApproval() {
  const stopped = current;
  forgetApproval();
  if (stopped?.request) void api(`${stopped.path}/${encodeURIComponent(stopped.request.id)}`, { method: 'DELETE' }).catch(() => {});
}

/** Lets go of the approval without withdrawing it: it was used, or it is over. */
export function forgetApproval() {
  clearTimeout(current?.timer);
  current?.tab?.close();
  current = null;
}

/**
 * Lets a person approve Unfold on a page of the provider, in a tab of its own that closes again once they did. Call it
 * from a click: the browser opens the tab only then.
 * @param {{ key: string, name: string, path: string, input?: object, changed: () => void, approved: (answer: object, id: string) => void, failed: (reason: string, code: string) => void }} asked
 */
export async function startApproval({ key, name, path, input = {}, changed, approved, failed }) {
  cancelApproval();
  const mine = { key, name, path, request: null, since: Date.now(), opened: false, tab: globalThis.open('about:blank', '_blank'), timer: 0, looking: false, approved, failed };
  current = mine;
  changed();
  try { mine.request = await api(path, { method: 'POST', body: JSON.stringify(input) }); }
  catch (error) {
    if (current !== mine) return;
    forgetApproval();
    if (error.status !== 401) failed(reasonOf(error), error.code);
    return;
  }
  if (current !== mine) return;
  if (mine.tab && !mine.tab.closed) { mine.tab.location.replace(mine.request.url); mine.opened = true; }
  mine.since = Date.now();
  changed();
  look();
}

async function look() {
  const mine = current;
  if (!mine?.request || mine.looking || mine.given) return;
  clearTimeout(mine.timer);
  mine.looking = true;
  const { id } = mine.request;
  let answer = { state: 'waiting' };
  try { answer = await api(`${mine.path}/${encodeURIComponent(id)}`); }
  catch (error) { if (error.status === 401) { forgetApproval(); return; } }
  mine.looking = false;
  if (current !== mine) return;
  if (answer.state === 'waiting') { mine.timer = setTimeout(look, lookEveryMs); return; }
  if (answer.state === 'over') { forgetApproval(); mine.failed(nobodyApproved[answer.reason](mine.name), answer.reason); return; }
  mine.given = answer;
  mine.tab?.close();
  mine.approved(answer, id);
}

if (globalThis.document) document.addEventListener('visibilitychange', () => { if (!document.hidden) look(); });
onForget(forgetApproval);
