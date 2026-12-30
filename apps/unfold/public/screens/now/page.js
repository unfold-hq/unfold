import { escape } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import * as format from '../../core/format.js';
import { profileWords } from '../../core/run-profile.js';
import { button, demoNote, skeleton } from '../../core/ui.js';
import { asksAPerson, listReason, needsYouBlocks, reasonGlyph, routingWarning, sharedCause, waitingGroup } from '../../core/reasons.js';
import { outcomeOf, unreportedOutcome, verdict as verdictMeta, workItemState } from '../../core/states.js';
import { withTaskVerdicts } from '../../core/early-read.js';
import { mergeStateView } from '../work/review.js';
import { sortOut } from '../../core/snoozes.js';
import { isUrgent, urgentChip } from '../../core/urgency.js';
import { retryTogetherButton } from '../../core/retry-together.js';
import { answeredAlerts, lasting, offCourseRuns, tellMe, toldSentence, toNobody, words } from '../../core/off-course.js';
import { linkedAnswer, linkedWaitReason, waitingLinked } from '../../core/linked-waiting.js';
import { permissionsBySession } from '../../core/linked-permissions.js';
import { askedBy } from '../../core/prepared-start.js';
import { ownWorkCard } from '../../core/own-work-view.js';
import { unfinishedSteps } from '../../core/project-links.js';
import { channelLabel } from '../../core/channel-label.js';
import { handedStanding } from '../../core/handed-off.js';
import { startBody } from './up-next.js';
import { takeable } from '../../core/start-queue.js';
import { budgetExplainers, changeRow, infraLine, joinDots, lastRunLine, leftoverLine, openTarget, origin, questionLine, queuedWords, reference, repository, samePullRequestLine } from './words.js';
import { byFinish, byWaitingSince, failures, latestVerdict, loopCounts, recentLimit, splitRunning, staleCount, stateTruncated, unsnoozed, visibleNow, waitingStates, waitingToRun } from './reading.js';
import { errorState, failureMarkup, showNew, staleBanner, unsettledBanner } from './trouble.js';
import { quietMarkup, snoozeSlot } from './snoozed.js';
import { refusalSentence, refusedButton, refusedKey } from './refused.js';
import { retryHere, waitingButtons } from './buttons.js';

/** How many rows of each list stand open before a person asks for the rest. */
export const firstRows = 5;

const kinds = [
  { id: 'course', counted: 'off course' },
  { id: 'question', counted: 'to answer' },
  { id: 'review', counted: 'to review' },
  { id: 'stopped', counted: 'stopped' },
  { id: 'proposed', counted: 'to approve' },
  { id: 'refused', counted: 'could not start' },
];
const rankOf = kind => kinds.findIndex(entry => entry.id === kind);
const list = value => Array.isArray(value) ? value : [];
const titleOf = entry => entry.title || `Work Item ${entry.id}`;
const workHref = id => `#work/${encodeURIComponent(id)}`;

/** The first rows of a list; one row more is shown instead of a button that hides it. */
const first = rows => rows.length > firstRows + 1 ? rows.slice(0, firstRows) : rows;

function verdictWords(entry, context) {
  if (entry.disagreement) return ' The agent reviewers disagree about it.';
  const said = latestVerdict(entry, context.runs);
  return { [verdictMeta('approve').short]: ' An agent reviewer approved it.', [verdictMeta('request_changes').short]: ' The agent reviewer still wants changes.' }[said?.short] ?? '';
}

function reviewWords(entry, context) {
  const merge = mergeStateView(entry);
  if (listReason(entry)?.code === 'ci_running') return 'The checks still run. Look at it once they pass.';
  if (merge.key === 'conflicted') return `Ready to review, but it cannot be merged yet: it ${merge.title.toLowerCase()}.`;
  if (merge.key === 'draft') return 'Ready to review. It is still a draft, so mark it as ready before you merge it.';
  if (entry.notDone) return `Ready to review, but the agent did not finish everything.${verdictWords(entry, context)}`;
  return `Ready to review.${verdictWords(entry, context)}`;
}

