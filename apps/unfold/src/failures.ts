import type { GatewayErrorKind } from './gateway-errors.ts';
import { plainRedactedText } from './redaction.ts';

export type FailureCategory = 'missing_executable' | 'workspace_setup' | 'capacity' | 'gateway_rejected' | 'budget_exhausted' | 'policy_violation' | 'runaway' | 'harness_rejected' | 'connectivity' | 'timeout' | 'cancelled' | 'prompt_acceptance_unknown' | 'runtime_failure' | 'review_incomplete' | 'input_unresolved';
export type FailureStage = 'credentials' | 'workspace' | 'runtime' | 'prompt' | 'execution';
export type PromptAcceptance = 'not_submitted' | 'rejected' | 'accepted' | 'unknown';
export type ExecutionFailure = { category: FailureCategory; stage: FailureStage; message: string; remediation: string; promptAcceptance: PromptAcceptance; automaticRetry: false; detail?: string };

const maxDetailChars = 2000;
const details = new WeakMap<RuntimeFailure, string>();
const gatewayCauses = new WeakMap<RuntimeFailure, GatewayErrorKind>();

export function safeDetail(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = plainRedactedText(value).trim();
  if (!cleaned) return undefined;
  return cleaned.length > maxDetailChars ? '…' + cleaned.slice(-maxDetailChars) : cleaned;
}

const descriptions: Record<FailureCategory, { message: string; remediation: string; beforePrompt?: string }> = {
  capacity: { message: 'No machine had room to start the workspace.', remediation: 'Try again in a few minutes. The Status page shows when there is room again.' },
  missing_executable: { message: 'A required runtime or workspace executable is unavailable.', remediation: 'Ask an administrator to check the configured executable, its permissions and the workspace image before starting new work.' },
  workspace_setup: { message: 'The workspace could not be prepared.', remediation: 'Check the registered repository, clone access, workspace storage and provisioning policy. Inspect restricted infrastructure logs using the session identifier.' },
  budget_exhausted: { message: 'The session spent the budget it was given.', remediation: 'Start a new session with a larger budget or a smaller task. The gateway settles the spend it already recorded within a minute.' },
  runaway: { message: 'A role exceeded its tool-call limit without finishing.', remediation: 'Read the transcript for what it kept doing. Sharpen the brief or raise the role\'s tool-call limit, then try again.' },
  policy_violation: { message: 'A model request left the providers or regions this workbench allows.', remediation: 'The session was stopped and its gateway credential revoked. Check the gateway route for the model and the workbench policy before starting new work.' },
  gateway_rejected: { message: 'The model gateway rejected a request.', remediation: 'Ask an administrator to check the registered model route, scoped credential, budget and gateway policy. Reconcile prior spend before starting new work.' },
  harness_rejected: { message: 'The agent runtime rejected a request or reported a failure.', remediation: 'Check runtime authentication, model configuration and adapter compatibility. Inspect the retained evidence and reconcile spend before starting new work.' },
  connectivity: { message: 'The required service could not be reached or its response was interrupted.', remediation: 'Check service health, DNS, TLS and permitted network egress. Inspect the remote session and reconcile spend before starting new work.', beforePrompt: 'Check service health, DNS, TLS and permitted network egress. The Status page shows what is affected right now.' },
  timeout: { message: 'The operation exceeded its configured time limit.', remediation: 'Check workspace readiness, service health and the configured timeout. Confirm the remote turn has stopped and reconcile spend before starting new work.', beforePrompt: 'Check workspace readiness, service health and the configured timeout. The Status page shows what is affected right now.' },
  cancelled: { message: 'The operator requested execution to stop.', remediation: 'Wait for interruption and spending reconciliation before an explicit resume. Cancellation never schedules replacement work.' },
  prompt_acceptance_unknown: { message: 'Prompt acceptance is unknown; the runtime may already have started paid work.', remediation: 'Do not resubmit the prompt. Confirm the remote turn has stopped, inspect its evidence and reconcile gateway spend before deciding whether to start new work.' },
  runtime_failure: { message: 'Execution failed without a recognized safe diagnosis.', remediation: 'Inspect the retained evidence and restricted runtime logs using the session identifier. Confirm interruption and reconcile spend before starting new work.' },
  review_incomplete: { message: 'A required reviewer did not explicitly approve the change.', remediation: 'Inspect the reviewer findings and verification evidence. A person must decide whether to revise the change or request another review.' },
  input_unresolved: { message: 'Execution returned while an operator request was unresolved.', remediation: 'Inspect the recorded permission or question and the runtime evidence. A completed response cannot substitute for the missing operator decision.' },
};

const stageDescriptions: Partial<Record<`${FailureCategory}:${FailureStage}`, { message: string; remediation: string; beforePrompt?: string }>> = {
  'timeout:runtime': { message: 'The agent tool in the workspace did not answer in time while the Run was starting.', remediation: 'Try again. If it keeps happening, check the workspace image and the Status page.', beforePrompt: 'Nothing reached the model, so nothing was spent. Try again; if it keeps happening, check the workspace image and the Status page.' },
  'connectivity:execution': { message: 'The workspace stopped answering while the agent worked.', remediation: 'Ask an administrator whether the machine it ran on is gone or overloaded. Start a new session to do the work again. Changes the agent had not handed over stay behind in that workspace.' },
};

