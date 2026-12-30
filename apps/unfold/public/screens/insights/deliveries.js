import { escape } from '../../core/dom.js';
import { date, money, plural } from '../../core/format.js';
import { acceptanceLabels, costFileGaps, costMonths, deliveriesTotal, missingWords } from '../../core/insights.js';
import { button, callout, controlRow, disclosure, note, row, rows, section, stack } from '../../core/ui.js';

const icons = { merged: 'check', approved: 'check', silent: 'clock', closed_without_acceptance: 'x', open: 'circle-dashed' };

function accepted({ acceptance: { kind, at }, silentDueAt, doneBy, undoneAt }) {
  const name = acceptanceLabels[kind] ?? String(kind).replaceAll('_', ' ');
  const when = kind === 'open' ? silentDueAt ? `, accepted on ${date(silentDueAt)} if nobody decides` : '' : at ? ` on ${date(at)}` : '';
  return [`${name}${when}`, doneBy === 'person' ? 'done by a person' : '', undoneAt ? `undone on ${date(undoneAt)}` : ''].filter(Boolean).join(', ');
}

function notSettled({ unsettled, unknownRuns }) {
  return [unsettled.runs ? `${money(unsettled.usd)} of ${plural(unsettled.runs, 'Run')} not settled yet` : '', unknownRuns ? `${plural(unknownRuns, 'Run')} not reported` : ''].filter(Boolean).map(escape);
}

const deliveryRow = entry => row({
  id: `insights-delivery-${entry.workItemId}`, title: entry.title || `Work Item ${entry.workItemId}`, href: `#work/${entry.workItemId}`, icon: icons[entry.acceptance.kind],
  text: accepted(entry), meta: [entry.externalRef, entry.team].filter(Boolean).map(escape).concat(notSettled(entry)), time: escape(money(entry.tokenChargeBaseUsd)),
});

function howCounted({ calendar }, open) {
  const dates = calendar.nonWorkingDates.length ? `, less ${plural(calendar.nonWorkingDates.length, 'configured date')}` : '';
  return disclosure({ id: 'insights-accepted', remembered: true, plain: true, open: open.has('insights-accepted'), summary: 'When a Work Item counts as accepted', body: `<p>${escape(`A Work Item is accepted when its pull request merged, a person approved it, or nobody decided for ${calendar.silentAfterWorkingDays} working days after an agent last wrote to it. Working days are Monday to Friday${dates}. The model cost covers every attempt, failed ones included, before any Markup. These are figures only: Unfold charges nothing for them. Work a person did themselves is listed only when Ploeg spent something on it, such as a review of the pull request.`)}</p>` });
}

/** Every Work Item that agents attempted in the window: how it was accepted, when, and what its models cost. */
export function deliveries(view, windowId, windowName) {
  const ledger = view.deliveries, demo = view.data.demo || ledger?.demo, missing = demo ? 'The demo calls no model, so there is no model cost or Acceptance to show.' : missingWords(ledger, view.deliveriesError);
  const base = { id: 'insights-deliveries', title: 'Deliveries' };
  if (missing) return section({ ...base, body: note({ text: missing }) });
  const file = button({ id: 'insights-deliveries-csv', label: 'Download as CSV', icon: 'download', size: 'sm', href: `/api/ploeg/deliveries?window=${encodeURIComponent(windowId)}&format=csv`, download: true });
  return section({
    ...base, count: ledger.rows.length, description: deliveriesTotal(ledger), actions: file,
    body: stack([rows(ledger.rows.map(deliveryRow), { framed: true, label: `Deliveries, last ${windowName}`, empty: `No Work Item was attempted in the last ${windowName}.` }), howCounted(ledger, view.open)]),
  });
}

function costFileNote(file) {
  if (!file) return '';
  if (file.loading) return `<div id="insights-cost-file" role="status">${note({ text: `Adding up ${file.label}. A month with a lot of work takes a while.` })}</div>`;
  const gaps = costFileGaps(file), list = gaps.length ? `<ul>${gaps.map(line => `<li>${escape(line)}</li>`).join('')}</ul>` : '<p>Every Run of this period is in it.</p>';
  return `<div id="insights-cost-file" role="status">${callout({ tone: gaps.length ? 'attention' : 'neutral', icon: 'download', title: `${file.label}: ${money(file.usd)} for ${plural(file.settledRuns, 'Run')}`, body: `${list}<p>A Run counts on the day it finished (UTC). Sessions and questions to Ask are on the invoice of your model provider, but not in this file.</p>` })}</div>`;
}

/**
 * The cost of one calendar month as a FinOps FOCUS 1.4 file, for operators and administrators: CSV for a spreadsheet
 * and Parquet for a data tool. After a download it says what the file adds up to and what it leaves out, because it is
 * compared with a provider's invoice.
 */
export function costFile(view, mayExport, now) {
  if (!mayExport) return '';
  const base = { id: 'insights-costs', title: 'Cost of a month, for the books' };
  if (view.data.demo || view.deliveries?.demo) return section({ ...base, body: note({ text: 'The demo has no cost to export.' }) });
  if (!view.deliveries) return '';
  const months = costMonths(now), chosen = months.find(({ id }) => id === view.costMonth) ?? months[0], busy = Boolean(view.costFile?.loading);
  const link = (format, label) => button({ id: `insights-focus-${format}`, label, icon: 'download', size: 'sm', action: 'cost-file', data: { label: chosen.label }, href: `/api/ploeg/cost-export?month=${chosen.id}&format=${format}`, download: true, disabled: busy, ariaLabel: `Download the cost of ${chosen.label} as ${label}` });
  const options = months.map(({ id, label }) => `<option value="${id}"${id === chosen.id ? ' selected' : ''}>${escape(label)}</option>`).join('');
  const choose = `<select id="insights-focus-month" aria-describedby="insights-focus-month-hint">${options}</select>`;
  return section({ ...base, body: stack([
    rows([controlRow({ id: 'insights-focus-month', label: 'Month', hint: 'What every settled Run cost in US$, in the FOCUS format that finance tools read. Take CSV for a spreadsheet and Parquet for a data tool.', control: [choose, link('csv', 'CSV'), link('parquet', 'Parquet')] })], { framed: true }),
    costFileNote(view.costFile),
  ]) });
}