function neededWords(entry, reason, context) {
  if (entry.question?.text) return questionLine(entry);
  const group = waitingGroup(entry);
  if (group === 'review') return escape(reviewWords(entry, context));
  if (group === 'proposed') return escape(entry.ready === false ? 'An agent suggests this work, but its brief is not clear enough to start.' : 'An agent suggests this work. Nothing runs until you approve it.');
  if (entry.stopped) return escape(entry.stopped);
  return escape([`${reason?.chip ?? 'Stopped'}.`, reason?.fix].filter(Boolean).join(' '));
}

function mark(glyph, tone) {
  return `<span class="nc-mark" data-tone="${escape(tone)}" aria-hidden="true">${glyph}</span>`;
}

function row({ key, id, href = '', title, external = false, tone = 'neutral', glyph, chip = '', what, when = '', action = '', more = '', openRow = null, target = null, insight = '' }) {
  const open = Boolean(more) && openRow === key;
  const opens = target ? ` data-open-url="${escape(target.href)}" data-open-label="${escape(target.label)}"` : '';
  const name = href ? `<a class="nc-title" href="${escape(href)}" id="${escape(id)}" data-now-row${opens}${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escape(title)}</a>` : `<span class="nc-title" id="${escape(id)}" tabindex="-1" data-now-row${opens}>${escape(title)}</span>`;
  const expander = more ? `<button type="button" class="button ghost sm icon-only nc-expand" id="now-open-${escape(id)}" data-action="now-open-row" data-key="${escape(key)}" aria-expanded="${open}"${open ? ` aria-controls="${escape(id)}-more"` : ''} aria-label="More about “${escape(title)}”" title="More">${icon('chevron-down')}</button>` : '';
  return `<li class="nc-row"${open ? ' data-open' : ''}${insight ? ` data-insight="${insight}"` : ''}>${mark(glyph, tone)}<div class="nc-main"><p class="nc-name">${name}${chip}</p><div class="nc-what">${what}</div></div><span class="nc-when">${when}</span><span class="nc-do">${action}${expander}</span>${open ? `<div class="nc-more" id="${escape(id)}-more">${more}</div>` : ''}</li>`;
}

function moreOf({ lines = [], facts = [], buttons = [], snooze = { toggle: '', options: '' } }) {
  const said = lines.filter(Boolean).join('');
  const known = joinDots(facts);
  const actions = [...buttons, snooze.toggle].filter(Boolean).join('');
  return `${said ? `<div class="nc-said">${said}</div>` : ''}${known}${actions ? `<div class="nc-buttons" data-insight="now.row.link">${actions}</div>` : ''}${snooze.options}`;
}

const line = text => text ? `<p class="nc-line">${escape(text)}</p>` : '';

function handedLine(entry, context) {
  const row = context.handedBy.get(String(entry.id));
  if (!row) return '';
  const project = row.origin?.project ? ` in ${row.origin.project.name}` : '';
  return line(`You ${['started', 'guide'].includes(row.origin?.kind) ? 'started' : 'handed off'} this from ${channelLabel(row.prepared?.channel || row.channel)}${project}.`);
}

