import type { CardRuleSettings } from './cards/settings.ts';
import type { ExecutionFailure } from './failures.ts';
import type { Candidate } from './candidates.ts';
import type { TaskSourceConfig, TaskSnapshot } from './tasks.ts';
import type { DeliveryConfig } from './delivery-config.ts';
import type { FlagSettings } from './flags.ts';
import type { McpHttpSettings } from './mcp-auth.ts';
import type { PersonTokenSettings } from './person-tokens.ts';
import type { Membership } from './tenancy.ts';
import type { CostExportReader } from './cost-export-readers.ts';
import type { OpenBaoSettings } from './audit/signer.ts';
import type { ObjectStoreSettings } from './audit/object-store.ts';
import type { RateLimits } from './rate-limits.ts';
import type { HstsSettings } from './security-headers.ts';
import type { IdentitySettings } from './identity/settings.ts';
import type { AcceptanceCalendar } from './delivery-ledger.ts';
import type { BillingSettings } from './billing-export.ts';
import type { NotificationSettings } from './notify/settings.ts';
import type { DictationSettings } from './dictation.ts';

/** A model that reads prototypes, with its limits. `name` is what people choose and see, `goesTo` where the material goes. */
export type RefinerModel = { name?: string; goesTo?: string; baseUrl: string; keyEnv: string; model: string; effort?: 'low' | 'medium' | 'high'; temperature?: number; topP?: number; readChars: number; outputTokens: number; timeoutSeconds: number; parallel: number };
/** A model that reads and writes, with the model that checks what it wrote when that is another one. */
export type ReadingModelSettings = RefinerModel & { checker?: RefinerModel };

export type SessionStatus = 'queued' | 'running' | 'waiting_input' | 'exporting' | 'paused' | 'completed' | 'failed' | 'cancelled' | 'interrupted';
export type RunStatus = 'queued' | 'running' | 'waiting_input' | 'completed' | 'failed' | 'cancelled' | 'paused';
export type UserRole = 'admin' | 'operator' | 'viewer';
/**
 * A signed-in person. `memberships` are the Tenant and Client memberships they hold, checked while `tenancy.enforce`
 * is on (system ADR-0017). `maintains` holds the repositories, by their repository key, that this person was shown to
 * maintain on the forge for the request being answered; it is never stored.
 */
