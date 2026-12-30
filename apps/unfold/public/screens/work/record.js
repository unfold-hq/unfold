import { escape, safeUrl } from '../../core/dom.js';
import { trackerName } from '../../core/trackers.js';
import { linkedSessionsMarkup } from '../../core/linked-sessions.js';
import { icon } from '../../core/icons.js';
import * as ui from '../../core/ui.js';
import { auditEvent, actorName } from '../../core/states.js';
import { traceMarkup } from '../../core/attribution.js';
import { deliveryStages, stageTime } from '../../core/delivery-track.js';
import { streamChart, streamLanes } from '../../core/value-stream.js';
import { workActionsMarkup } from '../../action-log.js';
import { prioritySource, priorityWord } from '../../core/urgency.js';
import { changeRequest } from '../../core/change-request.js';
import { pullRequestPath, newestFirst, repoName, newTab, latestShift, prLink, runResult, shiftMeter, shiftLine } from './records.js';
import { figuresMarkup } from './figures.js';

const visibleEvents = 8;

/** The value-stream chart of a Work Item: the stream Unfold read from Ploeg's facts with the detail's Shifts and Runs, or '' with nothing to draw. */
function streamMarkup(detail, model) {
  const stream = model.stream && String(model.stream.workItemId) === String(detail.item.id) ? model.stream : null;
  const lanes = streamLanes({ stream, shifts: detail.shifts || [], runs: detail.runs || [], runTone: run => runResult(run, detail), sessions: model.linkedSessions?.sessions || [] });
  return streamChart({ lanes, stream, now: model.now, zoom: model.streamZoom, label: `Value stream of ${detail.item.title}` });
}

/** The value stream with what the current attempt may spend; the Runs themselves are in the log. */
function storyMarkup(detail, model) {
  const chart = streamMarkup(detail, model);
  if (!chart) return '';
  const [current] = detail.shifts || [];
  const budget = current ? `<div class="work-shift-budget">${shiftMeter(current, detail.demo)}</div>` : '';
  const truncated = [detail.truncated?.shifts ? 'Ploeg capped the attempt history. Earlier attempts may be missing.' : '', detail.truncated?.runs ? 'Ploeg capped the Run history. Earlier Runs may be missing.' : ''].filter(Boolean).map(text => `<p class="meta">${escape(text)}</p>`).join('');
  return ui.foldCard({ id: 'work-rounds', title: 'Value stream', note: current ? shiftLine(current) : 'Who worked and what waited, over time', body: `<div class="work-story-overview">${chart}${budget}</div>${truncated}`, open: Boolean(model.openSections?.has('work-rounds')) });
}

function checkpointFor(entry, checkpoints) {
  const phase = entry.detail?.phase;
  const at = Date.parse(entry.at);
  const candidates = checkpoints.filter(checkpoint => checkpoint.phase === phase && safeUrl(checkpoint.prUrl));
  if (!candidates.length) return null;
  return candidates.reduce((best, checkpoint) => Math.abs(Date.parse(checkpoint.createdAt) - at) < Math.abs(Date.parse(best.createdAt) - at) ? checkpoint : best);
}

function eventTitle(entry, meta, detail) {
  if (entry.action === 'checkpoint.written' && ['pr_opened', 'pr_updated'].includes(entry.detail?.phase)) {
    const url = safeUrl(checkpointFor(entry, detail.checkpoints || [])?.prUrl || prLink(detail));
    const number = pullRequestPath.exec(url)?.[1];
    if (url && number) return `${entry.detail.phase === 'pr_opened' ? 'Opened' : 'Updated'} <a class="work-inline-link" href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(changeRequest(url).name)}${icon('external')}${newTab}</a>`;
  }
  return escape(meta.label);
}

function eventItem(entry, detail, userId) {
  const meta = auditEvent(entry);
  return `<li class="timeline-item" data-tone="${meta.tone}"><span class="timeline-marker">${icon(meta.glyph)}</span><div class="timeline-content"><span class="timeline-title">${eventTitle(entry, meta, detail)}</span>${meta.detail ? `<span class="work-event-detail">${escape(meta.detail)}</span>` : ''}<span class="timeline-meta">${escape(actorName(entry.actor, { userId, personName: entry.actorName }))} · ${ui.timeAgo(entry.at)}</span></div></li>`;
}

function eventsMarkup(detail, model) {
  const events = [...(detail.events || [])].sort(newestFirst);
  if (!events.length) return `<p class="work-note" id="work-activity">${icon('activity')}<span>${escape('Ploeg returned no audit events for this Work Item.')}</span></p>`;
  const first = events.slice(0, visibleEvents).map(entry => eventItem(entry, detail, model.userId)).join('');
  const rest = events.length > visibleEvents ? ui.disclosure({ summary: `Show ${events.length - visibleEvents} earlier events`, plain: true, id: `work-events-more-${detail.item.id}`, body: `<ol class="timeline">${events.slice(visibleEvents).map(entry => eventItem(entry, detail, model.userId)).join('')}</ol>` }) : '';
  const raw = ui.disclosure({ summary: 'Show the raw events (JSON)', plain: true, id: `work-events-raw-${detail.item.id}`, body: `<pre data-private class="work-raw mono">${escape(JSON.stringify(events, null, 2))}</pre>` });
  const truncated = detail.truncated?.events ? `<p class="meta">${escape('Ploeg capped the audit history. Earlier events may be missing.')}</p>` : '';
  return ui.foldCard({ id: 'work-activity', title: 'Activity', total: events.length, note: 'Everything Ploeg recorded, newest first', body: `<div class="work-activity-body"><ol class="timeline">${first}</ol>${rest}${raw}${truncated}</div>`, open: Boolean(model.openSections?.has('work-activity')) });
}

