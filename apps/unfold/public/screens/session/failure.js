import { button, disclosure, dl, guidedSteps, note, printedText, rows, row, section, stack } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { time } from '../../core/format.js';
import { observabilityLinks } from '../../core/observability.js';
import { askedForChanges, askedForChangesFate, askedForChangesTitle } from '../../core/session-outcome.js';
import { failureStage, remediationSteps, retryHold } from '../../core/session-recovery.js';
import { duplicateButton, prose } from './parts.js';

const statusCauses = new Set(['capacity', 'timeout', 'connectivity', 'missing_executable', 'gateway_rejected']);
const submissions = Object.freeze({
  not_submitted: 'The prompt was not submitted.',
  rejected: 'The runtime rejected the prompt.',
  accepted: 'The runtime acknowledged the prompt; this does not confirm that execution finished.',
  unknown: 'Prompt submission is unconfirmed. Check remote execution and gateway spend before starting new work.',
});
const holdText = Object.freeze({
  submission: 'Try again is not offered: if the first prompt did reach the agent, trying again would do the same work and spend twice. Read its Activity to see what the agent did, and start a new session only if the work still needs doing.',
  ploeg: 'A session Ploeg ran cannot start again. Duplicate as a new session fills in a new session with the same brief and budget; nothing runs or spends until you start it.',
  spend: 'Try again becomes available once spend is reconciled.',
});
const causes = Object.freeze({ unfold_stall: 'Unfold stalled', ploeg_unreachable: 'Ploeg unreachable', ploeg_refused: 'Ploeg refused', unfold_restart: 'Unfold restarted', operator_stop: 'Stopped by a person', guard: 'Guard fired', unclear: 'No known pattern' });
const causeOf = result => causes[result.class] || result.class;

/** Why a stopped session only goes on as a new one. */
export const cannotResume = ({ status }) => `It cannot resume: ${status === 'paused' ? 'its model key expired during the pause, or Ploeg locked it' : 'Ploeg locked its key when it stopped'}. Duplicate as a new session fills in a new session with the same brief and budget; nothing runs or spends until you start it.`;

const list = (label, steps) => guidedSteps(steps.map(step => ({ body: `<p>${escape(step)}</p>` })), { label, all: true });

function whatToDo(steps) {
  if (!steps.length) return '';
  return section({ title: 'What to do', level: 3, body: steps.length > 1 ? list('What to do', steps) : `<p>${escape(steps[0])}</p>` });
}

function sentBackSteps({ candidate }) {
  return ['Read the findings.', 'To have them fixed, start a new session and put the findings in its brief.', ...(candidate?.status === 'ready' ? ['To use the change as it is, take it from Repository handoff.'] : [])];
}

/** What Unfold found out about why a session stopped, from its own records and those of Ploeg. */
export function investigationPart(session, { result, error }) {
  if (error) return `<div role="alert">${note({ text: error })}</div>`;
  if (!result) return '';
  const links = observabilityLinks(session);
  return section({ id: 'session-investigation', title: 'What happened', level: 3, body: stack([
    `<p>${escape(result.summary || result.verdict)}</p>`,
    result.next.length ? list('What to do next', result.next) : '',
    disclosure({ id: 'session-investigation-details', plain: true, summary: 'Technical details', body: stack([
      `<p>${escape(`${causeOf(result)}: ${result.verdict}`)}</p>`,
      note({ text: `Matched because ${result.rule}.${result.ploeg === 'unavailable' ? ' Ploeg could not be read, so only Unfold’s records were used.' : ''}` }),
      dl(result.facts.map(fact => [fact.label, escape(fact.value)])),
      rows(result.timeline.map(item => row({ title: item.text, meta: [item.source === 'ploeg' ? 'Ploeg' : 'Unfold'], time: escape(time(item.at)) })), { label: 'Timeline', ordered: true }),
      links ? note({ html: `In Grafana: ${links}` }) : '',
      button({ label: 'Copy technical details', icon: 'copy', variant: 'ghost', size: 'sm', action: 'investigation-copy' }),
    ]) }),
  ]) });
}

