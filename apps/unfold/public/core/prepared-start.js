import { escape } from './dom.js';
import { button, callout } from './ui.js';
import { channelLabel } from './channel-label.js';

/** The sentence that names who asked: the app the person used, with a capital to open a line. */
export function askedBy(start) {
  const app = channelLabel(start.channel);
  return `${app.charAt(0).toUpperCase()}${app.slice(1)}`;
}

/** The note on top of the Start work sheet that says who wrote it, and what to do when the person does not want it. */
export function preparedStartNote(start) {
  const standing = start.project ? ` To let AI clients start work in ${escape(start.project.name)} without this step, choose <a href="#projects/${escape(start.project.id)}/settings">Start without asking</a> on the project.` : '';
  return callout({ tone: 'accent', title: `${askedBy(start)} prepared this`, body: `<p>Nothing has started and nothing is spent. Read it, change what you want, then press Start work.${standing}</p>`, actions: button({ label: 'Put it away', size: 'sm', action: 'start-work-put-away' }) });
}
