import { escape, safeUrl } from '../../core/dom.js';
import { workCost } from '../../core/linked-handoff.js';
import { icon } from '../../core/icons.js';
import { money, plural, duration } from '../../core/format.js';
import * as ui from '../../core/ui.js';
import { costStatuses } from '../../core/states.js';
import { cardView } from '../../cards/card-model.js';
import { modelLabel } from '../../core/run-profile.js';
import { agentName } from '../../core/agents.js';
import { stepName } from '../../core/agent-steps.js';
import { pullRequestPath, amount, newTab, latestShift, prLink, capital, runSeconds, linkLabel } from './records.js';

const quiet = (label, value, detail = '') => ({ label, value, detail, quiet: true, text: true });

function spendFact(detail, card, now) {
  const shift = latestShift(detail);
  if (detail.demo) return { label: 'Spend', value: 'Demo', detail: 'No model calls, so nothing was spent', quiet: true, text: true };
  const live = card?.live && amount(card.live.costUsd) && amount(card.live.runSeconds) ? card.live.costUsd : null;
  const settled = shift && amount(shift.spentUsd) ? shift.spentUsd : null;
  const spent = live ?? settled ?? (amount(card?.totals?.costUsd) && card.totals.costStatus !== 'not_reported' ? card.totals.costUsd : null);
  if (spent === null) return quiet('Spend', capital(costStatuses.unknown), shift && amount(shift.budgetUsd) ? `Attempt budget ${money(shift.budgetUsd)}` : '');
  const meter = shift && amount(shift.budgetUsd) ? ui.meter({ settled: spent, reserved: shift.reservedUsd, authorized: shift.budgetUsd, observed: live !== null, label: '', size: 'sm' }) : '';
  const note = live !== null ? 'Observed so far; it settles when the Run ends' : shift && !shift.closedAt && amount(shift.reservedUsd) && shift.reservedUsd > 0 ? 'Settled; the rest is held for Runs' : 'Settled';
  const scope = (detail.shifts || []).length > 1 ? 'This attempt · ' : '';
  return { label: 'Spend', value: money(spent), detailHtml: `${meter}<span>${escape(`${scope}${note}`)}</span>` };
}

function runTimeFact(detail, view, now) {
  if (view?.runTime.known) return { label: 'Run time', value: view.runTime.value, detail: view.runTime.live ? 'So far' : 'All Runs added up' };
  const timed = (detail.runs || []).map(run => runSeconds(run, now)).filter(amount);
  if (!timed.length) return quiet('Run time', detail.runs?.length ? 'Not reported' : 'No Runs yet');
  return { label: 'Run time', value: duration(timed.reduce((total, value) => total + value, 0)), detail: detail.runs.some(run => run.state === 'running') ? 'So far' : 'All Runs added up' };
}

function rolesFact(detail, view) {
  const shift = latestShift(detail);
  const round = shift ? `Round ${shift.round}${detail.shifts?.length > 1 ? ` of attempt ${detail.shifts.length}` : ''}` : '';
  const roles = new Map();
  for (const run of detail.runs || []) roles.set(run.role || 'agent', (roles.get(run.role || 'agent') || 0) + 1);
  const value = view && view.roles !== 'No agent Runs yet' ? view.roles : [...roles].map(([role, total]) => `${role} ×${total}`).join(' · ');
  if (!value) return quiet('Roles', 'No Runs yet', round);
  return { label: 'Roles', value, detail: round, text: true };
}

function agentsFact({ item }) {
  if (!item.roles?.length) return [];
  const line = ({ role, harness, model, agent }) => {
    const made = [harness ? agentName(harness) : '', model ? modelLabel(model) : ''].filter(Boolean).join(' with ');
    return `<span class="work-step-agent">${escape(stepName(role))}: ${agent ? `<a class="work-inline-link" href="#agents/${escape(agent.id)}">${escape(agent.name)}</a>${made ? ` (${escape(made)})` : ''}` : escape(made)}</span>`;
  };
  const named = [...new Set(item.roles.flatMap(({ agent }) => agent ? [agent.name] : []))];
  return [{ label: 'Chosen for the steps', value: named.join(', ') || 'Another harness or model', detailHtml: item.roles.map(line).join(''), text: true }];
}

function pullRequestFact(detail, view) {
  const url = safeUrl(view?.pr?.url || prLink(detail));
  const number = view?.pr?.number ?? pullRequestPath.exec(url)?.[1];
  if (!number && !url) return quiet('Pull request', 'None yet', detail.item.state === 'leased' ? 'The writer opens it' : '');
  const link = url ? `<a class="work-inline-link" href="${escape(url)}" target="_blank" rel="noopener noreferrer" data-link-out="pr">View on the forge${icon('external')}${newTab}</a>` : '';
  return { label: 'Pull request', value: number ? `#${number}` : linkLabel(url), detailHtml: [view?.pr ? escape(view.pr.state.label) : '', link].filter(Boolean).join(' · ') };
}

