import { escape } from './dom.js';
import { button, callout } from './ui.js';
import { brokenConnectionWords } from './connection-words.js';

/**
 * One callout for each connection that stopped working: administrators get the page that repairs it, other people get
 * who to ask. '' while every connection works.
 * @param {{ kind: string, name: string, role: 'code'|'tasks', accounts: string[], href: string|null }[]|null|undefined} broken
 * @returns {string}
 */
export function brokenConnectionsMarkup(broken) {
  return (broken ?? []).map(entry => {
    const { title, consequence } = brokenConnectionWords(entry);
    const ask = entry.href ? '' : ` Ask an administrator to connect ${entry.name} again.`;
    return callout({ tone: 'danger', title, body: `<p>${escape(consequence + ask)}</p>`, actions: entry.href ? button({ label: `Reconnect ${entry.name}`, size: 'sm', variant: 'primary', href: entry.href }) : '' });
  }).join('');
}
