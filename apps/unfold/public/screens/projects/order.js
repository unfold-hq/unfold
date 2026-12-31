import { escape, safeUrl } from '../../core/dom.js';
import { plural } from '../../core/format.js';
import { linkOwnButton, nameOf } from '../../core/own-account.js';
import { badge, button, callout, note, row, rows, section, stack, statusLine, timeAgo } from '../../components/index.js';
import { language } from '../../core/language.js';

const quoted = task => task.words.toLowerCase() === task.title.toLowerCase() ? '' : `<q data-private>${escape(task.words)}</q>`;
const named = titles => new Intl.ListFormat(language).format(titles.map(title => `“${title}”`));

/** What each task of a group waits on, in words, or '' for the one that goes first. */
export function waitingOn(group, task, tracker) {
  const waits = group.waits.filter(wait => wait.task === task.id);
  if (!waits.length) return '';
  const others = named(waits.map(wait => group.tasks.find(other => other.id === wait.after)?.title ?? wait.after));
  return waits.every(({ set }) => set) ? `Waits on ${others} in ${tracker}` : `Starts after ${others}`;
}

const taskRow = (group, task, tracker) => row({
  title: task.title, href: safeUrl(task.url), external: true, badge: task.started ? badge({ label: 'Started', size: 'sm' }) : '',
  text: waitingOn(group, task, tracker), meta: [quoted(task)],
});

function groupPart(group, list, { busy, level }) {
  const together = group.advice === 'together';
  const set = group.waits.every(wait => wait.set);
  const act = set
    ? statusLine({ text: `In this order in ${list.tracker}`, icon: 'check', tone: 'success' })
    : button({ id: `order-${group.id}`, label: `Put them in this order in ${list.tracker}`, size: 'sm', action: 'order-wait', data: { list: list.id, group: group.id }, disabled: busy !== '', busy: busy === group.id });
  return section({
    id: `order-part-${group.id}`, title: group.part, level,
    body: stack([
      `<p><strong>${together && !set ? 'Better one task' : 'One after the other'}.</strong> <span data-private>${escape(group.because)}</span></p>`,
      rows(group.tasks.map(task => taskRow(group, task, list.tracker)), { label: `Tasks that change ${group.part}`, ordered: true, framed: true }),
      together && !set ? note({ text: `Merge them in ${list.tracker}, or let one wait on the other.` }) : '',
      act,
    ]),
  });
}

function foundPart(check, list, shown) {
  if (check.state === 'failed') return callout({ tone: 'danger', title: `Could not compare the tasks of ${list.name}`, body: `<p>${escape(check.problem)}</p>` });
  const when = note({ html: `${escape(plural(check.read, 'open task'))} compared${check.more ? ', the ones that changed last' : ''}, ${timeAgo(check.at)}. Only you see this.` });
  return stack([...(check.groups.length ? check.groups.map(group => groupPart(group, list, shown)) : ['<p>No two tasks change the same part.</p>']), when]);
}

function listPart(list, check, { busy, alone }) {
  const titled = body => alone ? stack(body) : section({ id: `order-list-${list.id}`, title: list.name, level: 3, body: stack(body) });
  if (!list.own.linked) return titled([note({ text: `Unfold reads ${list.name} with your own ${nameOf(list.own.provider)} account, and sets the order with it.` }), linkOwnButton(list.own)]);
  if (check?.state === 'reading') return titled([`<div role="status">${statusLine({ text: `Comparing the open tasks of ${list.name}`, live: true, detail: 'It goes on when you leave this page.' })}</div>`]);
  return titled([
    check ? foundPart(check, list, { busy, level: alone ? 3 : 4 }) : '',
    button({ id: `order-check-${list.id}`, label: check ? 'Check again' : `Check ${list.name}`, size: 'sm', action: 'order-check', data: { list: list.id }, disabled: busy !== '' }),
  ]);
}

function inShort({ checks }) {
  if (checks.some(({ state }) => state === 'reading')) return 'Comparing now';
  const groups = checks.reduce((count, { groups: found = [] }) => count + found.length, 0);
  if (groups) return `${plural(groups, 'part is', 'parts are')} changed by several tasks`;
  return checks.length ? 'No two tasks change the same part' : 'Not checked yet';
}

/** The part of a project's settings that says which open tasks change the same part and in which order to do them. Empty where nothing can be compared. */
export function orderSection(order, busy = '', open = false) {
  if (!order?.lists.length) return '';
  const { lists, checks, reader } = order;
  const goesTo = reader?.goesTo ? ` ${reader.name} reads their titles and descriptions. ${reader.goesTo}` : '';
  return section({
    id: 'project-order', title: 'Order of tasks', fold: true, open, note: inShort(order),
    description: `Agents that change the same part at the same time get in each other’s way. See which open tasks do that, and which one goes first.${goesTo}`,
    body: stack(lists.map(list => listPart(list, checks.find(check => check.list === list.id), { busy, alone: lists.length === 1 }))),
  });
}
