import { escape } from './dom.js';
import { relative } from './format.js';
import { icon } from './icons.js';
import { finishedByItsPerson, ownWorkOf, ownWorkStage, ownWorkWords, turnSentence, whoDoesIt } from './own-work.js';
import { button, card, count, listRow, timeAgo } from './ui.js';

/** The button that opens the "I do this myself" dialog for a Work Item. */
export const ownWorkButton = (item, options = {}) => button({ label: 'I’ll do this myself', icon: 'user', size: 'sm', action: 'own-work-open', data: { id: item.id }, ...options });

const reads = own => own.canReview ? 'Ploeg can read it for you: the findings come as a comment on the pull request, and the film and the result per requirement are made too. That uses the Team’s model budget.' : 'This Team has nobody who reads a pull request.';

function bodyOf(item, own, approved) {
  const stage = ownWorkStage(item);
  if (stage === 'working') return own.mine
    ? `No agent works on this. Push the branch and open a pull request: Ploeg finds it by itself${own.reviewWhenOpened ? ' and reads it once it is no draft' : ''}.`
    : 'No agent works on this and nobody waits for you. To go on without them, assign the task to Ploeg or cancel the Work Item.';
  if (stage === 'reading' && approved) return 'Ploeg’s reader approved it. CI still has to finish on this pull request.';
  if (stage === 'reading') return own.mine ? 'The findings come as a comment on the pull request. No agent changes your branch.' : 'No agent changes their branch.';
  if (stage === 'turn') return own.mine ? 'Push to the same branch, then have it read again. Or merge it as it is: that finishes the Work Item.' : `${turnSentence(item)} Nobody waits for you.`;
  if (approved) return own.mine ? 'Ploeg’s reader approved it. Merging finishes the Work Item.' : 'Ploeg’s reader approved it. Look at the change yourself before you merge.';
  return own.mine ? `Merging finishes the Work Item. ${reads(own)}` : 'No agent made this change. Look at it and merge it, or ask for changes on the pull request.';
}

const commandButton = (item, command, options) => button({ size: 'sm', action: 'own-work-command', data: { id: item.id, command }, ...options });

function commands(item, own, { busy }) {
  if (!own.mine) return [];
  const stage = ownWorkStage(item);
  if (stage === 'reading') return [];
  const parts = [];
  if (own.canReview && (stage === 'open' || stage === 'turn')) parts.push(commandButton(item, 'review', { label: own.reviewRequestedAt ? 'Have it read again' : 'Have Ploeg read it', icon: 'eye', variant: 'secondary', disabled: busy, busy }));
  parts.push(button({ label: stage === 'working' ? 'Name the pull request' : 'Use another pull request', icon: 'pull-request', size: 'sm', action: 'own-work-name', data: { id: item.id }, disabled: busy }));
  parts.push(button({ label: 'Let agents finish it', icon: 'bot', size: 'sm', action: 'own-work-hand-over', data: { id: item.id }, disabled: busy }));
  if (stage !== 'open') parts.push(commandButton(item, 'finish', { label: 'It is done', icon: 'check', disabled: busy }));
  return parts;
}

/**
 * The panel of a Work Item a person does themselves: whose turn it is, the branch and the pull request, and for that
 * person what they can ask of Ploeg. Empty when nobody does it. `approved` says that Ploeg's reader approved the pull
 * request, and `failure` is the last refusal in this browser.
 * @param {{ item: any }} detail
 * @param {{ busy?: boolean, failure?: string, approved?: boolean }} [options]
 */
export function ownWorkMarkup({ item }, { busy = false, failure = '', approved = false } = {}) {
  const own = ownWorkOf(item);
  if (!own) return '';
  const { tone, glyph } = ownWorkWords(item);
  const pull = own.pullRequest;
  const facts = [
    `<span>Branch <code class="mono" data-private>${escape(own.branch)}</code> ${button({ label: 'Copy', icon: 'copy', size: 'sm', variant: 'ghost', action: 'work-copy-command', data: { value: own.branch } })}</span>`,
    pull ? `<span><a class="work-inline-link" href="${escape(pull.url)}" target="_blank" rel="noopener noreferrer">${icon('pull-request')}Pull request #${escape(pull.number)}${icon('external')}<span class="sr-only"> (opens in a new tab)</span></a></span>` : '',
    `<span class="meta">${own.mine ? 'You started' : 'Started'} ${timeAgo(own.startedAt)}</span>`,
  ].filter(Boolean);
  const actions = commands(item, own, { busy });
  const failed = failure ? `<p class="own-work-error" role="alert">${escape(failure)}</p>` : '';
  const body = `<div class="work-decision-part"><p class="work-decision-sentence">${escape(bodyOf(item, own, approved))}</p><p class="own-work-facts">${facts.join('')}</p>${actions.length ? `<div class="work-decision-actions">${actions.join('')}</div>` : ''}${failed}</div>`;
  return card({ id: 'work-own', region: true, title: own.mine ? 'Your own work' : `Work of ${own.name}`, icon: glyph, tone, level: 3, body });
}

/** One line for a Work Item somebody did themselves and that ended or went to the agents since; '' otherwise. */
export function ownWorkHistory(item) {
  const own = item?.ownWork;
  if (!own || ownWorkOf(item)) return '';
  if (own.handedOverAt) return `<p class="meta own-work-history">${escape(`${whoDoesIt(own)} worked on this ${own.mine ? 'yourself' : 'themselves'} first. Agents took over`)} ${timeAgo(own.handedOverAt)}.</p>`;
  return finishedByItsPerson(item) ? `<p class="meta own-work-history">${escape(`${whoDoesIt(own)} did this ${own.mine ? 'yourself' : 'themselves'}.`)}</p>` : '';
}

function ownRow(item, now) {
  const { chip, tone, glyph } = ownWorkWords(item);
  const own = item.ownWork;
  const pull = own.pullRequest;
  const facts = [chip, item.target ? `${item.target.owner}/${item.target.repo}` : '', `started ${relative(Date.parse(own.startedAt), now)}`].filter(Boolean).map(text => `<span>${escape(text)}</span>`).join('<span class="dot" aria-hidden="true">·</span>');
  const link = pull ? button({ label: 'Pull request', icon: 'pull-request', size: 'sm', variant: 'ghost', href: pull.url, external: true, ariaLabel: `Open the pull request for “${item.title}” (opens in a new tab)` }) : '';
  return `<li class="now-item">${listRow({ href: `#work/${encodeURIComponent(item.id)}`, title: item.title || `Work Item ${item.id}`, meta: facts, lead: icon(glyph), tone })}${link ? `<div class="now-item-actions">${link}</div>` : ''}</li>`;
}

/** The card on Now with the work the reader does themselves, the latest started first; '' when there is none. */
export function ownWorkCard(items, now = Date.now()) {
  const mine = (Array.isArray(items) ? items : []).filter(item => ownWorkOf(item)?.mine).sort((a, b) => b.ownWork.startedAt.localeCompare(a.ownWork.startedAt));
  if (!mine.length) return '';
  return `<section class="card flush now-card now-own-work" aria-labelledby="now-own-work-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="now-own-work-title">You’re on it${count(mine.length)}</h2></div></header><div class="card-body"><p class="now-group-hint">Work you do yourself. No agent is on it.</p><ul class="list now-list" aria-labelledby="now-own-work-title">${mine.map(item => ownRow(item, now)).join('')}</ul></div></section>`;
}
