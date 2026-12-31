import { escape } from '../../core/dom.js';
import { elapsedTag } from '../../core/elapsed.js';
import { count, duration, money, timeHtml, tokens, tokenUnit } from '../../core/format.js';
import { harnessWords, modelLabel, runProfile } from '../../core/run-profile.js';
import { outcomeOf, runFailure, runState, unreportedOutcome, verdict } from '../../core/states.js';

const isNumber = value => typeof value === 'number' && Number.isFinite(value);
const firstLower = text => text ? text[0].toLowerCase() + text.slice(1) : '';
const capital = text => text[0].toUpperCase() + text.slice(1).replaceAll('_', ' ');
const askingTones = new Set(['attention', 'review', 'danger', 'severe']);

const onlyReviewed = run => Boolean(run.verdict) && run.verdict !== 'none' && run.outcome === 'no_change_needed';

/** Whether an outcome asks something of a person, which is when it may have a colour. */
export const asks = ({ tone }) => askingTones.has(tone);

/** What a Run came to, or what it does now: `{ label, tone, glyph }`. */
export function runMark(run) {
  if (run.state !== 'finished') return runState(run.state);
  if (onlyReviewed(run)) { const { short, tone, glyph } = verdict(run.verdict); return { label: short, tone, glyph }; }
  return outcomeOf(run) ?? unreportedOutcome(run);
}

/** The Role and the round of a Run in words. */
export const runWho = run => `${run.role ? capital(run.role) : 'Role unknown'}${run.round > 0 ? `, round ${run.round}` : ', no attempt recorded'}`;

/**
 * One or two sentences about how a Run went: what it came to, what went wrong and what a person can do about it.
 * @param {object} run
 * @param {{ explained?: boolean }} [options] `explained` leaves out the advice about the platform, which the Work Item's line gives once.
 */
export function runSentence(run, { explained = false } = {}) {
  if (run.leftover) return 'Its Work Item stopped. Ploeg did not close this Run, so it holds budget without working. Open the Work Item: run it again or cancel it.';
  if (run.state === 'pending') return 'Waits for a worker';
  if (run.state === 'running') return '';
  const failure = runFailure(run), judged = run.verdict && !onlyReviewed(run) && run.verdict !== 'none' ? verdict(run.verdict).short : '';
  const wrong = failure ? firstLower(failure.label) : run.failureReason ? run.failureReason.replaceAll('_', ' ') : '';
  const came = [runMark(run).label, wrong].filter(Boolean).join(': ');
  const advice = !failure || (failure.infra && explained) ? '' : `${failure.infra ? 'Not the agent’s fault. ' : ''}${failure.action}`;
  return [judged ? `${came}, ${firstLower(judged)}` : came, advice].filter(Boolean).join('. ');
}

/** What a Run cost against what it was allowed, and '' in the demo, which spends nothing. */
export function runCost(run, demo) {
  if (demo) return '';
  const allowed = isNumber(run.authorizedUsd) && run.authorizedUsd > 0 ? run.authorizedUsd : null;
  if (run.state === 'pending') return allowed ? `Up to ${money(allowed)}` : 'Not authorized yet';
  const settled = isNumber(run.settledUsd), spent = settled ? run.settledUsd : isNumber(run.observedUsd) ? run.observedUsd : null;
  if (spent === null) return `${run.state === 'running' ? 'Nothing observed yet' : 'Spend not reported'}${allowed ? `, up to ${money(allowed)}` : ''}`;
  return `${money(spent)}${allowed ? ` of ${money(allowed)}` : ''}${settled ? '' : ', not settled'}`;
}

function models(run) {
  const own = runProfile(run).model;
  if (own?.ownPlan) return escape(own.name);
  const listed = run.usage?.models?.length ? run.usage.models : run.reservedModels?.length ? run.reservedModels : run.configuredModel ? [run.configuredModel] : [];
  const names = new Map();
  for (const model of listed) names.set(modelLabel(model), [...(names.get(modelLabel(model)) ?? []), model]);
  const used = [...names].map(([name, full]) => `<span title="${escape(full.join(', '))}">${escape(name)}</span>`).join(', ');
  return `${used || 'Model not reported'}${run.insteadOf ? ` instead of ${escape(modelLabel(run.insteadOf))}` : ''}`;
}

const sideWords = { in: 'in', out: 'out' };

function tokenWords(run) {
  const sides = [[run.usage?.inputTokens, sideWords.in], [run.usage?.outputTokens, sideWords.out]].filter(([value]) => isNumber(value));
  if (!sides.length) return '';
  const unit = tokenUnit(Math.max(...sides.map(([value]) => value)));
  return `<span title="${escape(sides.map(([value, side]) => `${count(value)} tokens ${side}`).join(', '))}">${escape(sides.map(([value, side]) => `${tokens(value, tokenUnit(value) ? unit : '')} ${side}`).join(', '))}</span>`;
}

/** The quiet facts of a Run: its number, who did it with which model, and what it used. The demo has no models to name. */
export function runFacts(run, demo) {
  const number = escape(`Run ${run.id}, ${run.writes ? 'writer' : 'reader'}`);
  if (demo) return [number];
  return [number, escape(run.agent?.name ?? ''), escape(harnessWords(run)), models(run), escape(runProfile(run).model?.runsOn ?? ''), tokenWords(run), escape(runCost(run, demo))];
}

/** When a Run worked: how long it runs now, or when it started and how long it took. */
export function runTime(run, now) {
  if (run.state === 'pending') return '';
  const started = Date.parse(run.startedAt ?? '');
  if (!Number.isFinite(started)) return 'Never started';
  if (run.state === 'running') return elapsedTag(run.startedAt, now);
  return `${timeHtml(run.startedAt, { now })}${isNumber(run.durationSeconds) ? `, took ${escape(duration(run.durationSeconds))}` : ''}`;
}
