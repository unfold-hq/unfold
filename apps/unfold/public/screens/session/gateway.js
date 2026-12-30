import { badge, cluster, dl, emptyState, stack, table } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { count, dateTime, moneyHtml, plural, seconds, time } from '../../core/format.js';
import { dashboardLinks, observabilityLinks } from '../../core/observability.js';
import { isFinished } from '../../core/session-outcome.js';

const lower = text => String(text ?? '').replaceAll('_', ' ').toLowerCase();
const small = text => text ? `<small>${text}</small>` : '';
const lines = items => stack(items, { gap: 'xs' });
const unique = values => [...new Set(values.filter(Boolean))];

function routeOf({ provider, geo, group, tier, cause }) {
  return [provider, geo, group ? `${group}${tier ? ` ${tier.toLowerCase()}` : ''}${cause ? ` (${lower(cause)})` : ''}` : 'pinned'].filter(Boolean).join(' · ');
}

function flagsOf(request) {
  const flag = (label, tone) => badge({ label, tone, size: 'sm' });
  return cluster([
    request.violation ? flag(`Outside policy: ${request.violation}`, 'danger') : '', request.status === 'failure' ? flag('Refused', 'danger') : '', request.retries ? flag(plural(request.retries, 'retry', 'retries')) : '', request.fallbacks ? flag('Fallback') : '',
    request.cacheHit ? flag('Cache hit') : '', request.cachedTokens ? flag(`${count(request.cachedTokens)} cached`) : '', ...(request.guardrails || []).map(name => flag(name)),
  ], { gap: 'xs' });
}

function requestRow(session, request) {
  const role = request.roleId === 'brief' ? 'Brief check' : session.runs.find(({ roleId }) => roleId === request.roleId)?.roleName || '';
  const latency = seconds(request.durationMs);
  return {
    when: lines([request.at ? `<time datetime="${escape(request.at)}" title="${escape(dateTime(request.at))}">${escape(time(request.at, { seconds: true }))}</time>` : '—', small(escape(role))]),
    model: lines([`<code>${escape(request.model)}</code>`, small(escape(routeOf(request))), flagsOf(request), request.error ? small(escape(request.error)) : '', request.harness ? small(escape(request.harness)) : '', observabilityLinks(session, request)]),
    tokens: lines([`${escape(count(request.inputTokens))} in`, small(`${escape(count(request.outputTokens))} out`)]),
    latency: lines([latency ? escape(latency) : '—', Number.isFinite(request.firstTokenMs) ? small(`first token ${escape(seconds(request.firstTokenMs))}`) : '']),
    cost: lines([moneyHtml(request.usd), request.savingsUsd ? small(`saved ${moneyHtml(request.savingsUsd)}`) : '']),
  };
}

const columns = [{ key: 'when', label: 'When' }, { key: 'model', label: 'Answered by' }, { key: 'tokens', label: 'Tokens', numeric: true }, { key: 'latency', label: 'Latency', numeric: true }, { key: 'cost', label: 'Cost', numeric: true }];

function totals(session, bootstrap, requests) {
  const sum = pick => requests.reduce((total, request) => total + (Number(pick(request)) || 0), 0);
  const [providers, hosts, refused, saved] = [unique(requests.map(({ provider }) => provider)), unique(requests.map(({ host }) => host)), requests.filter(({ status }) => status === 'failure').length, sum(({ savingsUsd }) => savingsUsd)];
  const links = `${observabilityLinks(session)} ${dashboardLinks()}`.trim();
  return dl([
    ['Gateway', `<code>${escape(bootstrap.gateway || 'LiteLLM')}</code>`],
    ['Requests', `<span class="num">${escape(count(requests.length))}</span>${refused ? `, ${escape(plural(refused, 'refused', 'refused'))}` : ''}`],
    ['Attributed cost', `${moneyHtml(sum(({ usd }) => usd))}${saved ? `, router saved ${moneyHtml(saved)}` : ''}`],
    ...(providers.length ? [['Providers', escape(providers.join(', '))]] : []), ...(hosts.length ? [['Endpoints', hosts.map(host => `<code>${escape(host)}</code>`).join(' ')]] : []), ...(links ? [['Observability', links]] : []),
  ]);
}

/** Every model call the gateway attributes to a session: who answered, what it took and what it cost. */
export function gatewayPanel({ session, bootstrap }) {
  const requests = session.requests || [];
  if (requests.length) return stack([totals(session, bootstrap, requests), table({ caption: 'Gateway requests', compact: true, columns, rows: requests.map(request => requestRow(session, request)) })], { gap: 'lg' });
  return emptyState({
    icon: 'globe', compact: true, title: isFinished(session) ? 'No gateway requests were recorded' : 'No gateway requests yet',
    body: `<p>${session.costStatus === 'demo' ? 'The demonstration runtime does not call a model gateway.' : 'Each model call the gateway attributes to this session appears here within fifteen seconds, with the provider that served it.'}</p>`,
  });
}
