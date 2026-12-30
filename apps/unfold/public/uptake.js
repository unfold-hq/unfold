import { count, plural } from './core/format.js';
import { escape } from './core/dom.js';
import { guideGroups, guideTitle } from './core/guides.js';
import * as ui from './core/ui.js';

const titles = new Map(guideGroups.flatMap(group => group.guides).map(guide => [guide.id, guideTitle(guide)]));

function noticesTile({ notices, smallestGroup }) {
  const base = { label: 'Notices opened', icon: 'bell' };
  if (notices.state === 'none') return ui.stat({ ...base, value: 'None sent', text: true, detail: 'Everybody chooses their own under Notifications', href: '#settings/notifications' });
  if (notices.state === 'few') return ui.stat({ ...base, value: 'Not shown', text: true, detail: `Counted once ${count(smallestGroup)} people get them, so nobody can be picked out` });
  const unopened = notices.sent - notices.opened;
  return ui.stat({ ...base, value: `${count(notices.opened)} of ${count(notices.sent)}`, detail: unopened ? `${plural(unopened, 'notice')} left unopened` : 'Every notice was opened' });
}

function helpTile({ help }) {
  const detail = [help.people ? `By ${plural(help.people, 'person', 'people')}` : '', help.unanswered ? `${plural(help.unanswered, 'search', 'searches')} found no answer` : ''].filter(Boolean).join(' · ');
  return ui.stat({ label: 'Help opened', icon: 'help-circle', value: count(help.opened), ...(detail ? { detail } : {}) });
}

function practiceTile({ practice }) {
  return ui.stat({ label: 'Practice rounds finished', icon: 'play', value: count(practice.finished), detail: `${count(practice.started)} started` });
}

const card = (caption, columns, rows) => rows.length ? `<div class="card flush">${ui.table({ caption, columns, rows, rowHeader: true, region: false, className: 'insights-table insights-uptake-table' })}</div>` : '';

function momentsTable({ notices }) {
  if (notices.state !== 'counted') return '';
  const rows = notices.moments.map(moment => ({ label: escape(moment.label), sent: count(moment.sent), opened: count(moment.opened) }));
  return card('Notices per moment', [{ key: 'label', label: 'Notice about' }, { key: 'sent', label: 'Arrived', numeric: true }, { key: 'opened', label: 'Opened', numeric: true }], rows);
}

function askedTable({ help }) {
  const rows = help.asked.filter(entry => titles.has(entry.guide)).map(entry => ({ title: escape(titles.get(entry.guide)), read: count(entry.count) }));
  return card('Answers read most', [{ key: 'title', label: 'Read most in Help' }, { key: 'read', label: 'Times read', numeric: true }], rows);
}

function ignoredNote({ notices, smallestGroup }) {
  const ignored = notices.state === 'counted' ? notices.moments.filter(moment => !moment.opened && moment.sent >= smallestGroup) : [];
  return ignored.length ? `<p class="meta insights-footnote">Nobody opened a notice about: ${escape(ignored.map(moment => moment.label).join('; '))}. Everybody turns their own moments on and off under <a href="#settings/notifications">Notifications</a>.</p>` : '';
}

/**
 * Whether people use Help, the practice round and their notices, for an administrator, from `GET /api/insight/uptake`:
 * the figures and what they are about, or nothing while nobody used any of them.
 * @param {object | undefined} uptake
 * @returns {string}
 */
export function uptakeMarkup(uptake) {
  if (!uptake || (uptake.notices.state === 'none' && !uptake.help.opened && !uptake.practice.started)) return '';
  const tables = `${momentsTable(uptake)}${askedTable(uptake)}`;
  return `<div class="stat-row insights-stats insights-stats-outcomes">${noticesTile(uptake)}${helpTile(uptake)}${practiceTile(uptake)}</div>${tables ? `<div class="insights-uptake-tables">${tables}</div>` : ''}${ignoredNote(uptake)}`;
}
