import { escape } from '../core/dom.js';
import { button } from './button.js';
import { callout } from './callout.js';
import { disclosure } from './disclosure.js';
import { emptyState } from './empty-state.js';

/**
 * The one empty state of every Ploeg page while no Ploeg connection is configured: the same card, title, body and
 * Environment link on Now, Work, Proposed, Runs, Activity and Insights.
 * @returns {string}
 */
export function ploegUnconfigured() {
  return `<div class="card ploeg-unconfigured">${emptyState({ icon: 'settings', title: 'Ploeg is not connected', body: '<p>An administrator connects Ploeg in the workbench configuration. Environment shows what is missing.</p>', actions: button({ label: 'Open Environment', icon: 'settings', href: '#settings/environment' }) })}</div>`;
}

/**
 * What a connection page shows in place of its form when Ploeg refused to list the connections: the install value
 * that opts the installation in, or Ploeg's own words for any other refusal.
 * @param {object} options
 * @param {{ code: string, message: string, install: string|null }} options.refused
 * @param {string} options.name The forge or tracker the page connects.
 * @param {string} options.action The action of its **Check again** button.
 * @returns {string}
 */
export function connectionsRefused({ refused, name, action }) {
  const body = refused.install
    ? `<p>The person who installed Unfold turns this on with one setting. Send them the setting below, then check again.</p>${disclosure({ summary: 'The setting', plain: true, body: `<p><code>${escape(refused.install)}</code></p><p>${escape(refused.message)}</p>` })}`
    : `<p>${escape(refused.message)} (${escape(refused.code)})</p>`;
  return callout({ tone: refused.install ? 'attention' : 'danger', title: refused.install ? `${name} cannot be connected from this screen yet` : `Unfold could not read the ${name} connections`, body, actions: button({ label: 'Check again', icon: 'refresh', size: 'sm', action }) });
}

/**
 * What a Connect page shows while this Ploeg cannot make the connection from the screen, or did not say whether it can.
 * @param {object} options
 * @param {string} options.name The product people connect, such as ClickUp.
 * @param {boolean | null} options.served False when this Ploeg cannot, null when Unfold could not ask.
 * @param {string} options.action The `data-action` that reads the page again.
 * @returns {string}
 */
export function connectNotServed({ name, served, action }) {
  if (served === null) return callout({ tone: 'attention', title: `Unfold could not check whether ${name} can be connected`, body: '<p>Try again in a minute.</p>', actions: button({ label: 'Check again', icon: 'refresh', size: 'sm', action }) });
  return callout({ tone: 'neutral', title: `${name} cannot be connected from this screen yet`, body: `<p>This installation runs a version that cannot do it. The person who installed Unfold can connect ${escape(name)} in its configuration.</p>`, actions: button({ label: 'Open Connections', href: '#settings/connections', size: 'sm' }) });
}

/**
 * What a connect page says for a forge or tracker this installation does not let people connect.
 * @param {{ name: string }} notice
 * @returns {string}
 */
export function connectNotOffered({ name }) {
  return callout({ tone: 'neutral', title: `This installation does not connect ${name}`, body: '<p>The person who installed Unfold can allow it in the settings.</p>', actions: button({ label: 'Open Connections', href: '#settings/connections', size: 'sm' }) });
}
