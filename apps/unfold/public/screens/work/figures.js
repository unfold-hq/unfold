import { cardView } from '../../cards/card-model.js';
import { figures, meter, section, stack } from '../../components/index.js';
import { stepName } from '../../core/agent-steps.js';
import { agentName } from '../../core/agents.js';
import { escape, safeUrl } from '../../core/dom.js';
import { duration, money, plural } from '../../core/format.js';
import { workCost } from '../../core/linked-handoff.js';
import { modelLabel } from '../../core/run-profile.js';
import { costStatusWords } from '../../core/states.js';
import { span, tokens, usd } from '../../live/parts.js';
import { outLink } from './parts.js';
import { amount, capital, latestShift, linkLabel, prLink, pullRequestPath, runSeconds } from './records.js';

const quiet = (label, value, means = '') => ({ label, value, means, quiet: true });

function spendFact(detail, card, now) {
  const shift = latestShift(detail);
  if (detail.demo) return quiet('Spend', 'Demo', 'No model calls, so nothing was spent');
  const live = card?.live && amount(card.live.costUsd) && amount(card.live.runSeconds) ? card.live.costUsd : null;
  const settled = shift && amount(shift.spentUsd) ? shift.spentUsd : null;
  const spent = live ?? settled ?? (amount(card?.totals?.costUsd) && card.totals.costStatus !== 'not_reported' ? card.totals.costUsd : null);
  if (spent === null) return quiet('Spend', capital(costStatusWords.unknown), shift && amount(shift.budgetUsd) ? `Attempt budget ${money(shift.budgetUsd)}` : '');
  const spendMeter = shift && amount(shift.budgetUsd) ? meter({ settled: spent, reserved: shift.reservedUsd, authorized: shift.budgetUsd, observed: live !== null, label: '', size: 'sm' }) : '';
  const note = live !== null ? 'Observed so far; it settles when the Run ends' : shift && !shift.closedAt && amount(shift.reservedUsd) && shift.reservedUsd > 0 ? 'Settled; the rest is held for Runs' : 'Settled';
  const scope = (detail.shifts || []).length > 1 ? 'This attempt · ' : '';
  return { label: 'Spend', value: money(spent), meansHtml: `${spendMeter}${escape(`${scope}${note}`)}` };
}

function runTimeFact(detail, view, now) {
  if (view?.runTime.known) return { label: 'Run time', value: view.runTime.value, means: view.runTime.live ? 'So far' : 'All Runs added up' };
  const timed = (detail.runs || []).map(run => runSeconds(run, now)).filter(amount);
  if (!timed.length) return quiet('Run time', detail.runs?.length ? 'Not reported' : 'No Runs yet');
  return { label: 'Run time', value: duration(timed.reduce((total, value) => total + value, 0)), means: detail.runs.some(run => run.state === 'running') ? 'So far' : 'All Runs added up' };
}

function rolesFact(detail, view) {
  const shift = latestShift(detail);
  const round = shift ? `Round ${shift.round}${detail.shifts?.length > 1 ? ` of attempt ${detail.shifts.length}` : ''}` : '';
  const roles = new Map();
  for (const run of detail.runs || []) roles.set(run.role || 'agent', (roles.get(run.role || 'agent') || 0) + 1);
  const value = view && view.roles !== 'No agent Runs yet' ? view.roles : [...roles].map(([role, total]) => `${role} ×${total}`).join(' · ');
  if (!value) return quiet('Roles', 'No Runs yet', round);
  return { label: 'Roles', value, means: round };
}

function agentsFact({ item }) {
  if (!item.roles?.length) return [];
  const line = ({ role, harness, model, agent }) => {
    const made = [harness ? agentName(harness) : '', model ? modelLabel(model) : ''].filter(Boolean).join(' with ');
    return `${escape(stepName(role))}: ${agent ? `<a href="#agents/${escape(agent.id)}">${escape(agent.name)}</a>${made ? ` (${escape(made)})` : ''}` : escape(made)}`;
  };
  const named = [...new Set(item.roles.flatMap(({ agent }) => agent ? [agent.name] : []))];
  return [{ label: 'Chosen for the steps', value: named.join(', ') || 'Another harness or model', meansHtml: item.roles.map(line).join('<br>') }];
}

