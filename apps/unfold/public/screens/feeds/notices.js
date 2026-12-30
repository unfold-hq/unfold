import { administrator } from '../../core/administrators.js';
import { escape } from '../../core/dom.js';
import { timeHtml } from '../../core/format.js';
import { button, callout, emptyState, ploegUnconfigured } from '../../core/ui.js';

const known = {
  ploeg_unsupported: { icon: 'info', title: 'This Ploeg version has no activity data yet', body: () => 'Upgrade Ploeg to read Insights, Runs and Activity here. Work and review keep working.', actions: button({ label: 'Open Work', size: 'sm', href: '#work' }) },
  ploeg_scope: { icon: 'lock', title: 'Your account has no Ploeg Teams', body: () => `Ask ${administrator()} to give your account access to a Team.` },
};

const tryAgain = button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'ploeg-reload' });

/** What stands in place of a page that Ploeg gave nothing for: a known gap in the setup reads as guidance, anything else as an error with Try again. */
export function readFailure(error, subject) {
  if (error?.code === 'ploeg_unconfigured') return ploegUnconfigured();
  const gap = known[error?.code];
  if (gap) return emptyState({ icon: gap.icon, title: gap.title, body: `<p>${escape(gap.body())}</p>`, actions: gap.actions });
  return `<div role="alert">${emptyState({ icon: 'x-circle', tone: 'danger', title: `Could not load ${subject}`, body: `<p>${escape(error?.message || 'Ploeg did not answer.')}</p>`, actions: tryAgain })}</div>`;
}

/** Says that the page shows older data because a refresh failed, and from when it is; '' while the page is current. */
export function staleNotice(view) {
  if (!view.error) return '';
  const since = timeHtml(view.loadedAt ?? view.refreshedAt, { display: 'time' });
  return `<div role="status">${callout({ tone: 'attention', title: 'Could not refresh', body: `<p>${since ? `Showing data from ${since}.` : 'Showing the last data Unfold read.'} ${escape(view.error.message || 'Ploeg did not answer.')}</p>`, actions: tryAgain })}</div>`;
}

/** What a page says to somebody who may see no Team at all. */
export const noTeams = () => emptyState({ icon: 'lock', title: 'No Teams are visible to your account', body: `<p>Ask ${escape(administrator())} to check your Team access in Unfold and in Ploeg.</p>` });