function waitingRow(entry, context) {
  const reason = retryHere(listReason(entry, { demo: context.demo }), context);
  const warning = routingWarning(entry);
  const group = waitingGroup(entry);
  const meta = workItemState(entry.state);
  const { primary, more, snooze } = waitingButtons(entry, context, reason);
  const urgent = urgentChip(entry);
  const when = entry.state === 'proposed' ? entry.createdAt : entry.updatedAt;
  const action = primary || button({ id: `now-look-${entry.id}`, label: 'Open', icon: 'arrow', size: 'sm', variant: context.leads ? 'primary' : 'secondary', href: workHref(entry.id), ariaLabel: `Open “${titleOf(entry)}”` });
  return row({
    key: `w-${entry.id}`, id: `now-row-w-${entry.id}`, href: workHref(entry.id), title: titleOf(entry), tone: reason?.tone || meta.tone, glyph: icon(reason ? reasonGlyph(reason) : meta.glyph),
    chip: urgent ? ` <span class="nc-urgent"${urgent.title ? ` title="${escape(urgent.title)}"` : ''}>${escape(urgent.label)}</span>` : '',
    what: neededWords(entry, reason, context), when: when ? format.timeHtml(when, { now: context.now }) : '', action: `<span data-insight="now.row.primary">${action}</span>`, openRow: context.openRow, target: openTarget(entry),
    insight: `now.row.${entry.state === 'needs_human' ? 'needs-you' : entry.state === 'awaiting_review' ? 'review' : 'proposed'}`,
    more: moreOf({
      lines: [handedLine(entry, context), entry.question?.text || group === 'proposed' ? '' : changeRow(entry), group === 'needs' && !entry.question?.text ? line(reason?.sentence) : '', group === 'proposed' ? line(origin(entry)) : '', line(warning?.sentence), lastRunLine(entry, context), infraLine(entry, context, reason), samePullRequestLine(entry), leftoverLine(entry, context)],
      facts: [escape(entry.team), reference(entry), repository(entry.target), entry.latestShift?.round ? `Round ${escape(entry.latestShift.round)}` : ''],
      buttons: more, snooze,
    }),
  });
}

function sameCauseRow({ reason, items }, context) {
  const id = `now-row-s-${reason.code}`;
  const title = `${format.plural(items.length, 'Work Item')} stopped for the same reason`;
  const again = context.retryTogether ? retryTogetherButton(reason, items, { id: `${id}-again`, demo: context.demo }) : '';
  const action = again || button({ id: `${id}-status`, label: 'Check Status', icon: 'monitor', size: 'sm', variant: context.leads ? 'primary' : 'secondary', href: '#status' });
  const names = `<ul class="nc-names">${items.map(entry => `<li><a href="${workHref(entry.id)}">${escape(titleOf(entry))}</a></li>`).join('')}</ul>`;
  return row({ key: `s-${reason.code}`, id, href: '#work?lane=needs_human', title, tone: reason.tone, glyph: icon(reasonGlyph(reason)), what: escape(`${reason.chip}. ${reason.fix}`), action, openRow: context.openRow, more: `${names}<div class="nc-said">${line(reason.sentence)}</div>` });
}

function courseRow(run, context) {
  const [problem, ...rest] = run.problems;
  const title = run.workItemTitle || `Work Item ${run.workItemId}`;
  const href = workHref(run.workItemId);
  const look = button({ id: `now-course-look-${run.runId}`, label: 'Look', icon: 'eye', size: 'sm', variant: context.leads ? 'primary' : 'secondary', href, ariaLabel: `Look at “${title}”` });
  const fine = button({ id: `now-course-fine-${run.runId}`, label: 'It is fine', icon: 'check', size: 'sm', variant: 'ghost', action: 'now-course-fine', data: { id: run.workItemId, run: run.runId }, ariaLabel: `The agent on “${title}” is fine` });
  const told = toldSentence(run.told);
  return row({
    key: `c-${run.runId}`, id: `now-row-c-${run.runId}`, href, title, tone: 'danger', glyph: icon('alert'), what: escape(`${problem.title}. ${problem.ask}`), when: lasting(problem, context.now), action: look, openRow: context.openRow, insight: 'now.row.off-course',
    more: moreOf({
      lines: [words(problem.wrote, 'p', 'nc-line'), rest.length ? line(`Also: ${rest.map(each => each.title.toLowerCase()).join('; ')}.`) : '', told ? `<p class="nc-line">${escape(told)}${toNobody(run.told) ? ` ${tellMe}` : ''}</p>` : ''],
      facts: [escape(run.team), escape(run.role ?? ''), run.round ? `Round ${escape(run.round)}` : ''],
      buttons: [fine],
    }),
  });
}

