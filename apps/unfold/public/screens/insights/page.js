import { insightsWindow, ploegWindows, windowLabel } from '../../core/insights.js';
import { page, segmented, skeleton } from '../../core/ui.js';
import { noTeams, readFailure, staleNotice } from '../feeds/notices.js';
import { costFile, deliveries } from './deliveries.js';
import { outcomes } from './outcomes.js';
import { helpAndNotices, onboarding } from './people.js';
import { perTeam, runsAndSpend, workNow } from './runs.js';
import { shortStanding } from './short.js';
import { sameFiles, wentWrong } from './went-wrong.js';

/** The switch between the time windows, for the head of the page. */
export const windowSwitch = (selected = insightsWindow) => segmented({ label: 'Time window', action: 'ploeg-window', items: ploegWindows.map(([id, label]) => ({ id, label, selected: id === selected })) });

/**
 * Insights: one sentence with what the work brought in the window and what it cost, then the figures behind it, what
 * went wrong with agents, every delivery, and where the work stands now. The figures for each Team fold away.
 * @param {object} view `state.ploegSummary`, with `open` the ids of the folds that stand open.
 * @param {{ mayExport?: boolean, now?: number }} [options]
 */
export function insightsPage(view, { mayExport = false, now = Date.now() } = {}) {
  const { data } = view, windowId = data?.window || view.window, windowName = windowLabel(windowId);
  if (!data) return page([view.error ? readFailure(view.error, 'Insights') : `<div aria-busy="true">${skeleton({ variant: 'text', rows: 3 })}${skeleton({ variant: 'cards', rows: 3 })}</div>`], { id: 'insights' });
  if (!data.teams.length) return page([staleNotice(view), noTeams()], { id: 'insights' });
  return page([
    staleNotice(view), shortStanding(view, windowName), outcomes(view, windowName), runsAndSpend(data, windowName),
    wentWrong(view.courseAlerts, windowName, now), sameFiles(data.totals.fits, windowName), workNow(data),
    deliveries(view, windowId, windowName), costFile(view, mayExport, now), perTeam(view, windowName, now),
    onboarding(view.onboarding, now), helpAndNotices(view.uptake, windowName),
  ], { id: 'insights' });
}
