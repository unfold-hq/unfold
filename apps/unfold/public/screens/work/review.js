import { escape, safeUrl } from '../../core/dom.js';
import { dateTime } from '../../core/format.js';
import * as ui from '../../core/ui.js';
import { verdict as verdictMeta, closeReasonLabel } from '../../core/states.js';
import { detailReason, reviewHold, failingChecks } from '../../core/reasons.js';
import { readBeforeBuild } from '../../core/early-read.js';
import { ownWorkOf, readSinceStart } from '../../core/own-work.js';
import { changeProofPart } from '../../core/change-proof.js';
import { changeRequest } from '../../core/change-request.js';
import { pullRequestPath, byId, amount, seconds, latestShift, prLink, drivingSession } from './records.js';
import { linkButton, runJump } from './buttons.js';

const instructionFiles = [['AGENTS.md', /\bAGENTS\.md\b/], ['CLAUDE.md', /\bCLAUDE\.md\b/], ['.claude/', /(^|[^\w.])\.claude\//], ['.agents/', /(^|[^\w.])\.agents\//], ['.openhands/', /(^|[^\w.])\.openhands\//], ['.mcp.json', /(^|[^\w.])\.mcp\.json\b/], ['.cursorrules', /(^|[^\w.])\.cursorrules\b/]];

/**
 * The review projection of a Work Item detail: the pull request, the branch, the latest Shift's Runs by Round,
 * the reviewer findings, the latest agent verdict, the Shift's spend and time, and instruction files named in the
 * findings (a text match, not a diff check). `lastReader` is the id and outcome of the latest reviewing Run. A shadow
 * reviewer's Run (Ploeg ADR-0096) never gives the verdict, the findings or the last reader, because it never acts. A Run
 * that read the task before anything was built never gives the verdict or the last reader, because it saw no change.
 */
export function ploegReview(detail) {
  const shift = latestShift(detail);
  const shiftRuns = shift ? detail.runs.filter(run => run.shiftId === shift.id) : [];
  const runs = (shiftRuns.length ? shiftRuns : detail.runs).slice().sort((a, b) => a.round - b.round || byId(a, b));
  const checkpoint = detail.checkpoints.find(entry => entry.prUrl);
  const findings = runs.filter(run => !run.writes && !run.shadow && run.findings.trim()).map(run => ({ runId: run.id, role: run.role, round: run.round, verdict: run.verdict, text: run.findings }));
  const flagged = instructionFiles.filter(([, pattern]) => findings.some(finding => pattern.test(finding.text))).map(([name]) => name);
  const lastReader = runs.filter(run => !run.writes && !run.shadow && run.state === 'finished' && !readBeforeBuild(run, detail)).at(-1) || null;
  const pullRequestUrl = prLink(detail);
  return {
    pullRequestUrl,
    pullRequestNumber: pullRequestPath.exec(pullRequestUrl)?.[1] || '',
    branch: ownWorkOf(detail.item)?.branch || shift?.branch || checkpoint?.branch || '',
    shift,
    closeReason: shift?.closeReason || '',
    closeMeaning: shift?.closeReason === 'review_approved' ? 'An agent reviewer approved. This is not a human review.' : shift?.closeReason === 'review_failed' ? 'No agent reviewed this pull request: the reviewer Run kept failing. Review it yourself.' : shift?.closeReason ? closeReasonLabel(shift.closeReason) : '',
    runs: runs.map(run => ({ id: run.id, role: run.role, round: run.round, writes: run.writes, state: run.state, outcome: run.outcome || '', verdict: run.verdict, ...(run.shadow ? { shadow: true } : {}) })),
    findings,
    verdict: lastReader ? lastReader.verdict || '' : null,
    lastReader: lastReader ? { id: lastReader.id, outcome: lastReader.outcome || '' } : null,
    rounds: shift ? shift.round : Math.max(0, ...runs.map(run => run.round || 0)),
    seconds: shift ? seconds(shift.openedAt, shift.closedAt) : null,
    spend: shift ? { authorizedUsd: shift.budgetUsd, reservedUsd: shift.reservedUsd, settledUsd: shift.spentUsd } : null,
    instructionFiles: flagged,
    truncated: detail.truncated.runs || detail.truncated.shifts || detail.truncated.checkpoints,
  };
}

/**
 * What a reviewer wants to see on a Ready-for-review row, read from the Work Item detail: the pull request number
 * and the latest agent verdict (`''` for a reviewer without one, null when no reviewer ran), keyed to `updatedAt`.
 */
export function reviewFacts(detail) {
  const review = ploegReview(detail);
  return { updatedAt: detail.item.updatedAt, pullRequestNumber: review.pullRequestNumber, verdict: review.verdict };
}

/**
 * How a Work Item's merge state reads where Unfold offers its pull request for review (Ploeg ADR-0040): `conflicted`
 * in attention tone, a draft that does not conflict as one nobody can merge yet, `clean` as a success with the time Ploeg checked, `unknown` as a neutral "Not checked yet", and a
 * Ploeg that reported no merge state as "Merge state: not reported". Only `clean` reads as clean. `title` and
 * `detail` are plain text; `number` is the pull request number or null.
 * @returns {{ key: 'conflicted' | 'draft' | 'clean' | 'unknown' | 'unreported', tone: string, glyph: string, title: string, detail: string, number: number | null }}
 */
export function mergeStateView(item) {
  const pr = item?.pullRequest || null;
  const base = pr?.baseBranch || item?.target?.baseBranch || '';
  const number = Number.isInteger(pr?.number) && pr.number > 0 ? pr.number : null;
  const against = base ? `with ${base}` : 'with its base branch';
  if (pr?.mergeState === 'conflicted') return { key: 'conflicted', tone: 'attention', glyph: 'alert', title: `Conflicts ${against}`, detail: `Merge ${base || 'the base branch'} into the pull request's branch and resolve the conflicts before you review it, or send the work back and ask the agents to resolve them.`, number };
  if (pr?.draft) return { key: 'draft', tone: 'attention', glyph: 'pull-request', title: 'It is a draft', detail: 'Nobody can merge it yet. Mark it as ready on the forge once you agree with it.', number };
  if (pr?.mergeState === 'clean') return { key: 'clean', tone: 'success', glyph: 'check-circle', title: `No conflicts ${against}`, detail: pr.checkedAt ? `Ploeg checked ${dateTime(pr.checkedAt)}.` : '', number };
  if (pr?.mergeState === 'unknown') return { key: 'unknown', tone: 'neutral', glyph: 'circle-dashed', title: 'Not checked yet', detail: 'Ploeg has not confirmed whether this pull request merges cleanly.', number };
  return { key: 'unreported', tone: 'neutral', glyph: 'circle-dashed', title: 'Merge state: not reported', detail: 'Ploeg did not say whether this pull request conflicts.', number };
}

export const proofPart = (detail, model) => changeProofPart(model.changeProof, { id: detail.item.id, canSendBack: awaitsReviewer(detail) && canSendBack(detail, model) });

function reviewedPlay(card, review) {
  const plays = (Array.isArray(card?.plays) ? card.plays : []).filter(play => amount(play?.number)).sort((a, b) => b.number - a.number);
  return plays.find(play => review.pullRequestNumber && String(play.number) === String(review.pullRequestNumber)) || plays.find(play => play.state === 'open') || plays[0] || null;
}

/** Whether the last reviewing Run ended without a verdict and without findings, so that no agent judged the change. */
function leftNoReview(review) {
  return review.verdict === '' && !review.findings.some(entry => entry.runId === review.lastReader.id);
}

export function reviewPlan(detail, card) {
  const review = ploegReview(detail);
  const play = reviewedPlay(card, review);
  const hold = reviewHold({ state: 'awaiting_review', ci: play?.ci, pullRequest: { number: play?.number ?? (Number(review.pullRequestNumber) || null) }, url: detail.item.url });
  const failing = hold?.code === 'ci_failed' ? failingChecks(play.ci) : [];
  const pr = safeUrl(review.pullRequestUrl) || safeUrl(play?.url);
  const request = changeRequest(pr, review.pullRequestNumber);
  const label = hold?.code === 'ci_failed' ? 'See why CI did not pass' : hold ? `Follow CI on ${request.name}` : `Open ${request.name}${request.noun === 'merge request' ? ` ${request.at}` : ''}`;
  const primary = pr ? linkButton({ href: pr, label, glyph: hold?.code === 'ci_failed' ? 'x-circle' : 'pull-request', variant: 'primary', linkOut: 'pr' }) : '';
  const reader = leftNoReview(review) ? review.lastReader.id : review.findings.at(-1)?.runId || review.lastReader?.id;
  const readerLabel = leftNoReview(review) ? 'Show what the reviewer did' : review.findings.length ? 'Read the findings' : 'Show the review';
  const findings = reader ? runJump({ id: reader }, readerLabel).replace('button ghost xs', 'button ghost') : '';
  return { review, play, hold, failing, request, primary, findings, actions: [primary, findings].filter(Boolean) };
}

/**
 * Whether a person may send work that waits for their review or their merge back to its Team: a pull request is there,
 * no attempt is open, and no Unfold session drives the Work Item and nobody does it themselves, which Ploeg would refuse.
 * @param {object} detail A Work Item detail.
 * @param {{ canWrite?: boolean, sessions?: object[] }} [options]
 * @returns {boolean}
 */
export function canSendBack(detail, { canWrite = false, sessions = [] } = {}) {
  return canWrite && !ownWorkOf(detail?.item) && awaitsReviewer(detail) && Boolean(safeUrl(ploegReview(detail).pullRequestUrl))
    && !(detail.shifts || []).some(shift => !shift.closedAt) && !drivingSession(detail, sessions);
}

/** What a person does with the change now, in one or two sentences. */
export function yourTurn(detail, { review, hold, request, primary }, sendsBack) {
  const merge = mergeStateView(detail.item);
  const base = detail.item.pullRequest?.baseBranch || detail.item.target?.baseBranch || 'the branch it goes into';
  const orBack = text => sendsBack ? ` ${text}` : '';
  if (!primary) return `Ploeg reported no link to the change.${review.branch ? ` Find it by its branch <span class="mono">${escape(review.branch)}</span> and merge it there if it is good.` : ''}`;
  if (hold?.code === 'ci_failed') return `The checks did not pass, so it is not ready to merge. See what failed${orBack('or send it back with what must change')}.`;
  if (merge.key === 'conflicted') return `It conflicts with ${escape(base)}, so it cannot be merged yet.${orBack('Send it back and ask the agents to resolve that.')}`;
  if (hold) return `The checks are still running. Once they pass, look at the change and merge it ${escape(request.at)}.`;
  if (merge.key === 'draft') return `It is still a draft. Look at the change, mark it as ready ${escape(request.at)} and merge it there.`;
  return `Look at the change ${escape(request.at)}. Is it good? Press <strong>Merge</strong> there, and this work is done.${orBack('Is it not? Send it back and say what is missing.')}`;
}

export const sendBackButton = detail => ui.button({ label: 'Send back', icon: 'undo', variant: 'secondary', action: 'work-send-back', data: { id: detail.item.id } });

export function sendBackPart(detail, model) {
  if (!canSendBack(detail, model)) return '';
  return `<div class="work-decision-part"><p>${escape('Not what you meant? Say what is missing, and the agents continue on the same pull request.')}</p><div class="work-decision-actions">${sendBackButton(detail)}</div></div>`;
}

export const approvedOwnWork = detail => readSinceStart(detail.item, latestShift(detail)) && verdictMeta(ploegReview(detail).verdict ?? '')?.key === 'approve';

/** Whether a person decides about a pull request now: it waits for a review, or agents approved it and a merge is left. */
export function awaitsReviewer(detail) {
  return detail?.item?.state === 'awaiting_review' || (detail ? detailReason(detail)?.code === 'approved_to_merge' : false);
}
