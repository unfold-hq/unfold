import { callout, factChecks } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { workItemState } from '../../core/states.js';

/**
 * Summarises Ploeg's answer to a cancel: `withdrawn`, `stoppedRuns`, `cancelledRuns` and `keysBlocked` as plain
 * lines, each `ok`, wrong or not reported. A field Ploeg did not send (null) reads "not reported", never
 * zero. `keysBlocked: false` means money can still be spent until Ploeg's sweep blocks the keys, so the summary
 * takes the attention tone.
 */
export function cancelSummary(result) {
  if (result.demo) return { tone: 'neutral', title: 'Nothing was cancelled', lines: [{ text: result.message || 'This is the demo. Nothing runs, so nothing was stopped.', ok: null }] };
  const title = result.withdrawn === true ? 'Cancelled. Ploeg withdrew the Work Item.' : result.withdrawn === false ? `Nothing was running. The Work Item stays ${workItemState(result.state).label}.` : 'Ploeg answered, but did not say whether it withdrew the Work Item.';
  const counted = (value, noun) => value === null || value === undefined ? { text: `${noun}: not reported`, ok: null } : { text: `${noun}: ${value}`, ok: true };
  const keys = result.keysBlocked === true ? { text: 'Model keys blocked.', ok: true } : result.keysBlocked === false ? { text: 'Ploeg has not confirmed the model key block yet. Its sweep retries it.', ok: false } : { text: 'Model key block: not reported.', ok: null };
  const lines = [counted(result.stoppedRuns, 'Runs stopped'), counted(result.cancelledRuns, 'Runs cancelled before they started'), keys, ...(result.message ? [{ text: result.message, ok: null }] : [])];
  return { tone: result.keysBlocked === false ? 'attention' : result.withdrawn === true ? 'success' : 'neutral', title, lines };
}

export function cancelResultMarkup({ cancelResult: result }) {
  if (!result) return '';
  if (result.error) return `<div id="work-cancel-result" tabindex="-1" role="alert">${callout({ tone: 'danger', title: 'Ploeg did not cancel this Work Item', body: `<p>${escape(result.error)}</p>` })}</div>`;
  const { tone, title, lines } = cancelSummary(result);
  return `<div id="work-cancel-result" tabindex="-1" role="status">${callout({ tone, title, body: factChecks(lines) })}</div>`;
}
