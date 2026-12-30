import { button, cluster, field, note, pageTabs, segmented } from '../../core/ui.js';

const pages = [['agents', '#agents', 'Agents'], ['agent-team', '#agents/team', 'Team'], ['agent-results', '#agents/results', 'Results']];

/** The pages of Agents, above each of them. */
export const agentPages = current => pageTabs({ label: 'Agents', pages: pages.map(([id, href, label]) => ({ href, label, current: id === current })) });

/**
 * Where a page looks: every project or one, and the Tenant and the Team when there is more than one. `page` is its
 * address after `agents/`, and starts the ids and the `data-<page>-place` of its lists.
 */
export function placeBar({ tenants, tenant, project, teams, team }, page) {
  const { projects } = tenant;
  const list = (name, label, value, options) => options.length ? field({ id: `${page}-${name}`, label, inline: true, type: 'select', value, options, data: { [`${page}Place`]: name } }) : '';
  const levels = projects.length ? segmented({ label: 'Where', items: [{ id: 'every', label: 'Every project', href: `#agents/${page}`, selected: !project }, { id: 'one', label: 'One project', href: `#agents/${page}/${(project ?? projects[0]).id}`, selected: Boolean(project) }] }) : '';
  return [
    levels,
    list('tenant', 'Tenant', tenant.tenant, tenants.length > 1 ? tenants.map(entry => entry.tenant) : []),
    list('project', 'Project', project?.id, project ? projects.map(({ id, name }) => ({ value: id, label: name })) : []),
    list('team', 'Team', team, teams.length > 1 ? teams : []),
  ];
}

/** What a change did, with one way back. It is there before anything is said, so that a screen reader hears it. */
export function saidLine({ said, undo, busy }, action) {
  return `<div role="status" data-said>${said ? cluster([note({ text: said, icon: 'check' }), undo ? button({ label: 'Undo', size: 'sm', variant: 'ghost', action, disabled: busy }) : '']) : ''}</div>`;
}
