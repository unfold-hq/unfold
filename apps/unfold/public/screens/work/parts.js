import { button, messageList, message, timeAgo } from '../../components/index.js';
import { escape, safeUrl } from '../../core/dom.js';
import { trackerName } from '../../core/trackers.js';

/** A button that leads out of Unfold, in a new tab. `linkOut` names where to, for the count of what people open. */
export function linkButton({ href, label, glyph, variant = 'secondary', linkOut, size }) {
  return button({ label, icon: glyph, variant, size, href, external: true, data: linkOut ? { linkOut } : {} });
}

/** A link out of Unfold within a sentence. `label` is HTML. */
export const outLink = (url, label, linkOut = 'pr') => `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer" data-link-out="${linkOut}">${label}<span class="sr-only"> (opens in a new tab)</span></a>`;

/** The tracker task's address, never for a Work Item registered in an Unfold session, whose address is its repository. */
function taskLink(item) {
  return item.provider === 'manual' ? '' : safeUrl(item.url);
}

export function trackerTarget(item, model) {
  const task = taskLink(item);
  const root = task ? '' : safeUrl(model.trackerUrl);
  const name = trackerName(item.provider);
  return { href: task || root, label: task || !root ? `Open the task in ${name || 'its tracker'}` : `Open ${name || 'the tracker'}` };
}

/** What Ploeg or a person said, quoted under its name. */
export const quote = (text, at, who = 'Ploeg') => messageList([message({ who, text, time: at ? timeAgo(at) : '' })]);

/** The button that shows a Run in the log. */
export const runJump = (run, label = 'Show this Run', { size = 'sm', variant = 'ghost' } = {}) => button({ label, icon: 'eye', size, variant, action: 'work-run', data: { id: run.id } });

/** The button that lists the apps a person goes on with the work in themselves. */
export const goOnButton = (options = {}) => button({ label: 'Go on yourself', icon: 'terminal', action: 'work-checkout', ...options });

const short = sha => escape(String(sha ?? '').slice(0, 12));

/** Where the work of a Run that stopped halfway is: its branch, its head and the commit with what was not finished. */
export function commitLine({ branch, commit, workInProgress }) {
  const facts = [
    branch ? `Branch <code>${escape(branch)}</code>` : '',
    commit ? `head <code>${short(commit)}</code>` : '',
    workInProgress ? `work in progress commit <code>${short(workInProgress)}</code>` : '',
  ].filter(Boolean);
  return facts.length ? `<p>${facts.join(' · ')}</p>` : '';
}