function refusedRow(entry, context) {
  const title = entry.title || `Task ${entry.externalId}`;
  const key = refusedKey(entry);
  return row({
    key: `x-${key}`, id: `now-row-x-${key}`, title, tone: 'attention', glyph: icon('alert'), what: escape(refusalSentence(entry)), when: entry.refusedAt ? format.timeHtml(entry.refusedAt, { now: context.now }) : '', action: refusedButton(entry, context), openRow: context.openRow,
    more: moreOf({ facts: [escape(entry.team), entry.externalId ? reference(entry) : ''], snooze: snoozeSlot(entry, 'task', title, context) }),
  });
}

function kindOf(entry) {
  const group = waitingGroup(entry);
  if (group !== 'needs') return group;
  return entry.question?.text || asksAPerson(listReason(entry)) ? 'question' : 'stopped';
}

/**
 * Everything that waits for the person as one list: each thing once, the kinds in the order a person deals with them,
 * and within a kind what they handed off first, then what is urgent, then the newest. Work Items that stopped on one
 * cause outside themselves are one row, because one repair settles them.
 */
function waitingThings(view, context) {
  const mine = entry => Number(context.handedBy.has(String(entry.id)));
  const rows = byWaitingSince(view.waiting);
  const together = needsYouBlocks(rows.filter(entry => kindOf(entry) === 'stopped'), { demo: context.demo }).filter(block => block.grouped && sharedCause(block.reason));
  const grouped = new Set(together.flatMap(block => block.items));
  return [
    ...view.offCourse.map(run => ({ kind: 'course', size: 1, draw: local => courseRow(run, local) })),
    ...rows.filter(entry => !grouped.has(entry)).sort((a, b) => mine(b) - mine(a) || Number(isUrgent(b)) - Number(isUrgent(a))).map(entry => ({ kind: kindOf(entry), size: 1, draw: local => waitingRow(entry, local) })),
    ...together.map(block => ({ kind: 'stopped', size: block.items.length, draw: local => sameCauseRow(block, local) })),
    ...view.refused.map(entry => ({ kind: 'refused', size: 1, draw: local => refusedRow(entry, local) })),
  ].map((thing, index) => ({ ...thing, index })).sort((a, b) => rankOf(a.kind) - rankOf(b.kind) || a.index - b.index);
}

function restWords(things) {
  const total = things.reduce((sum, { size }) => sum + size, 0);
  const parts = kinds.map(({ id, counted }) => ({ counted, size: things.filter(({ kind }) => kind === id).reduce((sum, { size }) => sum + size, 0) })).filter(({ size }) => size);
  return `Show ${format.count(total)} more: ${format.listed(parts.map(({ size, counted }) => `${format.count(size)} ${counted}`))}`;
}

const restToggle = (text, open) => `<button type="button" class="nc-rest" id="now-clear-rest" data-action="now-show-rest" aria-expanded="${open}">${icon('chevron-down')}<span>${escape(text)}</span></button>`;

function waitingMarkup(things, context, { pill, stale }) {
  const shown = context.showAll ? things : first(things);
  const rest = things.slice(shown.length);
  const rows = shown.map(({ draw }, index) => draw({ ...context, leads: index === 0 })).join('');
  const again = rest.length ? restToggle(restWords(rest), false) : context.showAll && things.length > first(things).length ? restToggle(`Show only the first ${format.count(firstRows)}`, true) : '';
  const gaveUp = stale ? `<p class="nc-also"><a href="#work?lane=stale">${escape(`${format.plural(stale, 'Work Item')} stopped retrying after repeated failures`)}</a></p>` : '';
  return `${pill}${rows ? `<ul class="nc-list" aria-labelledby="now-clear-head">${rows}</ul>` : ''}${again}${gaveUp}`;
}

