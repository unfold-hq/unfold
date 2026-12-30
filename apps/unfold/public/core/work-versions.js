import { escape, safeUrl } from './dom.js';
import { icon } from './icons.js';
import { dateTime, duration, listed, money, plural } from './format.js';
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

/** What the page of one of several versions says while nobody chose between them. */
export const choiceHeading = 'Choose the version to go on with';

/** The way from the top of the page to the comparison. */
export const compareVersionsButton = () => ui.button({ label: 'Compare the versions', icon: 'layers', variant: 'primary', action: 'work-section', data: { id: 'work-versions' } });

const overAlready = new Set(['done', 'withdrawn']);
const underway = new Set(['ingested', 'queued', 'leased']);
const agentsCount = count => `${count === 1 ? 'one agent' : `${count} agents`}`;

/**
 * How many agents built the task and how many still do, in one sentence.
 * @param {{ state: string }[]} [versions] The versions a Work Item detail names.
 * @returns {string}
 */
export function offeredVersions(versions = []) {
  const open = versions.filter(version => !overAlready.has(version.state));
  const busy = open.filter(version => underway.has(version.state)).length;
  const who = open.length > 1 ? agentsCount(open.length) : 'several agents';
  const told = `${who[0].toUpperCase()}${who.slice(1)} ${busy ? 'build' : 'built'} this task, each in its own way`;
  return busy ? `${told}, and ${agentsCount(busy)} still ${busy === 1 ? 'works' : 'work'} on it.` : `${told}.`;
}

function choice(version) {
  if (version.chosen && version.state !== 'withdrawn') return `Chosen by ${escape(version.chosen.by)}<small>${escape(dateTime(version.chosen.at))}</small>`;
  if (version.choosable) return ui.button({ label: 'Go on with this one', size: 'sm', action: 'work-choose-version', data: { id: version.workItemId } });
  if (!version.pullRequest) return `<span class="subtle">${stopped(version) ? 'It has no pull request' : 'Once it has a pull request'}</span>`;
  return '<span class="subtle">Not any more</span>';
}

const asksForChoice = versions => versions.some(version => version.choosable || version.chosen);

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
  ['Go on with', choice, asksForChoice],
];

const others = versions => versions.length > 2 ? 'others' : 'other';

function choiceAdvice(versions, canChoose) {
  const chosen = versions.find(version => version.chosen && !overAlready.has(version.state));
  if (chosen) return `This task goes on with the version of ${chosen.agent}.${versions.some(version => version.choosable) ? ' You can choose another one until it is merged.' : ''}`;
  const open = 'Each agent built this task by itself.';
  if (canChoose === false) return `${open} Whoever may change this work chooses the one to go on with.`;
  const ready = versions.filter(version => version.choosable).length, busy = versions.filter(version => underway.has(version.state)).length;
  if (!ready) return `${open} You choose the one to go on with once a version has a pull request.`;
  return `${open} Compare them and go on with one; Ploeg closes the ${others(versions)}.${busy ? ` You can choose now, or wait for ${busy === 1 ? 'the one that is' : 'those that are'} still being built.` : ''}`;
}

function advice({ versions, canChoose = null }) {
  const merger = versions.find(merged);
  if (merger && !versions.some(version => version.choosable)) return `The version of ${merger.agent} was merged.`;
  if (versions.every(version => overAlready.has(version.state)) && !versions.some(version => version.choosable)) return 'Each agent built this task by itself.';
  if (canChoose !== null) return choiceAdvice(versions, canChoose);
  return `Each agent built this task by itself. Merge the version you want, and Ploeg closes the ${others(versions)}.`;
}

const missing = unread => unread ? `<p class="versions-missing">${escape(plural(unread, 'more version'))} ${unread === 1 ? 'is' : 'are'} not shown. You cannot open ${unread === 1 ? 'it' : 'them'}, or Ploeg did not answer.</p>` : '';

/**
 * The versions of one task side by side: one column for each agent that built it, with what came of it, how long the
 * agents worked and what it cost, and the way to go on with one of them. Nothing for a task that one agent builds.
 * @param {{ versions: object[], canChoose?: boolean|null, unread: number, demo: boolean }|null} found What `/api/ploeg/work-items/:id/versions` answered.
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
  return `<section class="versions" id="work-versions" aria-labelledby="work-versions-title"><h2 id="work-versions-title">${escape(title)}</h2><p class="versions-advice">${escape(advice(found))}</p><div class="table-wrap versions-table" role="region" tabindex="0" aria-label="${escape(title)}"><table class="table"><caption class="sr-only">${escape(title)}, one column for each agent</caption><thead><tr><td></td>${head}</tr></thead><tbody>${rows}</tbody></table></div>${missing(found.unread)}</section>`;
}

/**
 * The question before a person goes on with one version: what becomes of its pull request, of the other versions and of
 * the task. Null when that version cannot be chosen any more.
 * @param {{ versions: object[] }|null} found
 * @param {string} id The version to go on with.
 * @returns {string|null}
 */
export function chooseVersionDialog(found, id) {
  const version = found?.versions.find(entry => entry.workItemId === String(id));
  if (!version?.choosable) return null;
  const request = changeRequest(version.pullRequest.url, version.pullRequest.number);
  const rest = found.versions.filter(entry => entry !== version && !overAlready.has(entry.state));
  const closing = rest.filter(entry => entry.pullRequest), working = rest.filter(entry => underway.has(entry.state));
  const lines = [
    `${request.title} ${version.state === 'withdrawn' ? 'opens again and ' : ''}is the one you review and merge.`,
    closing.length ? `Ploeg closes the ${request.noun}${closing.length > 1 ? 's' : ''} of ${listed(closing.map(entry => entry.agent))}. ${closing.length > 1 ? 'Their branches stay' : 'The branch stays'}.` : '',
    working.length ? `${listed(working.map(entry => entry.agent || 'The version that has not started'))} ${working.length > 1 ? 'stop' : 'stops'} working on this task.` : '',
    'What you say about the task from now on goes to this version.',
    'You can still choose another one until it is merged.',
  ].filter(Boolean);
  return ui.dialogFrame({
    form: 'work-choose-version', data: { id: version.workItemId }, title: `Go on with the version of ${version.agent}?`,
    body: `<ul>${lines.map(line => `<li>${escape(line)}</li>`).join('')}</ul>`,
    actions: [ui.button({ label: 'Not yet', action: 'close-dialog' }), ui.button({ label: 'Go on with this one', variant: 'primary', type: 'submit' })],
  });
}

/** What a person reads once Ploeg took the choice, and whether something is left for them to do. */
export function chosenNotice({ pullRequest }) {
  const request = changeRequest(pullRequest?.url, pullRequest?.number);
  return pullRequest?.ready ? { text: `${request.title} is the one to go on with, and it is ready for review.` } : { text: `${request.title} is the one to go on with, but it is still a draft. Mark it as ready ${request.at}.`, problem: true };
}
