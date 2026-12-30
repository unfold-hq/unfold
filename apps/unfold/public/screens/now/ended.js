import { icon } from '../../core/icons.js';
import * as format from '../../core/format.js';
import { note, rows } from '../../components/index.js';
import { outcomeOf, unreportedOutcome, verdict as verdictMeta } from '../../core/states.js';
import { withTaskVerdicts } from '../../core/early-read.js';
import { byFinish, recentLimit } from './reading.js';
import { thingRow } from './rows.js';

function endedRow(run, context) {
  const outcome = outcomeOf(run);
  const reviewed = run.verdict && run.verdict !== 'none' && run.outcome === 'no_change_needed' ? verdictMeta(run.verdict) : null;
  const said = reviewed ?? outcome;
  return thingRow({ key: `f-${run.id}`, id: `now-row-f-${run.id}`, href: `#work/${encodeURIComponent(run.workItemId)}`, title: run.workItemTitle || `Work Item ${run.workItemId}`, tone: said?.tone ?? 'neutral', lead: icon(said?.glyph ?? 'circle-slash'), text: `${reviewed?.short ?? outcome?.label ?? unreportedOutcome(run).label}.`, time: format.timeHtml(run.finishedAt, { now: context.now }) }, context);
}

/** The last Run of each Work Item that ended and is in no other list, newest first. */
export function endedRuns(recent, hidden) {
  const latest = new Map();
  for (const run of byFinish(withTaskVerdicts(recent))) if (!hidden.has(String(run.workItemId)) && !latest.has(String(run.workItemId))) latest.set(String(run.workItemId), run);
  return [...latest.values()].slice(0, recentLimit);
}

export const endedBody = (runs, context) => `${rows(runs.map(run => endedRow(run, context)), { label: 'Finished lately' })}${note({ html: '<a href="#runs?state=finished">See every finished Run</a>' })}`;