export type User = { id: string; name: string; role: UserRole; memberships?: Membership[]; maintains?: ReadonlySet<string> };
export type RepositoryAccess = { username: string; password: string };
/** A git URL prefix fetched from another address: `insteadOf` is what repository URLs say, `url` is where git goes. */
export type GitRewrite = { url: string; insteadOf: string };
/** Read-only gateway MCP tools for sessions on one repository: keys are minted into this LiteLLM team with exactly these MCP access groups. */
export type RepositoryMcp = { litellmTeamId: string; accessGroups: string[] };
/** A registered repository. `tenant` (the default Tenant when absent) and `client` name its owner (system ADR-0017). */
export type Repository = { id: string; name: string; description: string; url: string; baseBranch: string; verify: string[]; trackerUrl?: string; executionOwner?: 'interactive' | 'ploeg'; sessionLinks?: boolean; access?: RepositoryAccess; mcp?: RepositoryMcp; tenant?: string; client?: string; stored?: true };
export type TeamRole = { id: string; name: string; mode: 'write' | 'read'; instruction: string; model?: string; maxToolCalls?: number };
export type Team = { id: string; name: string; description: string; roles: TeamRole[] };
export type RuntimeKind = 'demo' | 'opencode' | 'command';
export type WorkspaceBackend = 'local' | 'docker' | 'kubernetes';
export type WorkspaceTransport = 'publish' | 'pull';
export type Placement = { id: WorkspaceBackend; name: string; isolation: 'working-directory' | 'container' | 'pod'; default: boolean };
export type Artifact = { id: string; name: string; kind: 'diff' | 'test' | 'summary' | 'link' | 'transcript'; content: string; url?: string };
export type GatewayRequest = { id: string; at: string; durationMs?: number; firstTokenMs?: number; provider?: string; host?: string; geo?: string; model: string; group?: string; tier?: string; cause?: string; savingsUsd?: number; retries: number; fallbacks: number; guardrails: string[]; cacheHit: boolean; cachedTokens: number; inputTokens: number; outputTokens: number; usd: number; status: 'success' | 'failure'; error?: string; callId?: string; harness?: string; roleId?: string; violation?: string };
export type SessionReview = { decision: 'accepted' | 'rejected'; by: string; byName: string; at: string; note?: string };
export type ModelUsage = { model: string; group?: string; requests: number; failures: number; usd: number; inputTokens: number; outputTokens: number };
export type Run = { id: string; sessionId: string; roleId: string; roleName: string; mode: 'write' | 'read'; status: RunStatus; startedAt?: string; finishedAt?: string; summary?: string; verdict?: 'approve' | 'request_changes' | 'inconclusive'; verdictSource?: 'result' | 'transcript'; nativeId?: string; costUsd: number; promptSha?: string };
export type SessionOutcome = { work: 'change' | 'investigation'; candidate: 'captured' | 'unavailable'; verification: 'not_performed'; review: 'approved' | 'changes_requested' | 'inconclusive' | 'not_required' };
export type ExecutionBinding = { id: string; workItemId: string; team: string; state: string; revision: number; generation: number; supervision: 'human' | 'background'; expiresAt: string; stopConfirmed: boolean };
export type Session = { execution?: ExecutionBinding; id: string; title: string; objective: string; repositoryId: string; teamId: string; /** @deprecated The same Team as `teamId`, kept in stored and served sessions for one release (system ADR-0036). */ crewId?: string; runtime: RuntimeKind; placement?: WorkspaceBackend; approval?: 'manual' | 'auto'; model?: string; ownerId: string; ownerName: string; status: SessionStatus; budgetUsd: number; spentUsd: number; observedUsd?: number; usage?: ModelUsage[]; requests?: GatewayRequest[]; review?: SessionReview; costStatus: 'demo' | 'observed' | 'settled' | 'unknown'; createdAt: string; updatedAt: string; branch: string; trackerUrl?: string; sourceTask?: TaskSnapshot; candidate?: Candidate; outcome?: SessionOutcome; workspace?: Workspace; runs: Run[]; artifacts: Artifact[]; blocker?: string; failure?: ExecutionFailure; workItemClosedAt?: string; previousSessionId?: string };
export type Event = { id: number; sessionId: string; type: string; at: string; actor: string; runId?: string; data: Record<string, unknown> };
export type WorkspaceWaitPhase = 'scheduling' | 'capacity' | 'creating' | 'image_unavailable' | 'container_error' | 'cloning' | 'starting' | 'connecting';
export type WorkspaceWait = { sessionId: string; phase: WorkspaceWaitPhase; since: string; reason?: string };
export type Workspace = { id: string; backend: 'demo' | 'local' | 'external' | 'docker' | 'kubernetes'; directory: string; endpoint?: string; nativeSessionId?: string; metadata?: Record<string, string> };
export type PermissionRequest = { id: string; sessionId: string; runId: string; nativeId: string; kind: 'permission' | 'question'; permission?: string; title: string; detail: string; options?: string[]; questions?: unknown[]; resolved?: boolean };
export type ModelConfig = { id: string; name: string; providerId: string; modelId: string };
/** Where people look things up as themselves while they refine, which reading models may have what they find, and how many days a copy of it stays. */
export type KnowledgeSettings = { name: string; url: string; personTokens: PersonTokenSettings; readers: string[]; keepDays: number };
export type AppConfig = {
  delivery?: DeliveryConfig;
  mode: 'demo' | 'live'; host: string; port: number; dataDir: string; publicDir: string; browserDir?: string; baseUrl?: string;
  repositories: Repository[]; teams: Team[]; models: ModelConfig[];
  taskSources?: TaskSourceConfig[];
  execution?: { team: string; heartbeatMs?: number };
  runtime: { kind: RuntimeKind; backend: WorkspaceBackend | 'external'; backends?: WorkspaceBackend[]; endpoint?: string; username?: string; password?: string; binary?: string; image?: string; command?: string[]; timeoutMs: number; agentEnvironment?: string[]; maxToolCalls?: number; briefCheck?: boolean; reconnectGraceMs?: number };
  docker?: { image: string; socketPath?: string; network?: string; cpus?: number; memoryMb?: number; pidsLimit?: number; gatewayUrl?: string; provisionTimeoutMs?: number; user?: string; transport?: WorkspaceTransport; relayUrl?: string };
  litellm?: { baseUrl: string; adminUrl: string; masterKey: string; models: string[]; ttl: string; settlementDelayMs?: number };
  kubernetes?: { namespace: string; image: string; storageClass?: string; storageSize: string; cpu: string; memory: string; cpuRequest?: string; memoryRequest?: string; apiUrl?: string; tokenFile?: string; caFile?: string; pullPolicy?: string; ingressFrom?: Record<string, unknown>[]; egress?: Record<string, unknown>[]; gitSecretName?: string; gitRewrites?: GitRewrite[]; agentSecrets?: string[]; imagePullSecrets?: string[]; provisionTimeoutMs?: number; transport?: WorkspaceTransport; relayUrl?: string; provisioner?: 'pod' | 'sandbox'; userNamespaces?: boolean; runtimeClassName?: string; sandbox?: { runtimeClassName?: string; warmPool?: string }; workspaceRetentionDays?: number; volumeDeleteAnnotations?: Record<string, string> };
  auth: { secureCookies: boolean; sessionHours: number; localLogin?: boolean; agentHostOrigins?: string[]; agentHostOriginMode?: 'report' | 'enforce'; bootstrapPassword?: string; bootstrapName: string; oidc?: { issuer: string; subjectNamespace?: string; clientId: string; clientSecret?: string; scopes: string[]; displayName: string; roleClaim: string; groupsClaim: string; roles: Record<UserRole, string[]>; exchange?: { audiences: string[]; match: 'subject' | 'email'; provision: boolean } } };
  /** `unfold-mcp` served over Streamable HTTP on its own path, from `UNFOLD_MCP_*`; off when absent. */
  mcp?: McpHttpSettings;
  maxConcurrentSessions: number; maxBudgetUsd: number;
  ploeg?: { url: string; /** The computer listener of Ploeg's credential gateway, for Runs on a person's own computer (Ploeg ADR-0232). */ computerGateway?: string; tokenEnv?: string; teams?: string[]; userTeams?: Record<string, string[]>; sharedTeams?: string[]; connects?: string[]; forgeLogins?: Record<string, string>; trackerUrl?: string; demo?: boolean; personTokens?: PersonTokenSettings; models?: KnownModel[] };
  links?: { gitlab?: { baseUrl: string; clientId?: string; scopes: string[] }; clickup?: { clientId?: string; clientSecret?: string; apiUrl: string; appUrl: string } };
  gatewayPolicy?: { providers?: string[]; regions?: string[] };
  cards?: { backfillPeriods: number; teams: Record<string, { lengthDays: number; anchor: string }>; publishPullRequestComment?: boolean; rules?: CardRuleSettings };
  /** The Run health judge's gateway models, in order of preference (RFC-0007). */
  runHealth?: { judgeModels: string[] };
  /** What each Team pinned of the Work Kind expectations Run health judges against (RFC-0009), by Team and Work Kind. */
  judgement?: { teams: Record<string, { expectations: Record<string, { readMinutes?: number; firstChangeMinutes?: number; cycles?: number; verifyBeforeShip?: boolean }> }> };
  /** The model that reads a prototype and writes Stories: an OpenAI-compatible address, Unfold's own key named by `keyEnv`, whose budget the gateway holds, and how much is read, written and done at once. Absent, refining is off. */
  refiner?: ReadingModelSettings & { others?: ReadingModelSettings[] };
  /** A knowledge source people look in as themselves while they refine a prototype: its MCP address, how their sign-in is exchanged for a token it accepts, the `refiner` models that may read what comes from it, and how many days a copy stays. Absent, nothing is looked up. */
  knowledge?: KnowledgeSettings;
  /** The decider the tripwire asks (RFC-0008): an OpenAI-compatible gateway, Unfold's own key named by `keyEnv`, and a cap on requests per minute. Absent, the tripwire is off. */
  decider?: { baseUrl: string; keyEnv: string; model: string; name: string; requestsPerMinute: number };
  /** The model that writes down what a person says (ADR 0096). Absent, nobody is offered a microphone. */
  dictation?: DictationSettings;
  cardThemes?: { directory?: string; assetQuotaMb: number; ai?: { baseUrl: string; model: string; keyEnv: string; maxTokens: number; timeoutMs: number; requestsPerHour: number } };
  observability?: { grafanaUrl?: string; dashboards?: Record<string, string>; tracesDatasource?: string; logsDatasource?: string; logsUrl?: string; logsFields?: { namespace?: string; pod?: string; container?: string }; metricsUrl?: string; traceQuery?: string; logsQuery?: string };
  insight?: InsightConfig;
  /** The security audit's retention and OTLP endpoint (`src/audit/settings.ts`). */
  audit?: AuditConfig;
  /** The bucket Unfold backs its own database up to (`src/backup/settings.ts`); absent when it makes no backups. */
  backup?: BackupConfig;
  errorReports?: ErrorReportConfig;
  mcpServers?: McpServersConfig;
  productEvents?: boolean;
  /** The notification channels the deployment offers (system ADR-0026). Absent, no channel is configured. */
  notifications?: NotificationSettings;
  /** The deployment's feature flag rules (ADR 0043): an inline flagd document and an optional watched flagd file. */
  flags?: FlagSettings;
  reports?: ReportTarget | null;
  /** The extra non-working dates the silent Acceptance timer skips (proposed; ADR-0006's holiday calendar is open). */
  acceptanceCalendar?: AcceptanceCalendar;
  /** Whether Tenant and Client memberships limit what people reach (system ADR-0017). Absent means not enforced. */
  tenancy?: { enforce: boolean };
  /** The non-public hosts, addresses and CIDR ranges outbound webhooks may still reach. Absent, only public targets. */
  outboundEvents?: { allowedPrivateTargets: string[] };
  /** The reverse proxies whose `X-Forwarded-For` names the client: IP addresses and CIDR ranges. Absent trusts none. */
  trustedProxies?: string[];
  /** `Strict-Transport-Security` on every response. Absent sends none, as for an http `baseUrl`. */
  hsts?: HstsSettings;
  /** The per-person and per-address rate limits of the HTTP surface. Absent, the defaults apply. */
  rateLimits?: RateLimits;
  /** Where accepted Work Items are written as billing lines: the exporter and its settings. Absent means billing is off. */
  billing?: BillingSettings;
  /** SCIM provisioning (`identity`). */
  identity?: IdentitySettings;
  /** The machines that read the FOCUS cost export with their own Kubernetes service account token (ADR 0071). Absent means none. */
  costExportReaders?: CostExportReader[];
};

