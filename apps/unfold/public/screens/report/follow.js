import { escape } from '../../core/dom.js';
import { plural } from '../../core/format.js';
import { claudeCodePrompt, stageLooks } from '../../core/report-looks.js';
import { screenshotUrl } from '../../core/report-desk.js';
import { badge, button, cluster, controlRow, dialogFrame, emptyState, field, form, message, messageList, note, openRow, pictures, row, rows, section, skeleton, stack, timeAgo } from '../../core/ui.js';

const link = (url, text) => `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(text)}</a>`;

/** What a tracker calls an issue or a pull request, such as `acme/app#12`, or '' for an address without a number. */
export function issueReference(url) {
  const match = url ? /\/([^/]+\/[^/]+)\/(?:issues|pulls)\/(\d+)$/.exec(url) : null;
  return match ? `${match[1]}#${match[2]}` : '';
}

function proof(report) {
  const { work, fix, release, joined, others } = report;
  return [
    work ? `became <a href="#work/${encodeURIComponent(work.id)}">Work Item ${escape(work.id)}</a>` : '',
    fix ? `${fix.merged ? 'Fixed by' : 'Fix in'} ${fix.url ? link(fix.url, issueReference(fix.url) || `#${fix.number}`) : `#${escape(fix.number)}`}` : '',
    release ? `${release.live ? 'live in' : 'coming in'} ${release.url ? link(release.url, release.tag) : escape(release.tag)}` : '',
    joined ? 'you joined this report' : '',
    others ? `${plural(others, 'other person', 'other people')} hit this too` : '',
  ].filter(Boolean);
}

const copyForClaudeCode = report => button({ label: 'Copy for Claude Code', icon: 'copy', size: 'sm', action: 'report-copy-prompt', data: { prompt: claudeCodePrompt(report) } });

const asksBack = ({ stage, here }) => stage === 'needs-info' || stage === 'replied' || here && stage === 'fix-merged';

function replyForm({ id, here, reopens, stage }) {
  const ended = here && stage === 'fix-merged', missing = ended || reopens;
  return form({
    name: 'report-reply', data: { id, ...(reopens ? { reopen: true } : {}) }, novalidate: true,
    fields: field({
      id: `report-reply-${id}`, name: 'text', type: 'textarea', rows: 3, maxlength: 4000, placeholder: missing ? 'What is still missing?' : 'What else should the team know?',
      label: ended ? 'Is it not there yet?' : reopens ? 'Not fixed for you?' : stage === 'needs-info' || stage === 'replied' ? 'Answer the team' : 'Reply or add details',
      hint: here ? 'The administrators of this Unfold read it.' : reopens ? 'Opens the issue again, with your words under your name.' : 'Posted on the issue under your name.',
    }),
    actions: button({ label: reopens ? 'Send and open again' : 'Send', icon: 'send', size: 'sm', type: 'submit' }),
  });
}

function conversation({ comments = [] }) {
  return comments.length ? messageList(comments.slice(-2).map(comment => message({ own: comment.mine, who: comment.mine ? 'You' : comment.author, time: timeAgo(comment.at), text: comment.text })), { label: 'Latest answers' }) : '';
}

function follow(report, startable) {
  const { id, stage, here, status, url, closed, work, elsewhere } = report, facts = proof(report), idle = !work || work.ended, filed = status === 'filed';
  const ended = here && stage === 'fix-merged', settles = here && !closed && (ended || idle);
  return stack([
    facts.length ? `<p class="row-meta">${facts.map(fact => `<span>${fact}</span>`).join('')}</p>` : '',
    report.screenshot ? pictures([{ src: screenshotUrl(id), alt: 'Your picture, with your marks', opens: 'Open your picture at full size' }]) : '',
    conversation(report),
    cluster([
      settles ? button({ label: ended ? 'Yes, it is there' : 'No longer needed', icon: 'check', size: 'sm', action: 'report-settle', data: { id } }) : '',
      report.route && (stage === 'shipped' || settles && ended) ? button({ label: 'Open the page', icon: 'eye', size: 'sm', href: report.route }) : '',
      startable && filed && !closed && idle ? button({ label: 'Start work on this', icon: 'plus', size: 'sm', action: 'report-start', data: { id } }) : '',
      url && !elsewhere ? button({ label: 'Open issue', size: 'sm', href: url, external: true }) : '', copyForClaudeCode(report),
    ]),
    elsewhere ? note({ html: `Reports go to another place now, and this one stayed behind. ${link(url, 'Open it there')} to read on or reply.` }) : '',
    !elsewhere && (here || filed && url) ? replyForm(report) : '',
  ], { gap: 'md' });
}

const standsBadge = ({ stage, words }) => {
  const [glyph, tone] = stageLooks[stage] ?? stageLooks.kept;
  return badge({ tone, glyph, label: words, size: 'sm' });
};

