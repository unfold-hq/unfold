import { badge, note, section, stack, stateBadge, table } from '../../components/index.js';
import { changeRequest } from '../../core/change-request.js';
import { escape, safeUrl } from '../../core/dom.js';
import { duration, money, plural } from '../../core/format.js';
import { ciStates, closeReasonLabel, playStates, workItemState } from '../../core/states.js';
import { outLink } from './parts.js';

const under = (value, small) => small ? `${value}<br><small>${escape(small)}</small>` : value;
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
  return under(outLink(address, escape(changeRequest(address, found.number).short)), stands);
}

function checks(version) {
  const { pullRequest: found } = version;
  if (!found) return nothing(version);
  const state = wordOf(ciStates, found.checks);
  return state ? badge({ tone: state.tone, glyph: state.glyph, label: state.label }) : unknown;
}

function size(version) {
  const { pullRequest: found } = version;
  if (!found) return nothing(version);
  if (found.files === null) return unknown;
  return under(escape(plural(found.files, 'file')), found.additions === null || found.deletions === null ? '' : `+${found.additions} −${found.deletions} lines`);
}

function cost(version, demo) {
  if (demo) return under('Nothing', 'The demo calls no model.');
  return version.costUsd === null ? unknown : `${escape(money(version.costUsd))}${soFar(!version.settled)}`;
}

const outcome = version => under(stateBadge(workItemState(version.state)), version.closeReason && !moving(version) ? closeReasonLabel(version.closeReason) : '');
const othersIn = version => version.kept.length ? version.kept.map(({ role, name }) => `${escape(name)} as ${escape(role)}`).join('<br>') : '<span class="subtle">None</span>';

const which = (version, { here }) => under(version.workItemId === here ? 'This page' : `<a href="#work/${encodeURIComponent(version.workItemId)}">Open #${escape(version.workItemId)}</a>`, version.onTrial ? 'On trial' : '');

const compared = [
  ['Version', which],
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

const missing = unread => unread ? `${plural(unread, 'more version')} ${unread === 1 ? 'is' : 'are'} not shown. You cannot open ${unread === 1 ? 'it' : 'them'}, or Ploeg did not answer.` : '';

/**
 * The versions of one task side by side: one column for each agent that built it, with what came of it, how long the
 * agents worked and what it cost. Nothing for a task that one agent builds.
 * @param {{ versions: object[], unread: number, demo: boolean }|null} found What `/api/ploeg/work-items/:id/versions` answered.
 * @param {string} id The Work Item this page shows.
 * @returns {string}
 */
export function versionsPart(found, id) {
  const versions = found?.versions ?? [];
  if (versions.length + (found?.unread ?? 0) < 2) return '';
  const title = `${plural(versions.length + found.unread, 'version')} of this task`;
  const lines = compared.filter(([, , wanted]) => !wanted || wanted(versions));
  const compare = table({
    caption: `${title}, one column for each agent`, rowHeader: true,
    columns: [{ key: 'what', label: '' }, ...versions.map(version => ({ key: version.workItemId, label: version.agent || 'Not started' }))],
    rows: lines.map(([what, cell]) => ({ what: escape(what), ...Object.fromEntries(versions.map(version => [version.workItemId, cell(version, { demo: found.demo, here: String(id) })])) })),
  });
  return section({ id: 'work-versions', title, description: advice(versions), body: stack([compare, note({ text: missing(found.unread) })]) });
}
