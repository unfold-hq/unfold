import { callout, card, page, skeleton } from '../components/index.js';
import { failureCallout } from '../core/failure.js';
import { renderHtml } from '../core/dom.js';
import { state } from '../core/state.js';
import { shell } from '../shell.js';

/** Whether the person who looks administers this Unfold. */
export const administers = () => state.bootstrap?.user?.role === 'admin';

/**
 * Draws a Settings page: the parts under each other in the one narrow column every Settings page shares, so a label
 * stays beside its control and moving between pages moves nothing.
 * @param {string|string[]} parts HTML; empty parts are left out.
 * @param {object} header What `shell` takes: title, subtitle, breadcrumbs, back.
 */
export function renderSettings(parts, header) {
  renderHtml(shell(page([parts].flat().filter(Boolean).join(''), { width: 'form', id: 'settings-page' }), header));
}

/** What a page says to somebody who may not manage it. */
export const forAdministrators = (title, text) => callout({ title, body: `<p>${text}</p>` });

/** What stands on a page whose data is not there: that it loads, or why it did not. */
export function notReadYet({ error, title, retry }) {
  return error ? failureCallout({ title, failure: error, action: retry }) : card({ body: `<div aria-busy="true">${skeleton({ rows: 3 })}</div>` });
}
