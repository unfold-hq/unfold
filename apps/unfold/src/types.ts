import type { CardRuleSettings } from './cards/settings.ts';
import type { TaskSourceConfig } from './tasks.ts';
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

export type UserRole = 'admin' | 'operator' | 'viewer';
/**
 * A signed-in person. `memberships` are the Tenant and Client memberships they hold, checked while `tenancy.enforce`
 * is on (system ADR-0017). `maintains` holds the repositories, by their repository key, that this person was shown to
 * maintain on the forge for the request being answered; it is never stored.
 */
export type User = { id: string; name: string; role: UserRole; memberships?: Membership[]; maintains?: ReadonlySet<string> };
/** A registered repository. `tenant` (the default Tenant when absent) and `client` name its owner (system ADR-0017). */
export type Repository = { id: string; name: string; description: string; url: string; baseBranch: string; trackerUrl?: string; sessionLinks?: boolean; tenant?: string; client?: string; stored?: true };
/** Where people look things up as themselves while they refine, which reading models may have what they find, and how many days a copy of it stays. */
export type KnowledgeSettings = { name: string; url: string; personTokens: PersonTokenSettings; readers: string[]; keepDays: number };
export type AppConfig = {
  mode: 'demo' | 'live'; host: string; port: number; dataDir: string; publicDir: string; browserDir?: string; baseUrl?: string;
  repositories: Repository[];
  taskSources?: TaskSourceConfig[];
  litellm?: { baseUrl: string; adminUrl: string; desktopModels?: Record<string, string[]> };
  auth: { secureCookies: boolean; sessionHours: number; localLogin?: boolean; agentHostOrigins?: string[]; agentHostOriginMode?: 'report' | 'enforce'; bootstrapPassword?: string; bootstrapName: string; oidc?: { issuer: string; subjectNamespace?: string; clientId: string; clientSecret?: string; scopes: string[]; displayName: string; roleClaim: string; groupsClaim: string; roles: Record<UserRole, string[]>; exchange?: { audiences: string[]; match: 'subject' | 'email'; provision: boolean } } };
  /** `unfold-mcp` served over Streamable HTTP on its own path, from `UNFOLD_MCP_*`; off when absent. */
  mcp?: McpHttpSettings;
  maxBudgetUsd: number;
  /** The Ploeg Unfold is connected to, or what holds for all of them together when `ploegs` names several. */
  ploeg?: { url: string; /** The computer listener of Ploeg's credential gateway, for Runs on a person's own computer (Ploeg ADR-0232). */ computerGateway?: string; tokenEnv?: string; /** An administrator connected it on the screen, so its token is in Unfold's own database. */ stored?: boolean; teams?: string[]; userTeams?: Record<string, string[]>; sharedTeams?: string[]; connects?: string[]; trackerUrl?: string; demo?: boolean; personTokens?: PersonTokenSettings; models?: KnownModel[] };
  /** Every connected Ploeg, when the settings use the list; the first is the one Unfold was connected to first. */
  ploegs?: (NonNullable<AppConfig['ploeg']> & { id: string; name: string })[];
  links?: { gitlab?: { baseUrl: string; clientId?: string; scopes: string[] }; clickup?: { clientId?: string; clientSecret?: string; apiUrl: string; appUrl: string } };
  cards?: { rules?: CardRuleSettings };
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
