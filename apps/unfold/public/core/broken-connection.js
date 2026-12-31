import { escape } from './dom.js';
import { button, callout } from './ui.js';
import { brokenConnectionWords, heldWorkWords } from './connection-words.js';
import { administrator } from './administrators.js';

function repairCallout(entry, consequence) {
  const ask = entry.href ? '' : ` Ask ${administrator()} to connect ${entry.name} again.`;
  return callout({ tone: 'danger', title: brokenConnectionWords(entry).title, body: `<p>${escape(consequence + ask)}</p>`, actions: entry.href ? button({ label: `Reconnect ${entry.name}`, size: 'sm', variant: 'primary', href: entry.href }) : '' });
}

/**
 * One callout for each connection that stopped working: administrators get the page that repairs it, other people get
 * who to ask. '' while every connection works.
 * @param {{ kind: string, name: string, role: 'code'|'tasks', accounts: string[], href: string|null }[]|null|undefined} broken
 * @returns {string}
 */
export function brokenConnectionsMarkup(broken) {
  return (broken ?? []).map(entry => repairCallout(entry, brokenConnectionWords(entry).consequence)).join('');
}

/**
 * The callout on the page of a Work Item whose forge or tracker stopped working: what that means for this work and
 * the repair. '' while what it needs works.
 * @param {{ brokenConnection?: { kind: string, name: string, role: 'code'|'tasks', accounts: string[], href: string|null }, item: { state: string } }} detail
 * @returns {string}
 */
export function heldWorkMarkup({ brokenConnection, item }) {
  return brokenConnection ? repairCallout(brokenConnection, heldWorkWords(brokenConnection, item.state)) : '';
}
