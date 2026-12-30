import { count, plural } from '../../core/format.js';
import { inShort } from '../../core/in-short.js';
import { demoOutcome, missingWords } from '../../core/insights.js';
import { button, standing } from '../../core/ui.js';

const weekly = button({ label: 'Get this every Monday', icon: 'bell', size: 'sm', variant: 'ghost', href: '#settings/notifications' });

function headWithout({ data, economics, economicsError }, windowName) {
  if (!data.demo) return economicsError ? 'What was merged could not be read' : missingWords(economics, null) ? `Adding up the last ${windowName}` : '';
  const { merged, closed } = demoOutcome(data.totals.workItems);
  return merged + closed ? `${count(merged)} of ${plural(merged + closed, 'pull request')} merged` : 'Nothing is merged yet';
}

/** The answer Insights opens with: what the work brought and what it cost, and what it waits for now. */
export function shortStanding(view, windowName) {
  const { data, economics } = view, { head, lines } = inShort({ economics: data.demo ? null : economics, workItems: data.totals.workItems, windowName });
  return standing({ id: 'insights-short', head: head || headWithout(view, windowName), subHtml: lines.map(line => `<p>${line}</p>`).join(''), actions: data.demo ? '' : weekly });
}
