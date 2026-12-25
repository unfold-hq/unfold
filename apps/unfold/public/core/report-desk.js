import { escape, safeUrl } from './dom.js';
import { icon } from './icons.js';
import { timeHtml } from './format.js';
import { stageLooks } from './report-looks.js';
import { badge, button, callout, count, disclosure, emptyState, listRow, section, skeleton } from './ui.js';

const kindWords = { broken: 'Something broke', confusing: 'Confusing', idea: 'Missing' };
const saidHeadings = { broken: 'What went wrong', confusing: 'What was confusing', idea: 'Expected here' };
const impactLooks = { blocks: ['Blocks them', 'danger'], slows: ['Slows them down', 'attention'], minor: ['Small thing', 'neutral'] };

/** The address of a report's marked-up screenshot. */
export const screenshotUrl = id => `/api/reports/${encodeURIComponent(id)}/screenshot`;

const placeNames = { 'take-on': 'Take on' };

/** What a person calls the page a report was made on, such as `Work Item 42` for `#work/42`. */
export function placeName(route) {
  const [area = '', ...rest] = String(route).replace(/^#/, '').split('?')[0].split('/');
  if (area === 'work' && rest[0]) return `Work Item ${rest[0]}`;
  const named = placeNames[area] ?? area.charAt(0).toUpperCase() + area.slice(1);
  return rest.length ? `${named}: ${rest.join(' ').replace(/-/g, ' ')}` : named || 'Now';
}

const reportHref = id => `#reports/${encodeURIComponent(id)}`;
const closed = report => Boolean(report.outcome);
const inTracker = report => !['kept', 'failed'].includes(report.status);

/** The reports in the order the page lists them: who waits longest first, then what became work or was answered, then what is closed. */
export function deskGroups(reports) {
  return { waiting: reports.filter(report => report.waiting), going: reports.filter(report => !report.waiting && !closed(report)), closed: reports.filter(closed) };
}

function impactBadge(impact) {
  const [label, tone] = impactLooks[impact] ?? [];
  return label ? badge({ label, tone, size: 'sm' }) : '';
}

function stageBadge(report) {
  const [glyph, tone] = stageLooks[report.stage] ?? stageLooks.kept;
  return badge({ label: report.words, glyph, tone, size: 'sm' });
}

function picture(report) {
  return report.screenshot
    ? `<img class="desk-thumb" src="${screenshotUrl(report.id)}" alt="" loading="lazy" decoding="async">`
    : `<span class="desk-thumb desk-thumb-none">${icon('image')}</span>`;
}

function rowMarkup(report, now) {
  const when = report.waiting ? `<span class="desk-when">Asked ${timeHtml(report.waitingSince, { now })}</span>` : `<span class="desk-when">${timeHtml(report.closedAt ?? report.createdAt, { now })}</span>`;
  return `<li>${listRow({
    href: reportHref(report.id), id: `desk-${report.id}`, lead: picture(report), title: report.title,
    meta: `<span class="desk-facts"><span>${escape(report.mine ? 'You' : report.reporter)}</span><span>${escape(kindWords[report.kind] ?? kindWords.broken)}</span>${impactBadge(report.impact)}${report.waiting ? '' : stageBadge(report)}</span>`,
    trail: when,
  })}</li>`;
}

const rows = (reports, now) => `<ul class="card flush desk-list">${reports.map(report => rowMarkup(report, now)).join('')}</ul>`;

/**
 * The Reports page: the reports no tracker holds, for the people who administer this Unfold. What waits for someone
 * comes first, the longest wait on top.
 * @param {{ reports: object[] | null, target?: string | null, error?: string }} view
 * @param {{ now?: number }} [options]
 */
export function deskMarkup({ reports, target = null, error = '' }, { now = Date.now() } = {}) {
  const failure = error ? callout({ tone: 'danger', title: 'Unfold could not read the reports', body: `<p>${escape(error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'desk-refresh' }) }) : '';
  if (!reports) return failure || skeleton({ rows: 4 });
  if (!reports.length) return `${failure}${emptyState({ icon: 'flag', title: 'No reports here', body: `<p>${target ? `Reports go to ${escape(target)}. One lands here only when the tracker keeps refusing it.` : 'When someone presses the flag at the top of a page and says what is wrong or missing, you see it here, with their marked-up screenshot.'}</p><p>You need not look here every day. Unfold can <a href="#settings/notifications">send you a message</a> when somebody is stuck.</p>` })}`;
  const groups = deskGroups(reports);
  const waiting = groups.waiting.length
    ? section({ id: 'desk-waiting', title: 'Waits for an answer', count: groups.waiting.length, body: rows(groups.waiting, now) })
    : `<p class="desk-clear">${icon('check-circle')}<span>Nobody waits for an answer. Unfold can <a href="#settings/notifications">send you a message</a> when somebody does.</span></p>`;
  const going = groups.going.length ? section({ id: 'desk-going', title: 'Answered or in progress', count: groups.going.length, body: rows(groups.going, now) }) : '';
  const done = groups.closed.length ? disclosure({ id: 'desk-closed', summary: `Closed (${groups.closed.length})`, body: rows(groups.closed, now), open: !groups.waiting.length && !groups.going.length }) : '';
  return `<div class="desk">${failure}${waiting}${going}${done}</div>`;
}

function saidMarkup(heading, text) {
  return text ? `<section class="desk-said"><h2>${heading}</h2><p>${escape(text)}</p></section>` : '';
}

function factsMarkup(report, now) {
  const place = report.page.route ? `<a href="${escape(report.page.route)}">${escape(placeName(report.page.route))}</a>` : report.screenshot ? 'Another app, see the picture' : '';
  const facts = [
    ['Reported by', `${escape(report.mine ? 'You' : report.reporter)}, ${timeHtml(report.createdAt, { now })}`],
    ['Page', place],
    ['Marked', report.page.marked.map(mark => `<span class="desk-mark">${escape(mark)}</span>`).join('')],
    ['Refused by the tracker', escape(report.refusal ?? '')],
  ].filter(([, value]) => value);
  return `<dl class="desk-dl">${facts.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
}

function workMarkup(work) {
  if (!work) return '';
  const pull = work.fix?.url ? safeUrl(work.fix.url) : null;
  return `<p class="desk-work">${icon('work')}<span>${escape(work.startedBy)} started <a href="#work/${encodeURIComponent(work.id)}">Work Item ${escape(work.id)}</a> from this.${pull ? ` <a href="${escape(pull)}" target="_blank" rel="noopener noreferrer">${work.fix.merged ? 'Merged pull request' : 'Pull request'} ${escape(work.fix.number)}</a>` : ''}</span></p>`;
}

function notesMarkup(report, now) {
  if (!report.notes.length) return '';
  return `<ol class="desk-notes" data-private>${report.notes.map(note => `<li class="desk-note${note.fromReporter ? ' is-reporter' : ''}"><p class="desk-note-who"><strong>${escape(note.author)}</strong> ${timeHtml(note.at, { now })}</p><p class="desk-note-text">${escape(note.text)}</p></li>`).join('')}</ol>`;
}

function ticketMarkup(report) {
  return `<p class="desk-ended">${icon('flag')}<span>${report.url ? 'Answers go in the ticket.' : 'Unfold still files this in the tracker.'}</span>${report.url ? button({ label: 'Open the ticket', size: 'sm', href: report.url, external: true }) : ''}</p>`;
}

function answerMarkup(report, { answer = '', error = '', busy = false }) {
  if (inTracker(report)) return ticketMarkup(report);
  if (closed(report)) {
    return `<p class="desk-ended">${icon(report.outcome === 'done' ? 'check-circle' : 'circle-slash')}<span>${report.outcome === 'done' ? 'Closed as done.' : 'Closed: this will not happen.'}</span>${button({ label: 'Open again', size: 'sm', variant: 'ghost', action: 'desk-reopen', data: { id: report.id }, disabled: busy })}</p>`;
  }
  const label = report.mine ? 'Add a note' : `Answer ${report.reporter}`;
  return `<form class="desk-answer" data-form="desk-answer" data-id="${escape(report.id)}" novalidate>
<label class="field-label" for="desk-answer">${escape(label)}</label>
<textarea id="desk-answer" name="text" rows="3" maxlength="4000" aria-describedby="desk-answer-hint desk-answer-error"${error ? ' aria-invalid="true"' : ''}>${escape(answer)}</textarea>
<p class="field-error" id="desk-answer-error" role="alert"${error ? '' : ' hidden'}>${escape(error)}</p>
<p class="desk-hint" id="desk-answer-hint">${report.mine ? 'This is your own report.' : 'They see it in Unfold under Your reports, with your name.'}</p>
<div class="desk-answer-row">${button({ label: report.mine ? 'Add note' : 'Send answer', icon: 'send', type: 'submit', disabled: busy })}<span class="desk-answer-gap"></span>${button({ label: 'Done', icon: 'check', variant: 'ghost', action: 'desk-close', data: { id: report.id, outcome: 'done' }, disabled: busy })}${button({ label: 'Will not happen', variant: 'ghost', action: 'desk-close', data: { id: report.id, outcome: 'declined' }, disabled: busy })}</div>
</form>`;
}

/**
 * One report as its reporter or an administrator reads it: the marked-up screenshot, what the person said, and what can
 * be done with it. One a tracker holds is answered in its ticket, and becomes work from here, picture included.
 * @param {object} report
 * @param {{ canStart?: boolean, target?: string | null, answer?: string, error?: string, busy?: boolean, now?: number }} [options]
 */
export function deskReportMarkup(report, { canStart = false, target = null, answer = '', error = '', busy = false, now = Date.now() } = {}) {
  const refile = target && !inTracker(report) && !report.notes.length && !report.work && !closed(report);
  const actions = [
    canStart && (!report.work || report.work.ended) && !closed(report) ? button({ label: report.work ? 'Start new work' : 'Start work on this', icon: 'plus', variant: report.work && !report.waiting ? 'secondary' : 'primary', action: 'desk-start', data: { id: report.id }, busy }) : '',
    button({ label: 'Copy for Claude Code', icon: 'copy', action: 'desk-copy', data: { id: report.id } }),
    refile ? button({ label: `Send to ${target}`, icon: 'send', action: 'desk-file', data: { id: report.id }, disabled: busy }) : '',
  ].join('');
  const shown = report.screenshot
    ? `<a class="desk-picture" href="${screenshotUrl(report.id)}" target="_blank" rel="noopener" aria-label="Open the screenshot at full size (opens in a new tab)"><img src="${screenshotUrl(report.id)}" alt="Screenshot with the marks of ${escape(report.mine ? 'your report' : report.reporter)}"></a>`
    : `<p class="desk-picture desk-picture-none">${icon('image')}<span>Sent without a screenshot, or it was deleted 90 days after the report was closed.</span></p>`;
  return `<div class="desk-report">
<div class="desk-report-picture">${shown}</div>
<div class="desk-report-side">
<p class="desk-badges">${badge({ label: kindWords[report.kind] ?? kindWords.broken, size: 'sm' })}${impactBadge(report.impact)}${inTracker(report) ? '' : stageBadge(report)}</p>
${saidMarkup(saidHeadings[report.kind] ?? saidHeadings.broken, report.happened)}${saidMarkup('Expected instead', report.expected)}
<div class="desk-actions">${actions}</div>
${workMarkup(report.work)}${factsMarkup(report, now)}${notesMarkup(report, now)}${answerMarkup(report, { answer, error, busy })}
</div>
</div>`;
}

/**
 * The card on Now that tells an administrator who waits for an answer to a report, or '' when nobody does.
 * @param {{ waiting: number, next?: { id: string, title: string, reporter: string, impact?: string, waitingSince: string }[] } | null | undefined} desk
 * @param {{ now?: number }} [options]
 */
export function reportsCard(desk, { now = Date.now() } = {}) {
  if (!desk?.waiting || !desk.next?.length) return '';
  const items = desk.next.map(report => `<li class="now-item">${listRow({
    href: reportHref(report.id), id: `now-report-${report.id}`, lead: icon('flag'), tone: report.impact === 'blocks' ? 'danger' : 'attention', title: report.title,
    meta: `<span class="desk-facts"><span>${escape(report.mine ? 'You' : report.reporter)}</span>${impactBadge(report.impact)}</span>`,
    trail: `<span class="now-when"><span class="now-when-label">Asked </span>${timeHtml(report.waitingSince, { now })}</span>`,
  })}</li>`).join('');
  return `<section class="card flush now-card now-reports" aria-labelledby="now-reports-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="now-reports-title">Reports that wait for an answer${count(desk.waiting, { tone: 'attention', label: `${desk.waiting} waiting` })}</h2></div><div class="card-actions">${button({ label: 'View all', size: 'sm', variant: 'ghost', href: '#reports', ariaLabel: 'View all reports' })}</div></header><div class="card-body"><ul class="list now-list" aria-labelledby="now-reports-title">${items}</ul></div></section>`;
}
