import { escape } from '../../core/dom.js';
import { count, money, percent, plural, timeHtml } from '../../core/format.js';
import { demoOutcome, mergeRate } from '../../core/insights.js';
import { tileDetail } from '../../core/states.js';
import { barList, figures, section, stack, table } from '../../core/ui.js';

const isNumber = value => typeof value === 'number' && Number.isFinite(value);

function spendFigure({ demo, totals: { spend } }) {
  if (demo) return { label: 'Spent', value: 'Nothing', quiet: true, means: 'The demo calls no model.' };
  return { label: 'Spent', value: money(spend.settledUsd), quiet: !isNumber(spend.settledUsd), means: isNumber(spend.reservedUsd) ? spend.reservedUsd > 0 ? `Running Runs hold ${money(spend.reservedUsd)} more.` : 'Nothing is held for Runs that still work.' : 'What running Runs hold is not reported.' };
}

/** The Runs of the window and what they cost. */
export function runsAndSpend(data, windowName) {
  const { runs } = data.totals;
  return section({
    id: 'insights-runs', title: 'Runs and spend',
    body: figures([
      { label: 'Runs finished', value: count(runs.finished), href: '#runs?state=finished', means: 'Failed and stuck Runs included.' },
      { label: 'Failed', value: count(runs.failed), href: '#runs?state=finished&outcome=failed', means: runs.finished ? `${percent(runs.failed / runs.finished)} of finished Runs.` : `No Run finished in the last ${windowName}.` },
      { label: 'Stuck', value: count(runs.stuck), href: '#runs?state=finished&outcome=stuck', means: 'An agent asked for a person.' },
      spendFigure(data),
    ], { label: `Runs and spend, last ${windowName}` }),
  });
}

function heldBudget({ demo, unsettled, unsettledError }) {
  const label = 'Budget that Ploeg cannot release';
  if (demo) return { label, value: 0, text: '0' };
  if (!unsettled) return { label, value: null, text: unsettledError?.code === 'ploeg_unsupported' ? 'Not reported by this Ploeg' : unsettledError ? 'Could not be loaded' : 'Loading…' };
  return unsettled.count > 0 ? { label, value: unsettled.count, text: count(unsettled.count), tone: 'danger', detailHtml: `${escape(money(unsettled.heldUsd))} held by finished Runs` } : { label, value: 0, text: '0' };
}

/** Where the work stands now, whatever the window. */
export function workNow(data) {
  const { runs, workItems: items } = data.totals;
  const lane = (label, value, href, detail, tone) => ({ label, value, text: count(value), href, detailHtml: escape(detail), tone: value ? tone : undefined });
  return section({
    id: 'insights-work', title: 'Where the work stands now',
    body: barList([
      lane('Ready for review', items.awaitingReview, '#work?lane=awaiting_review', tileDetail.review(), 'review'),
      lane('Needs you', items.needsHuman, '#work?lane=needs_human', tileDetail.needsYou(), 'attention'),
      lane('Running', items.leased, '#work?lane=leased', tileDetail.running({ ...runs, leased: items.leased })),
      lane('Queued', items.queued, '#work?lane=queued', tileDetail.queued(items.queued)),
      lane('Proposed', items.proposed, '#proposed', tileDetail.proposed()),
      heldBudget(data),
    ], { label: 'Work Items now' }),
  });
}

const none = '<span class="subtle">–</span>';
const workKeys = [['awaitingReview', 'Ready for review'], ['needsHuman', 'Needs you'], ['leased', 'Running'], ['queued', 'Queued'], ['proposed', 'Proposed'], ['stale', 'Stopped retrying'], ['done', 'Done'], ['withdrawn', 'Withdrawn']];

function costOf(entry, economics) {
  const team = economics?.teams?.find(candidate => candidate.team === entry.team);
  if (!team?.merged) return none;
  return team.costPerMergedUsd === null ? `<span class="subtle" title="${escape(`Too few to divide by: needs ${count(economics.minimumSample)}`)}">${escape(`${count(team.merged)} merged`)}</span>` : escape(money(team.costPerMergedUsd));
}

function rateOf(entry, { data, economics }) {
  const outcome = data.demo ? demoOutcome(entry.workItems) : economics?.teams?.find(candidate => candidate.team === entry.team)?.cleanMerge, rate = outcome ? mergeRate(outcome) : null;
  return rate === null ? none : escape(percent(rate));
}

/** The same figures for each Team, for a person who compares them. */
export function perTeam(view, windowName, now) {
  const { data, economics } = view, { teams, demo } = data;
  const number = (key, label) => ({ key, label, numeric: true });
  const spend = demo ? [] : [number('settled', 'Spent'), number('held', 'Held now'), number('cost', 'Cost per merged')];
  const runRows = teams.map(entry => ({
    team: escape(entry.team), finished: count(entry.runs.finished), failed: count(entry.runs.failed), stuck: count(entry.runs.stuck), rate: rateOf(entry, view),
    settled: escape(money(entry.spend.settledUsd)), held: escape(money(entry.spend.reservedUsd)), cost: costOf(entry, economics), last: entry.lastActivityAt ? timeHtml(entry.lastActivityAt, { now }) : none,
  }));
  const workRows = teams.map(entry => ({ team: escape(entry.team), ...Object.fromEntries(workKeys.map(([key]) => [key, count(entry.workItems[key])])) }));
  return section({
    id: 'insights-teams', title: 'For each Team', count: teams.length, fold: true, open: view.open.has('insights-teams'), note: escape(teams.map(({ team }) => team).join(', ')),
    body: stack([
      table({ caption: `Runs and spend per Team, last ${windowName}`, rowHeader: true, columns: [{ key: 'team', label: 'Team' }, number('finished', 'Finished'), number('failed', 'Failed'), number('stuck', 'Stuck'), number('rate', 'Merge rate'), ...spend, { key: 'last', label: 'Last activity' }], rows: runRows }),
      table({ caption: 'Work Items per Team, right now', rowHeader: true, columns: [{ key: 'team', label: 'Work Items now' }, ...workKeys.map(([key, label]) => number(key, label))], rows: workRows }),
    ], { gap: 'lg' }),
  });
}