function pullRequestFact(detail, view) {
  const url = safeUrl(view?.pr?.url || prLink(detail));
  const number = view?.pr?.number ?? pullRequestPath.exec(url)?.[1];
  if (!number && !url) return quiet('Pull request', 'None yet', detail.item.state === 'leased' ? 'The writer opens it' : '');
  const link = url ? outLink(url, 'View on the forge') : '';
  return { label: 'Pull request', value: number ? `#${number}` : linkLabel(url), meansHtml: [view?.pr ? escape(view.pr.state.label) : '', link].filter(Boolean).join(' · ') };
}

function checksFact(detail, view) {
  if (!view?.pr) return prLink(detail) ? quiet('Checks', 'Not reported', 'The forge sent no CI state') : quiet('Checks', 'No pull request yet');
  if (!view.pr.ci) return quiet('Checks', 'Not reported', 'The forge sent no CI state');
  return { label: 'Checks', value: view.pr.ci.label, tone: view.pr.ci.tone };
}

function changeFact(view) {
  if (!view) return quiet('Change', 'Not reported');
  if (!view.diff.known) return quiet('Change', view.diff.value);
  return { label: 'Change', value: `${view.diff.addText} ${view.diff.delText}`, means: [view.diff.filesText, view.diff.partial ? 'some pull requests not measured' : ''].filter(Boolean).join(' · ') };
}

function approvalFact(view) {
  if (!view?.steward.signed) return quiet('Approval', 'No person yet', 'Nobody merged or approved it');
  return { label: 'Approval', value: view.steward.name, means: view.steward.detail };
}

const flowKeys = new Set(['leadTime', 'cycleTime', 'timeToStart', 'firstFeedback', 'blocked', 'estimate', 'timeToProduction', 'openToMerge', 'complexity']);

/**
 * Every figure of a Work Item, in three named groups: the agent work (spend, tokens, run time, Roles that ran), the
 * change (pull request, checks, diff, approval) and its flow (lead, cycle and the other times Unfold counted). Each
 * is an item of `figures`. `card` holds the delivery facts Unfold assembled, or null while they load or when Ploeg
 * sends none; the agents' group then reads Ploeg's own records.
 */
export function statusFacts(detail, card, { now = Date.now() } = {}) {
  const view = card && String(card.workItemId) === detail.item.id ? cardView(card, { now }) : null;
  const tokens = view?.tokens.known ? { label: 'Tokens', value: view.tokens.value, means: view.tokens.detail } : quiet('Tokens', detail.demo ? 'None' : view ? view.tokens.value : 'Not reported', detail.demo ? 'Demo · no model calls' : '');
  const flow = (view?.kpis.headline || []).filter(entry => flowKeys.has(entry.key)).map(entry => ({ label: entry.label, value: entry.value, means: [entry.working ? `${entry.working} in working hours` : '', entry.detail].filter(Boolean).join(' · ') }));
  return [
    { id: 'agents', label: 'Agent work', facts: [spendFact(detail, card, now), tokens, runTimeFact(detail, view, now), rolesFact(detail, view), ...agentsFact(detail)] },
    { id: 'change', label: 'Change', facts: [pullRequestFact(detail, view), checksFact(detail, view), changeFact(view), approvalFact(view)] },
    ...(flow.length ? [{ id: 'flow', label: 'Flow', facts: flow }] : []),
  ];
}

/** The figures of `statusFacts` as one fold of the record. */
export function allFigures(detail, model) {
  const groups = statusFacts(detail, model.card, { now: model.now }).map(({ id, label, facts }) => section({ id: `work-figures-${id}`, title: label, level: 4, body: figures(facts, { label }) }));
  return section({ id: 'work-figures', title: 'All figures', level: 3, fold: true, note: 'Money, tokens and time, the change and its flow', body: stack(groups, { gap: 'lg' }), open: Boolean(model.openSections?.has('work-figures')) });
}

function changeSize(detail, model) {
  const card = model.card && String(model.card.workItemId) === detail.item.id ? cardView(model.card, { now: model.now }) : null;
  return card?.pr && card.diff.known ? { value: card.diff.filesText, means: `${card.diff.addText} and ${card.diff.delText} lines.` } : null;
}

