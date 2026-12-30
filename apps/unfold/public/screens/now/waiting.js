import { escape } from '../../core/dom.js';
import * as format from '../../core/format.js';
import { badge, button, cluster, note, rows, stack } from '../../components/index.js';
import { asksAPerson, listReason, needsYouBlocks, reasonGlyph, routingWarning, sharedCause, waitingGroup } from '../../core/reasons.js';
import { verdict as verdictMeta, workItemState } from '../../core/states.js';
import { mergeStateView } from '../work/review.js';
import { isUrgent, urgentChip } from '../../core/urgency.js';
import { retryTogetherButton } from '../../core/retry-together.js';
import { lasting, tellMe, toldSentence, toNobody } from '../../core/off-course.js';
import { agentName } from '../../core/agents.js';
import { channelLabel } from '../../core/channel-label.js';
import { changeLines, infraLine, lastRunLine, leftoverLine, openTarget, origin, questionText, quoted, reference, repository, samePullRequestLine, wholeQuestion } from './words.js';
import { byWaitingSince, latestVerdict } from './reading.js';
import { snoozeMenu } from './snoozed.js';
import { refusalSentence, refusedButton, refusedKey } from './refused.js';
import { retryHere, waitingButtons } from './buttons.js';
import { first, firstRows, openedRow, sentence, thingRow } from './rows.js';

const kinds = [
  { id: 'course', counted: 'off course' },
  { id: 'question', counted: 'to answer' },
  { id: 'review', counted: 'to review' },
  { id: 'stopped', counted: 'stopped' },
  { id: 'proposed', counted: 'to approve' },
  { id: 'refused', counted: 'could not start' },
];
const rankOf = kind => kinds.findIndex(entry => entry.id === kind);
const titleOf = entry => entry.title || `Work Item ${entry.id}`;
const workHref = id => `#work/${encodeURIComponent(id)}`;
const leading = context => context.leads ? 'primary' : 'secondary';

function verdictWords(entry, context) {
  if (entry.disagreement) return ' The agent reviewers disagree about it.';
  const said = latestVerdict(entry, context.runs);
  return { [verdictMeta('approve').short]: ' An agent reviewer approved it.', [verdictMeta('request_changes').short]: ' The agent reviewer still wants changes.' }[said?.short] ?? '';
}

function reviewWords(entry, context) {
  const merge = mergeStateView(entry);
  if (listReason(entry)?.code === 'ci_running') return 'The checks still run. Look at it once they pass.';
  if (merge.key === 'conflicted') return `Ready to review, but it cannot be merged yet: it ${merge.title.toLowerCase()}.`;
  if (merge.key === 'offer') return 'One of several versions. Compare them and choose the one to go on with.';
  if (merge.key === 'draft') return 'Ready to review. It is still a draft, so mark it as ready before you merge it.';
  if (entry.notDone) return `Ready to review, but the agent did not finish everything.${verdictWords(entry, context)}`;
  return `Ready to review.${verdictWords(entry, context)}`;
}

function neededWords(entry, reason, context) {
  const group = waitingGroup(entry);
  if (group === 'review') return reviewWords(entry, context);
  if (group === 'proposed') return entry.ready === false ? 'An agent suggests this work, but its brief is not clear enough to start.' : 'An agent suggests this work. Nothing runs until you approve it.';
  if (entry.stopped) return entry.stopped;
  return [`${reason?.chip ?? 'Stopped'}.`, reason?.fix].filter(Boolean).join(' ');
}

function handedWords(entry, context) {
  const handed = context.handedBy.get(String(entry.id));
  if (!handed) return '';
  const project = handed.origin?.project ? ` in ${handed.origin.project.name}` : '';
  return `You ${['started', 'guide'].includes(handed.origin?.kind) ? 'started' : 'handed off'} this from ${channelLabel(handed.prepared?.channel || handed.channel)}${project}.`;
}

