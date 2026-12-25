import { escape, safeUrl } from './dom.js';
import { icon } from './icons.js';
import { plural } from './format.js';
import { disclosure, timeAt } from './ui.js';

/** The most points shown at once: a reviewer reads three things, not ten. */
export const shownPoints = 3;
const grave = new Set(['tripwire', 'tests_removed', 'secrets', 'off_brief', 'judge']);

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

function pointMarkup(point) {
  const said = [point.asked === false ? 'The task does not mention it.' : '', point.detail].filter(Boolean).join(' ');
  const rest = point.files - point.paths.length;
  const paths = point.paths.length ? `<p class="work-look-paths">${point.paths.map(fileMarkup).join(' ')}${rest > 0 ? ` <span class="meta">and ${plural(rest, 'more file')}</span>` : ''}</p>` : '';
  const tone = grave.has(point.kind) ? 'danger' : point.asked === false ? 'attention' : 'neutral';
  return `<li class="work-check" data-tone="${tone}"><span class="work-check-icon" aria-hidden="true">${icon(tone === 'neutral' ? 'eye' : 'alert')}</span><div class="work-check-main"><p class="work-check-title">${escape(point.title)}</p>${said ? `<p class="meta">${escape(said)}</p>` : ''}${paths}${where(point)}</div></li>`;
}

function readNote({ points, files, truncated }) {
  if (files === null) return points.length ? 'The changed files are not known yet, so this is only about how the agents worked.' : 'Which files changed is not known yet, so Unfold cannot say where to look first.';
  if (truncated) return `Unfold read the first ${plural(files, 'changed file')} of this change, not all of them.`;
  return points.length ? '' : `Unfold looked at the ${plural(files, 'changed file')} and at how the agents worked. Nothing stands out.`;
}

/** The files the points name, so that no other check repeats them. */
export const lookFirstFiles = entry => (entry?.data?.points ?? []).flatMap(point => point.paths.map(({ path }) => path));

/**
 * Where a reviewer should look before the rest of a change, for the decision box of a Work Item that waits for a review
 * or a merge (Unfold ADR 0082). Empty while it loads.
 * @param {{ data: object|null, error: object|null }|null|undefined} entry What `GET …/look-first` answered.
 * @param {{ id: string }} options `id` is the Work Item's, for the fold's element id.
 * @returns {string}
 */
export function lookFirstPart(entry, { id }) {
  if (entry?.error) return `<div class="work-decision-part"><p class="meta">Unfold could not work out where to look first. ${escape(entry.error.message)}</p></div>`;
  if (!entry?.data) return '';
  const { points } = entry.data;
  const list = shown => `<ul class="work-checklist">${shown.map(pointMarkup).join('')}</ul>`;
  const rest = points.slice(shownPoints);
  const more = rest.length ? disclosure({ summary: `${plural(rest.length, 'more thing')} to look at`, id: `work-look-more-${id}`, body: list(rest) }) : '';
  const note = readNote(entry.data);
  return `<div class="work-decision-part work-look-first" data-insight="work.look-first"><h4 class="overline">Look here first</h4>${points.length ? list(points.slice(0, shownPoints)) : ''}${more}${note ? `<p class="meta">${escape(note)}</p>` : ''}</div>`;
}
