import { disclosure, dl, note, printedText, row, rows, section, stack, timeAgo, timeAt } from '../../components/index.js';
import { changeRequest } from '../../core/change-request.js';
import { deliveryStages, stageTime } from '../../core/delivery-track.js';
import { escape, safeUrl } from '../../core/dom.js';
import { actorName, auditEvent } from '../../core/states.js';
import { trackerName } from '../../core/trackers.js';
import { prioritySource, priorityWord } from '../../core/urgency.js';
import { streamLanes } from '../../core/value-stream.js';
import { actionsPart } from './actions.js';
import { claudeCodePart } from './claude-code.js';
import { allFigures } from './figures.js';
import { linkedSessionsPart } from './linked.js';
import { outLink } from './parts.js';
import { latestShift, newestFirst, prLink, pullRequestPath, repoName, runResult, shiftLine, shiftMeter } from './records.js';
import { streamChart } from './stream.js';
import { tracePart } from './trace.js';

const visibleEvents = 8;

const kept = (model, { id, ...options }) => section({ id, level: 3, fold: true, open: Boolean(model.openSections?.has(id)), ...options });

/** The value stream of a Work Item, from the stream Unfold read and the attempts and Runs of the detail; '' with nothing to draw. */
function streamOf(detail, model) {
  const stream = model.stream && String(model.stream.workItemId) === String(detail.item.id) ? model.stream : null;
  const lanes = streamLanes({ stream, shifts: detail.shifts || [], runs: detail.runs || [], runTone: run => runResult(run, detail), sessions: model.linkedSessions?.sessions || [] });
  return streamChart({ lanes, stream, now: model.now, zoom: model.streamZoom, label: `Value stream of ${detail.item.title}` });
}

function streamPart(detail, model) {
  const chart = streamOf(detail, model);
  if (!chart) return '';
  const [current] = detail.shifts || [];
  return kept(model, { id: 'work-rounds', title: 'Value stream', note: current ? shiftLine(current) : 'Who worked and what waited, over time', body: stack([
    chart, current ? shiftMeter(current, detail.demo) : '',
    detail.truncated?.shifts ? note({ text: 'Ploeg capped the attempt history. Earlier attempts may be missing.' }) : '',
    detail.truncated?.runs ? note({ text: 'Ploeg capped the Run history. Earlier Runs may be missing.' }) : '',
  ]) });
}

function checkpointFor(entry, checkpoints) {
  const at = Date.parse(entry.at);
  const candidates = checkpoints.filter(checkpoint => checkpoint.phase === entry.detail?.phase && safeUrl(checkpoint.prUrl));
  if (!candidates.length) return null;
  return candidates.reduce((best, checkpoint) => Math.abs(Date.parse(checkpoint.createdAt) - at) < Math.abs(Date.parse(best.createdAt) - at) ? checkpoint : best);
}

function eventTitle(entry, meta, detail) {
  const phase = entry.action === 'checkpoint.written' ? { pr_opened: 'Opened', pr_updated: 'Updated' }[entry.detail?.phase] : '';
  const url = phase ? safeUrl(checkpointFor(entry, detail.checkpoints || [])?.prUrl || prLink(detail)) : '';
  return url && pullRequestPath.test(url) ? `${phase} ${outLink(url, escape(changeRequest(url).name))}` : escape(meta.label);
}

function eventRow(entry, detail, userId) {
  const meta = auditEvent(entry);
  return row({ icon: meta.glyph, tone: meta.tone, titleHtml: eventTitle(entry, meta, detail), textHtml: meta.detail ? `<span data-private>${escape(meta.detail)}</span>` : '', meta: [escape(actorName(entry.actor, { userId, personName: entry.actorName }))], time: timeAgo(entry.at) });
}

function activityPart(detail, model) {
  const { id } = detail.item;
  const events = [...(detail.events || [])].sort(newestFirst);
  const drawn = events.map(entry => eventRow(entry, detail, model.userId));
  const earlier = drawn.slice(visibleEvents);
  return kept(model, { id: 'work-activity', title: 'Activity', count: events.length || null, note: events.length ? 'Everything Ploeg recorded, newest first' : 'Ploeg returned nothing for this Work Item', body: stack([
    rows(drawn.slice(0, visibleEvents), { label: 'Activity', framed: true, empty: 'Ploeg returned no audit events for this Work Item.' }),
    earlier.length ? disclosure({ summary: `Show ${earlier.length} earlier events`, plain: true, id: `work-events-more-${id}`, body: rows(earlier, { label: 'Earlier activity', framed: true }) }) : '',
    detail.truncated?.events ? note({ text: 'Ploeg capped the audit history. Earlier events may be missing.' }) : '',
    events.length ? disclosure({ summary: 'Show the raw events (JSON)', plain: true, id: `work-events-raw-${id}`, body: printedText(JSON.stringify(events, null, 2), { label: 'The raw events' }) }) : '',
  ]) });
}