function alsoRows(options, context) {
  const asked = permissionsBySession(options.permissions);
  const linked = waitingLinked(options.linked, context.now).map(session => {
    const prompts = asked.get(String(session.id)) ?? [];
    const { key, title, href, primary, more } = linkedAnswer(session, prompts);
    return row({ key: `l-${key}`, id: `now-row-l-${key}`, href, title, tone: 'attention', glyph: icon('terminal'), what: escape(linkedWaitReason(session, prompts).sentence), when: format.timeHtml(session.lastSeenAt, { now: context.now }), action: primary, openRow: context.openRow, insight: 'now.row.linked-session', more: more.length ? moreOf({ buttons: more }) : '' });
  });
  const prepared = list(options.prepared).map(start => row({ key: `p-${start.id}`, id: `now-row-p-${start.id}`, href: `#start/${start.id}`, title: start.title, glyph: icon('play'), what: escape(`${askedBy(start)} prepared this. Nothing starts until you say so.`), when: format.timeHtml(start.preparedAt, { now: context.now }), action: button({ label: 'Review', size: 'sm', href: `#start/${start.id}`, ariaLabel: `Review and start “${start.title}”` }) }));
  const [report] = list(options.reports?.next);
  const reports = report && options.reports.waiting ? [row({ key: 'reports', id: 'now-row-reports', href: '#reports', title: options.reports.waiting === 1 ? report.title : `${format.count(options.reports.waiting)} reports wait for an answer`, tone: 'attention', glyph: icon('flag'), what: escape(options.reports.waiting === 1 ? `${report.mine ? 'You reported' : `${report.reporter} reported`} this and waits for an answer.` : `The oldest is “${report.title}”.`), when: format.timeHtml(report.waitingSince, { now: context.now }), action: button({ label: 'Answer', size: 'sm', href: '#reports', ariaLabel: 'Answer the reports' }) })] : [];
  const unfinished = unfinishedSteps(options.unfinished, { mayStart: options.mayStart }).map(({ id, name, step }) => row({ key: `u-${id}`, id: `now-row-u-${id}`, href: `#projects/${id}`, title: name, glyph: icon('folder'), what: escape(`Not finished yet. Next: ${step}`), action: button({ label: 'Continue', size: 'sm', href: `#projects/${id}`, ariaLabel: `Continue with ${name}: ${step}` }) }));
  return [...linked, ...prepared, ...reports, ...unfinished];
}

function runningWords(run, demo) {
  const who = run.role ? `The ${run.role} works on it` : 'An agent works on it';
  const profile = demo ? '' : profileWords(run);
  return `${who}${run.round && run.round > 1 ? `, Round ${run.round}` : ''}.${profile ? ` ${profile}` : ''}`;
}

const pickedUpWithin = 24 * 60 * 60 * 1000;

function notPickedUp(entry, pending, now) {
  if (handedStanding(entry) !== 'waiting' || entry.unread || now - Date.parse(entry.at) > pickedUpWithin) return false;
  return !pending.some(other => other.sourceId === entry.origin?.sourceId && other.taskId === String(entry.origin?.taskId));
}

/**
 * What agents have in hand and nobody has to act on: each Work Item once, first what runs, then what the person just
 * handed over, then what waits for a worker.
 */
