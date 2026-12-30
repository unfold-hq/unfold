const failureStages = { credentials: 'Gateway authorization', workspace: 'Workspace setup', runtime: 'Runtime startup', prompt: 'Prompt submission', execution: 'Agent execution' };
const stepVerbs = ['do not', 'confirm', 'inspect', 'reconcile', 'check', 'ask', 'authorize', 'read', 'sharpen', 'raise', 'wait', 'resume', 'review', 'retry', 'try', 'verify', 'rotate', 'revoke', 'fix', 'update', 'open', 'run', 'stop'];
const startsWithVerb = text => { const lower = text.toLowerCase(); return stepVerbs.some(verb => lower === verb || lower.startsWith(`${verb} `)); };
const certainSubmissions = new Set(['not_submitted', 'rejected', 'accepted']);

/** What a session was doing when it failed, in words that go before `failed`. */
export function failureStage(failure) {
  if (failure?.category === 'policy_violation') return 'Gateway policy';
  if (failure?.category === 'runaway') return 'Tool-call limit';
  return failureStages[failure?.stage] || 'Execution';
}

/**
 * Turns a failure's remediation into numbered steps and context. Each sentence that starts with an instruction
 * becomes a step; a sentence that lists several instructions (`Confirm X, inspect Y and reconcile Z.`) becomes one
 * step per instruction. Other sentences are context, kept in order.
 * @param {string} text
 * @returns {{ steps: string[], notes: string[] }}
 */
export function remediationSteps(text) {
  const sentences = String(text ?? '').trim().split(/(?<=[.!?])\s+(?=[A-Z])/).map(sentence => sentence.trim()).filter(Boolean);
  const steps = [];
  const notes = [];
  for (const sentence of sentences) {
    if (!startsWithVerb(sentence)) { notes.push(sentence); continue; }
    const body = sentence.replace(/[.!?]$/, '');
    const parts = body.split(/,\s+|\s+and\s+/);
    if (parts.length > 1 && parts.every(startsWithVerb)) steps.push(...parts.map(part => `${part[0].toUpperCase()}${part.slice(1)}.`));
    else steps.push(sentence);
  }
  return { steps, notes };
}

/**
 * Why a failed session may not be tried again: `submission` when Unfold cannot tell whether the first prompt reached the
 * agent, `ploeg` when Ploeg ran it (it has an execution binding, or this installation shares execution with Ploeg), which
 * the server always refuses with `new_authorization_required`, `spend` while its spend is unreconciled, otherwise null.
 */
export function retryHold(session, { sharedExecution = false } = {}) {
  if (!certainSubmissions.has(session.failure?.promptAcceptance)) return 'submission';
  if (session.execution || sharedExecution) return 'ploeg';
  if (session.costStatus === 'unknown') return 'spend';
  return null;
}

/**
 * How a paused or interrupted session goes on, by what `GET /api/sessions/:id/recovery` lists: `resume` when it can
 * continue, `new_session` when Ploeg locked its key at the stop so that only a new session does the work, `checking`
 * until the server answered, and null for a session that is not stopped. An answer that never came leaves Resume to the server.
 * @param {{ status: string }} session
 * @param {{ settled: boolean, result: { stranded?: boolean, actions?: { id: string, available: boolean }[] } | null }} answer
 */
export function stoppedPath(session, answer) {
  if (!['paused', 'interrupted'].includes(session.status)) return null;
  if (!answer.settled) return 'checking';
  if (!answer.result) return 'resume';
  const resume = (answer.result.actions || []).find(action => action.id === 'resume');
  return resume?.available === false && answer.result.stranded ? 'new_session' : 'resume';
}