/** Where Report a problem files: a connection to a tracker whose adapter files issues (a named task source, or one of its own), the repository or project, and an optional line the success screen shows. */
export type ReportTarget = { source: TaskSourceConfig; project: string; acknowledgement?: string };
/** Where errors and notable failures are reported: a Sentry-protocol DSN, an OTLP/HTTP logs URL, or both, and the environment name reports carry. */
export type ErrorReportConfig = { sentryDsn?: string; otlpUrl?: string; environment: string };
/** What people call a gateway model and where it runs. `names` holds the gateway aliases and the names the gateway records for it; `ownHardware` says whether the work stays on hardware of the installation's owner. */
export type KnownModel = { names: string[]; label: string; runsOn: string; ownHardware: boolean };
/** Remote MCP servers people connect their own editor to: each an exact URL and the public OAuth client their sign-in uses. Never a token. */
export type McpServersConfig = { ploeg?: { url: string; clientId: string } };
/** How long the security audit keeps records, and where its OTLP logs go when export is on. */
export type AuditConfig = { retentionDays: number; otlp?: { url: string; headers: Record<string, string> }; openbao?: OpenBaoSettings; checkpointStorage?: ObjectStoreSettings };
/** Where Unfold backs its own database up to, how often, for how long, and the backup to go back to at the next start. */
export type BackupConfig = { bucket: ObjectStoreSettings; everyHours: number; keepDays: number; restore?: string };
export type InsightConfig = { export: 'off' | 'faro' | 'otlp'; url?: string; level: 'aggregate' | 'events' };
/** One product event the browser or VS Code extension posted, after the catalogue checked it. */
export type InsightEvent = { name: string; at: string; session: string; screen: string; workItemId?: number; shiftId?: number; props: Record<string, string | number | boolean> };
export type RuntimeEvent = { type: string; data: Record<string, unknown> };
export type Emit = (event: RuntimeEvent) => void;
export type Credential = { key: string; alias: string; budgetUsd: number; reference: string };
/** One Run's turn. `continuing` marks a turn whose prompt the workspace accepted before the workbench restarted: the runtime observes it to the end and never prompts again. */
export type ExecutionContext = { session: Session; run: Run; repository: Repository; role: TeamRole; workspace: Workspace; model?: ModelConfig; prompt: string; signal: AbortSignal; emit: Emit; continuing?: boolean };
export type ExecutionResult = { summary: string; verdict?: 'approve' | 'request_changes' | 'inconclusive'; artifacts: Artifact[]; costUsd?: number; nativeId?: string };
export interface AgentRuntime {
  kind: RuntimeKind;
  prepare(session: Session, repository: Repository, credential: Credential | undefined, signal: AbortSignal): Promise<Workspace>;
  provisioning?(): WorkspaceWait[];
  execute(context: ExecutionContext): Promise<ExecutionResult>;
  captureCandidate?(session: Session, repository: Repository): Promise<Candidate>;
  respond?(workspace: Workspace, request: PermissionRequest, answer: { decision?: 'once' | 'always' | 'reject'; answers?: string[][] }): Promise<void>;
  interrupt(workspace: Workspace): Promise<void>;
  dispose(workspace: Workspace): Promise<void>;
  /** Deletes a disposed workspace's retained volume; true when this runtime keeps one and asked for it to go. */
  releaseVolume?(workspace: Workspace): Promise<boolean>;
  /** Whether this workspace keeps working while the workbench restarts and can be reattached afterwards. */
  reattachable?(workspace: Workspace): boolean;
  /** Reattaches a workspace that kept working through a workbench restart; false when it is gone or its worker did not reconnect within `withinMs`. */
  reattach?(workspace: Workspace, signal: AbortSignal, withinMs: number): Promise<boolean>;
  /** Revokes the workspace worker's relay credential and keeps the workspace's storage. */
  revokeWorker?(workspace: Workspace): Promise<void>;
}
