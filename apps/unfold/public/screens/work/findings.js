import { badge, disclosure, note, openRow, row, rows, section, stack } from '../../components/index.js';
import { answeredBy, reviewDisagreements, workItemFindings } from '../../core/blackboard.js';
import { escape } from '../../core/dom.js';
import { markdown } from '../../core/markdown.js';
import { verdict as verdictMeta } from '../../core/states.js';
import { runJump } from './parts.js';

const longestFindings = 1200;
const longestTitle = 300;
const shownRounds = 3;
const clip = (value, max) => { const body = String(value ?? '').trim(); return body.length > max ? `${body.slice(0, max - 1)}…` : body; };

function side([latest, ...more], { shadow }) {
  const meta = verdictMeta(latest.verdict);
  const findings = String(latest.findings ?? '').trim();
  const line = {
    title: latest.role || 'Reviewer', badge: badge({ tone: meta.tone, glyph: meta.glyph, label: meta.short || meta.label, size: 'sm' }),
    text: shadow ? 'A second model beside it. It only records what it would have said.' : 'Its verdict counts.', meta: more.length ? [`${more.length + 1} Runs`] : [],
  };
  const jump = latest.id ? runJump(latest, more.length ? 'Show the latest' : 'Show this Run') : '';
  if (!findings) return row({ ...line, controls: jump });
  return openRow({ ...line, id: `work-disagree-${latest.id || line.title}`, body: stack([`<div class="prose" data-private>${markdown(clip(findings, longestFindings), { baseLevel: 5 })}</div>`, jump]) });
}

function sameVerdictWithoutFindings(runs) {
  const groups = new Map();
  const kept = [];
  for (const run of runs) {
    if (String(run.findings ?? '').trim()) { kept.push([run]); continue; }
    const key = `${run.role || ''}:${run.verdict || ''}`;
    if (!groups.has(key)) { groups.set(key, []); kept.push(groups.get(key)); }
    groups.get(key).push(run);
  }
  return kept;
}

/**
 * The Rounds where a shadow reviewer's verdict differs from the acting reviewers', with one row per side: its verdict,
 * and its findings in place. Acting Runs with the same verdict and no findings, such as reviewers that infrastructure
 * stopped before they could judge, share one row. Ploeg followed the acting side, and the part says so. '' without a
 * disagreement.
 */
export function disagreementsPart(detail) {
  const rounds = reviewDisagreements(detail?.runs, detail?.reviewDisagreements);
  if (!rounds.length) return '';
  const current = detail.shifts?.[0]?.id ?? detail.item?.latestShift?.id ?? null;
  const drawn = rounds.slice(0, shownRounds).map(entry => {
    const acting = verdictMeta(entry.acting);
    const earlier = current && entry.shiftId && String(entry.shiftId) !== String(current);
    const reviewers = entry.reviewers.length ? entry.reviewers : [{ id: '', role: 'Acting reviewers', verdict: entry.acting, findings: '' }];
    const sides = [...sameVerdictWithoutFindings(reviewers).map(runs => side(runs, { shadow: false })), ...entry.shadows.map(run => side([run], { shadow: true }))];
    return stack([
      note({ text: `${earlier ? 'Earlier attempt · ' : ''}Round ${entry.round}. Ploeg followed the acting reviewer: ${(acting.short || acting.label).toLowerCase()}.` }),
      rows(sides, { label: `Verdicts of Round ${entry.round}`, framed: true }),
    ], { gap: 'sm' });
  });
  const more = rounds.length - shownRounds;
  const onlyShadow = rounds[0].acting === 'none';
  return section({
    id: 'work-disagreements', level: 3, title: onlyShadow ? 'Only the shadow reviewer has a verdict' : 'Reviewers disagree',
    description: onlyShadow ? 'The acting reviewer reached no verdict; a second reviewer model did.' : 'A second reviewer model read the same pull request and came to another verdict. Read both before you trust either.',
    body: stack([...drawn, more > 0 ? note({ text: `${more} earlier ${more === 1 ? 'Round disagrees' : 'Rounds disagree'} too; see the log.` }) : '']),
  });
}

const letGo = entry => (entry.unanswered || entry.answer?.status === 'disagree') && entry.approvedRound !== null;
const passed = entry => !entry.shadow && entry.answer?.status !== 'fixed' && !letGo(entry) && entry.end === 'later';
const remark = entry => !entry.shadow && !entry.answer && !entry.unanswered && entry.end === 'with';
const isFixed = entry => !entry.unanswered && entry.answer?.status === 'fixed';