function checksFact(detail, view) {
  if (!view?.pr) return prLink(detail) ? quiet('Checks', 'Not reported', 'The forge sent no CI state') : quiet('Checks', 'No pull request yet');
  if (!view.pr.ci) return quiet('Checks', 'Not reported', 'The forge sent no CI state');
  return { label: 'Checks', value: view.pr.ci.label, tone: view.pr.ci.tone, icon: view.pr.ci.glyph, text: true };
}

function changeFact(view) {
  if (!view) return quiet('Change', 'Not reported');
  if (!view.diff.known) return quiet('Change', view.diff.value);
  return { label: 'Change', value: `${view.diff.addText} ${view.diff.delText}`, detail: [view.diff.filesText, view.diff.partial ? 'some pull requests not measured' : ''].filter(Boolean).join(' · ') };
}

function approvalFact(view) {
  if (!view?.steward.signed) return quiet('Approval', 'No person yet', 'Nobody merged or approved it');
  return { label: 'Approval', value: view.steward.name, detail: view.steward.detail, text: true };
}

const flowKeys = new Set(['leadTime', 'cycleTime', 'timeToStart', 'firstFeedback', 'blocked', 'estimate', 'timeToProduction', 'openToMerge', 'complexity']);

/**
 * The facts of the status panel, in three labelled groups: the agent work (spend, tokens, run time, Roles that ran), the
 * change (pull request, checks, diff, approval) and its flow (lead, cycle and the other times Unfold counted). Each
 * fact is a `ui.stat` option object. `card` is the Work Item's delivery facts as Unfold assembled them, or null while
 * they load or when Ploeg sends none; the agents' group then reads Ploeg's own records.
 */
export function statusFacts(detail, card, { now = Date.now() } = {}) {
  const view = card && String(card.workItemId) === detail.item.id ? cardView(card, { now }) : null;
  const tokens = view?.tokens.known ? { label: 'Tokens', value: view.tokens.value, detail: view.tokens.detail } : quiet('Tokens', detail.demo ? 'None' : view ? view.tokens.value : 'Not reported', detail.demo ? 'Demo · no model calls' : '');
  const flow = (view?.kpis.headline || []).filter(entry => flowKeys.has(entry.key)).map(entry => ({ label: entry.label, value: entry.value, detail: [entry.working ? `${entry.working} in working hours` : '', entry.detail].filter(Boolean).join(' · ') }));
  return [
    { id: 'agents', label: 'Agent work', facts: [spendFact(detail, card, now), tokens, runTimeFact(detail, view, now), rolesFact(detail, view), ...agentsFact(detail)] },
    { id: 'change', label: 'Change', facts: [pullRequestFact(detail, view), checksFact(detail, view), changeFact(view), approvalFact(view)] },
    ...(flow.length ? [{ id: 'flow', label: 'Flow', facts: flow }] : []),
  ];
}

/** Every figure of the Work Item in the three groups of `statusFacts`. */
export function figuresMarkup(detail, model) {
  const groups = statusFacts(detail, model.card, { now: model.now }).map(group => `<div class="work-status-group" role="group" aria-labelledby="work-status-${group.id}"><h4 class="work-status-label overline" id="work-status-${group.id}">${escape(group.label)}</h4><div class="stat-row work-status-stats">${group.facts.map(fact => ui.stat(fact)).join('')}</div></div>`).join('');
  return ui.foldCard({ id: 'work-figures', title: 'All figures', note: 'Money, tokens and time, the change and its flow', body: `<div class="work-figures">${groups}</div>`, open: Boolean(model.openSections?.has('work-figures')) });
}

export function changeSize(detail, model) {
  const card = model.card && String(model.card.workItemId) === detail.item.id ? cardView(model.card, { now: model.now }) : null;
  return card?.pr && card.diff.known ? { value: card.diff.filesText, means: `${card.diff.addText} and ${card.diff.delText} lines.` } : null;
}

export function ownSessionsCost(detail, linked) {
  if (!linked?.sessions?.length || detail.demo) return null;
  const { sessionsUsd, sessions } = workCost(detail, linked);
  const count = `${plural(sessions, 'session')} of people.`;
  if (sessionsUsd === null) return { value: 'Not known', means: `${count} Nobody reported a cost to you.` };
  return { value: `≈ ${money(sessionsUsd)}`, means: `${count} This is the list price; on a Claude plan nobody pays it. It is not part of the cost.` };
}
