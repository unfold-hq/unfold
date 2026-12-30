import { disclosure, dl, emptyState, factChecks, openRow, printedText, rows, stack } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { passedText, recordedChecks } from '../../core/session-evidence.js';
import { downloadButton } from './parts.js';

function checkRow({ artifact, summary, result }, alone) {
  const { command, exitCode, duration, cases } = summary;
  const says = passedText(summary);
  return openRow({
    id: `check-${artifact.id}`, level: 3, title: artifact.name, icon: result.glyph, tone: result.tone === 'neutral' ? undefined : result.tone, open: alone || result.tone === 'danger', text: result.label === says ? '' : says, meta: [escape(result.label), escape(duration ?? '')],
    body: stack([
      dl([['Command', command ? `<code>${escape(command)}</code>` : null], ['Exit code', exitCode === null ? null : `<span class="num">${exitCode}</span>`]].filter(([, value]) => value), { rows: true }),
      cases.length ? factChecks(cases.map(({ passed, name }) => ({ ok: passed, text: name })), { label: `Tests of ${artifact.name}`, words: { right: 'Passed', wrong: 'Failed' } }) : '',
      disclosure({ id: `check-${artifact.id}-output`, plain: true, summary: 'Full output', open: !cases.length && exitCode === null, body: printedText(artifact.content, { label: `Full output of ${artifact.name}` }) }),
      downloadButton(artifact),
    ]),
  });
}

/** The checks a session recorded, in the order they ran, each with its command, its tests and what it printed. */
export function checksPanel({ session }) {
  const recorded = recordedChecks(session);
  if (!recorded.length) return emptyState({ icon: 'terminal', compact: true, title: 'No check evidence yet', body: '<p>Only commands that actually ran are recorded as evidence.</p>' });
  return rows(recorded.map(check => checkRow(check, recorded.length === 1)), { label: 'Checks in the order they ran', ordered: true });
}