const gatewayRefusals: Partial<Record<GatewayErrorKind, { message: string; remediation: string }>> = {
  model_unavailable: { message: 'The model gateway does not offer the model this session asked for.', remediation: 'Ask an administrator to compare the gateway\'s model list with the models in Unfold\'s configuration: every modelId there must be a model the gateway offers. A new session fails the same way until then.' },
  key_rejected: { message: 'The model gateway refused the key this session was given.', remediation: 'Start a new session, which gets a new key. If that one is refused too, ask an administrator to check that Unfold and Ploeg use the same gateway.' },
  provider_auth: { message: 'The model provider refused the gateway\'s own credential.', remediation: 'Ask an administrator to replace the provider\'s key in the gateway. A new session fails the same way until then.' },
  provider_quota: { message: 'The quota or credit at the model provider is used up.', remediation: 'Ask an administrator to raise it at the provider. A new session fails the same way until then.' },
  rate_limited: { message: 'The model gateway or its provider is limiting requests.', remediation: 'Start a new session in a few minutes. If it keeps happening, ask an administrator to raise the limit.' },
  context_too_long: { message: 'The session grew longer than the model can read.', remediation: 'Start a new session with a smaller task, or choose a model that reads more.' },
  content_filtered: { message: 'The model provider refused the prompt under its content rules.', remediation: 'Reword the brief, or choose a model from another provider.' },
  provider_unavailable: { message: 'The model provider did not answer the gateway.', remediation: 'Start a new session in a few minutes. If it keeps happening, ask an administrator to check the provider in the gateway.' },
};

const stages = new Set<FailureStage>(['credentials', 'workspace', 'runtime', 'prompt', 'execution']);
const acceptances = new Set<PromptAcceptance>(['not_submitted', 'rejected', 'accepted', 'unknown']);

export function executionFailure(category: FailureCategory, stage: FailureStage, promptAcceptance: PromptAcceptance, detail?: unknown, gatewayCause?: GatewayErrorKind): ExecutionFailure {
  const safeCategory = typeof category === 'string' && Object.hasOwn(descriptions, category) ? category : 'runtime_failure';
  const safeStage = stages.has(stage) ? stage : 'execution';
  const safeAcceptance = acceptances.has(promptAcceptance) ? promptAcceptance : 'unknown';
  const safe = safeDetail(detail);
  const refusal: { message: string; remediation: string; beforePrompt?: string } | undefined = safeCategory === 'gateway_rejected' && gatewayCause && Object.hasOwn(gatewayRefusals, gatewayCause) ? gatewayRefusals[gatewayCause] : undefined;
  const { message, remediation, beforePrompt } = refusal ?? stageDescriptions[`${safeCategory}:${safeStage}`] ?? descriptions[safeCategory];
  return { category: safeCategory, stage: safeStage, message, remediation: safeAcceptance === 'not_submitted' && beforePrompt ? beforePrompt : remediation, promptAcceptance: safeAcceptance, automaticRetry: false, ...(safe ? { detail: safe } : {}) };
}

export class RuntimeFailure extends Error {
  readonly category: FailureCategory;
  readonly stage: FailureStage;
  readonly promptAcceptance: PromptAcceptance;
  readonly httpStatus?: number;

  constructor(category: FailureCategory, stage: FailureStage, promptAcceptance: PromptAcceptance = 'not_submitted', httpStatus?: number, detail?: string, gatewayCause?: GatewayErrorKind) {
    const failure = executionFailure(category, stage, promptAcceptance, detail, gatewayCause);
    super(failure.message);
    this.name = 'RuntimeFailure';
    this.category = failure.category;
    this.stage = failure.stage;
    this.promptAcceptance = failure.promptAcceptance;
    this.httpStatus = httpStatus;
    if (failure.detail) details.set(this, failure.detail);
    if (gatewayCause) gatewayCauses.set(this, gatewayCause);
  }

  get detail(): string | undefined { return details.get(this); }

  /** What the model gateway's refusal means, for a `gateway_rejected` failure whose answer said so. */
  get gatewayCause(): GatewayErrorKind | undefined { return gatewayCauses.get(this); }
}

export function classifyFailure(error: unknown, stage: FailureStage, promptAcceptance: PromptAcceptance = 'not_submitted'): ExecutionFailure {
  if (error instanceof RuntimeFailure) return executionFailure(error.category, error.stage, error.promptAcceptance, details.get(error), gatewayCauses.get(error));
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  const causeCode = error instanceof Error && error.cause && typeof error.cause === 'object' && 'code' in error.cause ? error.cause.code : undefined;
  if (error instanceof Error && error.name === 'TimeoutError' || ['ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT'].includes(String(code ?? causeCode))) return executionFailure('timeout', stage, promptAcceptance);
  if (['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_SOCKET', 'CERT_HAS_EXPIRED', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'ERR_TLS_CERT_ALTNAME_INVALID'].includes(String(code ?? causeCode))) return executionFailure('connectivity', stage, promptAcceptance);
  return executionFailure(stage === 'workspace' ? 'workspace_setup' : 'runtime_failure', stage, promptAcceptance);
}

export function transportFailure(error: unknown, stage: FailureStage): RuntimeFailure {
  const failure = classifyFailure(error, stage);
  return new RuntimeFailure(failure.category === 'runtime_failure' || failure.category === 'workspace_setup' ? 'connectivity' : failure.category, stage);
}

/** The abort reason a stopping workbench gives the turns it leaves working in their workspaces, to reattach after it restarts. */
export function workbenchRestart(): DOMException { return new DOMException('The workbench is restarting; the workspace keeps working', 'WorkbenchRestart'); }

/** Whether a turn was aborted only because the workbench is restarting, so its workspace must be left working. */
export function leftWorkingForRestart(signal: AbortSignal): boolean { return signal.aborted && (signal.reason as { name?: unknown } | undefined)?.name === 'WorkbenchRestart'; }