function workRows(view, options, context) {
  const seen = new Set(context.taken);
  const once = id => { if (seen.has(String(id))) return false; seen.add(String(id)); return true; };
  const running = view.running.filter(run => once(run.workItemId)).map(run => row({ key: `r-${run.id}`, id: `now-row-r-${run.id}`, href: workHref(run.workItemId), title: run.workItemTitle || `Work Item ${run.workItemId}`, tone: 'live', glyph: '<span class="live-dot"></span>', what: escape(runningWords(run, context.demo)), when: run.startedAt ? format.timeHtml(run.startedAt, { now: context.now }) : '' }));
  const pending = list(options.pending);
  const pendingKeys = new Set(pending.map(entry => entry.key));
  const handed = pending.map(entry => row({ key: `h-${entry.sourceId}-${entry.taskId}`, id: `now-row-h-${entry.sourceId}-${entry.taskId}`, title: entry.title, glyph: icon('arrow'), what: escape(`You handed this to ${entry.team}. It starts when a worker is free.`), when: format.timeHtml(entry.at, { now: context.now }), action: button({ label: entry.busy ? 'Taking back…' : 'Take back', icon: 'back', size: 'sm', variant: 'ghost', action: 'start-take-back', data: { source: entry.sourceId, task: entry.taskId, team: entry.team }, busy: Boolean(entry.busy), disabled: Boolean(entry.busy), id: `start-take-back-${entry.sourceId}-${entry.taskId}` }) }));
  const queue = list(waitingToRun({ ...view, errors: context.errors })).filter(entry => !pendingKeys.has(`${entry.provider}:${entry.externalId}`) && once(entry.id));
  const explainsBudget = budgetExplainers(queue);
  const queued = queue.map(entry => {
    const { what, why } = queuedWords(entry, { explainsBudget });
    return row({ key: `q-${entry.id}`, id: `now-row-q-${entry.id}`, href: workHref(entry.id), title: titleOf(entry), glyph: icon(entry.state === 'leased' ? 'circle-half' : 'circle-dashed'), what: escape(why || `${what}.`), when: entry.state === 'leased' ? '' : format.timeHtml(entry.updatedAt ?? entry.createdAt, { now: context.now }) });
  });
  const unlisted = list(options.handed).filter(entry => notPickedUp(entry, pending, context.now)).map(entry => row({ key: `o-${entry.id}`, id: `now-row-o-${entry.id}`, title: entry.origin?.taskId ? `Task ${entry.origin.taskId}` : entry.origin?.kind === 'guide' ? 'The guide for your repository' : 'Work you handed off', glyph: icon('circle-dashed'), what: escape(entry.note || 'Ploeg has not picked it up yet.'), when: format.timeHtml(entry.at, { now: context.now }) }));
  return { rows: [...running, ...handed, ...queued, ...unlisted], agents: running.length, waits: handed.length + queued.length + unlisted.length, ids: seen };
}

function calmLine(work, clear) {
  const parts = [work.agents ? `${format.plural(work.agents, 'agent')} ${work.agents === 1 ? 'is' : 'are'} at work` : '', work.waits ? `${format.plural(work.waits, 'task')} ${work.waits === 1 ? 'waits' : 'wait'} for a worker` : ''].filter(Boolean);
  if (!parts.length) return 'No agent is at work.';
  return `${format.listed(parts)}. ${clear ? 'You see it here when they need you.' : 'You do not have to do anything for that.'}`;
}

function headline(counts, { capped, also }) {
  if (counts.needYou === null) return 'Unfold cannot tell what waits for you';
  if (!counts.needYou) return also ? 'No agent waits for you' : 'Nothing waits for you';
  return `${format.count(counts.needYou)}${capped ? '+' : ''} ${counts.needYou === 1 && !capped ? 'thing waits' : 'things wait'} for you`;
}

function section(id, title, body) {
  return `<section class="nc-part" aria-labelledby="${id}"><h2 class="nc-label" id="${id}">${escape(title)}</h2>${body}</section>`;
}

function fold(id, title, note, body, context) {
  return `<details class="nc-fold" id="${id}"${context.sections.has(id) ? ' open' : ''}><summary data-action="fold" data-id="${id}"><h2 class="nc-label" id="${id}-title">${escape(title)}</h2><span class="nc-note">${escape(note)}</span>${icon('chevron-down')}</summary><div class="nc-fold-body">${body}</div></details>`;
}

function nextFold(start, context) {
  if (!start?.sources.length) return '';
  const tasks = takeable(start.queue).length;
  const known = start.queue ? tasks ? `${format.plural(tasks, 'task')} agents can take` : 'no task agents can take' : start.error ? 'could not be read' : '';
  return fold('now-next', 'Up next', start.room?.full && tasks ? `${known}, once you have decided on what waits` : known, startBody({ ...start, titleId: 'now-next-title' }), context);
}

