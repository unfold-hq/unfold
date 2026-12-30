import { escape, safeUrl } from '../../core/dom.js';
import { trackerName } from '../../core/trackers.js';
import { icon } from '../../core/icons.js';
import * as ui from '../../core/ui.js';

export function linkButton({ href, label, glyph, variant = 'secondary', linkOut, size }) {
  return ui.button({ label, icon: glyph, variant, size, href, external: true, data: linkOut ? { linkOut } : {} });
}

/** The tracker task's address, never for a Work Item registered in an Unfold session, whose address is its repository. */
function taskLink(item) {
  return item.provider === 'manual' ? '' : safeUrl(item.url);
}

export function trackerTarget(item, model) {
  const task = taskLink(item);
  const root = task ? '' : safeUrl(model.trackerUrl);
  const name = trackerName(item.provider);
  return { href: task || root, label: task || !root ? `Open the task in ${name || 'its tracker'}` : `Open ${name || 'the tracker'}` };
}

export function quote(text, at, who = 'Ploeg') {
  return `<blockquote class="work-quote"><p>${escape(`“${text}”`)}</p><footer class="meta">${escape(who)}${at ? ` · ${ui.timeAgo(at)}` : ''}</footer></blockquote>`;
}

export function runJump(run, label = 'Show this Run') {
  return `<button type="button" class="button ghost xs work-jump" data-action="work-run" data-id="${escape(run.id)}">${escape(label)}${icon('arrow')}</button>`;
}

function stepBody(entry) {
  return `${entry.text ? `<p>${entry.text}</p>` : ''}${entry.actions.length ? `<div class="work-step-actions">${entry.actions.join('')}</div>` : ''}${entry.note ? `<p class="meta work-step-note">${entry.note}</p>` : ''}`;
}

export function steps(entries) {
  return `<ol class="work-steps">${entries.map(entry => `<li>${stepBody(entry)}</li>`).join('')}</ol>`;
}

export function whatYouCanDo(body, title = 'What you can do') {
  return `<div class="work-decision-part"><h4 class="overline">${escape(title)}</h4>${body}</div>`;
}

export function waysBesideAnswering(entries) {
  return entries.length ? whatYouCanDo(entries.length === 1 ? stepBody(entries[0]) : steps(entries), 'Instead of answering here') : '';
}

export const reasonLinks = {
  fix_round_cap_reached: 'pr',
  pull_request_closed: 'pr',
  run_stuck: 'tracker',
  plan_exhausted: 'tracker',
  nothing_changed: 'tracker',
  merged_untracked: 'tracker',
};

export const openInButton = (options = {}) => ui.button({ label: 'Open in…', icon: 'branch', action: 'work-checkout', ...options });
