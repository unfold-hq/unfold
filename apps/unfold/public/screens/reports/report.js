import { escape, safeUrl } from '../../core/dom.js';
import { timeHtml } from '../../core/format.js';
import { inTracker, isClosed, kindOf, placeName, screenshotUrl } from '../../core/report-desk.js';
import { stageLooks } from '../../core/report-looks.js';
import { button, dl, field, form, message, messageList, note, page, pictures, standing } from '../../core/ui.js';

const weights = { blocks: 'It blocks them.', slows: 'It slows them down.', minor: 'A small thing.' };

function place({ page: { route }, screenshot }) {
  if (route) return ` on <a href="${escape(route)}">${escape(placeName(route))}</a>`;
  return screenshot ? ' in another app' : '';
}

function workWords({ work }) {
  if (!work) return '';
  const pull = work.fix?.url ? safeUrl(work.fix.url) : null;
  return ` ${escape(work.startedBy)} started <a href="#work/${encodeURIComponent(work.id)}">Work Item ${escape(work.id)}</a> from this.${pull ? ` <a href="${escape(pull)}" target="_blank" rel="noopener noreferrer">${work.fix.merged ? 'Merged pull request' : 'Pull request'} ${escape(work.fix.number)}</a>.` : ''}`;
}

function stands(report) {
  if (inTracker(report)) return { head: report.url ? 'Answers go in the ticket' : 'Unfold still files this in the tracker', icon: 'flag' };
  if (isClosed(report)) return report.outcome === 'done' ? { head: 'Closed as done', icon: 'check-circle', tone: 'success' } : { head: 'Closed: this will not happen', icon: 'circle-slash' };
  if (report.waiting && !report.mine) return { head: `${report.reporter} waits for an answer`, icon: 'flag', tone: 'attention' };
  const [icon, tone] = stageLooks[report.stage] ?? stageLooks.kept;
  return { head: report.words, icon, tone };
}

function buttons(report, { canStart, target, busy }) {
  const { id, work } = report, data = { id }, closed = isClosed(report);
  const startable = canStart && !closed && (!work || work.ended), refile = target && !inTracker(report) && !report.notes.length && !work && !closed;
  return [
    startable ? button({ label: work ? 'Start new work' : 'Start work on this', icon: 'plus', variant: work && !report.waiting ? 'secondary' : 'primary', action: 'desk-start', data, busy }) : '',
    closed ? button({ label: 'Open again', action: 'desk-reopen', data, disabled: busy }) : '',
    inTracker(report) && report.url ? button({ label: 'Open the ticket', href: report.url, external: true }) : '',
    button({ label: 'Copy for Claude Code', icon: 'copy', action: 'desk-copy', data }),
    refile ? button({ label: `Send to ${target}`, icon: 'send', action: 'desk-file', data, disabled: busy }) : '',
  ];
}

function firstWords(report, now) {
  const who = report.mine ? 'You' : report.reporter, owner = report.mine ? 'your report' : report.reporter, facts = [
    report.page.marked.length ? ['Marked', report.page.marked.map(mark => `<div>${escape(mark)}</div>`).join('')] : null,
    report.refusal ? ['Refused by the tracker', escape(report.refusal)] : null,
  ].filter(Boolean);
  return message({
    id: 'report-words', who, time: timeHtml(report.createdAt, { now }), text: [report.happened, report.expected ? `Expected instead: ${report.expected}` : ''].filter(Boolean).join('\n\n'),
    extra: [
      report.screenshot ? pictures([{ src: screenshotUrl(report.id), alt: `Screenshot with the marks of ${owner}`, opens: 'Open the screenshot at full size' }]) : note({ icon: 'image', text: 'Sent without a screenshot, or it was deleted 90 days after the report was closed.' }),
      facts.length ? dl(facts, { rows: true }) : '',
    ],
  });
}

function answerForm(report, { answer, error, busy }) {
  if (inTracker(report) || isClosed(report)) return '';
  const { id, mine } = report, close = (label, outcome) => button({ label, variant: 'ghost', action: 'desk-close', data: { id, outcome }, disabled: busy });
  return form({
    name: 'desk-answer', data: { id }, novalidate: true,
    fields: field({ id: 'desk-answer', name: 'text', type: 'textarea', rows: 3, maxlength: 4000, label: mine ? 'Add a note' : `Answer ${report.reporter}`, hint: mine ? 'This is your own report.' : 'They see it in Unfold under Your reports, with your name.', value: answer, error }),
    actions: [button({ label: mine ? 'Add note' : 'Send answer', icon: 'send', type: 'submit', disabled: busy }), close('Done', 'done'), close('Will not happen', 'declined')],
  });
}

/**
 * One report as its reporter or an administrator reads it: where it stands and what can be done, then what the person
 * said with their marked-up screenshot, every answer since, and the box for the next one. A report that a tracker
 * holds is answered in its ticket, and becomes work from here.
 * @param {object} report
 * @param {{ canStart?: boolean, target?: string|null, answer?: string, error?: string, busy?: boolean, now?: number }} [options]
 */
export function reportPage(report, { canStart = false, target = null, answer = '', error = '', busy = false, now = Date.now() } = {}) {
  const sub = `${escape(kindOf(report))}${place(report)}, reported ${timeHtml(report.createdAt, { now })}${report.mine ? '' : ` by ${escape(report.reporter)}`}.${report.waiting && report.stage !== 'kept' ? ` ${escape(report.words)}.` : ''}${weights[report.impact] ? ` ${report.mine ? '' : weights[report.impact]}` : ''}${workWords(report)}`;
  return page([
    standing({ id: 'report-standing', ...stands(report), subHtml: sub, actions: buttons(report, { canStart, target, busy }) }),
    messageList([firstWords(report, now), ...report.notes.map(entry => message({ who: entry.author, time: timeHtml(entry.at, { now }), text: entry.text }))], { label: 'What was said' }),
    answerForm(report, { answer, error, busy }),
  ], { width: 'reading' });
}
