import { escape } from './dom.js';
import { timeHtml } from './format.js';
import { button, callout, card } from './ui.js';
import { channelLabel } from './channel-label.js';

/** The sentence that names who asked: the app the person used, with a capital to open a line. */
export function askedBy(start) {
  const app = channelLabel(start.channel);
  return `${app.charAt(0).toUpperCase()}${app.slice(1)}`;
}

/**
 * The card on Now with the starts an AI client prepared and the person still has to press, or '' without any.
 * @param {{ id: string, title: string, channel: string, preparedAt: string, repository: string, project: { name: string } | null }[] | null} starts
 * @param {{ now?: number }} [options]
 */
export function preparedStartsCard(starts, { now = Date.now() } = {}) {
  if (!starts?.length) return '';
  const rows = starts.map(start => `<li class="now-unfinished-row"><div><p class="now-unfinished-step">${escape(start.title)}</p><p class="meta">${escape([askedBy(start), start.project?.name ?? start.repository].join(' · '))} · ${timeHtml(start.preparedAt, { now })}</p></div>${button({ label: 'Review', size: 'sm', href: `#start/${start.id}`, ariaLabel: `Review and start “${start.title}”` })}</li>`);
  return card({ id: 'now-prepared', title: starts.length === 1 ? 'Work waits for you to start it' : `${starts.length} pieces of work wait for you to start them`, body: `<ul class="now-unfinished">${rows.join('')}</ul>` });
}

/** The note on top of the Start work sheet that says who wrote it, and what to do when the person does not want it. */
export function preparedStartNote(start) {
  const standing = start.project ? ` To let AI clients start work in ${escape(start.project.name)} without this step, choose <a href="#projects/${escape(start.project.id)}/settings">Start without asking</a> on the project.` : '';
  return callout({ tone: 'accent', title: `${askedBy(start)} prepared this`, body: `<p>Nothing has started and nothing is spent. Read it, change what you want, then press Start work.${standing}</p>`, actions: button({ label: 'Put it away', size: 'sm', action: 'start-work-put-away' }) });
}
