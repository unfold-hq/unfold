import { icon } from '../../core/icons.js';
import * as format from '../../core/format.js';
import { button } from '../../components/index.js';
import { profileWords } from '../../core/run-profile.js';
import { handedStanding } from '../../core/handed-off.js';
import { budgetExplainers, queuedWords } from './words.js';
import { waitingToRun } from './reading.js';
import { atWorkNow, thingRow } from './rows.js';

const list = value => Array.isArray(value) ? value : [];
const workHref = id => `#work/${encodeURIComponent(id)}`;
const timed = (at, context) => format.timeHtml(at, { now: context.now });
const pickedUpWithin = 24 * 60 * 60 * 1000;

function runningText(run, context) {
  const profile = context.demo ? '' : profileWords(run);
  return `${run.role ? `The ${run.role}` : 'An agent'} works on it${run.round && run.round > 1 ? `, Round ${run.round}` : ''}.${profile ? ` ${profile}` : ''}`;
}

const runningRow = (run, context) => thingRow({ key: `r-${run.id}`, id: `now-row-r-${run.id}`, href: workHref(run.workItemId), title: run.workItemTitle || `Work Item ${run.workItemId}`, tone: 'live', lead: atWorkNow, text: runningText(run, context), time: run.startedAt ? timed(run.startedAt, context) : '' }, context);

function handedRow({ sourceId, taskId, title, team, at, busy }, context) {
  const key = `${sourceId}-${taskId}`;
  return thingRow({
    key: `h-${key}`, id: `now-row-h-${key}`, title, lead: icon('arrow'), text: `You handed this to ${team}. It starts when a worker is free.`, time: timed(at, context),
    action: button({ id: `start-take-back-${key}`, label: busy ? 'Taking back…' : 'Take back', size: 'sm', variant: 'ghost', action: 'start-take-back', data: { source: sourceId, task: taskId, team }, busy: Boolean(busy) }),
  }, context);
}

function queuedRow(entry, explainsBudget, context) {
  const { what, why } = queuedWords(entry, { explainsBudget });
  const leased = entry.state === 'leased';
  return thingRow({ key: `q-${entry.id}`, id: `now-row-q-${entry.id}`, href: workHref(entry.id), title: entry.title || `Work Item ${entry.id}`, lead: icon(leased ? 'circle-half' : 'circle-dashed'), text: why || `${what}.`, time: leased ? '' : timed(entry.updatedAt ?? entry.createdAt, context) }, context);
}

function notPickedUp(entry, pending, now) {
  if (handedStanding(entry) !== 'waiting' || entry.unread || now - Date.parse(entry.at) > pickedUpWithin) return false;
  return !pending.some(other => other.sourceId === entry.origin?.sourceId && other.taskId === String(entry.origin?.taskId));
}

const unlistedTitle = ({ origin }) => origin?.taskId ? `Task ${origin.taskId}` : origin?.kind === 'guide' ? 'The guide for your repository' : 'Work you handed off';

/**
 * What agents have in hand and nobody has to act on: each Work Item once, first what runs, then what the person just
 * handed over, then what waits for a worker.
 * @returns {{ rows: string[], agents: number, waits: number, ids: Set<string> }}
 */
export function workRows(view, options, context) {
  const ids = new Set(context.taken);
  const once = id => { if (ids.has(String(id))) return false; ids.add(String(id)); return true; };
  const running = view.running.filter(run => once(run.workItemId)).map(run => runningRow(run, context));
  const pending = list(options.pending);
  const pendingKeys = new Set(pending.map(entry => entry.key));
  const queue = list(waitingToRun({ ...view, errors: context.errors })).filter(entry => !pendingKeys.has(`${entry.provider}:${entry.externalId}`) && once(entry.id));
  const explainsBudget = budgetExplainers(queue);
  const unlisted = list(options.handed).filter(entry => notPickedUp(entry, pending, context.now));
  const waiting = [
    ...pending.map(entry => handedRow(entry, context)),
    ...queue.map(entry => queuedRow(entry, explainsBudget, context)),
    ...unlisted.map(entry => thingRow({ key: `o-${entry.id}`, id: `now-row-o-${entry.id}`, title: unlistedTitle(entry), lead: icon('circle-dashed'), text: entry.note || 'Ploeg has not picked it up yet.', time: timed(entry.at, context) }, context)),
  ];
  return { rows: [...running, ...waiting], agents: running.length, waits: waiting.length, ids };
}

/** One sentence on what agents do, `clear` when nothing waits for the person. */
export function calmLine({ agents, waits }, clear) {
  const parts = [agents ? `${format.plural(agents, 'agent')} ${agents === 1 ? 'is' : 'are'} at work` : '', waits ? `${format.plural(waits, 'task')} ${waits === 1 ? 'waits' : 'wait'} for a worker` : ''].filter(Boolean);
  if (!parts.length) return 'No agent is at work.';
  return `${format.listed(parts)}. ${clear ? 'You see it here when they need you.' : 'You do not have to do anything for that.'}`;
}
