import { escape } from '../../core/dom.js';
import { count, money, percent, plural } from '../../core/format.js';
import { cleanMerge, costPerMerged, demoOutcome, mergeRate, minimumMerged, missingWords } from '../../core/insights.js';
import { disclosure, figures, section, stack } from '../../core/ui.js';

const nothing = means => ({ value: '–', quiet: true, means });

function mergeFigure(view, windowName, missing) {
  const base = { label: 'Merge rate', href: '#work?lane=closed' };
  if (missing) return { ...base, ...nothing(missing) };
  const outcome = view.data.demo ? demoOutcome(view.data.totals.workItems) : view.economics.cleanMerge, rate = mergeRate(outcome);
  if (rate === null) return { ...base, ...nothing(`No pull request merged or closed in the last ${windowName}.`) };
  return { ...base, value: percent(rate), means: `${count(outcome.merged)} of ${plural(outcome.merged + outcome.closed, 'pull request')} merged.` };
}

const said = { unsettled: 'not settled', unknown: 'cost not reported' };

/** The Runs of merged work whose cost is not known yet, so the figure beside them leaves them out. */
function leftOut({ economics, open }) {
  if (!economics?.openSpend?.length) return '';
  const items = economics.openSpend.map(entry => `<li><a href="#work/${escape(entry.workItemId)}">Work Item ${escape(entry.workItemId)}</a>, Run ${escape(entry.runId)}: ${escape(said[entry.status] ?? entry.status)}${entry.usd === null ? '' : `, ${escape(money(entry.usd))} so far`}</li>`).join('');
  const total = economics.unsettled.runs + economics.unknown.runs;
  return disclosure({ id: 'insights-left-out', remembered: true, plain: true, open: open.has('insights-left-out'), summary: `${plural(total, 'Run')} of merged work left out of the cost`, body: `<ul>${items}${economics.openSpendTruncated ? '<li>There are more Runs than this list shows.</li>' : ''}</ul>` });
}

/** How much of the work lands, what a merged piece costs, and how often a person had to change it first. */
export function outcomes(view, windowName) {
  const { demo } = view.data, { economics } = view, missing = demo ? '' : missingWords(economics, view.economicsError);
  const measured = (label, demoWords, read) => ({ label, ...(demo ? nothing(demoWords) : missing ? nothing(missing) : read()) });
  return section({
    id: 'insights-outcomes', title: 'What lands',
    body: stack([
      figures([
        mergeFigure(view, windowName, missing),
        measured('Cost per merged Work Item', 'The demo calls no model.', () => costPerMerged(economics, windowName)),
        measured('Merged as the agent left it', 'The demo merges nothing.', () => cleanMerge(economics.cleanMerge, windowName)),
      ], { label: `What lands, last ${windowName}` }),
      demo ? '' : leftOut(view),
      demo ? '' : disclosure({ id: 'insights-counting', remembered: true, plain: true, open: view.open.has('insights-counting'), summary: 'How the cost is counted', body: `<p>The cost of a merged Work Item adds up every attempt on it, failed Runs included, and is divided once there are ${count(minimumMerged)} merged. A Run holds a reservation while it works. What it really cost follows when Ploeg settles it with the model gateway, and until then it is left out here.</p>` }),
    ]),
  });
}
