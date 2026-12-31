import { escape } from '../../core/dom.js';
import { plural, timeHtml } from '../../core/format.js';
import { deskGroups, impactBadge, kindOf, reportHref, screenshotUrl } from '../../core/report-desk.js';
import { stageLooks } from '../../core/report-looks.js';
import { badge, button, callout, emptyState, page, row, rows, section, skeleton, stack, standing, statusLine, thumbnail } from '../../core/ui.js';

const toldLink = '<a href="#settings/notifications">send you a message</a>';

function stageBadge(report) {
  const [glyph, tone] = stageLooks[report.stage] ?? stageLooks.kept;
  return badge({ label: report.words, glyph, tone, size: 'sm' });
}

function line(report, now) {
  const { id, waiting } = report;
  return row({
    id: `desk-${id}`, href: reportHref(id), title: report.title, lead: thumbnail({ src: report.screenshot ? screenshotUrl(id) : undefined }),
    badge: waiting ? impactBadge(report.impact) : stageBadge(report), meta: [escape(report.mine ? 'You' : report.reporter), escape(kindOf(report))],
    time: timeHtml(waiting ? report.waitingSince : report.closedAt ?? report.createdAt, { now }),
  });
}

const failed = error => callout({ tone: 'danger', title: 'Unfold could not read the reports', body: `<p>${escape(error)}</p>`, actions: button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'desk-refresh' }) });

const nothing = target => emptyState({
  icon: 'flag', title: 'No reports here',
  body: `<p>${target ? `Reports go to ${escape(target)}. One lands here only when the tracker keeps refusing it.` : 'When someone presses the flag at the top of a page and says what is wrong or missing, you see it here, with their marked-up screenshot.'}</p><p>You need not look here every day. Unfold can ${toldLink} when somebody is stuck.</p>`,
});

/**
 * Reports: what people marked on a screen, for whoever administers this Unfold. Who waits longest stands on top; what
 * was answered comes after it and what is closed is folded away.
 * @param {{ reports: object[]|null, target?: string|null, error?: string }} view
 * @param {{ now?: number, open?: Set<string> }} [options] `open` holds the ids of the folds that stand open.
 */
export function reportsPage({ reports, target = null, error = '' }, { now = Date.now(), open = new Set() } = {}) {
  const failure = error ? failed(error) : '';
  if (!reports) return page([failure || skeleton({ variant: 'list', rows: 4 })]);
  if (!reports.length) return page([failure, nothing(target)]);
  const { waiting, going, closed } = deskGroups(reports), list = (items, label) => rows(items.map(report => line(report, now)), { framed: true, label });
  const first = waiting.length
    ? stack([standing({ id: 'desk-waiting', head: `${plural(waiting.length, 'report waits', 'reports wait')} for an answer`, tone: 'attention', icon: 'flag', sub: 'Who waits longest stands on top.' }), list(waiting, 'Waits for an answer')])
    : statusLine({ tone: 'success', icon: 'check-circle', text: 'Nobody waits for an answer.', detailHtml: `Unfold can ${toldLink} when somebody does.` });
  return page([
    failure, first,
    going.length ? section({ id: 'desk-going', title: 'Answered or in progress', count: going.length, body: list(going) }) : '',
    closed.length ? section({ id: 'desk-closed', title: 'Closed', count: closed.length, fold: true, open: open.has('desk-closed') || !waiting.length && !going.length, body: list(closed) }) : '',
  ]);
}
