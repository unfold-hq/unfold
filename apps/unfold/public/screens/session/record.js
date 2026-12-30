import { button, cluster, dl, meter, note, section, stack, stateBadge, timeAt } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { count, moneyHtml, plural } from '../../core/format.js';
import { placementName, runtimeName } from '../../core/lookup.js';
import { isFinished } from '../../core/session-outcome.js';
import { workItemState } from '../../core/states.js';
import { outside, shortHash } from './parts.js';

const accountings = Object.freeze({
  demo: 'A deterministic demonstration: no model is called and nothing is spent.',
  unknown: 'Spend was not reported. Unknown usage is never treated as zero; its budget stays held.',
  observed: 'Waiting for the gateway to settle the last requests.',
});

const isObserved = session => !isFinished(session) && typeof session.observedUsd === 'number' && session.observedUsd > session.spentUsd;

function accountingOf(session) {
  if (isObserved(session)) return 'Observed at the gateway. It settles later.';
  if (session.status === 'queued' && session.costStatus !== 'demo') return 'Nothing is spent until the team starts.';
  return accountings[session.costStatus] ?? 'Settled at the gateway.';
}

function gaugeOf(session) {
  const all = { authorized: session.budgetUsd, label: '', size: 'lg' };
  if (session.costStatus === 'demo') return meter({ ...all, demo: true });
  if (session.costStatus === 'unknown') return meter({ ...all, settled: null });
  return isObserved(session) ? meter({ ...all, settled: session.observedUsd, label: 'Observed' }) : meter({ ...all, settled: session.spentUsd });
}

function usageOf({ usage = [] }) {
  return usage.length ? dl(usage.map(({ group, model, requests, failures, usd }) => [group ? `${group} → ${model}` : model, `${escape(plural(requests, 'request'))}${failures ? `, ${escape(count(failures))} refused` : ''}, ${moneyHtml(usd)}`]), { rows: true }) : '';
}

function budgetPart({ session, bootstrap }, options) {
  const { observability, user } = bootstrap;
  const board = observability?.dashboards?.spend;
  const canAuthorize = user.role === 'admin' && !isFinished(session) && session.status !== 'exporting' && session.costStatus !== 'demo';
  const open = !isFinished(session);
  return section({ id: 'session-budget', title: 'Budget', ...options, open, note: options.fold ? `<span class="num">${moneyHtml(session.budgetUsd)}</span> authorized` : '', body: stack([
    gaugeOf(session), note({ text: accountingOf(session) }), usageOf(session),
    cluster([
      canAuthorize ? button({ id: 'session-budget-authorize', label: 'Authorize more budget', icon: 'coins', size: 'sm', action: 'budget' }) : '',
      observability?.grafanaUrl && board ? outside('Cost per run in Grafana', `${observability.grafanaUrl.replace(/\/$/, '')}/d/${board}`, { variant: 'secondary' }) : '',
    ]),
  ]) });
}

function executionPart({ session, bootstrap, canOperate, busy }, options) {
  const { execution } = session;
  if (!execution) return '';
  const { user } = bootstrap;
  const supervises = canOperate && (user.role === 'admin' || user.id === session.ownerId) && ['running', 'waiting_input'].includes(session.status);
  const human = execution.supervision === 'human';
  return section({ id: 'session-execution', title: 'Ploeg runs this session', ...options, note: options.fold ? human ? 'You supervise here' : 'In the background' : '', body: stack([
    dl([['Team', escape(execution.team)], ['Supervision', human ? 'You supervise here' : 'In the background'], ['Work Item', stateBadge(workItemState(execution.state))]], { rows: true }),
    note({ text: 'The same execution and workspace continue when supervision changes.' }),
    cluster([
      supervises ? button({ label: human ? 'Continue in background' : 'Supervise here', icon: human ? 'layers' : 'activity', size: 'sm', action: 'supervision', data: { supervision: human ? 'background' : 'human' }, disabled: Boolean(busy) }) : '',
      /^[1-9][0-9]{0,19}$/.test(execution.workItemId) ? button({ label: 'Open the Work Item', icon: 'arrow', size: 'sm', href: `#work/${execution.workItemId}` }) : '',
    ]),
  ]) });
}

function approvalPart({ session, canOperate }, options) {
  const automatic = session.approval === 'auto';
  const may = canOperate && !isFinished(session);
  if (!automatic && !(may && ['docker', 'kubernetes'].includes(session.placement))) return '';
  const change = automatic ? button({ label: 'Ask me again', size: 'sm', action: 'approval', data: { approval: 'manual' } }) : button({ label: 'Approve automatically', size: 'sm', action: 'approval', data: { approval: 'auto' } });
  return section({ id: 'session-approval', title: 'Tool approval', ...options, note: options.fold ? automatic ? 'Automatic' : 'Every tool use asks you' : '', body: stack([
    note({ text: automatic ? 'Automatic for this session: tool use inside the sandbox runs without asking. Questions still reach you.' : 'Every tool use asks you. The workspace is isolated, so you can let the team work unattended for the rest of this session.' }), may ? change : '',
  ]) });
}

function detailsPart({ session, bootstrap }, options) {
  const model = session.model ? bootstrap.models.find(({ id }) => id === session.model)?.name ?? session.model : 'Team default';
  return section({ id: 'session-details', title: 'Details', ...options, body: stack([
    dl([
      ['Branch', `<code>${escape(session.branch)}</code>`], ['Runtime', escape([runtimeName(session.runtime), session.placement ? placementName(session.placement) : ''].filter(Boolean).join(', '))], ['Model', escape(model)],
      ['Operator', escape(session.ownerName)], ['Created', timeAt(session.createdAt)], ['Session', shortHash(session.id)],
    ], { rows: true }),
    outside('Open tracker', session.trackerUrl, { variant: 'secondary' }),
  ]) });
}

const recorded = (model, options) => [budgetPart, executionPart, approvalPart, detailsPart].map(part => part(model, options)).join('');

/** What is on record of a session: its budget, the Ploeg execution behind it, who approves its tools, and its facts. */
export const recordPart = model => section({ id: 'session-record', title: 'On record', body: recorded(model, { level: 3, fold: true, action: '' }) });

/** The same parts without folds, for a page that already folds them away. */
export const recordInside = model => stack([budgetPart(model, { level: 4 }), approvalPart(model, { level: 4 }), detailsPart(model, { level: 4 })], { gap: 'lg' });
