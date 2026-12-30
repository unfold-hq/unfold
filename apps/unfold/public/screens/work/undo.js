import { button, cluster, note, stack } from '../../components/index.js';
import { safeUrl } from '../../core/dom.js';
import { mergedChange } from '../../core/undo.js';
import { outLink } from './parts.js';

const revertButtonOn = Object.freeze({ gitlab: 'GitLab', github: 'GitHub' });

/** Names the pull request that took a merged change out again, with a link where the change's own link gives the address. */
export function revertLink(detail) {
  const number = detail.revertedBy?.number;
  if (!Number.isInteger(number)) return 'a later pull request';
  const { pullRequest } = detail.item;
  const own = safeUrl(pullRequest?.url) ?? '';
  const label = `pull request #${number}`;
  return own.endsWith(`/${pullRequest?.number}`) ? outLink(own.replace(/\d+$/, String(number)), label) : label;
}

/** The offer to take out a change that went in and was wrong after all; empty when nothing was merged. */
export function undoOffer(detail) {
  const change = mergedChange(detail);
  if (!change) return '';
  const forge = revertButtonOn[change.forge];
  const quicker = forge && change.url ? ` May you merge there yourself? Then <strong>Revert</strong> on ${outLink(change.url, `pull request #${change.number} in ${forge}`)} is quicker.` : '';
  return stack([
    note({ html: `Wrong after all? Agents can take this change out again and keep what was merged later. You review it before it goes in.${quicker}` }),
    cluster([button({ label: 'Undo this change', icon: 'undo', size: 'sm', action: 'work-undo' })]),
  ], { gap: 'sm' });
}