const code = value => `<code>${escape(value)}</code>`;

function technicalPart(detail, model) {
  const { item } = detail;
  const shift = latestShift(detail);
  const branches = [...new Set((detail.checkpoints || []).map(entry => entry.branch).filter(Boolean))];
  const routed = item.target ? `${escape(item.target.forge)} · ${escape(repoName(item.target))} → ${escape(item.target.baseBranch)}` : item.provider === 'manual' ? 'Registered in a Unfold session' : 'Not routed';
  return kept(model, { id: 'work-tech', title: 'Execution details', note: 'Ids, branch, attempts and times', body: dl([
    ['Work Item', code(item.id)],
    ['Tracker', `${escape(trackerName(item.provider) || item.provider || '—')} · ${code(item.externalId || '—')}`],
    ['Revision', item.revision ? code(item.revision) : null],
    ['Team', escape(item.team)],
    ['Priority', priorityWord(item) ? escape([priorityWord(item), prioritySource(item) ? `(${prioritySource(item)})` : ''].filter(Boolean).join(' ')) : null],
    ['Repository', routed],
    ['Branch', shift?.branch || branches.length ? code(shift?.branch || branches.join(', ')) : null],
    ['Attempts', `${escape(item.attempts ?? '—')} agent · ${escape(item.infraFailures ?? '—')} infrastructure`],
    ['Next eligible', item.nextEligibleAt ? timeAt(item.nextEligibleAt) : null],
    ['Lease', item.lease ? `renewed ${timeAt(item.lease.renewedAt)} · expires ${timeAt(item.lease.expiresAt)}` : null],
    ['Attempt', shift ? `${code(shift.id)}${shift.closeReason ? ` · ${code(shift.closeReason)}` : ''}` : null],
    ['Checkpoints', detail.checkpoints?.length ? `${escape(detail.checkpoints.length)} (listed in Activity)` : null],
    ['Created', timeAt(item.createdAt)],
    ['Updated', timeAt(item.updatedAt)],
    ['Read from Ploeg', detail.fetchedAt ? timeAt(detail.fetchedAt) : null],
  ], { rows: true }) });
}

const stageGlyphs = Object.freeze({ done: 'check-circle', current: 'circle-half', failed: 'x-circle' });
const stageTones = Object.freeze({ current: 'live', failed: 'danger' });

/**
 * How the change travels: the pull request, its checks, a person's approval, the merge and every environment it
 * reached. Empty until there is a pull request. When Ploeg sends no deploy facts it says so, instead of implying the
 * change was never deployed.
 */
function deliveryPart(detail, model) {
  const card = model.card && String(model.card.workItemId) === detail.item.id ? model.card : null;
  const track = deliveryStages(card);
  if (!track.stages.length) return '';
  const at = track.stages.findLast(stage => stage.status === 'current') ?? track.stages.findLast(stage => stage.status === 'done');
  return kept(model, { id: 'work-delivery', title: 'Delivery', note: at ? escape(`${at.label}: ${at.detail}`) : '', body: stack([
    rows(track.stages.map(stage => row({ icon: stageGlyphs[stage.status] ?? 'circle', tone: stageTones[stage.status], title: stage.label, meta: [escape(stage.detail)], time: escape(stageTime(stage) ?? '') })), { label: 'Delivery', ordered: true, framed: true }),
    track.known ? '' : note({ text: 'This Ploeg does not report deploys, so environments are not shown.' }),
  ]) });
}

const tracedHere = (detail, { trace, traceBusy, traceResult, now, openSections }) => trace && trace.workItemId === detail.item.id ? tracePart(trace, { now, busy: traceBusy, result: traceResult, open: Boolean(openSections?.has('work-trace')) }) : '';

function evidenceFold({ item }, session) {
  if (!session?.evidence) return '';
  return section({ id: `work-session-${item.id}`, title: session.evidenceLabel || 'Evidence', level: 3, fold: true, note: 'What the session kept', body: session.evidence });
}

const settingsFold = ({ item }, session) => session?.side ? section({ id: `work-session-side-${item.id}`, title: 'Budget and settings of the session', level: 3, fold: true, body: session.side }) : '';

/** What Ploeg and Unfold keep of a Work Item beside the page itself, each part one line until a person opens it. */
export function recordPart(detail, model) {
  return section({ id: 'work-record', title: 'On record', body: [
    evidenceFold(detail, model.session), settingsFold(detail, model.session), claudeCodePart(detail, model), allFigures(detail, model), streamPart(detail, model), deliveryPart(detail, model), tracedHere(detail, model),
    linkedSessionsPart(detail, model.linkedSessions, { now: model.now, canChange: model.userRole !== undefined, open: Boolean(model.openSections?.has('work-linked-sessions')) }),
    actionsPart(detail, model), activityPart(detail, model), technicalPart(detail, model),
  ] });
}
