import { escape, safeUrl } from './dom.js';
import { icon } from './icons.js';
import { siblingRequest } from './change-request.js';
import { plural } from './format.js';
import { button, disclosure, timeAt } from './ui.js';

/** The most points shown at once: a reviewer reads three things, not ten. */
export const shownPoints = 3;
const grave = new Set(['empty', 'tripwire', 'tests_removed', 'secrets', 'off_brief', 'judge']);
const attentive = new Set(['later_merges', 'same_files', 'goes_after']);
const notable = point => point.asked === false || attentive.has(point.kind);

function where(point) {
  if (!point.runId) return '';
  const who = [point.role, point.round ? `Round ${point.round}` : ''].filter(Boolean).join(', ');
  return `<p class="meta">${[escape(who), point.at ? timeAt(point.at) : ''].filter(Boolean).join(' · ')} <button type="button" class="button ghost xs work-jump" data-action="work-run" data-id="${escape(point.runId)}">Open its log${icon('arrow')}</button></p>`;
}

function fileMarkup({ path, url }) {
  const name = `<code>${escape(path)}</code>`;
  const href = safeUrl(url);
  return href ? `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer" data-link-out="pr">${name}${icon('external')}<span class="sr-only"> (opens in the pull request, in a new tab)</span></a>` : name;
}

const shownChanges = 3;

function requestLink(address, name) {
  const href = safeUrl(address);
  return href ? `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer" data-link-out="pr">${escape(name)}${icon('external')}<span class="sr-only"> (opens in a new tab)</span></a>` : escape(name);
}

function changesMarkup(changes = [], address = '') {
  if (!changes.length) return '';
  const rest = changes.length - shownChanges;
  return `<ul class="work-look-changes">${changes.slice(0, shownChanges).map(({ workItemId, title, number, says, url }) => `<li>${workItemId ? `<a href="#work/${encodeURIComponent(workItemId)}" data-private>${escape(title)}</a> <span class="meta">${escape(siblingRequest(address, number).name)}</span>` : requestLink(url, siblingRequest(url || address, number).title)}${says ? `<p class="meta"><span class="sr-only">The agent says: </span><span data-private>${escape(`“${says}”`)}</span></p>` : ''}</li>`).join('')}</ul>${rest > 0 ? `<p class="meta">and ${plural(rest, 'more change')}</p>` : ''}`;
}

/** The later changes the answer names, or an empty list. */
export const laterChanges = entry => (entry?.data?.points ?? []).find(point => point.kind === 'later_merges')?.changes ?? [];

/** What a person sends back with when other changes went in after the agents finished: it names them, for the agents to read. */
export function laterChangesNote(changes) {
  const named = changes.map(({ title, number }) => `“${title.replace(/\s+/g, ' ').trim().slice(0, 120)}” (pull request #${number})`).join(', ');
  return `${changes.length === 1 ? 'This change' : 'These changes'} went in after you finished: ${named}. Bring this pull request up to date with the branch it goes into, check that everything still works together the way each task asks, and repair what does not fit.`;
}

const nameThem = (point, id) => point.kind === 'later_merges' ? `<div class="work-decision-actions">${button({ label: `Send back and name ${point.changes.length === 1 ? 'it' : 'them'}`, icon: 'undo', variant: 'secondary', size: 'sm', action: 'work-send-back-later', data: { id } })}</div>` : '';

function pointMarkup(point, sendBackId, address) {
  const said = [point.asked === false ? 'The task does not mention it.' : '', point.detail].filter(Boolean).join(' ');
  const rest = point.files - point.paths.length;
  const paths = point.paths.length ? `<p class="work-look-paths">${point.paths.map(fileMarkup).join(' ')}${rest > 0 ? ` <span class="meta">and ${plural(rest, 'more file')}</span>` : ''}</p>` : '';
  const tone = grave.has(point.kind) ? 'danger' : notable(point) ? 'attention' : 'neutral';
  return `<li class="work-check" data-tone="${tone}"><span class="work-check-icon" aria-hidden="true">${icon(tone === 'neutral' ? 'eye' : 'alert')}</span><div class="work-check-main"><p class="work-check-title">${escape(point.title)}</p>${said ? `<p class="meta">${escape(said)}</p>` : ''}${changesMarkup(point.changes, address)}${paths}${where(point)}${sendBackId ? nameThem(point, sendBackId) : ''}</div></li>`;
}

function readNote({ points, files, truncated }, byPerson) {
  if (files === null) return points.length ? `The changed files are not known yet${byPerson ? '' : ', so this is only about how the agents worked'}.` : 'Which files changed is not known yet, so Unfold cannot say where to look first.';
  if (truncated) return `Unfold read the first ${plural(files, 'changed file')} of this change, not all of them.`;
  return points.length ? '' : `Unfold looked at the ${plural(files, 'changed file')}${byPerson ? '' : ' and at how the agents worked'}. Nothing stands out.`;
}

/** What a reviewer reads before the merge when Ploeg found that the change fits beside every open change, or null. */
export function fitsWords(entry) {
  const fits = entry?.data?.fits;
  if (!fits) return null;
  const changedFor = fits.changedFor ?? [];
  const changed = changedFor.length ? ` It first conflicted with ${changedFor.map(number => `#${number}`).join(', ')}, and the agent changed its own work until ${changedFor.length === 1 ? 'both' : 'all of them'} fit.` : '';
  return { title: 'Fits with the other open changes', detail: (fits.beside ? `Ploeg merged it on trial with ${fits.beside === 1 ? 'the other one' : `the ${fits.beside} others`} in the same files: they go in in any order.` : 'When it was delivered, no other open change was in the same files.') + changed };
}

/** Whether another open change has to go in before this one, because the two conflict. */
export const goesAfter = entry => (entry?.data?.points ?? []).some(point => point.kind === 'goes_after');

/** The files the points name, so that no other check repeats them. */
export const lookFirstFiles = entry => (entry?.data?.points ?? []).flatMap(point => point.paths.map(({ path }) => path));

/**
 * Where a reviewer should look before the rest of a change, for the decision box of a Work Item that waits for a review
 * or a merge (Unfold ADR 0082). Empty while it loads.
 * @param {{ data: object|null, error: object|null }|null|undefined} entry What `GET …/look-first` answered.
 * @param {{ id: string, canSendBack?: boolean, address?: string, byPerson?: boolean }} options `id` is the Work Item's, for the fold's element id,
 *   `canSendBack` offers to send the work back with the names of the changes that went in later, and `address` is its
 *   own pull request, whose forge names the others. `byPerson` says that a person made the change, not agents.
 * @returns {string}
 */
export function lookFirstPart(entry, { id, canSendBack = false, address = '', byPerson = false }) {
  if (entry?.error) return `<div class="work-decision-part"><p class="meta">Unfold could not work out where to look first. ${escape(entry.error.message)}</p></div>`;
  if (!entry?.data) return '';
  const { points } = entry.data;
  const list = shown => `<ul class="work-checklist">${shown.map(point => pointMarkup(point, canSendBack ? id : '', address)).join('')}</ul>`;
  const rest = points.slice(shownPoints);
  const more = rest.length ? disclosure({ summary: `${plural(rest.length, 'more thing')} to look at`, id: `work-look-more-${id}`, body: list(rest) }) : '';
  const note = readNote(entry.data, byPerson);
  return `<div class="work-decision-part work-look-first" data-insight="work.look-first"><h4 class="overline">Look here first</h4>${points.length ? list(points.slice(0, shownPoints)) : ''}${more}${note ? `<p class="meta">${escape(note)}</p>` : ''}</div>`;
}
