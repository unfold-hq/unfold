import { escape } from '../../core/dom.js';
import { plural } from '../../core/format.js';
import { notReady, projectFacts } from '../../core/projects.js';
import { badge, button, callout, emptyState, row, rows, section, skeleton } from '../../components/index.js';

function projectRow(project, repositories, waiting) {
  const unready = notReady(project, repositories);
  return row({
    id: `row-${project.id}`, title: project.name, href: `#projects/${project.id}`, text: project.goal || (project.isDefault ? 'Work that belongs to no other project.' : ''),
    meta: [projectFacts(project, repositories).map(escape).join(' · ')],
    badge: [waiting ? badge({ tone: 'attention', label: `${plural(waiting, 'thing waits', 'things wait')} for you`, size: 'sm' }) : '', unready ? badge({ tone: 'attention', label: unready, size: 'sm' }) : ''],
  });
}

const newProject = button({ label: 'New project', variant: 'primary', href: '#projects/new' });

const noProjects = mayEdit => emptyState({
  icon: 'folder', title: mayEdit ? 'Make your first project' : 'There is no project yet', actions: mayEdit ? newProject : '',
  body: `<p>A project brings your code, your tasks and your agents together. What you write in it, every agent reads.</p>${mayEdit ? '' : '<p>An operator or administrator makes the first one.</p>'}`,
});

const ownWorkLast = projects => projects.toSorted((one, other) => Number(one.isDefault) - Number(other.isDefault));

/**
 * The project list: a row per project with its goal, what it sets and how much of it waits for the reader, Own work
 * last, grouped by Tenant when the person reaches more than one. `waits` has how many things wait by project id.
 */
export function projectList({ tenants, repositories = null, error = '', waits = new Map(), busy = '' }) {
  if (error) return callout({ tone: 'danger', title: 'Could not read the projects', body: `<p>${escape(error)}</p>`, actions: button({ label: 'Try again', size: 'sm', action: 'projects-reload' }) });
  if (!tenants) return skeleton({ rows: 3 });
  const held = tenants.filter(tenant => tenant.projects.length);
  const offers = tenants.filter(entry => entry.mayEdit && entry.suggested?.length).map(({ tenant, suggested }) => section({
    id: `configured-${tenant}`, title: 'Projects from connected Lists', count: suggested.length,
    description: 'Add these projects to see their tickets in Desktop. No agent starts automatically.',
    actions: button({ label: 'Add projects', variant: 'primary', action: 'projects-import', data: { tenant }, disabled: Boolean(busy) }),
    body: rows(suggested.map(({ name, lists }) => row({ title: name, text: lists.join(' · '), meta: tenants.length > 1 ? [escape(tenant)] : [] })), { framed: true }),
  })).join('');
  if (!held.length) return offers || noProjects(tenants.some(tenant => tenant.mayEdit));
  const list = ({ projects }, label) => rows(ownWorkLast(projects).map(project => projectRow(project, repositories, waits.get(project.id) ?? 0)), { label, framed: true });
  const existing = held.length === 1 ? list(held[0], 'Projects') : held.map(tenant => section({ id: `projects-${tenant.tenant}`, title: tenant.tenant, count: tenant.projects.length, body: list(tenant, tenant.tenant) }));
  return offers ? [offers, ...[existing].flat()] : existing;
}
