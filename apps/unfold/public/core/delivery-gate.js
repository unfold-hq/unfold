/** What the pull request step says when Ploeg refused to reserve publication. */
export const refusedResult = 'Refused';

/**
 * Whether the open session goes through the delivery gate instead of a plain review: it runs under a Ploeg
 * execution on a repository with a delivery policy, and its team finished.
 * @param {{ session?: object, bootstrap?: object }} state
 * @returns {boolean}
 */
export function deliveryGated(state) {
  const session = state.session;
  return Boolean(session?.execution && state.bootstrap?.deliveryRepositories?.includes(session.repositoryId) && session.status === 'completed');
}

/**
 * The state a delivery-gated session shows in the list and on its page: "Awaiting your approval" until the
 * approval of the current candidate is known to be recorded, then "Commit approved", and "Pull request #N opened"
 * once the publisher's pull request is verified. Returns null when the session does not go through the gate.
 * @param {{ session?: object, bootstrap?: object, delivery?: object|null }} state
 * @returns {{ key: string, label: string, tone: string, glyph: string } | null}
 */
export function deliveryStatus(state) {
  if (!deliveryGated(state)) return null;
  const view = state.delivery;
  const approved = Boolean(view?.approval && (!view.candidate || view.candidate.policySha256 === view.policySha256));
  const pullRequest = view?.publication?.phase === 'published' ? view.publication.pullRequest : undefined;
  if (pullRequest) return { key: 'pull_request_opened', label: `Pull request #${pullRequest.number} opened`, tone: 'success', glyph: 'pull-request' };
  return approved ? { key: 'commit_approved', label: 'Commit approved', tone: 'success', glyph: 'check-circle' } : { key: 'awaiting_approval', label: 'Awaiting your approval', tone: 'review', glyph: 'shield' };
}

const inFlight = ['reserving', 'authorized', 'pushed', 'proposed'];
const stuckText = Object.freeze({
  recovery_required: 'Publishing stopped before Unfold could confirm it was allowed to push. Nothing was pushed. An operator reconciles it with Ploeg before anything continues.',
  unknown: 'The branch or pull request on the forge does not match this commit, so Unfold stopped and closed anything it could not verify. A person decides what happens next.',
});

/**
 * Where the pull request of a gated session stands when this workbench publishes: what accepting does, then its
 * progress, the verified pull request, or why it stopped. Null when publishing is disabled and nothing was ever reserved.
 * @param {{ publicationEnabled?: boolean, publication?: { phase: string, branch: string, pullRequest?: { number: number, url: string } } } | null | undefined} view
 * @param {boolean} busy
 * @returns {{ state: 'done'|'now'|'wrong'|'todo', result: string, text: string, pullRequest?: { number: number, url: string } } | null}
 */
export function publicationStage(view, busy) {
  const publication = view?.publication;
  if (!view?.publicationEnabled && !publication) return null;
  const pullRequest = publication?.phase === 'published' ? publication.pullRequest : undefined;
  if (pullRequest) return { state: 'done', result: `Pull request #${pullRequest.number}`, text: `Opened from ${publication.branch}. Merging it stays with you on the forge.`, pullRequest };
  if (busy || inFlight.includes(publication?.phase)) return { state: 'now', result: 'Publishing…', text: publication ? `Pushing this commit to ${publication.branch} and opening one pull request.` : 'Pushing this commit to its own branch and opening one pull request.' };
  if (stuckText[publication?.phase]) return { state: 'wrong', result: 'Needs recovery', text: stuckText[publication.phase] };
  if (publication?.phase === 'refused') return { state: 'wrong', result: refusedResult, text: 'Ploeg refused to reserve publication for this commit, for example because its delivery policy does not allow publishing. Nothing was pushed.' };
  return { state: 'todo', result: 'Opens after your decision', text: 'Accepting pushes this exact commit to its own branch and opens one pull request. Merging it stays with you.' };
}

function allowedStep(model, { verified, approval, interrupted }) {
  const view = model.delivery;
  if (!model.canOperate || model.deliveryError) return null;
  if (!verified) return view?.configured && !interrupted && !view.receipt ? 'verify' : null;
  if (!view.publicationEnabled) return approval ? null : 'approve';
  return !view.publication || inFlight.includes(view.publication.phase) ? 'publish' : null;
}

/**
 * How far the gate of a session is: which evidence stands, and the one step a person may take now. Evidence of a
 * registered policy that changed since counts for nothing.
 * @param {{ session: object, bootstrap: object, canOperate: boolean, delivery?: object|null, deliveryError?: string, deliveryBusy?: boolean }} model
 */
export function gateProgress(model) {
  const view = model.delivery;
  const candidate = view?.candidate;
  const receipt = view?.receipt;
  const currentPolicy = !candidate || candidate.policySha256 === view?.policySha256;
  const verified = receipt?.passed === true && candidate?.policySha256 === view?.policySha256;
  const facts = { candidate, receipt, currentPolicy, verified, approval: currentPolicy ? view?.approval ?? null : null, interrupted: view?.localPhase === 'interrupted', checks: view?.checks ?? [], publishes: Boolean(view?.publicationEnabled) };
  return { ...facts, step: allowedStep(model, facts), publication: publicationStage(view, facts.publishes && verified && Boolean(model.deliveryBusy)) };
}
