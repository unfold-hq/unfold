import { escape } from '../../core/dom.js';
import { timeHtml } from '../../core/format.js';
import { markdown } from '../../core/markdown.js';
import { routingWarning } from '../../core/reasons.js';
import { badge, button, dl, row, stack } from '../../core/ui.js';

const kinds = Object.freeze({ split: 'Split from its source', clarify: 'Clarification', discovered: 'Discovered work' });
const capital = text => text[0].toUpperCase() + text.slice(1).replaceAll('_', ' ');
const kindOf = entry => kinds[entry.createdKind] ?? (entry.createdKind ? capital(entry.createdKind) : 'Kind not reported');

/** Who proposed a Work Item, read from its Ploeg id (`run-<id>-<n>`), or its Team when the Run is not known. */
export function proposalCreator(item) {
  const match = /^run-(\d+)-\d+$/.exec(String(item?.externalId ?? ''));
  return match ? `An agent in Run ${match[1]}` : `An agent of the ${item?.team || 'unknown'} Team`;
}

/** Where a proposal would run in words, and what to fix first when Ploeg cannot route it. */
export function repositoryOf(entry) {
  const { target } = entry;
  if (target?.owner && target.repo) return { name: `${target.owner}/${target.repo}`, missing: '' };
  const warning = routingWarning({ ...entry, target: target ?? null });
  return warning ? { name: warning.chip, missing: warning.sentence } : { name: 'Not reported', missing: '' };
}

const briefOf = entry => String(entry.descriptionMarkdown ?? entry.description ?? '').trim();
const plainWords = text => text.replace(/^#{1,6}\s+.*$/gm, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`>]|(?<!\w)_+|_+(?!\w)/g, '').replace(/^\s*[-+]\s+/gm, '').replace(/\s+/g, ' ').trim();

function firstWords(entry) {
  const text = plainWords(briefOf(entry));
  if (!text) return '';
  const [sentence] = text.split(/(?<=[.!?])\s+/);
  return sentence.length <= 220 ? sentence : `${sentence.slice(0, sentence.lastIndexOf(' ', 200))} …`;
}

function details(entry) {
  const brief = briefOf(entry), { name, missing } = repositoryOf(entry);
  return stack([brief ? `<div data-private class="prose">${markdown(brief)}</div>` : '<p>No brief reported.</p>', dl([
    ['Found while working on', entry.sourceWorkItemId ? `<a href="#work/${encodeURIComponent(entry.sourceWorkItemId)}">${escape(entry.sourceTitle || `Work Item ${entry.sourceWorkItemId}`)}</a>` : 'Source Work Item not reported'],
    ['Proposed by', escape(proposalCreator(entry))], ['Repository', escape(missing ? `${name}. ${missing}` : name)], ['Pays for it', `The ${escape(entry.team || 'unknown')} Team’s budget`],
  ], { rows: true })]);
}

/**
 * One proposal: what an agent suggests, why in one sentence, and the answer a person can give. It opens into the whole
 * brief and where it came from.
 * @param {object} entry
 * @param {{ approveAction?: string, rejectAction?: string, expandAction?: string, open?: boolean, busy?: string|false, size?: 'sm'|'md', now?: number }} [options] What the buttons run; left out for somebody who may not decide.
 */
export function proposalRow(entry, { approveAction, rejectAction, expandAction, open = false, busy = false, size = 'sm', now = Date.now() } = {}) {
  const id = String(entry.id), title = entry.title || `Work Item ${id}`, titleId = `proposal-${id}-title`, waits = Boolean(busy), { missing } = repositoryOf(entry);
  const answer = (name, options) => button({ id: `${name}-${id}`, action: name, data: { id }, size, disabled: waits, ariaLabel: `${options.label}: ${title}`, ...options });
  return row({
    id: `proposal-${id}`, title, titleId, href: `#work/${encodeURIComponent(id)}`, icon: 'proposed',
    badge: entry.ready === false ? badge({ tone: 'attention', label: 'Needs refinement', title: 'It needs refining before a worker can pick it up.', size: 'sm' }) : missing ? badge({ tone: 'attention', label: 'Not routed', title: missing, size: 'sm' }) : '',
    textHtml: firstWords(entry) ? `<span data-private>${escape(firstWords(entry))}</span>` : '',
    meta: [escape(entry.team ?? ''), escape(kindOf(entry)), escape(entry.sourceTitle ? `found while working on “${entry.sourceTitle}”` : '')], time: timeHtml(entry.createdAt, { now }),
    controls: approveAction ? [rejectAction ? answer(rejectAction, { label: 'Reject', variant: 'ghost' }) : '', answer(approveAction, { label: 'Approve', icon: 'check', busy: busy === entry.id })] : '',
    expand: expandAction ? { action: expandAction, data: { id }, label: `The whole proposal: ${title}` } : undefined, open, more: open ? details(entry) : '',
  });
}