function endedRow({ run }, context) {
  const outcome = outcomeOf(run);
  const reviewed = run.verdict && run.verdict !== 'none' && run.outcome === 'no_change_needed' ? verdictMeta(run.verdict) : null;
  const said = reviewed ?? outcome;
  return row({ key: `f-${run.id}`, id: `now-row-f-${run.id}`, href: workHref(run.workItemId), title: run.workItemTitle || `Work Item ${run.workItemId}`, tone: said?.tone ?? 'neutral', glyph: icon(said?.glyph ?? 'circle-slash'), what: escape(`${reviewed?.short ?? outcome?.label ?? unreportedOutcome(run).label}.`), when: format.timeHtml(run.finishedAt, { now: context.now }) });
}

function endedFold(view, hidden, context) {
  if (context.errors.recent) return fold('now-ended', 'Finished lately', 'could not be read', errorState('recent', 'Could not load finished Runs', context.errors.recent), context);
  const latest = new Map();
  for (const run of byFinish(withTaskVerdicts(view.recent))) if (!hidden.has(String(run.workItemId)) && !latest.has(String(run.workItemId))) latest.set(String(run.workItemId), { run });
  if (!latest.size) return '';
  const rows = [...latest.values()].slice(0, recentLimit);
  return fold('now-ended', 'Finished lately', format.plural(rows.length, 'Work Item'), `<ul class="nc-list" aria-labelledby="now-ended-title">${rows.map(entry => endedRow(entry, context)).join('')}</ul><p class="nc-also"><a href="#runs?state=finished">See every finished Run</a></p>`, context);
}

function waitingShape() {
  return `<div class="now nc" aria-busy="true"><div class="nc-head">${skeleton({ rows: 1, variant: 'text' })}</div>${skeleton({ rows: 5 })}</div>`;
}

/**
 * Whether something waits or runs that Ploeg's own answer does not hold: a linked agent session, prepared work, a report,
 * a hand-off or own work. The beginning of a new installation is shown only while there is none of it.
 * @param {object} input `state.now`.
 * @param {Parameters<typeof nowPage>[1]} [options]
 * @param {number} [now]
 * @returns {boolean}
 */
export function hasOtherWork(input, options = {}, now = Date.now()) {
  if (!input?.data) return false;
  return [offCourseRuns(input.data, answeredAlerts), waitingLinked(options.linked, now), options.prepared, options.handed, input.data.own].some(found => list(found).length > 0) || Boolean(options.reports?.waiting);
}

/**
 * Renders Now as one calm page. It says how many things wait for the person, the same
 * number as the Now badge (`loopCounts`), and lists them once each: a sentence that says what is needed, one button, and
 * the rest behind the arrow of the row. Then what agents have in hand, with nothing to do for the person; and folded, the
 * tasks that could start next and the work that ended. It shows no money. New rows stay behind a button while the page is open.
 * @param {object} input `state.now` plus `shown` (the ids on screen, see `visibleNow`) and `summary` ({ data, error } of the 24-hour summary).
 * @param {{ start?: Parameters<typeof startBody>[0] | null, pending?: object[], handed?: object[], linked?: object[], permissions?: object[], prepared?: object[] | null, reports?: object | null, unfinished?: object | null, mayStart?: boolean, retryHere?: boolean, retryTogether?: boolean, canCancel?: boolean, sessions?: object[], grafanaUrl?: string, snoozes?: object[], snoozeOpen?: string | null, showSnoozed?: boolean, showOlder?: boolean, openRow?: string | null, showAll?: boolean, sections?: Set<string> }} [options]
 *   `start` is what `startBody` takes, `pending` the hand-offs made here that can be taken back, `handed` the rows of
 *   `GET /api/handoffs`, `openRow` the key of the row that stands open and `sections` the folds the person left open.
 * @param {number} [now]
 * @returns {string}
 */
