import { button, cluster, disclosure, note, row, rows, section, stack, timeAt } from '../../components/index.js';
import { siblingRequest } from '../../core/change-request.js';
import { escape, safeUrl } from '../../core/dom.js';
import { plural } from '../../core/format.js';
import { shownPoints } from '../../core/look-first.js';
import { outLink, runJump } from './parts.js';

const grave = new Set(['empty', 'tripwire', 'tests_removed', 'secrets', 'off_brief', 'judge']);
const attentive = new Set(['later_merges', 'same_files', 'goes_after']);
const shownChanges = 3;

const toneOf = point => grave.has(point.kind) ? 'danger' : point.asked === false || attentive.has(point.kind) ? 'attention' : undefined;
const fileMark = ({ path, url }) => safeUrl(url) ? outLink(safeUrl(url), `<code>${escape(path)}</code>`) : `<code>${escape(path)}</code>`;

function requestLink(address, name) {
  const href = safeUrl(address);
  return href ? outLink(href, escape(name)) : escape(name);
}

function changeRow({ workItemId, title, number, says, url }, address) {
  const said = says ? `<span class="sr-only">The agent says: </span><span data-private>${escape(`“${says}”`)}</span>` : '';
  if (workItemId) return row({ title, titleHtml: `<span data-private>${escape(title)}</span>`, href: `#work/${encodeURIComponent(workItemId)}`, textHtml: said, meta: [escape(siblingRequest(address, number).name)] });
  return row({ titleHtml: requestLink(url, siblingRequest(url || address, number).title), textHtml: said });
}

function changeRows(changes = [], address = '') {
  if (!changes.length) return '';
  const rest = changes.length - shownChanges;
  return `${rows(changes.slice(0, shownChanges).map(change => changeRow(change, address)))}${rest > 0 ? note({ text: `And ${plural(rest, 'more change')}.` }) : ''}`;
}

function pointRow(point, { sendBackId, address }) {
  const tone = toneOf(point);
  const rest = point.files - point.paths.length;
  const files = point.paths.length ? `${point.paths.map(fileMark).join(' ')}${rest > 0 ? ` and ${plural(rest, 'more file')}` : ''}` : '';
  const who = [point.role, point.round ? `Round ${point.round}` : ''].filter(Boolean).join(', ');
  const nameThem = sendBackId && point.kind === 'later_merges' ? cluster([button({ label: `Send back and name ${point.changes.length === 1 ? 'it' : 'them'}`, icon: 'undo', size: 'sm', action: 'work-send-back-later', data: { id: sendBackId } })]) : '';
  return row({
    icon: tone ? 'alert' : 'eye', tone, title: point.title, text: [point.asked === false ? 'The task does not mention it.' : '', point.detail].filter(Boolean).join(' '),
    meta: [files, point.runId ? escape(who) : '', point.runId && point.at ? timeAt(point.at) : ''],
    extra: [changeRows(point.changes, address), nameThem].filter(Boolean),
    controls: point.runId ? runJump({ id: point.runId }, 'Open its log') : '',
  });
}

function readNote({ points, files, truncated }, byPerson) {
  if (files === null) return points.length ? `The changed files are not known yet${byPerson ? '' : ', so this is only about how the agents worked'}.` : 'Which files changed is not known yet, so Unfold cannot say where to look first.';
  if (truncated) return `Unfold read the first ${plural(files, 'changed file')} of this change, not all of them.`;
  return points.length ? '' : `Unfold looked at the ${plural(files, 'changed file')}${byPerson ? '' : ' and at how the agents worked'}. Nothing stands out.`;
}

/**
 * Where a reviewer should look before the rest of a change, for a Work Item that waits for a review or a merge
 * (Unfold ADR 0082). Empty while it loads.
 * @param {{ data: object|null, error: object|null }|null|undefined} entry What `GET …/look-first` answered.
 * @param {{ id: string, canSendBack?: boolean, address?: string, byPerson?: boolean }} options `id` is the Work Item's, for the fold's element id,
 *   `canSendBack` offers to send the work back with the names of the changes that went in later, and `address` is its
 *   own pull request, whose forge names the others. `byPerson` says that a person made the change, not agents.
 * @returns {string}
 */
export function lookFirstPart(entry, { id, canSendBack = false, address = '', byPerson = false }) {
  if (entry?.error) return section({ id: 'work-look-first', title: 'Look here first', level: 3, body: note({ text: `Unfold could not work out where to look first. ${entry.error.message}` }) });
  if (!entry?.data) return '';
  const { points } = entry.data;
  const drawn = points.map(point => pointRow(point, { sendBackId: canSendBack ? id : '', address }));
  const rest = drawn.slice(shownPoints);
  const words = readNote(entry.data, byPerson);
  return `<div data-insight="work.look-first">${section({ id: 'work-look-first', title: 'Look here first', level: 3, body: stack([
    rows(drawn.slice(0, shownPoints), { label: 'Where to look first', framed: true }),
    rest.length ? disclosure({ summary: `${plural(rest.length, 'more thing')} to look at`, id: `work-look-more-${id}`, body: rows(rest) }) : '',
    words ? note({ text: words }) : '',
  ]) })}</div>`;
}
