import { reachesStart, runInRange, runSpan } from '../../controls/range-filter.js';
import { count, plural, timeHtml } from '../../core/format.js';
import { escape } from '../../core/dom.js';
import { withTaskVerdicts } from '../../core/early-read.js';
import { buildHash } from '../../core/route.js';
import { groupSpend, infraNote, roundSpan, runOutcomeChoices, runStateChoices, sinceRuns, sortRuns, workGroups } from '../../core/runs-list.js';
import { runFailure } from '../../core/states.js';
import { button, cluster, emptyState, note, page, row, rows, section, skeleton, toolbar } from '../../core/ui.js';
import { choiceFilter, listEnd, teamFilter } from '../feeds/filters.js';
import { readFailure, staleNotice } from '../feeds/notices.js';
import { sinceLabel } from '../now/reading.js';
import { asks, runCost, runFacts, runMark, runSentence, runTime, runWho } from './run.js';

const titleOf = run => run.workItemTitle || `Work Item ${run.workItemId}`;
const pageOf = run => `#work/${encodeURIComponent(run.workItemId)}`;
const since = (moment, now) => sinceLabel(moment, now).replace(/^Since/, 'since');

function filters(view, teams) {
  const filter = view.filter ?? {}, unfinished = ['pending', 'running'].includes(filter.state);
  return toolbar([
    teamFilter('ploeg-runs-team', teams, filter.team),
    choiceFilter({ id: 'ploeg-runs-state', label: 'State', all: 'All states', options: runStateChoices, value: filter.state }),
    choiceFilter({ id: 'ploeg-runs-outcome', label: 'Outcome', all: 'All outcomes', options: runOutcomeChoices, value: filter.outcome, blocked: unfinished ? 'Only finished Runs have an outcome.' : '' }),
    view.rangeControl ?? '',
  ]);
}

function activeRow(run, demo, now) {
  const running = run.state === 'running' && !run.leftover;
  return row({
    id: `run-${run.id}`, title: titleOf(run), href: pageOf(run), live: running, icon: run.leftover ? 'alert' : 'circle-dashed', tone: run.leftover ? 'severe' : running ? 'live' : undefined,
    text: [runWho(run), runSentence(run)].filter(Boolean).join('. '), meta: [escape(run.externalRef ?? ''), escape(run.team ?? ''), ...runFacts(run, demo)], time: runTime(run, now),
  });
}

function runRow(run, demo, now) {
  const mark = runMark(run);
  return row({ id: `run-${run.id}`, icon: mark.glyph, title: runWho(run), text: runSentence(run, { explained: true }), meta: runFacts(run, demo), time: runTime(run, now) });
}

function workRow({ id, runs }, view, now) {
  const [newest] = runs, mark = runMark(newest), open = Boolean(view.unfolded?.has(id)), platform = infraNote(runs);
  return row({
    id: `runs-of-${id}`, title: titleOf(newest), href: pageOf(newest), icon: mark.glyph, tone: asks(mark) ? mark.tone : undefined,
    text: [platform.includes('fault:') && runFailure(newest)?.infra ? mark.label : runSentence(newest, { explained: true }), platform].filter(Boolean).join('. ').replaceAll('..', '.'),
    meta: [newest.externalRef, newest.team, plural(runs.length, 'Run'), roundSpan(runs), view.demo ? '' : runs.length === 1 ? runCost(newest) : groupSpend(runs)].map(fact => escape(fact ?? '')),
    time: timeHtml(newest.finishedAt ?? newest.startedAt, { now }), expand: { action: 'runs-fold', data: { workItem: id }, label: `Runs of ${titleOf(newest)}` }, open,
    more: open ? rows(runs.map(run => runRow(run, view.demo, now)), { label: `Runs of ${titleOf(newest)}, newest first` }) : '',
  });
}

