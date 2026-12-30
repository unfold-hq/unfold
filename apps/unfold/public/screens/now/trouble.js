import { ploegStatusFrom } from '../../core/counts.js';
import { escape } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import * as format from '../../core/format.js';
import { button, callout, disclosure, emptyState, ploegUnconfigured } from '../../core/ui.js';
import { administrator } from '../../core/administrators.js';
import { moment } from './reading.js';

export const retryButton = id => `<button type="button" class="button secondary sm" id="now-retry-${id}" data-action="now-retry">${icon('refresh')}<span class="button-label">Try again</span></button>`;

export const showNew = (group, text) => `<button type="button" class="now-new" id="now-show-new-${group}" data-action="now-show-new">${icon('refresh')}<span>${escape(text)} · Show</span></button>`;

export function errorState(id, title, message) {
  return emptyState({ icon: 'x-circle', tone: 'danger', compact: true, title, body: escape(message), actions: retryButton(id) });
}

export function failureMarkup(error) {
  const code = error?.code || '';
  if (code === 'ploeg_unconfigured') return ploegUnconfigured();
  if (code === 'ploeg_scope') return emptyState({ icon: 'lock', title: 'Your account has no Ploeg Teams', body: `Ask ${escape(administrator())} to give your account access to a Team. Its work shows up here as soon as they do.` });
  const actions = `${retryButton('page')}${button({ id: 'now-environment', label: 'Check Environment', size: 'sm', variant: 'ghost', href: '#settings/environment' })}`;
  return emptyState({ icon: 'x-circle', tone: 'danger', title: ploegStatusFrom(null, error) === 'credential' ? 'Ploeg refuses Unfold' : 'Could not reach Ploeg', body: `${escape(error?.message || 'Ploeg did not answer.')} Nothing was started or changed.`, actions });
}

export function staleBanner(view, now) {
  if (!view.error || !view.data) return '';
  const read = moment(view.data.fetchedAt);
  const when = read === null ? '' : ` Showing what Ploeg reported ${format.timeHtml(read, { now })}.`;
  return `<div class="now-banner" role="status">${callout({ tone: 'attention', title: 'Could not refresh', body: `<p>${escape(view.error.message || 'Ploeg did not answer.')}${when}</p>`, actions: retryButton('banner') })}</div>`;
}

export function unsettledBanner(view, now) {
  const summary = view.summary?.data;
  const unsettled = summary?.unsettled;
  if (!summary || summary.demo || view.data.demo || !unsettled || !(unsettled.count > 0)) return '';
  const accounts = Array.isArray(unsettled.accounts) ? unsettled.accounts : [];
  const runs = unsettled.count === 1 ? '1 Run holds' : `${format.count(unsettled.count)} Runs hold`;
  const rows = accounts.map(entry => `<li class="now-unsettled-run">${entry.workItemId === null || entry.workItemId === undefined ? `Run ${escape(entry.runId)} outside any Work Item` : `<a href="#work/${escape(entry.workItemId)}">Work Item ${escape(entry.workItemId)}</a>`} <span class="subtle">Run ${escape(entry.runId)} · ${escape(entry.team)} · key ${escape(entry.accountState)} · ${escape(format.money(entry.heldUsd))} held since ${format.timeHtml(entry.since, { now })}</span></li>`).join('');
  const list = disclosure({ summary: unsettled.count === 1 ? 'Show the Run' : `Show the ${format.count(unsettled.count)} Runs`, body: `<ul class="now-unsettled-runs">${rows}</ul>` });
  const blocked = accounts.length > 0 && accounts.every(entry => entry.accountState === 'blocked');
  const cause = blocked
    ? `Their model keys are blocked, but Ploeg has not settled their spend an hour after they finished. Each keeps its hold (${escape(format.money(unsettled.heldUsd))} in total) until settlement runs. Follow <code>apps/ploeg/docs/how-to/investigate-a-runs-spend.md</code>, “Decide whether to wait or act”.`
    : `Their model keys could not be blocked at the gateway, often because the key is already gone. Each keeps its full hold (${escape(format.money(unsettled.heldUsd))} in total) until someone settles it by hand. Follow <code>apps/ploeg/docs/ops/managed-workers.md</code>, “Reconcile uncertainty”.`;
  const body = `<p>${cause}</p>${list}`;
  return `<div class="now-banner now-unsettled" role="status">${callout({ tone: 'severe', title: `${runs} budget Ploeg cannot release`, body })}</div>`;
}
