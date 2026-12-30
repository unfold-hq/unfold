import { escape } from './dom.js';
import { icon } from './icons.js';
import { timeHtml } from './format.js';
import { badge, button, count, listRow } from './ui.js';

const kindWords = { broken: 'Something broke', confusing: 'Confusing', idea: 'Missing' };
const saidHeadings = { broken: 'What went wrong', confusing: 'What was confusing', idea: 'Expected here' };
const impactLooks = { blocks: ['Blocks them', 'danger'], slows: ['Slows them down', 'attention'], minor: ['Small thing', 'neutral'] };

/** What kind of report it is, in words. */
export const kindOf = ({ kind }) => kindWords[kind] ?? kindWords.broken;

/** What stands above the words of the person who reported it. */
export const saidHeading = ({ kind }) => saidHeadings[kind] ?? saidHeadings.broken;

/** How much a report is in somebody's way, as a badge, or '' when they did not say. */
export function impactBadge(impact) {
  const [label, tone] = impactLooks[impact] ?? [];
  return label ? badge({ label, tone, size: 'sm' }) : '';
}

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

/** The address of one report. */
export const reportHref = id => `#reports/${encodeURIComponent(id)}`;

/** Whether an administrator closed a report, as done or as something that will not happen. */
export const isClosed = report => Boolean(report.outcome);

/** Whether a tracker holds a report, so that people answer it there. */
export const inTracker = report => !['kept', 'failed'].includes(report.status);

/** The reports in the order the page lists them: who waits longest first, then what became work or was answered, then what is closed. */
export function deskGroups(reports) {
  return { waiting: reports.filter(report => report.waiting), going: reports.filter(report => !report.waiting && !isClosed(report)), closed: reports.filter(isClosed) };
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
    meta: `${escape(report.mine ? 'You' : report.reporter)} ${impactBadge(report.impact)}`,
    trail: `<span class="now-when"><span class="now-when-label">Asked </span>${timeHtml(report.waitingSince, { now })}</span>`,
  })}</li>`).join('');
  return `<section class="card flush now-card now-reports" aria-labelledby="now-reports-title"><header class="card-header"><div class="card-heading"><h2 class="card-title" id="now-reports-title">Reports that wait for an answer${count(desk.waiting, { tone: 'attention', label: `${desk.waiting} waiting` })}</h2></div><div class="card-actions">${button({ label: 'View all', size: 'sm', variant: 'ghost', href: '#reports', ariaLabel: 'View all reports' })}</div></header><div class="card-body"><ul class="list now-list" aria-labelledby="now-reports-title">${items}</ul></div></section>`;
}