function end(view, covered, listed) {
  const filter = view.filter ?? {}, some = filter.since || view.range;
  return listEnd({
    id: 'ploeg-runs-older', action: 'ploeg-runs-older', more: Boolean(view.nextBefore), covered, busy: view.mode === 'older', filling: Boolean(view.rangeFilling),
    outside: 'Older Runs fall outside this time range.', last: 'No older Runs.',
    loaded: some ? `${plural(listed.length, 'Run')} of ${count(view.runs.length)} loaded${view.range && !filter.since ? ' in this time range' : ''}` : `${plural(view.runs.length, 'Run')} loaded`,
  });
}

function nothing(view, covered, now) {
  const filter = view.filter ?? {}, filtered = Boolean(filter.team || filter.state || filter.outcome), ranged = Boolean(view.range && (view.runs.length || view.until)), deeper = Boolean(view.nextBefore) && !covered;
  const title = filter.since ? `No Run finished ${since(filter.since, now)}` : ranged ? `No Runs${filtered ? ' match these filters' : ''} in this time range` : filtered ? 'No Runs match these filters' : 'No Runs yet';
  const further = deeper ? 'None of the Runs loaded so far. Load older Runs to look further back.' : filter.since ? 'Show every finished Run to look further back.' : 'Zoom out or choose another time range.';
  const body = filter.since || ranged ? further : filtered ? 'Choose another Team, state or outcome.' : 'Runs appear here once a Team’s worker picks up a Work Item.';
  return emptyState({
    icon: ranged ? 'clock' : 'runs', title, body: `<p>${escape(body)}</p>`,
    actions: cluster([
      (filter.since || ranged) && deeper ? button({ id: 'ploeg-runs-older', action: 'ploeg-runs-older', size: 'sm', icon: 'chevron-down', label: view.rangeFilling ? 'Reaching the start of the range' : 'Load older', busy: view.mode === 'older' || Boolean(view.rangeFilling) }) : '',
      ranged && !deeper ? button({ label: 'Zoom out', icon: 'zoom-out', size: 'sm', action: 'runs-range-zoom-out' }) : '',
      filtered ? button({ label: 'Clear filters', icon: 'x', size: 'sm', href: '#runs' }) : '',
    ]),
  });
}

function sinceNote(filter, now) {
  if (!filter?.since) return '';
  return cluster([note({ text: `Finished Runs ${since(filter.since, now)}` }), button({ label: 'Show every finished Run', icon: 'x', size: 'sm', href: `#${buildHash('runs', { ...filter, since: '' })}` })]);
}

/**
 * Runs: what works or waits now, one line for each Run, and what finished, one line for each Work Item that opens into
 * its Runs. A running Run whose Work Item is in `view.stopped` says that it is left over and holds budget.
 * @param {object} view `state.ploegRuns`, with `unfolded` the ids of the Work Items that stand open.
 * @param {string[]} teams
 * @param {number} [now]
 */
export function runsPage(view, teams, now = Date.now()) {
  const above = filters(view, teams);
  if (!view.runs) return page([above, view.error ? readFailure(view.error, 'Runs') : `<div aria-busy="true">${skeleton({ variant: 'list', rows: 6 })}</div>`]);
  const listed = sinceRuns(withTaskVerdicts(view.runs), view.filter?.since).filter(run => !view.range || runInRange(run, view.range, now));
  const covered = Boolean(view.range && view.nextBefore && !view.rangeFilling && reachesStart(view.runs, run => runSpan(run, now).start, view.range, true));
  const head = [above, sinceNote(view.filter, now), staleNotice(view)];
  if (!listed.length) return page([...head, nothing(view, covered, now)]);
  const left = run => run.state === 'running' && Boolean(view.stopped?.has(String(run.workItemId)));
  const all = sortRuns(listed).map(run => left(run) ? { ...run, leftover: true } : run), active = all.filter(run => run.state !== 'finished'), done = all.filter(run => run.state === 'finished');
  return page([
    ...head,
    active.length ? section({ id: 'runs-active', title: 'Running and waiting', count: active.length, body: rows(active.map(run => activeRow(run, view.demo, now)), { framed: true }) }) : '',
    done.length ? section({ id: 'runs-finished', title: 'Finished', count: done.length, body: rows(workGroups(done).map(group => workRow(group, view, now)), { framed: true }) }) : '',
    end(view, covered, listed),
  ]);
}