function ownSessionsCost(detail, linked) {
  if (!linked?.sessions?.length || detail.demo) return null;
  const { sessionsUsd, sessions } = workCost(detail, linked);
  const count = `${plural(sessions, 'session')} of people.`;
  if (sessionsUsd === null) return { value: 'Not known', means: `${count} Nobody reported a cost to you.` };
  return { value: `≈ ${money(sessionsUsd)}`, means: `${count} This is the list price; on a Claude plan nobody pays it. It is not part of the cost.` };
}

/**
 * What a Work Item cost, as one amount and one sentence that says what the amount means. An amount of zero with tokens
 * behind it is named for what it is, and no reported cost is never shown as zero.
 * @param {object} live A `liveModel` result.
 * @param {{ demo?: boolean, knownUsd?: number }} [options] `knownUsd`: what Ploeg itself counted, which holds when it is more than the Runs reported.
 * @returns {{ value: string, means: string }}
 */
export function costWords(live, { demo = false, knownUsd = 0 } = {}) {
  if (demo) return { value: 'Nothing', means: 'This is the demo: no model was called.' };
  const { spend } = live;
  const spent = spend.usd === null && !(knownUsd > 0) ? null : Math.max(spend.usd ?? 0, knownUsd);
  const read = live.tokens.in === null ? '' : `${tokens(live.tokens.in)} tokens read, ${tokens(live.tokens.out)} written.`;
  const working = Boolean(live.running) || ['queued', 'ingested', 'leased'].includes(live.state);
  const budget = spend.budgetUsd ? `${working ? 'This attempt may cost at most' : live.attempts?.length > 1 ? 'The limit for one attempt was' : 'The limit was'} ${usd(spend.budgetUsd)}.` : '';
  if (spent === null) return { value: 'Not known', means: [live.runs.length ? 'No agent reported what it cost.' : 'No agent has worked yet.', budget].filter(Boolean).join(' ') };
  if (spent === 0) return { value: usd(0), means: ['The model charged nothing, which is normal for a model on your own hardware.', read].filter(Boolean).join(' ') };
  const silent = live.runs.filter(run => run.startedAt !== null && run.costUsd === null).length;
  const missing = spend.usd !== null && silent ? `${silent} ${silent === 1 ? 'agent has' : 'agents have'} not reported yet.` : '';
  return { value: usd(spent), means: [spend.over ? `Over the budget of ${usd(spend.budgetUsd)}.` : budget, missing, read].filter(Boolean).join(' ') };
}

function agentTime(live) {
  const attempts = live.attempts.length;
  const started = live.runs.filter(run => run.startedAt !== null).length;
  const agents = `${started} agent ${started === 1 ? 'run' : 'runs'}${attempts > 1 ? ` in ${attempts} attempts` : ''}.`;
  const lost = live.time.lost >= 60 ? `${span(live.time.lost)} was lost to machines that failed.` : '';
  return { value: span(live.time.agent), means: [agents, lost].filter(Boolean).join(' ') };
}

/** What Ploeg counted for all attempts together: what it settled, or its running total while an agent works. */
function countedByPloeg(detail, card) {
  const settled = (detail.shifts ?? []).reduce((sum, shift) => sum + (amount(shift.spentUsd) ? shift.spentUsd : 0), 0);
  const soFar = card && String(card.workItemId) === detail.item.id && amount(card.live?.costUsd) ? card.live.costUsd : 0;
  return Math.max(settled, soFar);
}

/** What the work took, in at most four figures: agent time, cost, the size of the change and the sessions of people. '' before anything happened. */
export function tookPart(live, detail, model) {
  const change = changeSize(detail, model);
  const own = ownSessionsCost(detail, model.linkedSessions);
  const ran = live.runs.length > 0;
  const items = [
    ran ? { label: 'Agent time', ...agentTime(live) } : null, ran ? { label: 'Cost', ...costWords(live, { demo: detail.demo, knownUsd: countedByPloeg(detail, model.card) }) } : null,
    change ? { label: 'Size of the change', ...change } : null, own ? { label: 'Claude Code of people', ...own } : null,
  ].filter(Boolean);
  return items.length ? figures(items, { label: 'What it took' }) : '';
}
