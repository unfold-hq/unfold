import { capital } from './records.js';
import { badge, button, note, openRow, row, rows, stack } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { compactDuration } from '../../core/format.js';
import { progressGroup, sessionProgress } from '../../core/progress.js';

const stepRow = step => row({
  tone: step.tone, title: capital(step.role), badge: badge({ label: step.mode === 'read' ? 'reader' : 'writer', size: 'sm' }),
  text: [step.label, step.verdict ? `${step.verdict.label}${step.verdict.recorded ? '' : ', not recorded'}` : ''].filter(Boolean).join(' · '), time: step.seconds === null ? '' : compactDuration(step.seconds),
});

function sessionRow(session, detail) {
  const progress = sessionProgress(session, { ploeg: detail });
  const facts = progress.facts.filter(fact => !/^Spend is/.test(fact));
  return openRow({
    id: `work-behind-${session.id}`, icon: progress.meta.glyph, tone: progress.meta.tone, title: 'The Unfold session that runs this', badge: badge({ label: progress.meta.label, tone: progress.meta.tone, size: 'sm' }),
    text: progress.headline === progress.meta.label ? '' : capital(progress.headline), open: progressGroup(progress) === 'needs', body: stack([
      progress.next ? `<p data-private>${escape(progress.next)}</p>` : '',
      rows(progress.steps.map(stepRow), { label: 'Roles in this session', ordered: true, framed: true }),
      ...facts.map(text => note({ text })),
      note({ text: [progress.spend.text, progress.spend.note].filter(Boolean).join(' · ') }),
      button({ label: 'Open the session', icon: 'sessions', size: 'sm', href: `#session/${encodeURIComponent(session.id)}` }),
    ]),
  });
}

/**
 * The Unfold sessions that run this Work Item, each read through the same progress as the VS Code extension and the
 * Agents window: where it stands, what happens next, its Roles in order and the way to open it. '' when none does.
 * @param {object} detail
 * @param {object[]} [sessions]
 * @returns {string}
 */
export function sessionsPart(detail, sessions) {
  const behind = (sessions || []).filter(session => String(session.execution?.workItemId ?? '') === String(detail.item.id));
  return rows(behind.map(session => sessionRow(session, detail)), { label: 'Unfold sessions', framed: true });
}
