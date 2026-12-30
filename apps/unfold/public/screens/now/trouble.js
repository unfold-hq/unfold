import { ploegStatusFrom } from '../../core/counts.js';
import { escape } from '../../core/dom.js';
import * as format from '../../core/format.js';
import { button, callout, disclosure, emptyState, ploegUnconfigured } from '../../components/index.js';
import { administrator } from '../../core/administrators.js';
import { state } from '../../core/state.js';
import { moment } from './reading.js';

const retryButton = id => button({ id: `now-retry-${id}`, label: 'Try again', icon: 'refresh', size: 'sm', action: 'now-retry' });

/** The button that puts rows on the page which arrived while the person was reading it. */
export const showNew = text => button({ id: 'now-show-new', label: `Show ${text}`, icon: 'refresh', size: 'sm', action: 'now-show-new' });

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
  return `<div role="status">${callout({ tone: 'attention', title: 'Could not refresh', body: `<p>${escape(view.error.message || 'Ploeg did not answer.')}${when}</p>`, actions: retryButton('banner') })}</div>`;
}

/** Says whose work is not on this page while one of several Ploegs is away, so that nobody reads an empty list as nothing to do. */
export function awayBanner({ away = [] }) {
  if (!away.length) return '';
  const manage = state.bootstrap?.user?.role === 'admin' ? button({ id: 'now-ploegs', label: 'Open Ploegs', size: 'sm', href: '#settings/ploegs' }) : '';
  return `<div id="now-away" role="status">${callout({ tone: 'attention', title: `The work of ${escape(format.andList(away))} is missing here`, body: '<p>Unfold cannot read it now, and shows it again as soon as it can. The agents there go on.</p>', actions: manage })}</div>`;
}

export function unsettledBanner(view, now) {
  const summary = view.summary?.data;
  const unsettled = summary?.unsettled;
  if (!summary || summary.demo || view.data.demo || !unsettled || !(unsettled.count > 0)) return '';
  const accounts = Array.isArray(unsettled.accounts) ? unsettled.accounts : [];
  const runs = unsettled.count === 1 ? '1 Run holds' : `${format.count(unsettled.count)} Runs hold`;
  const rows = accounts.map(entry => `<li>${entry.workItemId === null || entry.workItemId === undefined ? `Run ${escape(entry.runId)} outside any Work Item` : `<a href="#work/${escape(entry.workItemId)}">Work Item ${escape(entry.workItemId)}</a>`} <span class="subtle">Run ${escape(entry.runId)} · ${escape(entry.team)} · key ${escape(entry.accountState)} · ${escape(format.money(entry.heldUsd))} held since ${format.timeHtml(entry.since, { now })}</span></li>`).join('');
  const list = disclosure({ summary: unsettled.count === 1 ? 'Show the Run' : `Show the ${format.count(unsettled.count)} Runs`, body: `<ul>${rows}</ul>` });
  const blocked = accounts.length > 0 && accounts.every(entry => entry.accountState === 'blocked');
  const cause = blocked
    ? `Their model keys are blocked, but Ploeg has not settled their spend an hour after they finished. Each keeps its hold (${escape(format.money(unsettled.heldUsd))} in total) until settlement runs. Follow <code>apps/ploeg/docs/how-to/investigate-a-runs-spend.md</code>, “Decide whether to wait or act”.`
    : `Their model keys could not be blocked at the gateway, often because the key is already gone. Each keeps its full hold (${escape(format.money(unsettled.heldUsd))} in total) until someone settles it by hand. Follow <code>apps/ploeg/docs/ops/managed-workers.md</code>, “Reconcile uncertainty”.`;
  const body = `<p>${cause}</p>${list}`;
  return `<div id="now-unsettled" role="status">${callout({ tone: 'severe', title: `${runs} budget Ploeg cannot release`, body })}</div>`;
}