function unansweredStatus(entry) {
  if (entry.shadow) return 'Recorded only';
  if (passed(entry)) return 'Raised in an earlier attempt';
  if (remark(entry)) return 'The reviewer approved with this remark';
  if (entry.unanswered) return 'Not answered';
  return entry.end === 'waiting' ? 'Waiting for the writer' : 'No answer recorded';
}

function markOf(entry) {
  if (letGo(entry) || passed(entry) || remark(entry)) return { icon: 'check-circle' };
  if (entry.answer) return { icon: entry.answer.meta.glyph, tone: entry.answer.meta.tone };
  return entry.unanswered ? { icon: 'x-circle', tone: 'danger' } : { icon: 'circle-dashed' };
}

function statusOf({ answer, ...entry }) {
  if (!answer) return unansweredStatus({ ...entry, answer });
  const by = [answer.role, answer.round ? `Round ${answer.round}` : ''].filter(Boolean).join(', ');
  return [answer.meta.label, by].filter(Boolean).join(' · ');
}

function settledBy(entry) {
  if (!letGo(entry)) return '';
  return entry.answer ? `The reviewer approved after this answer, in Round ${entry.approvedRound}.` : `The reviewer approved in Round ${entry.approvedRound} without raising it again.`;
}

function findingRow(entry) {
  const title = clip(entry.title, longestTitle);
  const raised = [entry.role || 'reviewer', entry.lastRaisedRound ? `Round ${entry.lastRaisedRound}` : ''].filter(Boolean).join(', ');
  return row({
    ...markOf(entry), title, titleHtml: `<span data-private>${escape(title)}</span>`,
    textHtml: [entry.answer?.reason ? `<span data-private>${escape(entry.answer.reason)}</span>` : '', escape(settledBy(entry))].filter(Boolean).join(' '),
    meta: [statusOf(entry), entry.severity?.label, entry.place, raised].filter(Boolean).map(escape),
  });
}

const urgency = entry => letGo(entry) ? 2 : entry.unanswered ? 0 : !entry.answer ? 1 : entry.answer.status === 'disagree' ? 2 : 3;

/**
 * Every finding a reviewer raised by id with the writer's answer, findings left unanswered first. Fixed findings are
 * folded, and so are those of an earlier attempt once a later one was approved, so what is still open stays in sight.
 * A shadow reviewer's findings are folded too, because Ploeg never briefs or answers them. '' when Ploeg sent no
 * findings, which is every ploegd before ADR-0121.
 */
export function findingsPart(detail) {
  const all = workItemFindings(detail);
  if (!all.length) return '';
  const { id } = detail.item;
  const acting = all.filter(entry => !entry.shadow).sort((a, b) => urgency(a) - urgency(b));
  const [earlier, fixed, shadows] = [acting.filter(passed), acting.filter(isFixed), all.filter(entry => entry.shadow)];
  const open = acting.filter(entry => !isFixed(entry) && !passed(entry));
  const missing = open.filter(entry => entry.unanswered && !letGo(entry)).length;
  const folded = (name, summary, entries) => entries.length ? disclosure({ summary, plain: true, id: `work-findings-${name}-${id}`, body: rows(entries.map(findingRow)) }) : '';
  return section({
    id: 'work-findings', level: 3, title: 'What the reviewer found',
    description: missing ? `${missing} ${missing === 1 ? 'finding was' : 'findings were'} not answered by the writer that came after it.` : '',
    body: stack([
      acting.length ? rows(open.map(findingRow), { label: 'Findings that are open', framed: true }) : note({ text: 'Only the shadow reviewer raised findings.' }),
      folded('fixed', `The agent says it fixed ${fixed.length} of ${acting.length}`, fixed),
      folded('earlier', `${earlier.length} raised in an earlier attempt; a later one was approved`, earlier),
      folded('shadow', `Shadow reviewer findings (${shadows.length}, recorded, never briefed)`, shadows),
    ]),
  });
}

/** A writing Run's answers to the findings it was handed, for its entry in the log. '' when Ploeg reported none. */
export function findingAnswersPart(run, detail) {
  const answers = answeredBy(detail, run);
  return answers.length ? section({ level: 4, title: 'Answers to the reviewer’s findings', body: rows(answers.map(findingRow), { framed: true }) }) : '';
}