function waitingRow(entry, context) {
  const reason = retryHere(listReason(entry, { demo: context.demo }), context);
  const group = waitingGroup(entry);
  const asked = Boolean(entry.question?.text);
  const meta = workItemState(entry.state);
  const { primary, more } = waitingButtons(entry, context, reason);
  const urgent = urgentChip(entry);
  const when = entry.state === 'proposed' ? entry.createdAt : entry.updatedAt;
  return thingRow({
    key: `w-${entry.id}`, id: `now-row-w-${entry.id}`, href: workHref(entry.id), title: titleOf(entry), tone: reason?.tone || meta.tone, icon: reason ? reasonGlyph(reason) : meta.glyph,
    badge: urgent ? badge({ label: urgent.label, tone: 'severe', size: 'sm' }) : '',
    ...(asked ? { textHtml: questionText(entry) } : { text: neededWords(entry, reason, context) }),
    meta: entry.harness ? escape(agentName(entry.harness)) : '',
    time: when ? format.timeHtml(when, { now: context.now }) : '',
    action: primary || button({ id: `now-look-${entry.id}`, label: 'Open', size: 'sm', variant: leading(context), href: workHref(entry.id), ariaLabel: `Open “${titleOf(entry)}”` }),
    target: openTarget(entry),
    insight: `now.row.${entry.state === 'needs_human' ? 'needs-you' : entry.state === 'awaiting_review' ? 'review' : 'proposed'}`,
    more: openedRow({
      lines: [
        sentence(urgent?.title), sentence(handedWords(entry, context)), asked ? wholeQuestion(entry) : '', asked || group === 'proposed' ? '' : changeLines(entry),
        group === 'needs' && !asked ? sentence(reason?.sentence) : '', group === 'proposed' ? sentence(origin(entry)) : '', sentence(routingWarning(entry)?.sentence),
        lastRunLine(entry, context), infraLine(entry, context, reason), samePullRequestLine(entry), leftoverLine(entry, context),
      ],
      facts: [escape(entry.team), reference(entry), repository(entry.target), entry.latestShift?.round ? `Round ${escape(entry.latestShift.round)}` : ''],
      buttons: more,
    }),
  }, context);
}

function sameCauseRow({ reason, items }, context) {
  const id = `now-row-s-${reason.code}`;
  const again = context.retryTogether ? retryTogetherButton(reason, items, { id: `${id}-again`, demo: context.demo }) : '';
  return thingRow({
    key: `s-${reason.code}`, id, href: '#work?lane=needs_human', title: `${format.plural(items.length, 'Work Item')} stopped for the same reason`, tone: reason.tone, icon: reasonGlyph(reason), text: `${reason.chip}. ${reason.fix}`,
    action: again || button({ id: `${id}-status`, label: 'Check Status', size: 'sm', variant: leading(context), href: '#status' }),
    more: openedRow({ lines: [sentence(reason.sentence), rows(items.map(entry => thingRow({ key: '', id: `${id}-${entry.id}`, href: workHref(entry.id), title: titleOf(entry) }, context)), { label: 'Stopped for this reason' })] }),
  }, context);
}

function courseRow(run, context) {
  const [problem, ...rest] = run.problems;
  const title = run.workItemTitle || `Work Item ${run.workItemId}`;
  const href = workHref(run.workItemId);
  const told = toldSentence(run.told);
  return thingRow({
    key: `c-${run.runId}`, id: `now-row-c-${run.runId}`, href, title, tone: 'danger', icon: 'alert', text: `${problem.title}. ${problem.ask}`, time: lasting(problem, context.now), insight: 'now.row.off-course',
    action: button({ id: `now-course-look-${run.runId}`, label: 'Look', size: 'sm', variant: leading(context), href, ariaLabel: `Look at “${title}”` }),
    more: openedRow({
      lines: [quoted('It wrote', problem.wrote), rest.length ? sentence(`Also: ${rest.map(each => each.title.toLowerCase()).join('; ')}.`) : '', told ? `<p>${escape(told)}${toNobody(run.told) ? ` ${tellMe}` : ''}</p>` : ''],
      facts: [escape(run.team), escape(run.role ?? ''), run.round ? `Round ${escape(run.round)}` : ''],
      buttons: [button({ id: `now-course-fine-${run.runId}`, label: 'It is fine', size: 'sm', action: 'now-course-fine', data: { id: run.workItemId, run: run.runId }, ariaLabel: `The agent on “${title}” is fine` })],
    }),
  }, context);
}