export function nowPage(input, options = {}, now = Date.now()) {
  if (!input?.data) return input?.error ? `<div class="now now-failed">${failureMarkup(input.error)}</div>` : waitingShape();
  const quiet = sortOut(input.data, options.snoozes, now);
  const { working, leftover } = splitRunning(input.data);
  const errors = input.data.errors || {};
  const data = { ...quiet.data, errors, waiting: list(quiet.data.waiting), refused: list(quiet.data.refused), running: working, active: list(quiet.data.active), recent: list(quiet.data.recent) };
  const state = { ...input, data };
  const { data: visible, held } = visibleNow(data, input.shown ?? null);
  const offCourse = offCourseRuns(data, answeredAlerts);
  const runs = errors.recent ? [] : data.recent;
  const handedBy = new Map(list(options.handed).filter(entry => entry.workItem?.id).map(entry => [String(entry.workItem.id), entry]));
  const taken = new Set([...data.waiting, ...quiet.snoozed.filter(({ kind }) => kind === 'work').map(({ entry }) => entry)].flatMap(entry => [entry, ...list(entry.samePullRequest)]).map(entry => String(entry.id)).concat(offCourse.map(run => String(run.workItemId))));
  const context = { ...options, demo: Boolean(data.demo), now, runs, errors, handedBy, taken, retryHere: options.retryHere !== false, lastFailure: failures(runs), leftover: unsnoozed(leftover, quiet), snoozable: Array.isArray(options.snoozes), sections: options.sections ?? new Set(), openRow: options.openRow ?? null };
  const counts = loopCounts(state);
  const capped = waitingStates.some(name => stateTruncated(data, name));
  const things = waitingThings({ waiting: errors.waiting ? [] : visible.waiting, refused: errors.refused ? [] : data.refused, offCourse }, context);
  const also = alsoRows(options, context);
  const work = workRows({ running: errors.running ? [] : working, active: data.active }, options, context);
  const pill = held.waiting ? showNew('waiting', format.plural(held.waiting, 'new Work Item')) : '';
  const failed = [errors.waiting ? errorState('waiting', 'Could not load what waits on you', errors.waiting) : '', errors.refused ? errorState('refused', 'Could not load tasks Ploeg could not start', errors.refused) : ''].join('');
  const clear = counts.needYou === 0;
  const head = `<header class="nc-head"><h2 class="nc-headline" id="now-clear-head">${escape(headline(counts, { capped, also: also.length }))}</h2><p class="nc-calm">${escape(errors.running ? 'Unfold cannot tell which agents are at work.' : calmLine(work, clear))}</p></header>`;
  const shownWork = first(work.rows);
  const allWork = work.rows.length > shownWork.length ? `<p class="nc-also"><a href="#work">${escape(`See all ${format.count(work.rows.length)} in Work`)}</a></p>` : '';
  const atWork = errors.running && !work.rows.length ? section('now-clear-work', 'At work', errorState('running', 'Could not load what is running', errors.running)) : work.rows.length ? section('now-clear-work', 'At work', `<ul class="nc-list nc-light" aria-labelledby="now-clear-work">${shownWork.join('')}</ul>${allWork}`) : '';
  const folds = `${nextFold(options.start, context)}${endedFold(data, work.ids, context)}`;
  const note = data.demo ? demoNote('Illustrative records · no model calls, no spend') : '';
  return `<div class="now nc"${input.loading ? ' aria-busy="true"' : ''}>${note}${staleBanner(state, now)}<section class="nc-part" aria-labelledby="now-clear-head">${head}${failed}${waitingMarkup(things, context, { pill, stale: errors.waiting ? 0 : staleCount(state) })}</section>${also.length ? section('now-clear-also', 'Also for you', `<ul class="nc-list" aria-labelledby="now-clear-also">${also.join('')}</ul>`) : ''}${ownWorkCard(input.data.own, now)}${atWork}${folds ? `<div class="nc-folds">${folds}</div>` : ''}${quietMarkup(quiet, context)}${unsettledBanner(state, now)}</div>`;
}