/**
 * One of the person's reports as the window with their reports shows it: a line with where it stands, which opens in
 * place to the proof (the Work Item it became, the pull request, the release that carries it, how many others hit it),
 * their marked-up picture, the team's latest words and a box whose words land on the issue or, without a tracker, with
 * the administrators of this Unfold. It stands open when it asks the person something, such as whether the thing is
 * there now that its work ended.
 * @param {Record<string, any>} report
 * @param {{ open?: boolean, startable?: boolean }} [options] With `startable` a report in a tracker that no agent has yet can become work.
 * @returns {string}
 */
export function followRow(report, { open = asksBack(report), startable = false } = {}) {
  return openRow({
    id: `report-follow-${report.id}`, title: report.title, level: 3, unread: report.unread, open,
    badge: standsBadge(report), time: timeAgo(report.createdAt), body: follow(report, startable),
  });
}

/** The person's own reports with what happened to each, or how it works when they have none. `chosen` is the id of the report a notice led to. */
export function followList(reports, { chosen = '', startable = false } = {}) {
  if (!reports.length) return emptyState({ icon: 'flag', title: 'You have not reported anything yet', body: '<p>When you do, you follow it here: the answers, the work and whether it is there.</p>' });
  return `${rows(reports.map(report => followRow(report, { startable, open: chosen ? report.id === chosen : asksBack(report) })), { label: 'Your reports' })}<div data-report-offer></div>`;
}

/** The window with the person's own reports. The view fills `[data-report-mine]`. */
export function mineWindow() {
  return dialogFrame({
    title: 'Your reports', titleId: 'report-title', body: `<div data-report-mine aria-live="polite">${skeleton({ variant: 'list', rows: 3 })}</div>`,
    actions: button({ label: 'Report a new problem', icon: 'flag', action: 'report-new' }),
  });
}

/**
 * The offer to somebody who follows their own reports to be told about them, so they need not come back to look: `push`
 * turns it on in this browser, `settings` opens the Notifications page. Empty when there is nothing to offer. `refused`
 * says that this browser tried and could not, `accepted` that it did.
 * @param {'push' | 'settings' | null} kind
 * @param {{ refused?: boolean, accepted?: boolean }} [options]
 */
export function reportOffer(kind, { refused = false, accepted = false } = {}) {
  if (accepted) return note({ icon: 'check-circle', text: 'You get a message in this browser. Change it under Settings › Notifications.' });
  if (!kind) return '';
  const control = kind === 'push'
    ? button({ label: 'Tell me here', icon: 'bell', size: 'sm', action: 'report-tell' })
    : button({ label: 'Choose how', icon: 'bell', size: 'sm', action: 'report-tell-settings' });
  return rows([controlRow({
    id: 'report-offer', label: 'Get a message about your reports', control,
    hint: refused ? 'This browser cannot get messages now. Another browser, your phone or a chat app may.' : 'When a report is answered or done, also when Unfold is closed.',
  })], { framed: true });
}

/** What the person sees after sending: that it arrived and where, and what they can do with it now. */
export function sentWindow(outcome) {
  const { id, url, status, joined, others, message: said, acknowledgement } = outcome, filed = status === 'filed' && url;
  const place = filed ? link(url, issueReference(url) || 'the filed report') : '';
  const words = !filed ? escape(said || 'Unfold kept the report.')
    : joined ? `Added to ${place} as a comment.${others ? ` ${plural(others, 'other person', 'other people')} hit it before you.` : ''} You hear here when it is fixed.`
      : `Filed as ${place}. Unfold tells you here when the team answers or fixes it.`;
  return dialogFrame({
    title: !filed ? 'Thanks, it’s saved' : joined ? 'Thanks, you’re on it too' : 'Thanks, it’s filed', titleId: 'report-title', subtitleHtml: `<span role="status">${words}</span>`, data: { reportSent: true },
    body: stack([
      acknowledgement ? `<p class="prose">${escape(acknowledgement)}</p>` : '',
      id ? rows([controlRow({ id: 'report-claude', label: 'Make the change yourself', hint: 'Paste it in your own Claude Code. It reads this report and your marks through Unfold’s tools.', control: copyForClaudeCode({ id }) })], { framed: true }) : '',
      '<div data-report-offer></div>', '<div data-report-recent></div>',
    ], { gap: 'lg' }),
    actions: [
      filed ? button({ label: 'Copy link', icon: 'copy', action: 'report-copy-link', data: { url } }) : '', filed ? button({ label: 'Open issue', href: url, external: true }) : '',
      button({ label: 'Done', variant: 'primary', action: 'close-dialog', autofocus: true }),
    ],
  });
}

/** The person's earlier reports under the one they just sent, or '' without any. */
export function earlierReports(reports, sent) {
  const earlier = reports.filter(report => report.id !== sent).slice(0, 3);
  if (!earlier.length) return '';
  return section({ id: 'report-recent', title: 'Your earlier reports', level: 3, body: rows(earlier.map(report => row({ title: report.title, href: report.url, external: true, unread: report.unread, badge: standsBadge(report), meta: proof(report), time: timeAgo(report.createdAt) }))), actions: button({ label: 'See all', ariaLabel: 'See all your reports', variant: 'ghost', size: 'sm', action: 'report-mine' }) });
}
