import { waitingGroup } from './reasons.js';

const runPage = Object.freeze({ live: 25, demo: 10 });
const waits = new Set(['awaiting_review', 'needs_human', 'proposed']);
const moment = value => { const time = typeof value === 'number' ? value : Date.parse(value ?? ''); return Number.isFinite(time) ? time : null; };

function mayListMoreRuns(data, runs) {
  return typeof data.recentTruncated === 'boolean' ? data.recentTruncated : runs.length >= (data.demo ? runPage.demo : runPage.live);
}

/**
 * Counts what changed after `since` in a `GET /api/ploeg/now` response: Work Items that became ready for review or
 * started needing you (by `updatedAt`), proposals created, and finished Runs. A group that failed to load counts as
 * null. `finishedCapped` is true when every listed Run is newer and the list may hold more, so the real number may be
 * higher. The digest of an AI client is made of this.
 * @param {object} data
 * @param {string|null} since
 * @returns {{ review: number|null, needsYou: number|null, proposed: number|null, finished: number|null, finishedCapped: boolean }}
 */
export function digestCounts(data, since) {
  const start = moment(since);
  const isAfter = value => start !== null && moment(value) !== null && moment(value) > start;
  const waiting = !data?.errors?.waiting && Array.isArray(data?.waiting) ? data.waiting.filter(entry => waits.has(entry.state)) : null;
  const recent = !data?.errors?.recent && Array.isArray(data?.recent) ? data.recent : null;
  const fresh = (group, field = 'updatedAt') => waiting ? waiting.filter(entry => waitingGroup(entry) === group && isAfter(entry[field])).length : null;
  const finished = recent ? recent.filter(run => isAfter(run.finishedAt)).length : null;
  return { review: fresh('review'), needsYou: fresh('needs'), proposed: fresh('proposed', 'createdAt'), finished, finishedCapped: Boolean(recent?.length) && finished === recent.length && mayListMoreRuns(data, recent) };
}
