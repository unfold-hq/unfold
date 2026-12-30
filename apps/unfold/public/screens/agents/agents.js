import { agentFits } from '../../core/agent-bench.js';
import { escape } from '../../core/dom.js';
import { agentPair, badge, button, callout, emptyState, page, row, rows, section, skeleton, split, stack } from '../../core/ui.js';
import { agentBench, agentReading } from './bench.js';
import { agentPages } from './places.js';

function agentRow(agent, { agent: open, drafts, steps }) {
  const unfit = steps.length && !agentFits(agent, steps).fits, said = drafts.has(agent.id) ? 'Not saved yet' : unfit ? 'No step takes it' : '';
  return row({ id: `agent-row-${agent.id}`, title: agent.name, href: `#agents/${agent.id}`, selected: agent.id === open?.id, badge: said ? badge({ label: said, tone: 'attention' }) : '', textHtml: agentPair(agent) });
}

function agentList(model) {
  const { tenants, mayMake } = model, held = tenants.filter(tenant => tenant.agents.length);
  const list = tenant => rows(tenant.agents.map(agent => agentRow(agent, model)));
  const lists = held.length < 2 ? held.map(list) : held.map(tenant => section({ title: tenant.tenant, body: list(tenant) }));
  return `<nav aria-label="Your agents">${stack([...lists.length ? lists : [rows([], { empty: 'No agents yet.' })], mayMake ? button({ label: 'New agent', icon: 'plus', href: '#agents/new' }) : ''])}</nav>`;
}

function opened(model) {
  const { agent, draft, chosen, editableTenants } = model;
  if (chosen && chosen !== 'new' && !agent) return emptyState({ icon: 'bot', title: 'This agent is gone', body: '<p>Somebody removed it. Work it did stays as it is.</p>' });
  const mayEdit = agent ? editableTenants.includes(agent.tenant) : editableTenants.length > 0;
  if (mayEdit && draft) return agentBench(model);
  return agent ? agentReading(model) : emptyState({ icon: 'bot', title: 'No agents yet', body: '<p>An operator or administrator makes one here.</p>' });
}

/**
 * The Agents screen: the agents there are and the one that is open. `model` is `{ answer, error, chosen, agent, draft,
 * changed, drafts, part, said, busy }`, with `answer` as `GET /api/agents` gives it.
 */
export function agentsPage(model) {
  const { answer, error } = model, tabs = agentPages('agents');
  if (error) return page([tabs, emptyState({ icon: 'alert', tone: 'danger', title: 'Could not read the agents', body: `<p>${escape(error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', action: 'agents-reload' }) })]);
  if (!answer) return page([tabs, skeleton({ rows: 4 })]);
  const { tenants, steps, message } = answer, editableTenants = tenants.filter(tenant => tenant.mayEdit).map(({ tenant }) => tenant);
  const full = { ...model, tenants, steps, editableTenants, mayMake: editableTenants.length > 0 };
  return page([
    tabs, message ? callout({ tone: 'attention', title: 'No step can take an agent yet', body: `<p>${escape(message)}</p>` }) : '',
    split({ id: 'agents', open: Boolean(model.chosen), list: agentList(full), detail: opened(full) }),
  ]);
}
