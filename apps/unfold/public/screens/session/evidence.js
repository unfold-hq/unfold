import { emptyState, section, stack, tabs } from '../../components/index.js';
import { changesSource, evidenceKinds } from '../../core/session-evidence.js';
import { changesPanel } from './changes.js';
import { checksPanel } from './checks.js';
import { gatewayPanel } from './gateway.js';
import { handoffPanel } from './handoff.js';
import { logPanel } from './log.js';

const panels = Object.freeze({ stream: logPanel, gateway: gatewayPanel, diff: changesPanel, test: checksPanel, handoff: handoffPanel });

/** Whether nothing of a session ran yet, so there is nothing to show of it. */
export const notStarted = session => session.status === 'queued' && session.runs.every(run => !run.startedAt && ['queued', 'pending'].includes(run.status)) && !session.artifacts.length && !(session.requests || []).length;

function countOf(session, kind) {
  if (kind === 'diff' && changesSource(session) === 'snapshot') return session.candidate.fileCount;
  return ['diff', 'test'].includes(kind) ? session.artifacts.filter(artifact => artifact.kind === kind).length : 0;
}

/** Everything a session recorded, one kind at a time behind a tab. */
export function evidenceTabs(model) {
  const { session, tab } = model;
  if (notStarted(session)) return emptyState({ icon: 'activity', compact: true, title: 'Evidence appears once the team starts', body: '<p>Activity, gateway calls, changes, checks and the handoff show up here as each role works.</p>' });
  const list = tabs({ id: 'evidence', label: 'Session evidence', action: 'tab', items: evidenceKinds.map(({ id, label }) => ({ id, label, selected: tab === id, count: countOf(session, id) || null })) });
  return stack([list, ...evidenceKinds.map(({ id }) => `<div role="tabpanel" id="evidence-panel-${id}" aria-labelledby="evidence-tab-${id}" tabindex="0"${tab === id ? '' : ' hidden'}>${tab === id ? panels[id](model) : ''}</div>`)]);
}

/** The evidence as a part of the session's own page. '' before the Team started. */
export const evidencePart = model => notStarted(model.session) ? '' : section({ id: 'session-evidence', title: 'Evidence', body: evidenceTabs(model) });
