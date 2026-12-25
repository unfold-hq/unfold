import { escape } from './dom.js';
import { listed, namedDate } from './format.js';
import { button, callout } from './ui.js';

const weekday = value => new Intl.DateTimeFormat('en-GB', { weekday: 'long' }).format(new Date(`${value}T12:00:00`));
/** A calendar day (`2027-01-04`) in words: Monday 4 Jan 2027. */
export const dayInWords = value => `${weekday(value)} ${namedDate(`${value}T12:00:00`)}`;

const moments = { question: 'an agent has a question', needs_you: 'an agent stops', review: 'a pull request is ready for review' };
const signature = ({ others, untold }) => JSON.stringify([others, untold]);
const teamNames = covers => `Team${covers.length > 1 ? 's' : ''} ${listed(covers.map(cover => cover.team))}`;

function alike(cover) {
  const groups = new Map();
  for (const entry of cover) groups.set(signature(entry), [...groups.get(signature(entry)) ?? [], entry]);
  return [...groups.values()];
}

/**
 * Who hears that work waits while a person is away, one line for Teams with the same answer, and a warning for the
 * Teams where nobody does.
 * @param {{ team: string, others: string[], untold: string[] }[] | undefined} cover
 * @returns {string}
 */
export function coverMarkup(cover) {
  if (!cover?.length) return '';
  const alone = cover.filter(entry => !entry.others.length);
  const covered = alike(cover.filter(entry => entry.others.length)).map(group => {
    const [{ others, untold }] = group;
    const missed = untold.length ? `, but nobody when ${listed(untold.map(moment => moments[moment]), 'or')}` : '';
    return `<p class="meta">${escape(`While you are away, Unfold tells ${listed(others)} when work of ${teamNames(group)} waits for a person${missed}.`)}</p>`;
  });
  const warning = alone.length ? callout({ tone: 'attention', icon: 'bell', title: `While you are away nobody is told when work of ${teamNames(alone)} waits`, body: '<p>A question from an agent or a pull request that is ready then only shows to someone who opens Unfold. Before you go, ask a colleague to choose a channel on their own Notifications page.</p>' }) : '';
  return `${warning}${covered.join('')}`;
}

const localDay = moment => `${moment.getFullYear()}-${String(moment.getMonth() + 1).padStart(2, '0')}-${String(moment.getDate()).padStart(2, '0')}`;
const daysAhead = (now, days) => localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 12));

/**
 * The card where a person says until when they are away. It shows who hears about work meanwhile, and, while they are
 * away, the way to end it.
 * @param {{ away?: { until: string }, cover?: { team: string, others: string[], untold: string[] }[] }} data `away` from the person's choices and `cover` from the Notifications view.
 * @param {Date} [now]
 * @returns {string}
 */
export function awayCard({ away, cover }, now = new Date()) {
  const ends = away ? button({ label: 'I am back', size: 'sm', action: 'notify-away-end' }) : '';
  const says = away
    ? `You are away until ${dayInWords(away.until)}. That morning at eight you get one notice with what waits then, and after it your notices again.`
    : 'Nothing is sent while you are away. On your first morning back, at eight, you get one notice with what waits then, and after it your notices again.';
  const day = `<div class="field"><label class="field-label" for="notify-away-until">First day back</label><input id="notify-away-until" name="until" type="date" required min="${daysAhead(now, 1)}" max="${daysAhead(now, 365)}" value="${escape(away?.until ?? '')}"></div>`;
  return `<section class="card settings-card" aria-labelledby="notify-away-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="notify-away-title">When you are away</h2><p class="card-subtitle">${escape(says)}</p></div></header><div class="card-body settings-rows">${coverMarkup(cover)}<form data-form="notify-away" class="notify-away">${day}<div class="flag-actions">${button({ type: 'submit', label: away ? 'Change the day' : 'Hold my notices', size: 'sm' })}${ends}</div></form></div></section>`;
}

/** What Now says while a person is away, so they notice when they are back early; '' otherwise. */
export function awayNotice(until) {
  if (!until) return '';
  return callout({ tone: 'neutral', icon: 'bell', title: `You are away until ${dayInWords(until)}`, body: '<p>You get no notices until then. Are you back already?</p>', actions: button({ label: 'I am back', size: 'sm', action: 'now-away-end' }) });
}
