import { escape, safeUrl } from './dom.js';
import { icon } from './icons.js';
import { money, plural, duration } from './format.js';
import { changeRequest } from './change-request.js';
import { ciStates, closeReasonLabel, playStates, workItemState } from './states.js';
import * as ui from './ui.js';

const unknown = '<span class="subtle">Not reported</span>';
const wordOf = (states, key) => key && Object.hasOwn(states, key) ? states[key] : null;
const moving = version => version.state === 'leased';
const stopped = version => ['done', 'withdrawn', 'stale', 'needs_human'].includes(version.state);
const nothing = version => `<span class="subtle">${stopped(version) ? 'None' : 'None yet'}</span>`;
const soFar = ongoing => ongoing ? ' <span class="subtle">so far</span>' : '';
const merged = version => version.pullRequest?.state === 'merged';

function pullRequest(version) {
  const { pullRequest: found } = version;
  const address = safeUrl(found?.url);
  if (!address) return nothing(version);
  const stands = wordOf(playStates, found.state)?.label;
  return `<a class="work-inline-link" href="${escape(address)}" target="_blank" rel="noopener noreferrer" data-link-out="pr">${icon('pull-request')}${escape(changeRequest(address, found.number).short)}${icon('external')}<span class="sr-only"> (opens in a new tab)</span></a>${stands ? `<small>${escape(stands)}</small>` : ''}`;
}

function checks(version) {
  const { pullRequest: found } = version;
  if (!found) return nothing(version);
  const state = wordOf(ciStates, found.checks);
  return state ? ui.badge({ tone: state.tone, glyph: state.glyph, label: state.label }) : unknown;
}

function size(version) {
  const { pullRequest: found } = version;
  if (!found) return nothing(version);
  if (found.files === null) return unknown;
  const lines = found.additions === null || found.deletions === null ? '' : `<small>+${escape(found.additions)} −${escape(found.deletions)} lines</small>`;
  return `${escape(plural(found.files, 'file'))}${lines}`;
}

function cost(version, demo) {
  if (demo) return 'Nothing<small>The demo calls no model.</small>';
  return version.costUsd === null ? unknown : `${escape(money(version.costUsd))}${soFar(!version.settled)}`;
}

const outcome = version => `${ui.stateBadge(workItemState(version.state))}${version.closeReason && !moving(version) ? `<small>${escape(closeReasonLabel(version.closeReason))}</small>` : ''}`;
const othersIn = version => version.kept.length ? version.kept.map(({ role, name }) => `<span class="versions-role">${escape(name)} as ${escape(role)}</span>`).join('') : '<span class="subtle">None</span>';

const compared = [
  ['Outcome', outcome],
  ['Pull request', pullRequest],
  ['Checks', checks],
  ['Size of the change', size],
  ['Agent time', version => version.runs ? `${escape(duration(version.workSeconds))}${soFar(moving(version))}` : nothing(version)],
  ['Rounds', version => version.runs ? escape(version.rounds) : nothing(version)],
  ['Agent runs', version => version.runs ? escape(version.runs) : nothing(version)],
  ['Cost', (version, { demo }) => cost(version, demo)],
  ['Also worked on it', othersIn, versions => versions.some(version => version.kept.length)],
];

function advice(versions) {
  const chosen = versions.find(merged);
  if (chosen) return `The version of ${chosen.agent} was merged.`;
  if (versions.every(version => ['done', 'withdrawn'].includes(version.state))) return 'Each agent built this task by itself.';
  return `Each agent built this task by itself. Merge the version you want, and Ploeg closes the ${versions.length > 2 ? 'others' : 'other'}.`;
}

const missing = unread => unread ? `<p class="versions-missing">${escape(plural(unread, 'more version'))} ${unread === 1 ? 'is' : 'are'} not shown. You cannot open ${unread === 1 ? 'it' : 'them'}, or Ploeg did not answer.</p>` : '';

/**
 * The versions of one task side by side: one column for each agent that built it, with what came of it, how long the
 * agents worked and what it cost. Nothing for a task that one agent builds.
 * @param {{ versions: object[], unread: number, demo: boolean }|null} found What `/api/ploeg/work-items/:id/versions` answered.
 * @param {string} id The Work Item this page shows.
 * @returns {string}
 */
export function versionsMarkup(found, id) {
  const versions = found?.versions ?? [];
  if (versions.length + (found?.unread ?? 0) < 2) return '';
  const head = versions.map(version => {
    const here = version.workItemId === String(id);
    const name = escape(version.agent || 'Not started');
    const tried = version.onTrial ? '<small>On trial</small>' : '';
    return `<th scope="col"${here ? ' aria-current="page"' : ''}>${here ? `${name}${tried}<small>This page</small>` : `<a href="#work/${encodeURIComponent(version.workItemId)}">${name}</a>${tried}<small>#${escape(version.workItemId)}</small>`}</th>`;
  }).join('');
  const rows = compared.filter(([, , asked]) => !asked || asked(versions)).map(([label, cell]) => `<tr><th scope="row">${escape(label)}</th>${versions.map(version => `<td${version.workItemId === String(id) ? ' data-here' : ''}>${cell(version, found)}</td>`).join('')}</tr>`).join('');
  const title = `${plural(versions.length + found.unread, 'version')} of this task`;
  return `<section class="versions" id="work-versions" aria-labelledby="work-versions-title"><h2 id="work-versions-title">${escape(title)}</h2><p class="versions-advice">${escape(advice(versions))}</p><div class="table-wrap versions-table" role="region" tabindex="0" aria-label="${escape(title)}"><table class="table"><caption class="sr-only">${escape(title)}, one column for each agent</caption><thead><tr><td></td>${head}</tr></thead><tbody>${rows}</tbody></table></div>${missing(found.unread)}</section>`;
}
