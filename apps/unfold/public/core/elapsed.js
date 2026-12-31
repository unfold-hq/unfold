import { escape } from './dom.js';
import { dateTime, elapsed } from './format.js';

function machineDuration(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  const rest = seconds % 60;
  return `PT${hours ? `${hours}H` : ''}${minutes ? `${minutes}M` : ''}${rest || (!hours && !minutes) ? `${rest}S` : ''}`;
}

const secondsSince = (start, now) => Math.max(0, Math.floor((now - start) / 1000));

/**
 * The time since `since`, as a `<time>` that `tickElapsed` keeps current. Empty for a missing or invalid moment.
 * @param {string|number|null|undefined} since
 * @param {number} [now]
 * @param {string} [began] What happened at `since`, for the title.
 * @returns {string}
 */
export function elapsedTag(since, now = Date.now(), began = 'Started') {
  const start = typeof since === 'number' ? since : Date.parse(since ?? '');
  if (!Number.isFinite(start)) return '';
  const seconds = secondsSince(start, now);
  return `<time class="num" datetime="${machineDuration(seconds)}" data-elapsed-since="${start}" title="${escape(`${began} ${dateTime(start)}`)}">${escape(elapsed(seconds))}</time>`;
}

/**
 * What this page waits for after a person pressed a button, and for how long already. The page itself knows that wait,
 * so `tickWaits` keeps its time current whatever else the page heard from the server.
 * @param {string} text
 * @param {number} since
 * @param {number} [now]
 * @returns {string}
 */
export function waitNote(text, since, now = Date.now()) {
  return `<p class="wait-note"><span role="status">${escape(text)}</span> <span aria-hidden="true">${elapsedTag(since, now)}</span></p>`;
}

/** Writes the current time into every `waitNote` under `root`. */
export function tickWaits(root, now = Date.now()) {
  for (const note of root?.querySelectorAll('.wait-note') ?? []) tickElapsed(note, now);
}

/** Writes the current time into every `elapsedTag` under `root`. */
export function tickElapsed(root, now = Date.now()) {
  for (const element of root?.querySelectorAll('[data-elapsed-since]') ?? []) {
    const seconds = secondsSince(Number(element.dataset.elapsedSince), now);
    const text = elapsed(seconds);
    if (element.textContent === text) continue;
    element.textContent = text;
    element.setAttribute('datetime', machineDuration(seconds));
  }
}

/** Whether elapsed times may run on: only on a page that is on screen and that heard from the server a short while ago. */
export function mayTick({ visible, paused, lastUpdated }, now = Date.now()) {
  return visible && !paused && lastUpdated !== null && now - lastUpdated < 60_000;
}
