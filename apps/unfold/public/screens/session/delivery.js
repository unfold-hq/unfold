import { button, callout, dl, factChecks, guidedSteps, note, section, stack } from '../../components/index.js';
import { escape } from '../../core/dom.js';
import { deliveryGated, gateProgress, refusedResult } from '../../core/delivery-gate.js';
import { outside, shortHash } from './parts.js';

const inGate = model => deliveryGated(model) && model.session.candidate?.status === 'ready';

function stepButton(model, gate, { size } = {}) {
  const act = options => button({ variant: 'primary', size, busy: Boolean(model.deliveryBusy), ...options });
  if (gate.step === 'verify') return act({ label: model.deliveryBusy ? 'Verifying…' : model.delivery?.localPhase === 'verified' ? 'Reconcile verification' : 'Run independent checks', icon: 'shield', action: 'delivery-verify' });
  if (gate.step === 'approve') return act({ label: 'Approve this commit', icon: 'check', action: 'delivery-approve' });
  if (gate.step === 'publish') return act({ label: model.delivery?.publication ? 'Continue opening the pull request' : 'Accept and open pull request', icon: 'pull-request', action: 'delivery-publish' });
  return '';
}

function standsAt({ session }, { publication, interrupted, currentPolicy, approval, verified, receipt, candidate }) {
  if (publication?.state === 'done') return { tone: 'success', icon: 'pull-request', head: `${publication.result} opened`, sub: publication.text };
  if (interrupted) return { tone: 'severe', icon: 'zap', head: 'Verification interrupted', sub: 'It stopped before its result was recorded. This candidate stays blocked until an operator reconciles it; checks do not restart on their own.' };
  if (!currentPolicy) return { tone: 'attention', icon: 'alert', head: 'The registered policy changed, review required', sub: 'This evidence belongs to the previous policy and cannot authorize delivery.' };
  if (publication?.state === 'wrong') return { tone: 'danger', icon: 'x-circle', head: `The pull request ${publication.result === refusedResult ? 'was refused' : 'needs recovery'}`, sub: publication.text };
  if (approval) return { tone: 'success', icon: 'check-circle', head: 'Commit approved', sub: `Recorded by ${approval.actor}. Ploeg keeps the commit, its checks and the approval together.` };
  if (verified) return { tone: 'review', icon: 'shield', head: 'Independent checks passed, your approval is next', sub: 'Read the change and its checks, then decide about this exact commit.' };
  if (receipt) return { tone: 'danger', icon: 'x-circle', head: 'The independent checks need attention', sub: 'A commit that did not pass cannot be approved.' };
  return { tone: 'review', icon: 'shield', head: 'Awaiting your approval', sub: candidate || session.candidate?.status === 'ready' ? 'First an independent verifier checks the exact commit; then you approve it.' : session.candidate?.message || 'No complete repository export was saved, so there is no commit to verify.' };
}

/**
 * What a finished session behind the delivery gate waits for, with the one step a person may take. Null for a session
 * that does not go through the gate.
 */
export function deliveryStanding(model) {
  if (!deliveryGated(model)) return null;
  const gate = gateProgress(model);
  return { id: 'session-gate', ...standsAt(model, gate), actions: stepButton(model, gate) };
}

function gateSteps(model, gate, { withAction }) {
  const { candidate, receipt, currentPolicy, verified, approval, interrupted, checks, publishes, publication } = gate;
  const steps = [
    { title: 'Frozen candidate', state: candidate ? 'done' : 'now', result: candidate ? 'One reviewable commit' : 'Preserve the exact change', body: candidate ? '' : note({ text: 'Your checks and approval name the same commit, on its approved repository base.' }) },
    {
      title: 'Independent verification', state: verified ? 'done' : receipt || interrupted ? 'wrong' : candidate ? 'now' : 'todo', result: verified ? 'Checks passed' : receipt && !currentPolicy ? 'Made under the previous policy' : receipt ? 'Checks need attention' : interrupted ? 'Stopped before its result was recorded' : 'Evidence before approval',
      body: stack([verified ? '' : note({ text: 'A fresh, isolated verifier runs the fixed checks in your registered policy.' }), checks.length ? factChecks(checks.map(check => ({ ok: check.passed, text: `${check.id} ${check.passed ? 'passed' : 'did not pass'}` })), { label: 'Independent checks' }) : '']),
    },
    {
      title: 'Your decision', state: approval ? 'done' : verified ? 'now' : 'todo', result: approval ? `Commit approved. Recorded by ${approval.actor}.` : 'Review the evidence',
      body: approval ? '' : note({ text: publishes ? 'Inspect the change and its check results, then accept this specific commit into a pull request.' : 'Inspect the change and its check results, then approve this specific commit.' }),
    },
    publication ? { title: 'Pull request', state: publication.state, result: publication.result, body: stack([note({ text: publication.text }), publication.pullRequest ? outside(`Open pull request #${publication.pullRequest.number}`, publication.pullRequest.url, { variant: 'secondary' }) : '']) } : null,
  ].filter(Boolean);
  const due = steps.find(({ state }) => state !== 'done');
  if (due && withAction) due.actions = stepButton(model, gate, { size: 'sm' });
  return guidedSteps(steps, { label: 'Steps of the delivery gate', all: true });
}

const problem = (title, text, actions) => `<div role="alert">${callout({ tone: 'danger', title, body: `<p>${escape(text)}</p>`, actions })}</div>`;

/**
 * The delivery gate of a finished session under a Ploeg execution: the frozen candidate commit, independent
 * verification against the registered policy, the operator's approval of that exact commit, and its pull request when
 * this workbench publishes. '' when the session does not go through the gate.
 * @param {object} model
 * @param {{ withAction?: boolean, level?: number }} [options] `withAction` puts the button in the step that is due, for a page that does not show it above.
 * @returns {string}
 */
export function deliveryPart(model, { withAction = true, level = 2 } = {}) {
  if (!inGate(model)) return '';
  const gate = gateProgress(model);
  const { candidate, publishes, currentPolicy, interrupted } = gate;
  return section({
    id: 'session-delivery', title: 'Delivery gate', level,
    description: publishes ? 'Accepting a verified commit opens one pull request through the trusted publisher. Merging stays with you.' : 'Publication is disabled in this workbench baseline. Approval does not push, merge or deploy.',
    body: stack([
      model.deliveryPublishError ? problem('The pull request was not opened', model.deliveryPublishError) : '',
      model.deliveryError ? problem('Could not read the delivery status', model.deliveryError, button({ label: 'Try again', icon: 'refresh', size: 'sm', action: 'delivery-refresh' })) : '',
      withAction && (interrupted || !currentPolicy) ? `<div role="alert">${callout((({ tone, head, sub }) => ({ tone, title: head, body: `<p>${escape(sub)}</p>` }))(standsAt(model, gate)))}</div>` : '',
      candidate ? dl([['Commit', shortHash(candidate.canonicalSha)], ['Policy', shortHash(candidate.policySha256)], ['Git bundle', `<a href="/api/sessions/${encodeURIComponent(model.session.id)}/delivery/download" download>Review Git bundle</a>`]], { rows: true }) : '',
      gateSteps(model, gate, { withAction }),
    ]),
  });
}
