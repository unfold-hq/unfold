import { choices } from '../../components/index.js';
import { count, money, plural } from '../../core/format.js';
import { spendCapShort } from '../../core/spend-cap.js';

function lastWeek({ runs = {}, spend }) {
  const done = (runs.finished ?? 0) + (runs.failed ?? 0) + (runs.stuck ?? 0);
  return [
    done ? `${plural(done, 'Run')} in 7 d: ${count(runs.failed ?? 0)} failed, ${count(runs.stuck ?? 0)} stuck` : 'no Run in 7 d',
    `${money(spend?.settledUsd ?? 0)} in 7 d`,
  ];
}

const queueWords = team => team.paused ? 'paused' : team.queueDepth > 0 ? `${count(team.queueDepth)} queued` : 'nothing queued';

/** What a person weighs before they give a task to `team`: its Roles, its queue, what it may still spend and its last 7 days. */
export function teamFacts(team, { summary, demo = false } = {}) {
  return [team.roles.length ? team.roles.join(', ') : 'No Roles reported', queueWords(team), spendCapShort(team.spendCap, { demo }), ...(summary ? lastWeek(summary) : [])].filter(Boolean);
}

/**
 * The Teams a task can go to, one line each. Nothing to choose with one Team, so its name travels with the form.
 * @param {object[]} teams
 * @param {{ id: string, chosen?: string, demo?: boolean, busy?: boolean, summaries?: Map<string, object>, why?: (team: object) => string, detailHtml?: (team: object, index: number) => string }} options
 * @returns {string}
 */
export function teamChoices(teams, { id, chosen, demo = false, busy = false, summaries = new Map(), why = () => '', detailHtml = () => '' }) {
  return choices({
    name: 'team', id, legend: 'Team', legendHidden: true, value: chosen, disabled: busy,
    options: teams.map((team, index) => ({ value: team.id, label: team.id, hint: [why(team), ...teamFacts(team, { summary: summaries.get(team.id), demo })].filter(Boolean).join(' · '), detailHtml: detailHtml(team, index) })),
  });
}
