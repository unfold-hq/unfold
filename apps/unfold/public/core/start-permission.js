/** The most a person can allow in one start permission, and what the form offers first. */
export const startPermissionLimits = Object.freeze({ perDay: 20, days: 90, budgetUsd: 10_000, offeredPerDay: 3, offeredDays: 30 });

const dollars = usd => `$${usd.toFixed(2)}`;
const amount = (count, one, many) => `${count} ${count === 1 ? one : many}`;

/**
 * The UTC day `days` after `now`, as `2027-01-24`.
 * @param {number} now Milliseconds since the epoch.
 * @param {number} [days]
 * @returns {string}
 */
export function utcDay(now, days = 0) { return new Date(now + days * 86_400_000).toISOString().slice(0, 10); }

/**
 * What a person agrees to when they let the AI clients they connected start work in a project, word for word. The
 * browser shows it before the person agrees, and Unfold writes it again from what it stores and refuses any difference.
 * @param {{ project: string, team: string, repositories: string[], perDay: number, budgetUsd: number, until: string }} permission
 * @returns {string}
 */
export function startPermissionText({ project, team, repositories, perDay, budgetUsd, until }) {
  return [
    `AI clients I connect to Unfold, such as Claude, may start work for me in the project ${project} without asking me each time, up to and including ${until} (UTC).`,
    `They start at most ${amount(perDay, 'job', 'jobs')} a day, each for at most ${dollars(budgetUsd)} for one attempt: ${dollars(perDay * budgetUsd)} a day when every job needs one attempt.`,
    `The work goes to Team ${team}, in ${repositories.join(', ')}.`,
    'The agents get the goal, brief and files the project has at that moment.',
  ].join(' ');
}
