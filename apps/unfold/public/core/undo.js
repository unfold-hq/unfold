import { escape, safeUrl } from './dom.js';
import { button } from './ui.js';

const revertButtonOn = Object.freeze({ gitlab: 'GitLab', github: 'GitHub' });
const oneLine = text => String(text ?? '').replace(/\s+/g, ' ').trim();

/**
 * The pull request of a merged Work Item that a person can have undone, or null: nothing was merged, or the forge names
 * no number for it.
 * @param {object | null | undefined} detail a Work Item's detail
 * @returns {{ number: number, url: string, base: string, mergedOn: string, forge: string } | null}
 */
export function mergedChange(detail) {
  const { state, pullRequest, target } = detail?.item ?? {};
  if (state !== 'done' || !pullRequest?.mergedAt || !Number.isInteger(pullRequest.number)) return null;
  return { number: pullRequest.number, url: safeUrl(pullRequest.url) ?? '', base: pullRequest.baseBranch || target?.baseBranch || '', mergedOn: String(pullRequest.mergedAt).slice(0, 10), forge: target?.forge ?? '' };
}

/**
 * The Start work draft that undoes a merged change: in the same Team and repository, with a first line for the person to
 * say why. It keeps what was merged later, and asks for the words by which Ploeg and the forge recognise a revert.
 * @param {object} detail
 * @returns {{ title: string, brief: string, team: string, repository: string, baseBranch: string } | null}
 */
export function undoStart(detail) {
  const change = mergedChange(detail);
  if (!change) return null;
  const { title, team, target } = detail.item;
  const name = oneLine(title).slice(0, 160);
  const into = change.base || 'its base branch';
  const reference = change.forge === 'gitlab' ? `This reverts merge request !${change.number}.` : `Reverts #${change.number}.`;
  const brief = `Why it has to go: 

Take the change of pull request #${change.number} (“${name}”, merged into ${into} on ${change.mergedOn}) out of ${into} again. Do it with \`git revert\` (with \`-m 1\` when it is a merge commit), not by bringing back older files, so that everything merged after it stays. When later work needs a part of it, keep that part and name it in your report.

Start the title of the new pull request with “Revert”, and write “${reference}” in its description.

Done when:
- ${into} does again what it did before that pull request
- what was merged later still works, and the tests pass`;
  return { title: `Undo: ${name}`, brief, team, repository: target?.owner && target?.repo ? `${target.owner}/${target.repo}` : '', baseBranch: target?.baseBranch ?? '' };
}

/**
 * The number of the pull request in the same repository that a task asks to undo, read from the words `undoStart` puts in
 * it and forges use themselves, or null.
 * @param {string | null | undefined} task
 * @returns {number | null}
 */
export function undoneNumber(task) {
  const match = /\b(?:reverts #|this reverts merge request !)([1-9]\d{0,8})\b/i.exec(String(task ?? ''));
  return match ? Number(match[1]) : null;
}

const outLink = (url, label) => `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer" data-link-out="pr">${label}<span class="sr-only"> (opens in a new tab)</span></a>`;

/** The address of pull request `number` in the repository of another pull request, or nothing when that one's address does not end in its number. */
export function besideUrl(pullRequest, number) {
  const own = safeUrl(pullRequest?.url) ?? '';
  return own.endsWith(`/${pullRequest?.number}`) ? own.replace(/\d+$/, String(number)) : '';
}

/** Names the pull request that took a merged change out again, with a link where the change's own link gives the address. */
export function revertLink(detail) {
  const number = detail.revertedBy?.number;
  if (!Number.isInteger(number)) return 'a later pull request';
  const label = `pull request #${number}`;
  const url = besideUrl(detail.item.pullRequest, number);
  return url ? outLink(url, label) : label;
}

/** The Done box's offer to take out a change that went in and was wrong after all; empty when nothing was merged. */
export function undoOffer(detail) {
  const change = mergedChange(detail);
  if (!change) return '';
  const forge = revertButtonOn[change.forge];
  const quicker = forge && change.url ? ` May you merge there yourself? Then <strong>Revert</strong> on ${outLink(change.url, `pull request #${change.number} in ${forge}`)} is quicker.` : '';
  return `<div class="work-undo"><p><strong>Wrong after all?</strong> Agents can take this change out again and keep what was merged later. You review it before it goes in.${quicker}</p>${button({ label: 'Undo this change', icon: 'undo', variant: 'secondary', size: 'sm', action: 'work-undo' })}</div>`;
}
