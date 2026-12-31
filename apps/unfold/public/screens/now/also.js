import * as format from '../../core/format.js';
import { button } from '../../components/index.js';
import { linkedAnswer, linkedWaitSentence, waitingLinked } from '../../core/linked-waiting.js';
import { permissionsBySession } from '../../core/linked-permissions.js';
import { askedBy } from '../../core/prepared-start.js';
import { unfinishedSteps } from '../../core/project-links.js';
import { ownWorkOf, ownWorkWords } from '../../core/own-work.js';
import { openedRow, thingRow } from './rows.js';

const list = value => Array.isArray(value) ? value : [];
const timed = (at, context) => format.timeHtml(at, { now: context.now });

function linkedRows({ permissions, linked }, context) {
  const asked = permissionsBySession(permissions);
  return waitingLinked(linked, context.now).map(session => {
    const prompts = asked.get(String(session.id)) ?? [];
    const { key, title, href, primary, more } = linkedAnswer(session, prompts);
    return thingRow({ key: `l-${key}`, id: `now-row-l-${key}`, href, title, tone: 'attention', icon: 'terminal', text: linkedWaitSentence(session, prompts), time: timed(session.lastSeenAt, context), action: primary, insight: 'now.row.linked-session', more: openedRow({ buttons: more }) }, context);
  });
}

const preparedRow = (start, context) => thingRow({
  key: `p-${start.id}`, id: `now-row-p-${start.id}`, href: `#start/${start.id}`, title: start.title, icon: 'play', text: `${askedBy(start)} prepared this. Nothing starts until you say so.`, time: timed(start.preparedAt, context),
  action: button({ label: 'Review', size: 'sm', href: `#start/${start.id}`, ariaLabel: `Review and start “${start.title}”` }),
}, context);

function reportsRow(reports, context) {
  const [report] = list(reports?.next);
  if (!report || !reports.waiting) return '';
  const alone = reports.waiting === 1;
  return thingRow({
    key: 'reports', id: 'now-row-reports', href: alone ? `#reports/${encodeURIComponent(report.id)}` : '#reports', title: alone ? report.title : `${format.count(reports.waiting)} reports wait for an answer`, tone: 'attention', icon: 'flag',
    text: alone ? `${report.mine ? 'You reported' : `${report.reporter} reported`} this and waits for an answer.` : `The oldest is “${report.title}”.`, time: timed(report.waitingSince, context),
    action: button({ label: 'Answer', size: 'sm', href: alone ? `#reports/${encodeURIComponent(report.id)}` : '#reports', ariaLabel: alone ? `Answer “${report.title}”` : 'Answer the reports' }),
  }, context);
}

const unfinishedRow = ({ id, name, step }, context) => thingRow({
  key: `u-${id}`, id: `now-row-u-${id}`, href: `#projects/${id}`, title: name, icon: 'folder', text: `Not finished yet. Next: ${step}`,
  action: button({ label: 'Continue', size: 'sm', href: `#projects/${id}`, ariaLabel: `Continue with ${name}: ${step}` }),
}, context);

/** What waits for the person outside Ploeg: their own agent sessions, prepared work, reports and projects not set up yet. */
export function alsoRows(options, context) {
  return [
    ...linkedRows(options, context),
    ...list(options.prepared).map(start => preparedRow(start, context)),
    reportsRow(options.reports, context),
    ...unfinishedSteps(options.unfinished, { mayStart: options.mayStart }).map(step => unfinishedRow(step, context)),
  ].filter(Boolean);
}

/** The work the reader does themselves, the latest started first. */
export function ownRows(items, context) {
  return list(items).filter(item => ownWorkOf(item)?.mine).sort((a, b) => b.ownWork.startedAt.localeCompare(a.ownWork.startedAt)).map(item => {
    const { chip, tone, glyph } = ownWorkWords(item);
    const pull = item.ownWork.pullRequest;
    const title = item.title || `Work Item ${item.id}`;
    return thingRow({
      key: `m-${item.id}`, id: `now-row-m-${item.id}`, href: `#work/${encodeURIComponent(item.id)}`, title, tone, icon: glyph, text: `${chip}${item.target ? ` in ${item.target.owner}/${item.target.repo}` : ''}.`, time: timed(item.ownWork.startedAt, context),
      action: pull ? button({ label: 'Pull request', size: 'sm', href: pull.url, external: true, ariaLabel: `Open the pull request for “${title}” (opens in a new tab)` }) : '',
    }, context);
  });
}
