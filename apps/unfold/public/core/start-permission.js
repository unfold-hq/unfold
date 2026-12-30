/** The most a person can allow in one start permission, and what the form offers first. */
export const startPermissionLimits = Object.freeze({ perDay: 20, days: 90, budgetUsd: 10_000, offeredPerDay: 3, offeredDays: 30 });

const dollars = usd => `$${usd.toFixed(2)}`;
const amount = (count, one, many) => `${count} ${count === 1 ? one : many}`;

const written = {
  en: ({ project, team, repositories, perDay, budgetUsd, until }) => [
    `AI clients I connect to Unfold, such as Claude, may start work for me in the project ${project} without asking me each time, up to and including ${until} (UTC).`,
    `They start at most ${amount(perDay, 'job', 'jobs')} a day, each for at most ${dollars(budgetUsd)} for one attempt: ${dollars(perDay * budgetUsd)} a day when every job needs one attempt.`,
    `The work goes to Team ${team}, in ${repositories.join(', ')}.`,
    'The agents get the goal, brief and files the project has at that moment.',
  ],
  nl: ({ project, team, repositories, perDay, budgetUsd, until }) => [
    `AI-programma’s die ik aan Unfold koppel, zoals Claude, mogen voor mij werk starten in het project ${project} zonder het mij elke keer te vragen, tot en met ${until} (UTC).`,
    `Ze starten hoogstens ${amount(perDay, 'opdracht', 'opdrachten')} per dag, elk voor hoogstens ${dollars(budgetUsd)} voor één poging: ${dollars(perDay * budgetUsd)} per dag als elke opdracht één poging nodig heeft.`,
    `Het werk gaat naar Team ${team}, in ${repositories.join(', ')}.`,
    'De agents krijgen het doel, de opdracht en de bestanden die het project op dat moment heeft.',
  ],
};

/**
 * The UTC day `days` after `now`, as `2027-01-24`.
 * @param {number} now Milliseconds since the epoch.
 * @param {number} [days]
 * @returns {string}
 */
export function utcDay(now, days = 0) { return new Date(now + days * 86_400_000).toISOString().slice(0, 10); }

/**
 * What a person agrees to when they let the AI clients they connected start work in a project, word for word. The
 * browser shows it before the person agrees, in the language of its page, and Unfold writes it again from what it stores
 * and refuses any difference.
 * @param {{ project: string, team: string, repositories: string[], perDay: number, budgetUsd: number, until: string }} permission
 * @param {string} [language]
 * @returns {string}
 */
export function startPermissionText(permission, language = 'en') { return (written[language] ?? written.en)(permission).join(' '); }

/** The same text in every language a person can read it in. */
export const startPermissionTexts = permission => Object.keys(written).map(language => startPermissionText(permission, language));
