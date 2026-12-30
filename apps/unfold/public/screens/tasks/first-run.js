import { escape } from '../../core/dom.js';
import { administratorSourcesText } from '../../core/lookup.js';
import { button, emptyState } from '../../components/index.js';
import { language } from '../../core/language.js';

const names = list => new Intl.ListFormat(language).format(list.map(name => `<strong data-private>${escape(name)}</strong>`));
const listsOf = (accounts, member) => [...new Set(accounts.filter(entry => entry.member === member).map(({ list }) => list))];

/** Where and to whom somebody assigns a task, in one sentence per account. */
function howToAssign(accounts) {
  const members = [...new Set(accounts.map(({ member }) => member))];
  if (!members.length) return 'Assign a task to the account of a Team in your tracker, and an agent starts on it.';
  return members.map(member => `In ${names(listsOf(accounts, member))}, assign a task to ${names([member])} and an agent starts on it.`).join(' ');
}

/**
 * What the Tasks page shows somebody who can read no task list here: how to give a task away in the tracker when agents
 * take tasks from `hidden` lists only administrators read, or else how to get a list.
 * @param {{ hidden: number, accounts: { list: string, member: string }[] }} person `accounts` holds the account to assign a task to, per List.
 */
export function tasksFirstRun({ hidden, accounts }) {
  if (hidden) return emptyState({
    icon: 'tasks', title: 'You give tasks away in your tracker',
    body: `<p>${howToAssign(accounts)} You follow it on Now.</p><p class="meta">${escape(administratorSourcesText(hidden))}</p>`,
    actions: button({ label: 'Open Now', href: '#now', variant: 'primary' }),
  });
  return emptyState({
    icon: 'link', title: 'No tasks here yet',
    body: 'Make a project and choose the List or board your tasks are in. Its open tasks then show up here.',
    actions: `${button({ label: 'Make a project', icon: 'plus', href: '#projects/new', variant: 'primary' })}${button({ label: 'Use another tracker', href: '#settings/task-setup' })}`,
  });
}
