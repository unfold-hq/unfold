import { escape, safeUrl } from './dom.js';
import { plural } from './format.js';
import { linkOwnButton, nameOf } from './own-account.js';
import { badge, button, callout, section, timeAgo } from './ui.js';

const link = task => { const url = safeUrl(task.url); return url ? `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(task.title)}</a>` : escape(task.title); };
const quoted = task => task.words.toLowerCase() === task.title.toLowerCase() ? '' : `<q data-private class="meta">${escape(task.words)}</q>`;
const named = titles => new Intl.ListFormat('en').format(titles.map(title => `“${title}”`));

/** What each task of a group waits on, in words, or '' for the one that goes first. */
export function waitingOn(group, task, tracker) {
  const waits = group.waits.filter(wait => wait.task === task.id);
  if (!waits.length) return '';
  const others = named(waits.map(wait => group.tasks.find(other => other.id === wait.after)?.title ?? wait.after));
  return waits.every(({ set }) => set) ? `Waits on ${others} in ${tracker}` : `Starts after ${others}`;
}

function taskRow(group, task, tracker) {
  const waits = waitingOn(group, task, tracker);
  return `<li class="task-order-task"><span class="task-order-title">${link(task)}${task.started ? ` ${badge({ label: 'Started', tone: 'neutral' })}` : ''}</span>${quoted(task)}${waits ? `<span class="meta">${escape(waits)}</span>` : ''}</li>`;
}

function groupRow(group, list, { busy, level }) {
  const together = group.advice === 'together';
  const set = group.waits.every(wait => wait.set);
  const head = together && !set ? 'Better one task' : 'One after the other';
  const merge = together && !set ? `<p class="meta">Merge them in ${escape(list.tracker)}, or let one wait on the other.</p>` : '';
  const act = set ? `<p class="task-order-set">${badge({ label: `In this order in ${list.tracker}`, tone: 'success', glyph: 'check' })}</p>` : `<div class="project-actions">${button({ id: `order-${group.id}`, label: `Put them in this order in ${list.tracker}`, size: 'sm', variant: together ? 'secondary' : 'primary', action: 'order-wait', data: { list: list.id, group: group.id }, disabled: busy !== '', ...(busy === group.id ? { busy: true } : {}) })}</div>`;
  return `<li class="task-order-group"><h${level} class="task-order-part">${escape(group.part)}</h${level}><p class="task-order-why"><strong>${head}.</strong> <span data-private>${escape(group.because)}</span></p><ol class="task-order-tasks">${group.tasks.map(task => taskRow(group, task, list.tracker)).join('')}</ol>${merge}${act}</li>`;
}

const compared = ({ read, more }) => `${plural(read, 'open task')} compared${more ? ', the ones that changed last' : ''}`;

function found(check, list, shown) {
  if (check.state === 'failed') return callout({ tone: 'danger', title: `Could not compare the tasks of ${list.name}`, body: `<p>${escape(check.problem)}</p>` });
  const when = `<p class="meta">${escape(compared(check))}, ${timeAgo(check.at)}. Only you see this.</p>`;
  if (!check.groups.length) return `<p>No two tasks change the same part.</p>${when}`;
  return `<ul class="task-order-groups">${check.groups.map(group => groupRow(group, list, shown)).join('')}</ul>${when}`;
}

function listPart(list, check, { busy, alone }) {
  const title = alone ? '' : `<h3 class="overline">${escape(list.name)}</h3>`;
  if (!list.own.linked) return `${title}<p class="meta">Unfold reads ${escape(list.name)} with your own ${escape(nameOf(list.own.provider))} account, and sets the order with it.</p><div class="project-actions">${linkOwnButton(list.own)}</div>`;
  if (check?.state === 'reading') return `${title}<p role="status" class="task-order-reading"><span class="spinner" aria-hidden="true"></span> Comparing the open tasks of ${escape(list.name)}. It goes on when you leave this page.</p>`;
  const again = button({ id: `order-check-${list.id}`, label: check ? 'Check again' : `Check ${list.name}`, icon: check ? 'refresh' : undefined, size: 'sm', variant: check ? 'ghost' : 'secondary', action: 'order-check', data: { list: list.id }, disabled: busy !== '' });
  return `${title}${check ? found(check, list, { busy, level: alone ? 3 : 4 }) : ''}<div class="project-actions">${again}</div>`;
}

/** The part of a project page that says which open tasks change the same part and in which order to do them. Empty where nothing can be compared. */
export function taskOrderSection(order, busy = '') {
  if (!order?.lists.length) return '';
  const { lists, checks, reader } = order;
  const goesTo = reader?.goesTo ? ` ${reader.name} reads their titles and descriptions. ${reader.goesTo}` : '';
  const intro = `Agents that change the same part at the same time get in each other’s way. See which open tasks do that, and which one goes first.${goesTo}`;
  return section({ id: 'project-order', title: 'Order of tasks', description: intro, body: lists.map(list => listPart(list, checks.find(check => check.list === list.id), { busy, alone: lists.length === 1 })).join('') });
}