/** The findings of an investigation as plain text, to paste somewhere else. */
export function investigationText(result) {
  return [`Investigation of session ${result.sessionId.slice(0, 8)} (${result.generatedAt})`, `${causeOf(result)}: ${result.verdict}`, `Rule: ${result.rule}`, '', ...result.facts.map(fact => `- ${fact.label}: ${fact.value}`), '', ...result.next.map(step => `- ${step}`), '', 'Timeline:', ...result.timeline.map(item => `${item.at} ${item.source} ${item.text}`)].join('\n');
}

function headline({ failure, status }) {
  if (failure) return `${failureStage(failure)} failed`;
  if (status === 'failed') return 'This session failed';
  return status === 'interrupted' ? 'This session stopped' : 'This session is blocked';
}

function buttonsOf(session, { hold, path, canOperate, investigation }) {
  const statusLink = statusCauses.has(session.failure?.category) ? button({ label: 'Open Status', icon: 'monitor', variant: 'ghost', href: `#status?from=${encodeURIComponent(session.id)}` }) : '';
  const investigate = investigation?.result ? '' : button({ id: 'session-investigate', label: 'Investigate', icon: 'search', action: 'investigate', busy: Boolean(investigation?.busy) });
  if (session.status !== 'failed' || !canOperate) return { actions: `${path === 'new_session' ? duplicateButton('primary') : ''}${investigate}`, more: statusLink };
  const first = hold === null ? button({ label: 'Try again', icon: 'refresh', variant: 'primary', action: 'retry' })
    : hold === 'submission' ? button({ label: 'Read its Activity', icon: 'activity', variant: 'primary', action: 'tab', data: { id: 'stream' } })
    : hold === 'ploeg' ? duplicateButton('primary') : '';
  const close = session.execution && !session.workItemClosedAt ? button({ label: 'Close its Work Item', icon: 'x-circle', variant: 'ghost', action: 'close-work-item' }) : '';
  return { actions: `${first}${investigate}`, more: `${hold === 'ploeg' ? '' : duplicateButton('ghost')}${close}${statusLink}` };
}

const isStopped = ({ failure, blocker, status }) => Boolean(failure || blocker || ['interrupted', 'failed'].includes(status)) && !(status === 'paused' && failure?.category === 'cancelled');

/**
 * Why a session failed, stopped, is blocked or was sent back by its reviewer, what a person does about it, and which
 * ways out this session still has. Null for a session nothing stopped.
 * @param {object} model
 */
export function failureStanding(model) {
  const { session, path, canOperate, bootstrap, investigation } = model;
  if (!isStopped(session)) return null;
  const { failure } = session;
  const sentBack = askedForChanges(session);
  const hold = session.status === 'failed' && canOperate ? retryHold(session, { sharedExecution: Boolean(bootstrap.sharedExecution) }) : null;
  const told = remediationSteps(sentBack ? '' : failure?.remediation);
  const facts = [
    ...told.notes, sentBack ? '' : submissions[failure?.promptAcceptance], failure?.automaticRetry === false ? 'No automatic retry will be started.' : '',
    holdText[hold], path === 'new_session' ? cannotResume(session) : '',
  ].filter(Boolean);
  return {
    id: 'session-failure', tone: sentBack ? 'attention' : session.status === 'interrupted' ? 'severe' : 'danger', icon: sentBack ? 'eye' : session.status === 'interrupted' ? 'zap' : 'x-circle',
    head: sentBack ? askedForChangesTitle(sentBack) : headline(session),
    sub: sentBack ? askedForChangesFate(session) : failure?.message || session.blocker || `The runtime stopped before the role finished. ${path === 'resume' ? 'Resume to continue; nothing' : 'Nothing'} restarts on its own.`,
    ...buttonsOf(session, { hold, path, canOperate, investigation }),
    extra: stack([
      sentBack?.summary ? disclosure({ id: 'session-findings', open: true, summary: 'Findings', body: prose(sentBack.summary) }) : '',
      whatToDo(sentBack ? sentBackSteps(session) : told.steps),
      facts.length ? note({ text: facts.join(' ') }) : '',
      failure?.detail ? disclosure({ id: 'session-failure-detail', plain: true, summary: 'Recorded error output', body: printedText(failure.detail, { label: 'Recorded error output' }) }) : '',
      investigation ? investigationPart(session, investigation) : '',
    ]),
  };
}