function technicalMarkup(detail, model) {
  const item = detail.item;
  const shift = latestShift(detail);
  const branches = [...new Set((detail.checkpoints || []).map(entry => entry.branch).filter(Boolean))];
  const pairs = [
    ['Work Item', `<span class="mono">${escape(item.id)}</span>`],
    ['Tracker', `${escape(trackerName(item.provider) || item.provider || '—')} · <span class="mono">${escape(item.externalId || '—')}</span>`],
    ['Revision', item.revision ? `<span class="mono">${escape(item.revision)}</span>` : null],
    ['Team', escape(item.team)],
    ['Priority', priorityWord(item) ? `${escape(priorityWord(item))}${prioritySource(item) ? ` <span class="subtle">(${escape(prioritySource(item))})</span>` : ''}` : null],
    ['Repository', item.target ? `${escape(item.target.forge)} · ${escape(repoName(item.target))} → ${escape(item.target.baseBranch)}` : item.provider === 'manual' ? 'Registered in a Unfold session' : '<span class="subtle">Not routed</span>'],
    ['Branch', shift?.branch || branches.length ? `<span class="mono">${escape(shift?.branch || branches.join(', '))}</span>` : null],
    ['Attempts', `${escape(item.attempts ?? '—')} agent · ${escape(item.infraFailures ?? '—')} infrastructure`],
    ['Next eligible', item.nextEligibleAt ? ui.timeAt(item.nextEligibleAt) : null],
    ['Lease', item.lease ? `renewed ${ui.timeAt(item.lease.renewedAt)} · expires ${ui.timeAt(item.lease.expiresAt)}` : null],
    ['Attempt', shift ? `<span class="mono">${escape(shift.id)}</span>${shift.closeReason ? ` · <span class="mono">${escape(shift.closeReason)}</span>` : ''}` : null],
    ['Checkpoints', detail.checkpoints?.length ? `<span class="num">${escape(detail.checkpoints.length)}</span> <span class="subtle">(listed in Activity)</span>` : null],
    ['Created', ui.timeAt(item.createdAt)],
    ['Updated', ui.timeAt(item.updatedAt)],
    ['Read from Ploeg', detail.fetchedAt ? ui.timeAt(detail.fetchedAt) : null],
  ];
  return ui.foldCard({ id: 'work-tech', title: 'Execution details', note: 'Ids, branch, attempts and times', body: ui.dl(pairs, { rows: true }), open: Boolean(model.openSections?.has('work-tech')) });
}

/**
 * The delivery track below the decision: the pull request, its checks, a person's approval, the merge and every
 * environment the change reached, from the Run card. Empty until there is a pull request. When Ploeg sends no
 * deploy facts it says so, instead of implying the change was never deployed.
 */
function deliveryMarkup(detail, model) {
  const card = model.card && String(model.card.workItemId) === detail.item.id ? model.card : null;
  const track = deliveryStages(card);
  if (!track.stages.length) return '';
  const steps = track.stages.map(stage => {
    const time = stageTime(stage);
    return `<li class="work-delivery-step" data-status="${stage.status}"${stage.status === 'current' ? ' aria-current="step"' : ''}><span class="work-delivery-label">${escape(stage.label)}</span><span class="work-delivery-detail">${escape(stage.detail)}</span>${time ? `<span class="work-delivery-time num">${escape(time)}</span>` : ''}</li>`;
  }).join('');
  const note = track.known ? '' : '<p class="meta">This Ploeg does not report deploys, so environments are not shown.</p>';
  const at = track.stages.findLast(stage => stage.status === 'current') ?? track.stages.findLast(stage => stage.status === 'done');
  return ui.foldCard({ id: 'work-delivery', title: 'Delivery', note: at ? escape(`${at.label}: ${at.detail}`) : '', body: `<ol class="work-delivery-track">${steps}</ol>${note}`, open: Boolean(model.openSections?.has('work-delivery')) });
}

/** What Ploeg and Unfold keep of a Work Item beside the page itself, each part one line until a person opens it. */
export function recordMarkup(detail, model) {
  return [
    figuresMarkup(detail, model),
    storyMarkup(detail, model),
    deliveryMarkup(detail, model),
    model.trace && model.trace.workItemId === detail.item.id ? traceMarkup(model.trace, { now: model.now, busy: model.traceBusy, result: model.traceResult, open: Boolean(model.openSections?.has('work-trace')) }) : '',
    linkedSessionsMarkup(detail, model.linkedSessions, { now: model.now, canChange: model.userRole !== undefined, open: Boolean(model.openSections?.has('work-linked-sessions')) }),
    workActionsMarkup(detail, model),
    eventsMarkup(detail, model),
    technicalMarkup(detail, model),
  ].filter(Boolean).join('');
}