/** A tracker task Ploeg could not start: why, what fixes it and the button that opens the task. */
export function refusedRow(entry, context) {
  const title = entry.title || `Task ${entry.externalId}`;
  const key = refusedKey(entry);
  return thingRow({
    key: `x-${key}`, id: `now-row-x-${key}`, title, tone: 'attention', icon: 'alert', text: refusalSentence(entry), time: entry.refusedAt ? format.timeHtml(entry.refusedAt, { now: context.now }) : '', action: refusedButton(entry, context),
    more: openedRow({ facts: [escape(entry.team), entry.externalId ? reference(entry) : ''], buttons: [snoozeMenu(entry, 'task', context)] }),
  }, context);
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
export function waitingThings(view, context) {
  const mine = entry => Number(context.handedBy.has(String(entry.id)));
  const entries = byWaitingSince(view.waiting);
  const together = needsYouBlocks(entries.filter(entry => kindOf(entry) === 'stopped'), { demo: context.demo }).filter(block => block.grouped && sharedCause(block.reason));
  const grouped = new Set(together.flatMap(block => block.items));
  return [
    ...view.offCourse.map(run => ({ kind: 'course', size: 1, draw: local => courseRow(run, local) })),
    ...entries.filter(entry => !grouped.has(entry)).sort((a, b) => mine(b) - mine(a) || Number(isUrgent(b)) - Number(isUrgent(a))).map(entry => ({ kind: kindOf(entry), size: 1, draw: local => waitingRow(entry, local) })),
    ...together.map(block => ({ kind: 'stopped', size: block.items.length, draw: local => sameCauseRow(block, local) })),
    ...view.refused.map(entry => ({ kind: 'refused', size: 1, draw: local => refusedRow(entry, local) })),
  ].map((thing, index) => ({ ...thing, index })).sort((a, b) => rankOf(a.kind) - rankOf(b.kind) || a.index - b.index);
}

function restWords(things) {
  const parts = kinds.map(({ id, counted }) => ({ counted, size: sizeOf(things.filter(({ kind }) => kind === id)) })).filter(({ size }) => size);
  return format.listed(parts.map(({ size, counted }) => `${format.count(size)} ${counted}`));
}

const sizeOf = things => things.reduce((sum, { size }) => sum + size, 0);
const restToggle = label => button({ id: 'now-rest', label, size: 'sm', action: 'now-show-rest' });
const gaveUp = stale => button({ id: 'now-stale', label: `${format.count(stale)} stopped retrying`, size: 'sm', variant: 'ghost', href: '#work?lane=stale', ariaLabel: `${format.plural(stale, 'Work Item')} stopped retrying after repeated failures` });

/** The list of `waitingThings`: the first rows, the button for the rest and the way to the work that gave up. */
export function waitingList(things, context, { stale = 0, label }) {
  const shown = context.showAll ? things : first(things);
  const rest = things.slice(shown.length);
  const long = things.length > first(things).length;
  return stack([
    shown.length ? rows(shown.map(({ draw }, index) => draw({ ...context, leads: index === 0 })), { label, framed: true }) : '',
    long || stale ? cluster([
      rest.length ? restToggle(`Show ${format.count(sizeOf(rest))} more`) : long ? restToggle(`Show only the first ${format.count(firstRows)}`) : '',
      rest.length ? note({ text: restWords(rest) }) : '',
      stale ? gaveUp(stale) : '',
    ]) : '',
  ]);
}
