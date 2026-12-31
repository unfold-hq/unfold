import { escape } from '../../core/dom.js';
import { openSections } from '../../core/folds.js';
import { listed } from '../../core/format.js';
import { markdown } from '../../core/markdown.js';
import { administrator } from '../../core/administrators.js';
import { deliveryKinds, proofName } from '../../core/project-delivery.js';
import { button, callout, disclosure, dl, note, page, section, skeleton, stack } from '../../components/index.js';
import { connectedParts } from './connected.js';
import { projectFiles } from './files.js';
import { nextMarkup } from './next.js';
import { orderSection } from './order.js';
import { permissionSection } from './permissions.js';
import { togetherSection } from './together.js';

/** How the pull requests of a project show their work, or '' when it sets nothing. */
export function deliveryShown(delivery) {
  if (!delivery) return '';
  return section({
    id: 'project-proof', title: 'Proof in a pull request', level: 3,
    body: [dl(deliveryKinds.map(kind => [kind.label, escape(proofName(kind, delivery.proof[kind.key]))]), { rows: true }), delivery.choices ? note({ text: 'Each pull request also names the agent’s choices and risks.' }) : ''],
  });
}

function givesSection(project, gives, mayEdit, links) {
  const lists = links?.lists.length ? note({ text: 'Tasks from a List do not carry this yet. Put what those need in the AGENTS.md of the repository.' }) : '';
  const actions = mayEdit ? button({ label: gives ? 'Edit' : 'Write the brief', size: 'sm', action: 'project-edit', ariaLabel: gives ? 'Edit what every agent gets' : '' }) : '';
  if (!gives) return section({ id: 'project-gives', title: 'What every agent gets', actions, body: stack([note({ text: `Nothing yet. ${mayEdit ? 'Write a brief and Unfold adds it to all work started here.' : 'An operator writes the brief.'}` }), lists]) });
  return section({
    id: 'project-gives', title: 'What every agent gets', description: 'Unfold adds this after the task you write. Where the two disagree, the task wins.', actions,
    body: stack([
      project.goal ? `<p data-private>${escape(project.goal)}</p>` : '',
      project.brief ? `<div data-private class="prose">${markdown(project.brief)}</div>` : note({ text: 'There is no brief yet.' }),
      deliveryShown(project.delivery), lists,
      disclosure({ summary: 'The exact text agents read', body: `<pre data-private>${escape(gives)}</pre>`, plain: true }),
    ]),
  });
}

const moments = { question: 'an agent has a question', needs_you: 'an agent stops', review: 'a pull request is ready for review' };

/** Who Unfold tells that work of a project waits for a person, and a warning when that is nobody. */
export function audienceMarkup(audience) {
  if (!audience) return '';
  const { you, others, untold, possible } = audience;
  const told = [...you ? ['you'] : [], ...others];
  if (told.length) {
    const missed = untold.length ? `, but nobody when ${listed(untold.map(moment => moments[moment]), 'or')}` : '';
    return note({ html: `${escape(`Unfold tells ${listed(told)} when work here waits for a person${missed}.`)} <a href="#settings/notifications">${you ? 'Change what you hear' : 'Tell me too'}</a>` });
  }
  const how = possible ? 'Turn on notifications to hear it on your phone or in your browser.' : 'This installation offers no way to send a notice yet; the Notifications page says what each one needs.';
  return callout({ tone: 'attention', icon: 'bell', title: 'Nobody is told when work here waits', body: `<p>A question from an agent or a pull request that is ready shows here and on Now, but only to someone who looks. At most, Unfold tells whoever started it here. ${how}</p>`, actions: button({ label: 'Set up notifications', size: 'sm', href: '#settings/notifications' }) });
}

function removeSection(links, open) {
  const lists = (links?.lists ?? []).filter(list => list.state !== 'waiting');
  const names = lists.map(list => list.name).join(', ');
  const body = !lists.length
    ? stack([note({ text: 'Its goal, brief and files are deleted. Work already started from it keeps running.' }), button({ label: 'Remove project', variant: 'danger-ghost', size: 'sm', action: 'project-remove' })])
    : note({ text: links.manage ? `To remove this project, take ${names} off first: a task you assign there starts an agent here.` : `To remove this project, ask ${administrator()} to take ${names} off first: a task assigned there starts an agent here.` });
  return section({ id: 'project-removal', title: 'Remove this project', fold: true, open, body });
}

/**
 * The settings of a project, a section each: what is left to set up, what every agent gets, its files, code, Lists,
 * Team and budget. What few projects use stands folded at the end, with how it is set beside its title.
 */
export function projectSettings({ detail, links = null, notices = null, coordination = null, order = null, ordering = '', error = '', uploading = false, mayStart = false, busy = '', busySince = 0 }) {
  if (error) return callout({ tone: 'danger', title: 'Could not read this project', body: `<p>${escape(error)} <a href="#projects">All projects</a></p>` });
  if (!detail) return skeleton({ rows: 4, variant: 'text' });
  const { project, mayEdit, gives } = detail;
  const open = openSections();
  return page([
    nextMarkup({ detail, links, mayStart }, busy, busySince),
    audienceMarkup(detail.audience),
    givesSection(project, gives, mayEdit, links),
    section({ id: 'project-files', title: 'Files', count: project.files.length || undefined, description: 'Choose which files people can request and which go with every start.', body: `<div id="project-files-body">${projectFiles(project, { mayEdit, uploading })}</div>` }),
    ...connectedParts(project, links, mayEdit),
    orderSection(order, ordering, open.has('project-order')),
    togetherSection(coordination, open.has('project-together')),
    permissionSection({ ...detail, notices }, open.has('project-permissions')),
    mayEdit && !project.isDefault ? removeSection(links, open.has('project-removal')) : '',
  ], { width: 'reading' });
}
