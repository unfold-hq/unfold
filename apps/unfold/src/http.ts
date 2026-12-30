import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { constants, createGzip, gzipSync } from 'node:zlib';
import { type ActionContext, type ActionRecord, type ActionTarget, actionContext, channelOf, confirmationOf, describeAction, isAction, outcomeOf, recordedInputs } from './action-records.ts';
import type { AppConfig, User, RuntimeKind, Session } from './types.ts';
import { trackerDisplay } from './tracker-display.ts';
import { Onboarding, pinnedRelease, ploegSteps } from './onboarding.ts';
import { GithubConnections, invalidStatePage, manifestPage } from './forge-connections.ts';
import { ClickUpOnboarding } from './clickup-onboarding.ts';
import { FirstTask } from './first-task.ts';
import { GitlabConnections } from './gitlab-connections.ts';
import { ClaudeRoutines } from './claude-routines.ts';
import { clickUpRoute, isClickUpRoute } from './clickup-onboarding-http.ts';
import { HeldTasks } from './held-tasks.ts';
import { connectedRepositories, HttpPloegConnectionApi } from './ploeg-connection-api.ts';
import { ReadinessPrepare } from './readiness-prepare.ts';
import { Auth, signedInUser, editorCredentialDays, editorLabel, localLoginEnabled, localLoginOff, type EditorRequestView } from './auth.ts';
import type { Engine } from './engine.ts';
import { publicSession, storeKeyFromEnvironment, type Store } from './store.ts';
import { linkedSource, setupProject, setupProviders, setupScopes, testHeldSource, testSource } from './task-setup.ts';
import { TrackerConnections } from './tracker-connections.ts';
import { getTask, isHeld, listTasks, presentTask, publicTaskSource, sourceLinkProvider, TaskError, trackerName, withLinkedToken } from './tasks.ts';
import { readCandidate, unavailableCandidate } from './candidates.ts';
import { placements } from './config.ts';
import type { WorkerRelay } from './runtime/relay.ts';
import { KubernetesClient } from './runtime/kubernetes.ts';
import type { AgentHost } from './ahp/host.ts';
import { parseEditorWindow } from './ahp/editor-window.ts';
import { agentHostTokenId, type AgentsWindowTarget, repositoryFolderPaths, protocolBaselines as agentHostProtocolVersions, protocolVersion as agentHostProtocolVersion } from './ahp/host.ts';
import { ownWorkOf } from '../public/core/own-work.js';
import { agentHostAuthority, agentsWindowSessionLinks } from '../public/core/agents-window.js';
import { isLinkProvider, linkProviders, type Links } from './links.ts';
import { connectionApplication } from './link-providers/gitlab.ts';
import type { Oidc, OidcIdentity } from './oidc.ts';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ConnectionWatch, holdingBack, type BrokenConnection } from './broken-connections.ts';
import { StatusBoard, gatewayProbe, ploegProbeFailure } from './status.ts';
import { personProof, type PersonProofStatus } from './person-proof.ts';
import { PersonTokens, rememberSignIn } from './person-tokens.ts';
import { PloegAttribution } from './ploeg-attribution.ts';
import { offeredKinds } from './connect-kinds.ts';
import { teamsGiven } from './ploeg-teams.ts';
import { CardService, importStatusLine } from './cards/service.ts';
import { CardStore } from './cards/card-store.ts';
import { PloegClient, PloegContractIncompatible, PloegError, contextInput, contextUploadLimit, demoNoteRefusal, type PloegContextItem, type PloegDecision, type PloegEvent, type PloegState } from './ploeg.ts';
import type { PloegCompatibilityMonitor } from './ploeg-compatibility.ts';
import { DeliveryService } from './delivery.ts';
import { isEconomicsWindow, readDeliveryEconomics, type EconomicsWindow } from './delivery-economics.ts';
import { deliveriesCsv, readDeliveryLedger } from './delivery-ledger.ts';
import { FocusQueryError, focusExportQuery, focusFile, readFocusExport } from './focus-export.ts';
import { TaskHandoff } from './task-handoff.ts';
import { handedOffBy } from './notify/handed-off.ts';
import { TenantScope } from './tenant-scope.ts';
import { CostExportReaders, kubernetesTokenReviewer, readerReaches, withReaderTeams } from './cost-export-readers.ts';
import { membershipsFromGroups, ownership } from './tenancy.ts';
import { BuiltFiles, StaticFiles, acceptsCoding, builtAsset } from './static.ts';
import { Collection, CollectionError } from './collection.ts';
import { CardThemes, ThemeError } from './card-themes.ts';
import { publicError } from './error-catalogue.ts';
import { AssetError, assetLimits, maxImageSide, maxUploadBytes } from './card-assets.ts';
import { CardArtError, CardArtGenerator, maxArtAttempts } from './card-art.ts';
import { Dictation, DictationError, dictationLimits, dictationTypes, recordingType } from './dictation.ts';
import { StoreUpkeep } from './store-upkeep.ts';
import { readUptake } from './uptake.ts';
import { InsightService, maxEventPayloadBytes, parseInsightEvents } from './insight.ts';
import { type ReportContext, ReportService } from './reports.ts';
import { reportWorkReader } from './report-desk.ts';
import { reportRoute } from './report-routes.ts';
import { knownSecrets, withoutKnownSecrets } from './redaction.ts';
import { AskService, type AskAuthority } from './ask/service.ts';
import { ChatService, type ChatAuthority } from './chat/service.ts';
import { mcpToolbox } from './chat/tools.ts';
import { ChatStore } from './chat/store.ts';
import { RunCourseService } from './run-health/course.ts';
import { readCourseAlertSummary } from './run-health/alert-summary.ts';
import { CourseAlerts } from './run-health/alerts.ts';
import { Answerer } from './coordination/answerer.ts';
import { ProjectConversations, projectConversationRoute } from './conversation/desk.ts';
import { CoordinationDesk, coordinationRoute, mayRead } from './coordination/desk.ts';
import { approvedSources } from './coordination/approved.ts';
import { Coordinator, coordinatorLimits } from './coordination/service.ts';
import { CoordinationStore } from './coordination/store.ts';
import { Corrections } from './corrections/service.ts';
import { LookFirstService } from './review/service.ts';
import { ChangeProofService } from './review/change-proof-service.ts';
import { WordingService } from './review/wording-service.ts';
import { RunHealthService } from './run-health/service.ts';
import { RunJudge, defaultJudgeModels } from './run-health/judge.ts';
import { ChatDecider } from './decider/decider.ts';
import { WatchedDecider } from './decider/watch.ts';
import { TripwireReader } from './tripwire/reader.ts';
import { TripwireService } from './tripwire/service.ts';
import { noErrorReports, type ErrorReports } from './error-reports.ts';
import { FeatureFlags, loadRegistry, type FlagContext } from './flags.ts';
import { defaultTenant } from './insight.ts';
import { createMcpHttp } from './mcp-http.ts';
import { taskKeyRing } from './mcp-tasks.ts';
import { entitledRole, exchangedAccountId, signedInAccountNamed } from './oidc.ts';
import { autoConnectSignInDays } from './mcp-auto-connect.ts';
import { LinkedSessions, parseLinkedEvent } from './linked-sessions.ts';
import { TaskReferenceResolver } from './linked-references.ts';
import { findWorkItems, lookupLimits } from './work-item-lookup.ts';
import { LinkedUsage, linkedWorkCharges, ploegRunUsage } from './linked-usage.ts';
import { ploegTrackerReference } from './task-providers/index.ts';
import { LinkedHandoff, handoffRoute as serveLinkedHandoff, isHandoffRoute } from './linked-handoff.ts';
import { teamChoices } from './start-agents.ts';
import { workVersions } from './work-versions.ts';
import { StartWork, isStartWorkRoute, startWorkRoute } from './start-work.ts';
import { StartPermissionDesk, StartPermissions, startPermissionRoute } from './start-permissions.ts';
import { PreparedStartDesk, PreparedStarts, preparedStartRoute } from './prepared-starts.ts';
import { ListWork } from './list-work.ts';
import { AgentStore } from './agent-store.ts';
import { demoModels, demoResults } from './demo-agents.ts';
import { AgentDesk, agentsRoute, isAgentRoute } from './agents.ts';
import { isResultsRoute, readAgentResults } from './agent-results.ts';
import { LineStore } from './agent-lines.ts';
import { TrialStore } from './agent-trials.ts';
import { isPlacementRoute, PlacementDesk, placementsRoute, PlacementStore } from './agent-placements.ts';
import { ProjectDesk, clientProjectRoute, isClientProjectRoute, projectText } from './client-projects.ts';
import { BoardDesk, boardRoute, isBoardRoute } from './refinement/board.ts';
import { EstimateDesk } from './estimate/desk.ts';
import { estimateRoute, finishedWorkLimit, isEstimateRoute, isEstimateRulesRoute } from './estimate/routes.ts';
import { EstimateStore } from './estimate/store.ts';
import { isKnowledgeRoute, KnowledgeDesk, knowledgeRoute } from './refinement/knowledge.ts';
import { RefinementDesk } from './refinement/desk.ts';
import { StructuredModel } from './refinement/model.ts';
import { TaskOrderDesk, taskOrderRoute } from './task-order/desk.ts';
import { isRefinementRoute, refinementRoute } from './refinement/routes.ts';
import { RefinementStore } from './refinement/store.ts';
import { ProjectSetup, projectSetupRoute } from './project-setup.ts';
import { RepositoryMaintainers } from './repository-maintainers.ts';
import { ModelsUsedReader, answeredBy } from './models-used.ts';
import { MyUsageService, UsageError } from './my-usage.ts';
import { TakeOver, isTakeOverRoute, takeOverRoute } from './take-over.ts';
import { makeTicket, newTicket } from './new-ticket.ts';
import { OwnWorkDesk, isOwnWorkRoute, ownWorkRoute } from './own-work.ts';
import { Cockpits, cockpitRoute, isCockpitRoute } from './cockpits.ts';
import { ComputerRelay } from './computer-relay.ts';
import { OwnComputer, isOwnComputerRoute, ownComputerRoute } from './own-computer.ts';
import { LinkedInbox } from './linked-inbox.ts';
import { LinkedConversation, conversationRoute, relayWantsRoute } from './linked-conversation.ts';
import { LinkedPermissions, isPermissionRoute, permissionRoute } from './linked-permissions.ts';
import { agentTraceMediaType } from './agent-trace.ts';
import { OutboundError, OutboundEvents } from './outbound/service.ts';
import { BillingError, BillingService, BillingStore, billingRoute } from './billing.ts';
import { billingExporters } from './billing-exporters.ts';
import type { AddressInfo } from 'node:net';
import { SnoozeError, maxNowSnoozes, parseSnooze, snoozeKey, snoozeRetentionDays } from './now-snoozes.ts';
import { AuditTrail } from './audit/service.ts';
import { backupsRoute } from './backup/route.ts';
import { Backups } from './backup/service.ts';
import { TenantExports, isTenantExportRoute, tenantExportRoute } from './tenant-export-jobs.ts';
import { AccountAdministration } from './identity/administration.ts';
import { administratorsToAsk } from './identity/administrators.ts';
import { People, isPeopleRoute, peopleRoute, type PersonCopy } from './identity/people.ts';
import { ScimAdministration, isScimAdminRoute, scimAdminRoute } from './identity/scim-admin.ts';
import { identityAccounts } from './identity/accounts.ts';
import { scimBase } from './identity/scim.ts';
import { Notifications } from './notify/service.ts';
import type { WaitingWork } from './notify/late-work.ts';
import { readPlatform } from './notify/platform.ts';
import { connectedTools } from './connected-tools.ts';
import { IdentityLifecycle } from './identity/lifecycle.ts';
import { clientAddress } from './client-address.ts';
import { RateLimiter, isSignIn, personLimits, type AddressLimit, type Refusal } from './rate-limits.ts';
import { securityHeaders } from './security-headers.ts';
import { listHandOffs } from './handoffs.ts';
import { JobQueue } from './jobs/queue.ts';
import { JobWorker } from './jobs/worker.ts';
import { jobsRoute } from './jobs/route.ts';
import { loadChangelog, type Changelog } from './changelog.ts';
import { requestUrl } from './request-url.ts';
import { KeptAnswer } from './kept-answer.ts';

export const applicationVersion = (() => { try { return String(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version); } catch { return 'unknown'; } })();
function changelog(): Changelog {
  try { return loadChangelog(fileURLToPath(new URL('../changes', import.meta.url))); }
  catch (error) { console.log(JSON.stringify({ level: 'warn', event: 'changelog.unreadable', error: error instanceof Error ? error.message : String(error) })); return { releases: [], unreleased: [] }; }
}
const changelogAnswer = new KeptAnswer(() => ({ version: applicationVersion, ...changelog() }));
export const applicationStartedAt = new Date().toISOString();
export function releasedAt(value: string | undefined): string | null {
  const instant = Date.parse(value ?? '');
  return Number.isFinite(instant) && new Date(instant).getUTCFullYear() >= 2020 ? new Date(instant).toISOString() : null;
}
const applicationReleasedAt = releasedAt(process.env.UNFOLD_RELEASED_AT);

/** The most events one storage read loads while streaming a session's history to a live event client. */
export const eventReplayBatch = 200;
const eventReplayBuffered = 262144;
/** The paths of browser modules the server serves from `public/` besides its named assets; anything else is a 404. */
export const browserModule = /^\/(?:(?:core|views|components|styles|live|controls|screens\/[a-z0-9][a-z0-9-]*)\/[a-z0-9][a-z0-9-]*\.(?:js|css)|components\/stories\/[a-z0-9][a-z0-9-]*(?:\.stories)?\.js|cards\/(?:(?:skins\/[a-z0-9][a-z0-9-]*(?:\/world)?|effects)\/)?[a-z0-9][a-z0-9-]*\.(?:js|css|json)|vendor\/(?:three|html-to-image)\/[a-z0-9][a-z0-9-]*\.js)$/;

/** A request path with its ids replaced by `:id`, so errors on one route group together. */
export function routeShape(path: string): string {
  return path.split('/').map(part => /^[0-9]+$|^[0-9a-f-]{16,}$|^[A-Za-z0-9_-]{20,}$/i.test(part) ? ':id' : part).join('/').slice(0, 200);
}

/** Where a session event stream resumes: after the higher of the `after` query and the `Last-Event-ID` an automatic reconnect sends, so a reconnect never replays events the browser already has. */
export function streamCursor(after: string | null, lastEventId: string | string[] | undefined): number {
  const read = (value: unknown) => Math.max(0, Math.floor(Number(value)) || 0);
  return Math.max(read(after), read(Array.isArray(lastEventId) ? lastEventId[0] : lastEventId));
}

function fault(status: number, code: string, message: string): never { throw Object.assign(new Error(message), { status, code }); }

const smallestCompressedAnswer = 1400;
const largestAnswerCompressedAtOnce = 64 * 1024;
const answerCompression = { level: constants.Z_BEST_SPEED };

function json(res: ServerResponse, status: number, value: unknown): void {
  const answer = Buffer.from(JSON.stringify(value) ?? '');
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  if (answer.length < smallestCompressedAnswer) { res.writeHead(status, headers); res.end(answer); return; }
  res.setHeader('Vary', 'Accept-Encoding');
  if (!acceptsCoding(res.req.headers['accept-encoding'], 'gzip')) { res.writeHead(status, headers); res.end(answer); return; }
  res.writeHead(status, { ...headers, 'Content-Encoding': 'gzip' });
  if (answer.length <= largestAnswerCompressedAtOnce) { res.end(gzipSync(answer, answerCompression)); return; }
  const compressed = createGzip(answerCompression);
  compressed.pipe(res);
  compressed.end(answer);
}

/** Sends the browser of a failed single sign-on back to the sign-in page, which words the code, and logs why. */
function returnToSignIn(res: ServerResponse, error: any): void {
  const code = String(error?.code || 'oidc_failed');
  console.error(JSON.stringify({ level: 'warn', event: 'login.failed', method: 'oidc', code, message: String(error?.message || '').slice(0, 300) }));
  res.writeHead(303, { Location: `/?login_error=${encodeURIComponent(code.replace(/[^a-z0-9_]/gi, '').slice(0, 40))}` });
}

/** Where the OpenAPI description of this API lives, served read-only at `GET /api/openapi.yaml`. */
export const openApiDocument = new URL('../docs/contracts/openapi.yaml', import.meta.url);

function sendOpenApi(res: ServerResponse): void {
  let document: Buffer;
  try { document = readFileSync(openApiDocument); } catch { return fault(404, 'not_found', 'This build carries no OpenAPI description.'); }
  res.writeHead(200, { 'Content-Type': 'application/yaml; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(document);
}

const parsedBodies = new WeakMap<IncomingMessage, Record<string, unknown>>();

async function body(req: IncomingMessage, limit?: number): Promise<Record<string, unknown>> {
  const parsed = await readBody(req, limit);
  parsedBodies.set(req, parsed);
  return parsed;
}

async function rawBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) fault(413, 'body_too_large', `The request is larger than the ${limit >= 1048576 ? `${Math.round(limit / 1048576)} MiB` : `${Math.round(limit / 1024)} KiB`} this address accepts. Send less at once.`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readBody(req: IncomingMessage, limit = 131072): Promise<Record<string, unknown>> {
  if (!req.headers['content-type']?.startsWith('application/json')) fault(415, 'content_type', 'Send the body as JSON with Content-Type: application/json.');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) fault(413, 'body_too_large', `The request is larger than the ${limit >= 1048576 ? `${Math.round(limit / 1048576)} MiB` : `${Math.round(limit / 1024)} KiB`} a JSON body may be. Send less at once.`);
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data;
  } catch { return fault(400, 'invalid_json', 'The body is not a JSON object. Send an object, such as {}.'); }
}

async function upload(req: IncomingMessage, limit: number, tooLarge = 'asset_too_large'): Promise<Buffer> {
  if (req.headers['content-type'] !== 'application/octet-stream') fault(415, 'content_type', 'Upload the file as application/octet-stream.');
  const declared = Number(req.headers['content-length'] ?? 0);
  if (declared > limit) fault(413, tooLarge, `The file is larger than the ${Math.round(limit / 1024 / 1024)} MiB upload limit.`);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) fault(413, tooLarge, `The file is larger than the ${Math.round(limit / 1024 / 1024)} MiB upload limit.`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function sendDownload(res: ServerResponse, file: { name: string; content: Buffer }): void {
  res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': file.content.length, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)}`, 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; sandbox" });
  res.end(file.content);
}

function sendPicture(res: ServerResponse, png: Uint8Array): void {
  res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': png.length, 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'inline', 'Cross-Origin-Resource-Policy': 'same-origin' });
  res.end(png);
}

const forever = 'private, max-age=31536000, immutable';
const aWhile = 'private, max-age=600';

function sendAsset(req: IncomingMessage, res: ServerResponse, asset: { mediaType: string; content: Buffer }, cacheControl = forever): void {
  const type = asset.mediaType === 'text/x-glsl' ? 'text/plain; charset=utf-8' : asset.mediaType;
  const headers: Record<string, string | number> = { 'Content-Type': type, 'Cache-Control': cacheControl, 'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': 'inline', 'Accept-Ranges': 'bytes', 'Cross-Origin-Resource-Policy': 'same-origin' };
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
  const total = asset.content.length;
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, total - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), total - 1) : total - 1;
    if (start >= total || start > end) { res.writeHead(416, { ...headers, 'Content-Range': `bytes */${total}` }); res.end(); return; }
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${total}`, 'Content-Length': end - start + 1 });
    res.end(asset.content.subarray(start, end + 1));
    return;
  }
  res.writeHead(200, { ...headers, 'Content-Length': total });
  res.end(asset.content);
}

/** The Team a request names: `teamId`, or the retired `crewId` an older client still sends (system ADR-0036). Both at once must agree. */
function teamInput(data: Record<string, unknown>): string {
  if (data.teamId !== undefined && data.crewId !== undefined && data.teamId !== data.crewId) fault(400, 'team_conflict', 'teamId and crewId name different Teams. Send teamId only.');
  return text(data.teamId ?? data.crewId, 'Team', 64);
}

function placementInput(value: unknown): 'local' | 'docker' | 'kubernetes' | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || !['local', 'docker', 'kubernetes'].includes(value)) fault(400, 'placement', 'Choose a workspace placement enabled on this workbench.');
  return value as 'local' | 'docker' | 'kubernetes';
}

function overrideTeams(value: unknown): string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || !value.every(team => typeof team === 'string')) fault(400, 'flag_teams', 'teams lists Team ids.');
  return value as string[];
}

function text(value: unknown, name: string, max: number, optional = false): string {
  if (optional && (value === undefined || value === '')) return '';
  if (typeof value !== 'string' || !value.trim() || value.length > max) fault(400, 'invalid_input', `${name} must be text between 1 and ${max} characters.`);
  return (value as string).trim();
}

async function sendPersonCopy(res: ServerResponse, copy: PersonCopy): Promise<void> {
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${copy.filename}"` });
  await pipeline(Readable.from(copy.parts), res).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error; });
}

/** The `from` and `to` of a list of actions in the notation they are stored in, or a 400 for anything but two ISO times in order. */
function actionPeriod(query: URLSearchParams): { from?: string; to?: string } {
  const moment = (name: string): string | undefined => {
    const value = query.get(name);
    if (!value) return undefined;
    const at = value.length <= 40 && /^\d{4}-\d{2}-\d{2}T/.test(value) ? Date.parse(value) : NaN;
    if (!Number.isFinite(at)) fault(400, 'period', 'Give the start and the end of the period as ISO times.');
    return new Date(at).toISOString();
  };
  const from = moment('from');
  const to = moment('to');
  if (from && to && from > to) fault(400, 'period', 'The period starts after it ends.');
  return { from, to };
}
function loopbackUrl(address: AddressInfo): string {
  const host = address.address === '::' || address.address === '0.0.0.0' ? '127.0.0.1' : address.family === 'IPv6' ? `[${address.address}]` : address.address;
  return `http://${host}:${address.port}`;
}

const tokenExchangeGrant = 'urn:ietf:params:oauth:grant-type:token-exchange';
const exchangedTokenTypes = ['urn:ietf:params:oauth:token-type:id_token', 'urn:ietf:params:oauth:token-type:access_token', 'urn:ietf:params:oauth:token-type:jwt'];

function mutationGuard(req: IncomingMessage, config: AppConfig): void {
  if (req.headers['x-unfold-request'] !== '1') fault(403, 'csrf', 'Unfold refused this change because it lacks the header X-Unfold-Request: 1. Reload the page; a script must send that header with every change.');
  const origin = req.headers.origin;
  if (origin) {
    let expected: string;
    try { expected = new URL(config.baseUrl || `http://${req.headers.host}`).origin; }
    catch { return fault(403, 'origin', 'Unfold refused this change because its Origin header is not a valid address. Make the change from the Unfold page itself.'); }
    if (origin !== expected) fault(403, 'origin', 'Unfold refused this change because it came from another website. Make the change from the Unfold page itself.');
  }
  if (req.headers['sec-fetch-site'] === 'cross-site') fault(403, 'origin', 'Unfold refused this change because another website sent it. Make the change from the Unfold page itself.');
}

const requestBodyLimitMs = 15000;
export const keepAliveTimeoutMs = 75_000;

/**
 * Destroys a request whose body has not fully arrived within `withinMs`, as Node's server-wide `requestTimeout` does,
 * except a request `streams` says carries a long-lived stream, such as a relayed response.
 */
export function limitRequestBodies(server: Server, withinMs: number, streams: (req: IncomingMessage) => boolean): void {
  server.requestTimeout = 0;
  server.on('request', (req: IncomingMessage) => {
    if (req.complete) return;
    const timer = setTimeout(() => { if (!req.complete && !streams(req)) req.destroy(); }, withinMs).unref();
    req.once('close', () => clearTimeout(timer));
  });
}

const personProofLine = (line: PersonProofStatus | undefined) => line ? { personProof: line } : {};

export function buildServer(config: AppConfig, store: Store, engine: Engine, runtimeKinds: RuntimeKind[], relay?: WorkerRelay, agentHost?: AgentHost, links?: Links, oidc?: Oidc, errors: ErrorReports = noErrorReports, ploegCompatibility?: PloegCompatibilityMonitor, connections?: TrackerConnections) {
  const jobs = new JobWorker(new JobQueue(store));
  const trackerConnections = connections ?? new TrackerConnections(store, config, { enforced: config.tenancy?.enforce === true });
  if (!connections) trackerConnections.sync();
  const audit = new AuditTrail({ store, jobs, settings: config.audit, config, owner: path => trackerConnections.ownerOf(path) ?? agentDesk.ownerOf(path), schedule: true });
  const auth = new Auth(store, config);
  auth.onFamilyRevoked = signIns => { for (const signIn of signIns) agentHost?.revokeSignIn(signIn); };
  const ploeg = new PloegClient(withReaderTeams(config), ploegCompatibility);
  const readers = new CostExportReaders(config.costExportReaders ?? [], kubernetesTokenReviewer(new KubernetesClient(config.kubernetes ?? {})));
  auth.useReaders(readers);
  if (config.ploeg && !ploeg.isDemo) { trackerConnections.useRoutes(() => ploeg.routes()); void trackerConnections.refreshRoutes(); }
  const cards = config.ploeg && !config.ploeg.demo ? new CardService(ploeg, new CardStore(store.db), { settings: config.cards?.rules ?? {}, publish: config.cards?.publishPullRequestComment === true }) : undefined;
  if (cards) ploeg.useCards(cards);
  const attribution = new PloegAttribution(Date.now, { personTokensConfigured: Boolean(config.ploeg?.personTokens) });
  const renewSignIn = oidc?.configured() ? (refreshToken: string) => oidc.refresh(refreshToken) : undefined;
  const proof = personProof(config, store, renewSignIn, attribution);
  ploeg.usePersonProof(proof, attribution);
  ploeg.usePeople(id => store.getUser(id)?.name);
  engine.usePersonProof(proof, attribution);
  agentHost?.usePersonProof(proof, attribution);
  const delivery = new DeliveryService(config, store);
  delivery.useContract(ploegCompatibility);
  delivery.usePersonProof(proof, attribution);
  void delivery.reconcileAll().catch(() => undefined);
  const connectionApi = new HttpPloegConnectionApi((user, path, options) => ploeg.operatorCall(user, path, options));
  const targets = (user: User) => connectionApi.targets(user);
  const heldTasks = new HeldTasks(connectionApi);
  const handoff = new TaskHandoff(config, ploeg, heldTasks);
  const tenants = new TenantScope(config);
  trackerConnections.onSync(() => tenants.rebuild());
  const references = new TaskReferenceResolver(async user => (await Promise.all(tenants.sources(user).filter(source => !isHeld(source)).map(async source => {
    const provider = sourceLinkProvider(source);
    if (!provider) return source;
    const token = links ? await links.token(user.id, provider).catch(() => undefined) : undefined;
    return token ? withLinkedToken(source, token) : undefined;
  }))).filter(source => source !== undefined));
  const linkedUsage = new LinkedUsage(store.db, config, { jobs });
  const linked = new LinkedSessions(store.db, config, ploeg, { resolveTasks: references.resolve, usage: linkedUsage });
  const linkedHandoff = new LinkedHandoff(linked, ploeg, store, config, { registered: targets });
  const listWork = new ListWork({ ploeg, projects: trackerConnections.projects, lists: project => trackerConnections.sources().filter(source => source.clientProject === project && source.executionOwner === 'ploeg').map(source => ({ provider: trackerConnections.connection(source.connection)?.provider ?? '', list: source.project, name: source.name })) });
  const projectDesk = new ProjectDesk({ projects: trackerConnections.projects, reach: { enforced: config.tenancy?.enforce === true, reachedTenants: user => trackerConnections.reachedTenants(user) }, tenants, ploeg, release: (user, project) => { trackerConnections.repositories.revoke(user, project); placementStore.forgetProject(project.id); trialStore.forgetProject(project.id); chatStore.forgetProject(project.id); }, arrivals: (user, project) => listWork.record(user, project), read: (user, detail) => conversations.heard(user, detail), permissions: (user, project) => config.mcp && config.auth.oidc ? startPermissionDesk.shown(user, project) : null, audience: (user, tenant, teams) => notifications.workAudience(user, teams.map(team => person => ploeg.allows(person, team) && trackerConnections.reachedTenants(person).includes(tenant))) });
  const refinementStore = new RefinementStore(store.db);
  const refinements = new RefinementDesk({
    store: refinementStore, secrets: knownSecrets(config), readers: (config.refiner ? [config.refiner, ...config.refiner.others ?? []] : []).map(settings => ({ name: settings.name ?? settings.model, goesTo: settings.goesTo ?? '', knowledge: config.knowledge?.readers.includes(settings.name ?? settings.model) ?? false, readChars: settings.readChars, parallel: settings.parallel, model: new StructuredModel(settings), ...(settings.checker ? { checker: new StructuredModel(settings.checker) } : {}) })),
    reach: { reachedTenants: user => trackerConnections.reachedTenants(user), mayEdit: (user, tenant) => projectDesk.mayEdit(user, tenant), project: (user, id) => { const project = projectDesk.held(user, id); return { tenant: project.tenant, name: project.name, text: projectText(project) }; }, projectText: id => { const project = trackerConnections.projects.project(id); return project ? projectText(project) : ''; } },
  });
  const estimates = new EstimateDesk({ store: new EstimateStore(store.db), refinements, reach: { reachedTenants: user => trackerConnections.reachedTenants(user), mayEdit: (user, tenant) => projectDesk.mayEdit(user, tenant) } });
  const boards = new BoardDesk({ config, links, refinements, estimates });
  const knowledge = new KnowledgeDesk({ settings: config.knowledge, tokens: config.knowledge && config.auth.oidc ? new PersonTokens(config.knowledge.personTokens, store, { refresh: renewSignIn, sameSubject: false, event: 'knowledge_sign_in.degraded' }) : undefined, refinements });
  const startPermissions = new StartPermissions(store.db);
  /** An Action Record with the name of the person, project or agent it was about: today's name where `user` may know it, otherwise the name recorded with the action. */
  const withTargetName = (user: User, record: ActionRecord): ActionRecord & { target: (ActionTarget & { name?: string }) | null } => {
    const { target } = record;
    if (target?.kind !== 'person' && target?.kind !== 'project' && target?.kind !== 'agent') return record;
    const today = target.kind === 'person' ? user.role === 'admin' || user.id === target.id ? store.getUser(target.id)?.name : undefined : target.kind === 'agent' ? agentDesk.nameFor(user, target.id) : projectDesk.nameFor(user, target.id);
    const name = today ?? (target.kind !== 'person' && typeof record.inputs.name === 'string' ? record.inputs.name : undefined);
    return name ? { ...record, target: { ...target, name } } : record;
  };
  const preparedStarts = new PreparedStarts(store.db);
  const agentStore = new AgentStore(store.db);
  const placementStore = new PlacementStore(store.db), lineStore = new LineStore(store.db), trialStore = new TrialStore(store.db);
  const agentReach = { enforced: config.tenancy?.enforce === true, reachedTenants: (user: User) => trackerConnections.reachedTenants(user), mayEdit: (user: User, tenant: string) => projectDesk.mayEdit(user, tenant) };
  const agentDesk = new AgentDesk({ store: agentStore, reach: agentReach, tenants, ploeg, removed: id => { placementStore.forgetAgent(id); lineStore.forgetAgent(id); trialStore.forgetAgent(id); } });
  const placementDesk: PlacementDesk = new PlacementDesk({ store: placementStore, lines: lineStore, trials: trialStore, agents: agentStore, reach: agentReach, projects: trackerConnections.projects, ploeg, lists: () => projectSetup });
  const startWork = new StartWork({ ploeg, tenants, projects: projectDesk, agents: agentDesk, placements: placementDesk, registered: targets, permissions: startPermissions, prepared: preparedStarts, computers: Boolean(config.ploeg?.computerGateway) });
  const preparedStartDesk = new PreparedStartDesk({ starts: preparedStarts, options: user => startWork.options(user) });
  const startPermissionDesk = new StartPermissionDesk({ permissions: startPermissions, projects: projectDesk, options: user => startWork.options(user) });
  const chatStore = new ChatStore(store.db);
  const usage = new MyUsageService({ asksBetween: (...args) => store.asksBetween(...args), sessionSpendSince: (...args) => store.sessionSpendSince(...args), linkedOwned: (ownerId, limit) => linked.store.owned(ownerId, limit), recordedUsage: id => linkedUsage.recorded(id), chatTurns: (...args) => chatStore.admitted(...args), chatRecord: (user, team, chatId) => ploeg.chatRecord(user, team, chatId), keepChatSettled: turn => chatStore.saveTurn(turn) }, config);
  const takeOver = new TakeOver(ploeg);
  const ownWork = new OwnWorkDesk({ ploeg, tenants, registered: targets, projects: projectDesk });
  const cockpits = new Cockpits();
  const ownComputer = new OwnComputer(ploeg, Boolean(config.ploeg?.computerGateway));
  const computerRelay = new ComputerRelay(config.ploeg?.computerGateway);
  const inbox = new LinkedInbox(store.db, linked.store, ploeg);
  const conversation = new LinkedConversation(linked.store);
  const permissions = new LinkedPermissions(store.db, linked.store);
  const modelsAnswering = new ModelsUsedReader((user, since, until) => ploeg.runsBetween(user, since, until));
  const status = new StatusBoard(config, store, () => engine.provisioning(), {
    gateway: gatewayProbe(config),
    ploeg: async user => {
      if (!config.ploeg && config.mode !== 'demo') return 'unconfigured';
      try { await ploeg.teams(user, true); return 'ok'; }
      catch (error) { return ploegProbeFailure(error); }
    },
    tickets: user => ploeg.ticketStarts(user),
    models: user => modelsAnswering.read(user),
    brokenConnections: async user => (await connectionWatch.read(user)).broken.map(entry => repairableBy(user, entry)),
    ...(cards ? { cards: () => importStatusLine(cards.status().import) } : {}),
    ...(ploegCompatibility ? { contract: () => ploegCompatibility.status } : {}),
    reading: admin => decider?.check(admin) ?? null,
  });
  const streams = new Set<ServerResponse>();
  const staticFiles = new StaticFiles(config.publicDir);
  const built = config.browserDir ? { page: new StaticFiles(config.browserDir), files: new BuiltFiles(config.browserDir) } : undefined;
  const collection = new Collection(config, store, ploeg, config.mode === 'demo' && (!config.ploeg || config.ploeg.demo === true));
  const themes = new CardThemes(store, config);
  const cardArt = new CardArtGenerator(config);
  const dictation = config.dictation ? new Dictation(config.dictation, { secrets: knownSecrets(config) }) : undefined;
  const upkeep = new StoreUpkeep(store, errors);
  const testedPloeg = pinnedRelease();
  const backups = new Backups({ store, settings: config.backup, dataDir: config.dataDir, version: applicationVersion, storeKey: storeKeyFromEnvironment() });
  const insight = new InsightService(store, config, applicationVersion, undefined, { upkeep: () => upkeep.run() });
  const onboarding = new Onboarding({ store, ploeg, config, insight, targets, provesPeople: Boolean(proof), stored: { repositories: () => trackerConnections.repositories.repositories().map(repository => ({ id: repository.id, name: repository.name, url: repository.url, state: trackerConnections.repositories.state(repository) })), sources: () => trackerConnections.sources().length } });
  const clickup = new ClickUpOnboarding({
    steps: onboarding, api: connectionApi, reads: ploeg, connections: trackerConnections, config, store, demo: ploeg.isDemo,
    personal: user => { try { const login = links?.describe(user.id, 'clickup').login; return { ids: [], names: login ? [user.name, login] : [user.name] }; } catch { return { ids: [], names: [user.name] }; } },
    audit: change => audit.record({ actor: auditActor(change.user), tenants: [change.tenant], fact: { kind: 'entity', action: change.action, entity: { type: change.entity, uid: change.uid, name: change.name, data: change.data }, outcome: 'success' } }),
  });
  agentHost?.automations.useBoundLists(clickup);
  const readinessPrepare = new ReadinessPrepare({ store, ploeg, onboarding, targets, maxBudgetUsd: config.maxBudgetUsd });
  onboarding.useReadiness(readinessPrepare);
  onboarding.useFirstTask(new FirstTask({ ploeg, onboarding, lists: () => clickup.handOverLists() }));
  const reports = new ReportService(store, config, applicationVersion, undefined, { jobs, readWork: reportWorkReader(ploeg) });
  const secrets = knownSecrets(config);
  trackerConnections.onSecret(secret => { if (!secrets.includes(secret)) secrets.push(secret); engine.redact(secret); });
  const auditActor = (user: User) => ({ user: { id: user.id, name: user.name, role: user.role, ...(user.memberships ? { memberships: user.memberships } : {}) } });
  trackerConnections.projects.onCreate((project, user) => audit.record({ actor: auditActor(user), tenants: [project.tenant], fact: { kind: 'entity', action: 'create', entity: { type: 'Client Project', uid: project.id, name: project.name, data: { change: 'created_on_first_use' } }, outcome: 'success' } }));
  trackerConnections.repositories.onGrant(change => audit.record({ actor: auditActor(change.user), tenants: [change.repository.tenant], fact: { kind: 'entity', action: change.action, entity: { type: 'Repository Grant', uid: `${change.project.id}/${change.repository.id}`, name: `${change.repository.key} granted to ${change.project.name}` }, outcome: 'success' } }));
  const askDemo = config.mode === 'demo' && (!config.ploeg || config.ploeg.demo === true);
  const askAuthority: AskAuthority | undefined = config.ploeg && !askDemo ? {
    admit: (user, id, askId, question) => ploeg.admitAsk(user, id, askId, question),
    finish: (user, id, askId) => ploeg.finishAsk(user, id, askId),
    spend: async (user, id, askId) => { const spend = await ploeg.askSpend(user, id, askId); return { costUsd: spend.usd, costStatus: spend.costStatus }; },
    allowance: (user, team) => ploeg.askAllowance(user, team),
  } : undefined;
  const asks = new AskService(store, ploeg, askAuthority, { demo: askDemo, gatewayUrl: config.litellm?.baseUrl, secrets, reports: errors });
  agentHost?.useAsks(asks);
  const chatAuthority: ChatAuthority | undefined = config.ploeg || config.mode === 'demo' ? {
    teams: async user => (await ploeg.teams(user)).map(team => ({ id: team.id, name: team.id })),
    admit: (user, team, chatId, message) => ploeg.admitChat(user, team, chatId, message),
    finish: (user, team, chatId) => ploeg.finishChat(user, team, chatId),
    allowance: (user, team) => ploeg.chatAllowance(user, team),
  } : undefined;
  const chatTools = mcpToolbox({ delegate: (user, ttlMs, proof) => auth.delegate(user, ttlMs, proof), apiUrl: () => loopbackUrl(server.address() as AddressInfo), linkUrl: config.baseUrl ?? '', version: applicationVersion });
  const chatSettings = { demo: config.mode === 'demo', gatewayUrl: config.litellm?.baseUrl, secrets };
  agentHost?.useChat(new ChatService(chatAuthority, chatTools, chatSettings));
  const conversations = new ProjectConversations({ chats: chatStore, projects: projectDesk, authority: chatAuthority, tools: chatTools, chat: chatSettings, startOptions: user => startWork.options(user) });
  const flags = new FeatureFlags({ registry: config.flags?.registry ?? loadRegistry(), settings: config.flags ?? { document: {}, unknown: [] }, store });
  flags.watch();
  const usesRepository = (id: string) => trackerConnections.sources().filter(source => source.repositoryId === id).map(source => source.name);
  const github = new GithubConnections({
    db: store.db, store, ploeg, steps: onboarding, repositories: trackerConnections.repositories, usedBy: usesRepository,
    audit: (user, fact) => audit.record({ actor: auditActor(user), tenants: [defaultTenant], fact: { kind: 'entity', action: fact.action, entity: { type: fact.type, uid: fact.uid, name: fact.name, ...(fact.data ? { data: fact.data } : {}) }, outcome: 'success' } }),
    baseUrl: config.baseUrl, pinned: pinnedRelease(), plan: ploegSteps,
  });
  const gitlab = new GitlabConnections({
    db: store.db, store, ploeg, steps: onboarding, repositories: trackerConnections.repositories, usedBy: usesRepository,
    audit: (user, fact) => audit.record({ actor: auditActor(user), tenants: [defaultTenant], fact: { kind: 'entity', action: fact.action, entity: { type: fact.type, uid: fact.uid, name: fact.name, ...(fact.data ? { data: fact.data } : {}) }, outcome: 'success' } }),
    gitlabUrl: config.links?.gitlab?.baseUrl ?? 'https://gitlab.com', application: connectionApplication(config), pinned: pinnedRelease(), plan: ploegSteps,
  });
  const maintainers = new RepositoryMaintainers({ links, forges: [github, gitlab] });
  const projectSetup = new ProjectSetup({ desk: projectDesk, links: trackerConnections, ploeg, targets, steps: onboarding, maintainers, guide: readinessPrepare, forges: [github, gitlab], trackers: [clickup], standing: (user, project, team, versions) => placementDesk.choicesFor(user, project, team, versions), joinRepositories: () => trackerConnections.sync() });
  const claudeRoutines = new ClaudeRoutines({ ploeg, steps: onboarding, store });
  const screenTools = (user: User) => Promise.all([github.tool(user), gitlab.tool(user), clickup.tool(user)]);
  onboarding.useTools(screenTools);
  const connectionWatch = new ConnectionWatch(screenTools);
  const repairableBy = (user: User, broken: BrokenConnection): BrokenConnection => onboarding.manages(user) ? broken : { ...broken, href: null };
  onboarding.useStepLines((manage, context) => ({ ...clickup.lines(manage), ...gitlab.lines(github.lines(manage, context), manage), 'connect-claude': claudeRoutines.line(context.user) }));
  const lifecycle = new IdentityLifecycle({ config, store, auth, agentHost, proof });
  if (oidc) oidc.provisioned = person => lifecycle.tenantProvisioned(person);
  const scimAdmin = new ScimAdministration({ accounts: identityAccounts(store.db), store, configured: Boolean(config.identity?.scim && config.auth.oidc), installationToken: Boolean(config.identity?.scim?.tokenEnv), ...(config.identity?.scim?.userIdClaim ? { userIdClaim: config.identity.scim.userIdClaim } : {}), enforced: tenants.enforced, location: `${(config.baseUrl ?? '').replace(/\/+$/, '')}${scimBase}` });
  const flagContext = (user: User): FlagContext => {
    const choices = store.flagChoices(user.id);
    return { targetingKey: user.id, userId: user.id, role: user.role, tenantId: defaultTenant, mode: config.mode, teams: [...teamsGiven(config.ploeg, user)], labs: Object.keys(choices).filter(key => choices[key]), labsOff: Object.keys(choices).filter(key => !choices[key]) };
  };
  const runJudge = askAuthority && config.litellm?.baseUrl ? new RunJudge(askAuthority, { gatewayUrl: config.litellm.baseUrl, models: config.runHealth?.judgeModels ?? defaultJudgeModels, secrets }) : undefined;
  const recordOn = (screen: string) => (user: User, name: string, workItemId: string, props: Record<string, string | number | boolean>) => {
    if (config.productEvents === false) return;
    try { insight.ingest([{ name, at: new Date().toISOString(), session: '', screen, ...(/^\d{1,15}$/.test(workItemId) ? { workItemId: Number(workItemId) } : {}), props }], user); } catch { return; }
  };
  const recordWork = recordOn('work');
  const noticeArrived = (user: User, trigger: string) => {
    if (user.role === 'viewer') return;
    try { insight.ingest([{ name: 'notice.sent', at: new Date().toISOString(), session: '', screen: '', props: { trigger } }], user); } catch { return; }
  };
  const judgeEnabled = async (user: User, team: string) => flags.enabled('cards.health.judge', { ...flagContext(user), team });
  const pinnedExpectations = (team: string) => config.judgement?.teams[team]?.expectations ?? null;
  const runHealth = new RunHealthService(store, ploeg, { demo: askDemo, judge: runJudge, judgeEnabled, record: recordWork, expectations: pinnedExpectations });
  const tripwireEnabled = async (team: string) => flags.enabled('runs.tripwire', { targetingKey: `team:${team}`, tenantId: defaultTenant, mode: config.mode, team });
  const decider = config.decider ? new WatchedDecider(new ChatDecider({ baseUrl: config.decider.baseUrl, model: config.decider.model, name: config.decider.name, key: () => process.env[config.decider!.keyEnv] })) : undefined;
  const tripwireConnected = Boolean(config.ploeg) && !ploeg.isDemo;
  const progressEnabled = async (team: string) => flags.enabled('runs.progress-checks', { targetingKey: `team:${team}`, tenantId: defaultTenant, mode: config.mode, team });
  const tripwire = new TripwireReader(store, ploeg, { decider: tripwireConnected ? decider : undefined, enabled: tripwireEnabled, progress: progressEnabled, demo: askDemo, requestsPerMinute: config.decider?.requestsPerMinute ?? 8, secrets });
  const runCourses = new RunCourseService(store, ploeg, {
    demo: askDemo,
    reading: async team => !tripwireConnected ? 'off' : !decider ? 'no_decider' : await progressEnabled(team) ? 'active' : 'flag_off',
    judging: async (user, team) => Boolean(runJudge) && await judgeEnabled(user, team),
    expectations: pinnedExpectations,
  });
  const courseAlerts = new CourseAlerts(store, ploeg, runCourses, { demo: askDemo, told: since => notifications.store.toldOffCourse(since), record: recordWork, secrets });
  const economicsOf = async (user: User, window: EconomicsWindow, fresh = false) => readDeliveryEconomics(ploeg, { window, teams: (await ploeg.teams(user, fresh)).map(team => team.id), reaches: facts => tenants.reachesWorkItem(user, facts.workItem.target), fresh });
  const weekOf = async (user: User) => {
    const [economics, { totals }] = await Promise.all([economicsOf(user, '7d'), ploeg.summary(user, '7d')]);
    return { merged: economics.merged, undone: economics.undone, more: economics.truncated, pace: economics.pace, ownWork: economics.ownWork, awaitingReview: totals.workItems.awaitingReview, needsHuman: totals.workItems.needsHuman, stopped: totals.workItems.stale };
  };
  const waitingOf = async (user: User) => (await ploeg.waitingOnPeople(user)).map(({ id, title, state, updatedAt }) => ({ id, title, state: state as WaitingWork['state'], since: updatedAt }));
  const lookFirst = new LookFirstService({ detail: (user, id) => ploeg.detail(user, id), personNotes: detail => ploeg.personNotes(detail), workItemFacts: id => ploeg.workItemFacts(id), factsSince: async (team, since) => (await ploeg.factsPage({ team, since, limit: 25 })).facts, waitingBeside: (user, detail) => ploeg.waitingBeside(user, detail), course: async (user, id) => courseAlerts.on(await runCourses.course(user, id)) }, { demo: askDemo, repositories: config.cards?.rules?.repositories });
  const changeProofs = new ChangeProofService(ploeg);
  const wording = new WordingService({ detail: (user, id) => ploeg.detail(user, id), personNotes: detail => ploeg.personNotes(detail), workItemFacts: id => ploeg.workItemFacts(id) }, links, { demo: askDemo, repositories: config.cards?.rules?.repositories });
  const tripwireHits = new TripwireService(store, ploeg, { demo: askDemo, connected: tripwireConnected, decider: decider?.identity ?? null, enabled: async team => await tripwireEnabled(team) || await progressEnabled(team), record: recordWork });
  const notifications = new Notifications(store, { jobs, settings: config.notifications, demo: config.mode === 'demo', permissions, platform: async user => readPlatform(await status.report(user), connectedTools(await screenTools(user), null), { gateway: Boolean(config.litellm), audit: audit.changesFor(user), notices: notifications.standing(), backup: backups.news() }), canRead: (user, team, target) => ploeg.allows(user, team) && tenants.reachesWorkItem(user, target), teams: async user => (await ploeg.teams(user)).map(({ id }) => ({ team: id, reads: person => ploeg.allows(person, id) })), lookFirst: async (user, id) => (await lookFirst.read(user, id)).points[0]?.title, priority: async (user, id) => (await ploeg.detail(user, id)).item.priority, doneBy: async (user, id) => ownWorkOf((await ploeg.detail(user, id)).item)?.by, ...(config.productEvents === false ? {} : { arrived: noticeArrived }), ...(config.ploeg && !ploeg.isDemo ? { week: weekOf, waiting: waitingOf } : {}), handedOffBy: (item, before) => handedOffBy(store, item, (config.taskSources ?? []).filter(source => source.provider === item.provider).map(source => source.id), before), reports, preparedStarts, readings: refinements, ...(config.ploeg && !ploeg.isDemo ? { ploeg, projects: projectSetup, readsNoTeam: (user: User) => ploeg.readsNoTeam(user) } : {}), baseUrl: config.baseUrl });
  const people = new People({
    store, accounts: identityAccounts(store.db), administration: new AccountAdministration(store, { revocation: lifecycle.revocation }), enforced: tenants.enforced,
    singleSignOn: Boolean(config.auth.oidc), sessionHours: config.auth.sessionHours,
    providerReports: user => scimAdmin.reports(user),
    noticesTo: userId => notifications.reachedOn(userId),
    alerted: async user => (await notifications.platformAudience(user))?.told,
    unlink: async userId => { for (const provider of linkProviders()) await links?.revoke(provider, userId); },
    secrets, auditDays: audit.retentionDays,
  });
  notifications.start();
  const admittedAccount = (identity: OidcIdentity, disabled: () => never): string => {
    if (!lifecycle.admit(identity)) disabled();
    identity.memberships = lifecycle.signInMemberships(identity.id, identity.memberships);
    const claimedName = identity.email ?? identity.name;
    const name = store.upsertUser({ id: identity.id, name: claimedName, role: identity.role, passwordHash: '', memberships: identity.memberships });
    if (name !== claimedName) console.error(JSON.stringify({ level: 'warn', event: 'login.name_taken', method: 'oidc', user: identity.id, name }));
    return name;
  };
  const provisionExchangedAccount = (claims: Record<string, unknown>): void => {
    const identity = oidc!.identity(claims);
    admittedAccount(identity, () => fault(403, 'exchange_unknown_person', 'The identity provider turned this person\'s account off, so Unfold does not create one.'));
    console.log(JSON.stringify({ level: 'info', event: 'editor.provisioned', actor: identity.id, role: identity.role }));
  };
  const namedEvent = (event: PloegEvent): PloegEvent => {
    const account = /^operator:[^:]+:(.+)$/.exec(event.actor)?.[1];
    const name = account && store.getUser(account)?.name;
    return name ? { ...event, actorName: name } : event;
  };
  const withNamedEvents = <T extends { events: PloegEvent[] }>(answer: T): T => ({ ...answer, events: answer.events.map(namedEvent) });
  const namedContext = (item: PloegContextItem): PloegContextItem => ({ ...item, addedBy: store.getUser(item.addedBy)?.name ?? item.addedBy });
  const corrections = new Corrections(store, ploeg, takeOver, {
    demo: askDemo, user: id => mcpPerson(id), name: id => store.getUser(id)?.name ?? id, secrets,
    corrected: async (user, workItemId, runId) => { recordWork(user, 'run.corrected', workItemId, { run: runId }); if (courseAlerts.standsOn(runId)) await courseAlerts.answer(user, workItemId, runId, 'right'); },
  });
  const mcpPerson = (id: string) => { const record = store.getUser(id); return record && lifecycle.admit({ id }) ? signedInUser(record) : undefined; };
  const coordination = new CoordinationStore(store.db);
  const answersFound = Boolean(askAuthority && config.litellm?.baseUrl);
  const coordinator = new Coordinator(coordination, {
    demo: askDemo, ploeg, secrets, user: mcpPerson,
    project: (user, id) => { const project = trackerConnections.projects.project(id); return project && trackerConnections.reachedTenants(user).includes(project.tenant) && projectDesk.mayEdit(user, project.tenant) ? project : undefined; },
    work: async (user, project) => { await listWork.record(user, project); return trackerConnections.projects.work(project.id, coordinatorLimits.tasks).items.map(entry => entry.workItemId); },
    epic: async (_user, id) => { const epic = (await ploeg.workItemFacts(id)).workItem.epics.find(entry => !entry.removedAt); return epic ? { id: `${epic.provider}:${epic.externalId}`, title: epic.title } : null; },
    approved: project => approvedSources(refinementStore.list([project.tenant]).filter(refinement => refinement.projectId === project.id)),
    ...(askAuthority && config.litellm?.baseUrl ? { answerer: new Answerer(askAuthority, { gatewayUrl: config.litellm.baseUrl, secrets }) } : {}),
  });
  const coordinationDesk = new CoordinationDesk({ store: coordination, demo: askDemo, answers: answersFound, talks: id => coordinator.talks(id), projects: projectDesk, reads: (user, id) => mayRead(() => ploeg.detail(user, id)), name: id => store.getUser(id)?.name ?? id });
  const comparing = config.refiner?.checker ?? config.refiner;
  const taskOrder = new TaskOrderDesk({
    config, links, projects: projectDesk, enabled: user => flags.enabled('projects.task-order', flagContext(user)), work: (user, since) => ploeg.trackerTasks(user, since),
    record: (user, name, props) => recordOn('projects')(user, name, '', props),
    lists: project => trackerConnections.sources().filter(source => source.clientProject === project).map(source => ({ id: source.id, name: source.name, provider: trackerConnections.connection(source.connection)?.provider ?? '', project: source.project })),
    ...(comparing ? { reader: { name: config.refiner!.name ?? config.refiner!.model, goesTo: config.refiner!.goesTo ?? '', readChars: config.refiner!.readChars, model: new StructuredModel(comparing) } } : {}),
  });
  const outbound = new OutboundEvents(store, { jobs, settings: config.outboundEvents, tenancy: tenants, ...(config.ploeg && !ploeg.isDemo ? { ploeg, ploegTeams: config.ploeg.teams } : {}), baseUrl: config.baseUrl, calendar: config.acceptanceCalendar, demo: config.mode === 'demo' });
  outbound.start();
  const tenantExports = new TenantExports({
    config, store, application: { name: 'unfold', version: applicationVersion },
    secrets: [...secrets, ...(config.repositories ?? []).flatMap(entry => entry.access?.password ? [entry.access.password] : [])],
    ...(config.ploeg && !ploeg.isDemo ? {
      deliveryLedger: async (user: User) => ({ window: '30d', rows: (await readDeliveryLedger(ploeg, { window: '30d', teams: (await ploeg.teams(user)).map(team => team.id), calendar: config.acceptanceCalendar })).rows }),
      workItemsInTenant: (user: User, tenant: string, ids: string[]) => ploeg.reachableWorkItems({ ...user, memberships: [{ kind: 'tenant', tenant, role: 'admin' }] }, ids),
    } : {}),
  });
  const billingDefinition = config.billing ? billingExporters.get(config.billing.exporter) : undefined;
  const billing = new BillingService(new BillingStore(store.db), {
    ...(config.billing && billingDefinition ? { settings: config.billing, definition: billingDefinition, exporter: billingDefinition.create(config.billing.options, { fetch, env: process.env, dataDir: config.dataDir, timeoutMs: 20_000 }) } : {}),
    ...(config.ploeg && !ploeg.isDemo ? { facts: ploeg } : {}),
    tenants, calendar: config.acceptanceCalendar, demo: config.mode === 'demo', markups: linkedUsage.markups,
  });
  jobs.start();
  const labsView = (user: User) => {
    const context = flagContext(user);
    const choices = store.flagChoices(user.id);
    return {
      values: flags.clientValues(context),
      labs: flags.labs(context).map(({ key, metadata, evaluation }) => ({ key, title: metadata.title, description: metadata.description, kind: metadata.kind, expires: metadata.expires ?? null, value: evaluation.value, variant: evaluation.variant ?? null, reason: evaluation.reason, choice: Object.hasOwn(choices, key) ? (choices[key] ? 'on' : 'off') : 'default' })),
    };
  };
  const flagTeams = (user: User) => ploeg.teams(user).then(teams => teams.map(team => team.id), () => [...(config.ploeg?.teams ?? [])]);
  const adminFlags = async (user: User) => sanitize({ flags: flags.list(flagContext(user)), teams: await flagTeams(user), audit: store.flagAudit(50), file: flags.fileStatus() });
  agentHost?.useDelivery(delivery);
  function sanitize<T>(value: T): T {
    if (typeof value === 'string') return withoutKnownSecrets(value, secrets) as T;
    if (Array.isArray(value)) return value.map(item => sanitize(item)) as T;
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, sanitize(item)])) as T;
    return value;
  }
  const mcp = config.mcp && config.auth.oidc ? createMcpHttp({
    settings: config.mcp,
    subjectNamespace: config.mcp.subjectNamespace ?? config.auth.oidc.subjectNamespace ?? config.auth.oidc.issuer,
    findUser: mcpPerson,
    findUserByEmail: email => {
      const account = signedInAccountNamed(email, name => store.getUserByName(name));
      return account && store.accessConfirmedSince(account, new Date(Date.now() - autoConnectSignInDays * 86_400_000)) ? mcpPerson(account) : undefined;
    },
    entitle: claims => entitledRole(config.auth.oidc!, claims),
    memberships: claims => membershipsFromGroups(claims[config.auth.oidc!.groupsClaim]),
    delegate: (user, ttlMs, proof) => auth.delegate(user, ttlMs, proof),
    apiUrl: () => loopbackUrl(server.address() as AddressInfo),
    linkUrl: config.baseUrl ?? new URL(config.mcp.resource).origin,
    trustedProxies: config.trustedProxies,
    audit: entry => audit.mcp(entry),
    version: applicationVersion,
    tasks: {
      enabled: async user => flags.enabled('mcp.tasks', flagContext(user)),
      keys: () => taskKeyRing(store, Date.now()),
      tenantOf: (user, id) => { const source = tenants.source(user, id); return source ? ownership(source).tenant : undefined; },
    },
  }) : undefined;
  function visible(id: string, user: User): Session {
    const session = store.getSession(id);
    if (!session || (session.ownerId !== user.id && user.role !== 'admin')) fault(404, 'not_found', 'Unfold has no such session, or it is not yours. Open it from the Sessions list.');
    return session as Session;
  }
  const responseHeaders = securityHeaders(config.hsts);
  const limiter = new RateLimiter(config.rateLimits);
  const refuse = (res: ServerResponse, refusal: Refusal, scim: boolean) => {
    const message = `Too many requests; retry in ${refusal.retryAfter} seconds.`;
    res.writeHead(429, { 'Content-Type': scim ? 'application/scim+json; charset=utf-8' : 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': String(refusal.retryAfter) });
    res.end(JSON.stringify(scim ? { schemas: ['urn:ietf:params:scim:api:messages:2.0:Error'], status: '429', detail: message } : { error: { code: 'rate_limited', message, limit: refusal.limit } }));
  };
  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    for (const [name, value] of Object.entries(responseHeaders)) res.setHeader(name, value);
    try {
      const url = requestUrl(req);
      const path = url.pathname;
      const method = req.method || 'GET';
      if (path === '/healthz' || path === '/readyz') {
        if (method !== 'GET') return json(res, 405, { error: { code: 'method', message: 'GET required.' } });
        if (path === '/readyz') store.ping();
        return json(res, 200, { status: 'ok', version: applicationVersion, ...(path === '/healthz' && ploegCompatibility ? { ploegContract: ploegCompatibility.status } : {}) });
      }
      if (method === 'POST' && path === '/share') { res.writeHead(303, { Location: '/#shared' }).end(); return; }
      const addressLimit: AddressLimit | undefined = mcp?.handles(path) ? 'mcp' : lifecycle.handles(path) ? 'scim' : notifications.handlesPublic(path) ? 'webhook' : isSignIn(method, path) ? 'signIn' : undefined;
      if (addressLimit) {
        const refusal = limiter.take([addressLimit], clientAddress(req, config.trustedProxies));
        if (refusal) return refuse(res, refusal, addressLimit === 'scim');
      } else if (path.startsWith('/api/') && !path.startsWith('/api/relay/')) {
        if (await readers.authenticate(req) && !readers.allows(method, path)) fault(403, 'reader_route', 'A cost export reader reads only GET /api/ploeg/cost-export.');
        const limits = personLimits(method, path);
        const caller = limits.length ? auth.user(req) : undefined;
        const refusal = caller && limiter.take(limits, config.mode === 'demo' ? `address:${clientAddress(req, config.trustedProxies)}` : `user:${caller.id}`);
        if (refusal) return refuse(res, refusal, false);
      }
      if (mcp?.handles(path)) return await mcp.handle(req, res, path);
      if (relay && await relay.handle(req, res, url)) return;
      if (lifecycle.handles(path)) return await lifecycle.handle(req, res, url);
      if (notifications.handlesPublic(path)) { const answer = await notifications.publicRoute(method, path, req.headers, await rawBody(req, 262_144)); return json(res, answer.status, answer.body); }
      const editorExchange = path === '/api/auth/editor/exchange';
      const editorCollect = editorExchange ? null : path.match(/^\/api\/auth\/editor\/([A-Za-z0-9_-]{8,32})$/);
      if (['POST','PUT','PATCH','DELETE'].includes(method) && path !== '/api/auth/editor' && !editorCollect && !editorExchange) mutationGuard(req, config);
      if (method === 'POST' && path === '/api/login') {
        if (!localLoginEnabled(config)) throw localLoginOff();
        const data = await body(req);
        const result = auth.login(text(data.name, 'Name', 100), typeof data.password === 'string' ? data.password : '', clientAddress(req, config.trustedProxies));
        res.setHeader('Set-Cookie', result.cookie);
        return json(res, 200, { user: result.user });
      }
      if (method === 'GET' && path === '/api/openapi.yaml') return sendOpenApi(res);
      if (method === 'GET' && path === '/api/auth/methods') return json(res, 200, { local: localLoginEnabled(config), oidc: oidc?.configured() ? { name: config.auth.oidc!.displayName, issuer: config.auth.oidc!.issuer } : null });
      if (method === 'POST' && path === '/api/auth/editor' && oidc?.configured()) {
        const requested = req.headers['content-type']?.startsWith('application/json') ? await body(req) : {};
        const started = auth.beginEditor(clientAddress(req, config.trustedProxies), editorLabel(requested.client, requested.host));
        return json(res, 200, { code: started.code, secret: started.secret, userCode: started.userCode, expiresIn: started.expiresIn, interval: started.interval, url: `${config.baseUrl ?? `http://${req.headers.host}`}/api/auth/oidc?editor=${encodeURIComponent(started.code)}` });
      }
      if (method === 'POST' && editorExchange) {
        const exchange = oidc?.configured() ? config.auth.oidc?.exchange : undefined;
        if (!oidc || !exchange) return fault(404, 'exchange_off', 'This Unfold does not trade identity-provider tokens for editor credentials. Sign the editor in through the browser.');
        const data = req.headers['content-type']?.startsWith('application/x-www-form-urlencoded') ? Object.fromEntries(new URLSearchParams((await rawBody(req, 32_768)).toString('utf8'))) : await body(req);
        if (data.grant_type !== tokenExchangeGrant) fault(400, 'unsupported_grant_type', `Send grant_type ${tokenExchangeGrant}.`);
        if (typeof data.subject_token_type !== 'string' || !exchangedTokenTypes.includes(data.subject_token_type)) fault(400, 'invalid_request', `Send subject_token_type as one of ${exchangedTokenTypes.join(', ')}.`);
        const claims = await oidc.exchangeClaims(typeof data.subject_token === 'string' ? data.subject_token : '');
        const userId = exchangedAccountId(config.auth.oidc!, claims, name => store.getUserByName(name));
        if (!userId) fault(403, 'exchange_unknown_person', 'The token names nobody Unfold can match to an account. Sign in to Unfold in the browser once, then try again.');
        const provisioned = exchange.provision && !store.getUser(userId!);
        if (provisioned) provisionExchangedAccount(claims);
        const issued = auth.exchangeEditor(userId!, editorLabel(data.client, data.host));
        console.log(JSON.stringify({ level: 'info', event: 'editor.exchanged', actor: issued.user.id, audience: claims.aud, match: exchange.match, provisioned }));
        return json(res, 200, { access_token: issued.token, issued_token_type: 'urn:ietf:params:oauth:token-type:access_token', token_type: 'Bearer', expires_in: Math.floor((Date.parse(issued.expiresAt) - Date.now()) / 1000), expiresAt: issued.expiresAt, familyExpiresAt: issued.familyExpiresAt, user: issued.user });
      }
      if (method === 'POST' && editorCollect) {
        const data = await body(req);
        const result = auth.collectEditor(editorCollect[1], typeof data.secret === 'string' ? data.secret : '');
        return json(res, result.status === 'ready' ? 200 : 202, result);
      }
      if (method === 'GET' && path === '/api/auth/oidc' && oidc?.configured()) {
        const editor = url.searchParams.get('editor') ?? undefined;
        if (editor !== undefined && !auth.editorPending(editor)) return fault(404, 'editor_login_unknown', 'This editor sign-in is unknown or has expired. Start it again from your editor.');
        const browser = auth.beginBrowserFlow(req);
        try { res.writeHead(303, { Location: await oidc.begin(browser.binding, editor), 'Set-Cookie': browser.cookie }); }
        catch (error) { returnToSignIn(res, error); }
        res.end();
        return;
      }
      if (method === 'GET' && path === '/api/auth/oidc/callback' && oidc?.configured()) {
        const denied = url.searchParams.get('error');
        try {
          if (denied) throw Object.assign(new Error(denied), { code: denied.replace(/[^a-z_]/gi, '').slice(0, 40) || 'denied' });
          const identity = await oidc.complete(url.searchParams.get('code') ?? '', url.searchParams.get('state') ?? '', auth.browserBinding(req), url.searchParams.get('iss') ?? undefined);
          const name = admittedAccount(identity, () => { throw Object.assign(new Error('This account is turned off.'), { code: 'account_disabled' }); });
          const issued = auth.issue({ id: identity.id, name, role: identity.role, memberships: identity.memberships });
          if (identity.tokens && (proof || config.knowledge)) rememberSignIn(store, issued.signIn, identity.id, identity.subject, identity.tokens);
          if (identity.editor) auth.claimEditor(identity.editor, issued.user);
          res.writeHead(303, { Location: identity.editor ? `/#editor-sign-in/${encodeURIComponent(identity.editor)}` : '/', 'Set-Cookie': issued.cookie });
        } catch (error) {
          returnToSignIn(res, error);
        }
        res.end();
        return;
      }
      if (method === 'POST' && path === '/api/logout') {
        const signIn = auth.signIn(req);
        if (signIn) lifecycle.signOut(signIn, auth.user(req)?.id);
        res.setHeader('Set-Cookie', auth.logout(req));
        return json(res, 200, { ok: true });
      }
      const linkCallback = path.match(/^\/api\/links\/([a-z][a-z0-9-]{0,63})\/callback$/);
      if (method === 'GET' && linkCallback && isLinkProvider(linkCallback[1]) && links) {
        const provider = linkCallback[1];
        const denied = url.searchParams.get('error');
        let location = `/?linked=${provider}`;
        if (denied) location = `/?link_error=${encodeURIComponent(denied.replace(/[^a-z_]/gi, '').slice(0, 40) || 'denied')}`;
        else {
          try { await links.complete(provider, url.searchParams.get('code') ?? '', url.searchParams.get('state') ?? '', auth.browserBinding(req)); }
          catch (error: any) {
            const code = typeof error?.httpStatus === 'number' ? `exchange_${error.httpStatus}` : String(error?.code || 'link_failed');
            console.error(JSON.stringify({ level: 'warn', event: 'link.failed', provider, code, detail: String(error?.detail || error?.message || '').slice(0, 300) }));
            location = `/?link_error=${encodeURIComponent(code.replace(/[^a-z0-9_]/gi, '').slice(0, 40))}`;
          }
        }
        res.writeHead(303, { Location: location });
        res.end();
        return;
      }
      if (method === 'GET' && path === '/api/onboarding/github/callback') {
        const browser = auth.scope(req) === 'browser';
        const answer = await github.callback(browser ? auth.user(req) : undefined, browser ? auth.signIn(req) : undefined, url.searchParams);
        if (answer.status === 303) res.writeHead(303, { Location: answer.location, 'Cache-Control': 'no-store' }).end();
        else res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'" }).end(invalidStatePage());
        return;
      }
      const githubContinue = method === 'GET' ? path.match(/^\/api\/onboarding\/github\/continue\/([A-Za-z0-9_-]{32})$/) : null;
      if (githubContinue) {
        const browser = auth.scope(req) === 'browser';
        const page = github.continue(browser ? auth.user(req) : undefined, browser ? auth.signIn(req) : undefined, githubContinue[1]);
        if (page.status === 404) return fault(404, 'not_found', 'This step to GitHub was already used or has expired. Start Connect GitHub again.');
        if (page.status === 303) { res.writeHead(303, { Location: page.location, 'Cache-Control': 'no-store' }).end(); return; }
        const rendered = manifestPage(page.action, page.manifest);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': rendered.csp }).end(rendered.html);
        return;
      }
      if (method === 'POST' && path === '/api/auth/editor/rotate') {
        const rotated = auth.rotateEditor(auth.bearer(req));
        console.log(JSON.stringify({ level: 'info', event: 'editor.rotated', actor: rotated.user.id, familyExpiresAt: rotated.familyExpiresAt }));
        return json(res, 200, rotated);
      }
      if (path.startsWith('/api/')) {
        const user = auth.user(req);
        if (!user) return json(res, 401, { error: { code: 'unauthenticated', message: 'Sign in to your workbench.' } });
        const editorRequest = path.match(/^\/api\/editor-requests\/([A-Za-z0-9_-]{8,32})(?:\/(approve|deny))?$/);
        const editorCredential = path.match(/^\/api\/editor-credentials(?:\/([a-f0-9]{24}))?$/);
        if (editorRequest || editorCredential) {
          if (auth.scope(req) !== 'browser') fault(403, 'browser_only', 'Approve, list and revoke editor sign-ins from the workbench in your browser.');
          const requestView = (view: EditorRequestView) => ({ ...view, workbench: new URL(config.baseUrl ?? `http://${req.headers.host}`).host, user: user.name, role: user.role, credentialDays: editorCredentialDays });
          if (editorRequest && method === 'GET' && !editorRequest[2]) {
            const found = auth.editorRequest(editorRequest[1], user);
            if (!found) fault(404, 'editor_login_unknown', 'This editor sign-in is unknown or has expired. Start it again from your editor.');
            return json(res, 200, requestView(found));
          }
          if (editorRequest && method === 'POST' && editorRequest[2]) {
            const decided = auth.decideEditor(editorRequest[1], user, editorRequest[2] === 'approve' ? 'approved' : 'denied');
            console.log(JSON.stringify({ level: 'info', event: `editor.${decided.status}`, actor: user.id }));
            return json(res, 200, requestView(decided));
          }
          if (editorCredential && method === 'GET' && !editorCredential[1]) return json(res, 200, { editors: auth.editorCredentials(user) });
          if (editorCredential && method === 'DELETE' && editorCredential[1]) {
            agentHost?.revokeSignIn(auth.revokeEditorCredential(user, editorCredential[1]));
            return json(res, 200, { editors: auth.editorCredentials(user) });
          }
          fault(405, 'method', `This address does not take ${method}. The API reference at /api/openapi.yaml lists the methods it takes.`);
        }
        if (path === '/api/reports' || path.startsWith('/api/reports/')) {
          const filed = (context: ReportContext) => { if (config.productEvents !== false) insight.ingest([{ name: 'report.filed', at: new Date().toISOString(), session: '', screen: context.screen ?? '', ...(context.workItemId !== undefined ? { workItemId: context.workItemId } : {}), props: {} }], user); };
          const answer = await reportRoute(reports, { method, path, query: url.searchParams, user, req, body: () => body(req), filed });
          if (answer && 'png' in answer) return sendPicture(res, answer.png);
          if (answer) return json(res, answer.status, answer.body);
        }
        if (method === 'GET' && path === '/api/insight/uptake') {
          if (user.role !== 'admin') fault(403, 'forbidden', 'Only administrators read how Help and notices are used.');
          const window = url.searchParams.get('window') ?? '7d';
          if (!isEconomicsWindow(window)) return fault(400, 'uptake_window', 'Use window=24h, window=7d or window=30d.');
          return json(res, 200, readUptake(store, window, Date.now()));
        }
        if (method === 'POST' && path === '/api/insight/events') {
          if (config.productEvents === false) { res.writeHead(204, { 'Cache-Control': 'no-store' }); return res.end(); }
          if (user.role === 'viewer') fault(403, 'forbidden', 'Viewers cannot post product events.');
          const declared = Number(req.headers['content-length'] ?? 0);
          if (declared > maxEventPayloadBytes) fault(413, 'insight_batch_too_large', `A batch is at most ${maxEventPayloadBytes} bytes.`);
          const data = await body(req);
          if (JSON.stringify(data.events ?? data).length > maxEventPayloadBytes) fault(413, 'insight_batch_too_large', `A batch is at most ${maxEventPayloadBytes} bytes.`);
          const posted = Array.isArray(data.events) ? data.events.length : 0;
          const events = parseInsightEvents(data.events, new Date().toISOString());
          insight.ingest(events, user);
          return json(res, 202, { accepted: events.length, dropped: posted - events.length });
        }
        if (method === 'GET' && path === '/api/flags') return json(res, 200, labsView(user));
        const flagChoice = path.match(/^\/api\/flags\/([a-z][a-z0-9.-]{2,100})\/choice$/);
        if (flagChoice && method === 'PUT') {
          const key = flagChoice[1];
          if (!Object.hasOwn(flags.registry.flags, key) || !flags.registry.flags[key].metadata.labs) fault(404, 'flag_not_found', 'This flag is not offered in Labs.');
          const data = await body(req);
          if (!['on', 'off', 'default'].includes(String(data.choice))) fault(400, 'flag_choice', 'Choose on, off or default.');
          const at = new Date().toISOString();
          store.setFlagChoice(user.id, key, data.choice === 'default' ? null : data.choice === 'on', at);
          console.log(JSON.stringify({ level: 'info', event: 'flag.choice', actor: user.id, 'feature_flag.key': key, choice: data.choice }));
          return json(res, 200, labsView(user));
        }
        if (path === '/api/me/notifications' || path.startsWith('/api/me/notifications/')) { const answer = await notifications.route(user, method, path, () => body(req)); return json(res, answer.status, answer.body); }
        if (path === '/api/now/snoozes') {
          const now = new Date();
          const mine = () => ({ snoozes: store.nowSnoozes(user.id, now.toISOString(), new Date(now.getTime() - snoozeRetentionDays * 86_400_000).toISOString()), limit: maxNowSnoozes, demo: config.mode === 'demo' });
          try {
            if (method === 'GET') return json(res, 200, mine());
            if (method === 'PUT') { store.setNowSnooze(user.id, parseSnooze(await body(req), now), maxNowSnoozes); return json(res, 200, mine()); }
            if (method === 'DELETE') { store.clearNowSnooze(user.id, snoozeKey(url.searchParams.get('key'))); return json(res, 200, mine()); }
          } catch (error) {
            if (error instanceof SnoozeError) return json(res, error.status, { error: { code: error.code, message: error.message } });
            throw error;
          }
          fault(405, 'method', `This address does not take ${method}. The API reference at /api/openapi.yaml lists the methods it takes.`);
        }
        if (path === '/api/admin/jobs') { const answer = jobsRoute(jobs.queue, user, method, url.searchParams); return json(res, answer.status, answer.body); }
        if (path === '/api/admin/backups') { const answer = await backupsRoute(backups, user, method); return json(res, answer.status, sanitize(answer.body)); }
        if (path === '/api/admin/audit' || path === '/api/admin/audit/verify') return await audit.serve(res, { method, path, query: url.searchParams, user });
        if (path === '/api/admin/webhooks' || path.startsWith('/api/admin/webhooks/')) {
          try { const answer = await outbound.route(user, method, path, () => body(req)); return json(res, answer.status, sanitize(answer.body)); }
          catch (error) { if (error instanceof OutboundError) return json(res, error.status, { error: { code: error.code, message: error.message } }); throw error; }
        }
        const flagOverride = path.match(/^\/api\/admin\/flags\/([a-z][a-z0-9.-]{2,100})\/override$/);
        if (path.startsWith('/api/admin/flags') && user.role !== 'admin') fault(403, 'forbidden', 'Only administrators manage feature flags.');
        if (method === 'GET' && path === '/api/admin/flags') return json(res, 200, await adminFlags(user));
        if (flagOverride && method === 'PUT') {
          const data = await body(req);
          const variant = data.variant === null ? null : text(data.variant, 'Variant', 64);
          const reason = variant === null ? text(data.reason, 'Reason', 300, true) : text(data.reason, 'Reason', 300);
          const override = flags.setOverride(flagOverride[1], variant, user.name, reason, variant === null ? undefined : overrideTeams(data.teams));
          console.log(JSON.stringify({ level: 'info', event: override ? 'flag.override_set' : 'flag.override_cleared', actor: user.id, 'feature_flag.key': flagOverride[1], variant, ...(override?.teams ? { teams: override.teams } : {}) }));
          return json(res, 200, await adminFlags(user));
        }
        if (isPeopleRoute(path)) {
          const answer = await peopleRoute(people, { method, path, user, scope: auth.scope(req), body: () => body(req) });
          if (!('copy' in answer)) return json(res, answer.status, answer.body);
          const { action, target } = describeAction(method, path);
          store.recordAction({ at: new Date().toISOString(), userId: user.id, userName: user.name, role: user.role, channel: 'browser', action, method, target, inputs: {}, confirmation: null, status: 200, outcome: 'done' });
          return sendPersonCopy(res, answer.copy);
        }
        if (isScimAdminRoute(path)) { const answer = await scimAdminRoute(scimAdmin, { method, path, user, scope: auth.scope(req), body: () => body(req) }); return json(res, answer.status, answer.body); }
        if (isTenantExportRoute(path)) {
          const answer = await tenantExportRoute(tenantExports, { method, path, user, scope: auth.scope(req), body: () => body(req), res });
          return answer ? json(res, answer.status, answer.body) : undefined;
        }
        if (method === 'GET' && path === '/api/onboarding/clocks') return json(res, 200, await onboarding.measure(user, url.searchParams.get('refresh') === '1'));
        if (path === '/api/onboarding/spend-cap') {
          if (method === 'POST') return json(res, 200, sanitize({ confirmation: await onboarding.confirmCap(user, await body(req)) }));
          fault(405, 'method', 'Confirm a Team’s spend cap with POST.');
        }
        if (path === '/api/onboarding/prepare' || path === '/api/onboarding/prepare/cancel') {
          if (method !== 'POST') fault(405, 'method', 'Prepare a repository or cancel its readiness Work Item with POST.');
          if (path === '/api/onboarding/prepare') { const started = await readinessPrepare.start(user, await body(req)); return json(res, started.replayed ? 200 : 201, sanitize(started)); }
          return json(res, 200, sanitize(await readinessPrepare.cancel(user, await body(req))));
        }
        if (isClickUpRoute(path)) {
          const answer = await clickUpRoute(clickup, { method, path, user, chooser: () => projectSetup.ownForLists(user), signIn: auth.scope(req) === 'browser' ? auth.signIn(req) : undefined, query: url.searchParams, body: () => body(req) });
          if (answer && 'redirect' in answer) { res.writeHead(303, { Location: answer.redirect, 'Cache-Control': 'no-store' }); res.end(); return; }
          if (answer) return json(res, answer.status, sanitize(answer.body));
          fault(404, 'not_found', 'Connect ClickUp has no such address. The API reference at /api/openapi.yaml lists the addresses it has.');
        }
        if (path === '/api/onboarding/github') {
          if (method === 'GET') return json(res, 200, sanitize(await github.overview(user)));
          fault(405, 'method', 'Read the Connect GitHub state with GET.');
        }
        if (path === '/api/onboarding/github/flows') {
          if (method === 'POST') return json(res, 201, sanitize(await github.start(user, auth.scope(req) === 'browser' ? auth.signIn(req) : undefined, await body(req))));
          fault(405, 'method', 'Start a GitHub connection with POST.');
        }
        const githubConnection = path.match(/^\/api\/onboarding\/github\/connections\/([A-Za-z0-9][A-Za-z0-9_.:-]{0,127})$/);
        if (githubConnection) {
          if (method === 'DELETE') return json(res, 200, sanitize(await github.remove(user, githubConnection[1])));
          fault(405, 'method', 'Remove a GitHub connection with DELETE.');
        }
        const grantedRoute = path.match(/^\/api\/onboarding\/github\/connections\/([A-Za-z0-9][A-Za-z0-9_.:-]{0,127})\/repositories$/);
        if (grantedRoute) {
          if (method === 'GET') return json(res, 200, sanitize(await github.grantedPage(await projectSetup.ownOn(user, github.kind), grantedRoute[1], url.searchParams.get('after'))));
          fault(405, 'method', 'List the repositories a GitHub connection reaches with GET.');
        }
        if (path === '/api/onboarding/github/targets') {
          if (method !== 'POST') fault(405, 'method', 'Check or register a repository with POST.');
          const outcome = await github.register(user, await body(req));
          if (outcome.repository) trackerConnections.sync();
          return json(res, outcome.repository ? 201 : 200, sanitize(outcome));
        }
        const githubAdded = path.match(/^\/api\/onboarding\/github\/targets\/([a-z0-9][a-z0-9-]{0,63})$/);
        if (githubAdded) {
          if (method !== 'DELETE') fault(405, 'method', 'Remove a repository with DELETE.');
          const removed = await github.unregister(user, githubAdded[1]);
          trackerConnections.sync();
          return json(res, 200, removed);
        }
        if (path === '/api/onboarding/gitlab') {
          if (method === 'GET') return json(res, 200, sanitize(await gitlab.overview(user)));
          fault(405, 'method', 'Read the Connect GitLab state with GET.');
        }
        if (path === '/api/onboarding/gitlab/connections') {
          if (method === 'POST') return json(res, 201, sanitize(await gitlab.connect(user, await body(req))));
          fault(405, 'method', 'Connect GitLab with POST.');
        }
        if (path === '/api/onboarding/gitlab/approvals') {
          if (method === 'POST') return json(res, 201, sanitize(await gitlab.approve(user, await body(req))));
          fault(405, 'method', 'Start approving Unfold in GitLab with POST.');
        }
        const gitlabApproval = path.match(/^\/api\/onboarding\/gitlab\/approvals\/([A-Za-z0-9_-]{16,64})$/);
        if (gitlabApproval) {
          if (method === 'GET') return json(res, 200, sanitize(await gitlab.approval(user, gitlabApproval[1])));
          if (method === 'DELETE') return json(res, 200, { ok: true, ...await gitlab.cancelApproval(user, gitlabApproval[1]) });
          fault(405, 'method', 'Read an approval with GET, or cancel it with DELETE.');
        }
        const gitlabEverything = path.match(/^\/api\/onboarding\/gitlab\/approvals\/([A-Za-z0-9_-]{16,64})\/connections$/);
        if (gitlabEverything) {
          if (method === 'POST') return json(res, 201, sanitize(await gitlab.connectEverything(user, gitlabEverything[1])));
          fault(405, 'method', 'Connect everything an approval reaches with POST.');
        }
        const gitlabRepository = path.match(/^\/api\/onboarding\/gitlab\/approvals\/([A-Za-z0-9_-]{16,64})\/repositories$/);
        if (gitlabRepository) {
          if (method === 'POST') return json(res, 201, sanitize(await gitlab.connectRepository(user, gitlabRepository[1], await body(req))));
          fault(405, 'method', 'Give one repository an account of its own with POST.');
        }
        const gitlabConnection = path.match(/^\/api\/onboarding\/gitlab\/connections\/([A-Za-z0-9][A-Za-z0-9_.:-]{0,127})$/);
        if (gitlabConnection) {
          if (method === 'DELETE') return json(res, 200, sanitize(await gitlab.remove(user, gitlabConnection[1])));
          fault(405, 'method', 'Remove a GitLab connection with DELETE.');
        }
        const gitlabGranted = path.match(/^\/api\/onboarding\/gitlab\/connections\/([A-Za-z0-9][A-Za-z0-9_.:-]{0,127})\/repositories$/);
        if (gitlabGranted) {
          if (method === 'GET') return json(res, 200, sanitize(await gitlab.grantedPage(await projectSetup.ownOn(user, gitlab.kind), gitlabGranted[1], url.searchParams.get('after'))));
          fault(405, 'method', 'List the projects a GitLab connection reaches with GET.');
        }
        if (path === '/api/onboarding/gitlab/targets') {
          if (method !== 'POST') fault(405, 'method', 'Check or register a GitLab project with POST.');
          const outcome = await gitlab.register(user, await body(req));
          if (outcome.repository) trackerConnections.sync();
          return json(res, outcome.repository ? 201 : 200, sanitize(outcome));
        }
        const gitlabAdded = path.match(/^\/api\/onboarding\/gitlab\/targets\/([a-z0-9][a-z0-9-]{0,63})$/);
        if (gitlabAdded) {
          if (method !== 'DELETE') fault(405, 'method', 'Remove a GitLab project with DELETE.');
          const removed = await gitlab.unregister(user, gitlabAdded[1]);
          trackerConnections.sync();
          return json(res, 200, removed);
        }
        if (path === '/api/claude-routines') {
          if (method === 'GET') return json(res, 200, sanitize(await claudeRoutines.overview(user)));
          fault(405, 'method', 'Read your Claude routines with GET.');
        }
        const claudeRoutine = path.match(/^\/api\/claude-routines\/([A-Za-z0-9][A-Za-z0-9_.-]{0,127})$/);
        if (claudeRoutine) {
          if (method === 'PUT') return json(res, 200, sanitize(await claudeRoutines.connect(user, claudeRoutine[1], await body(req))));
          if (method === 'DELETE') return json(res, 200, sanitize(await claudeRoutines.remove(user, claudeRoutine[1])));
          fault(405, 'method', 'Connect your Claude routine for a Team with PUT, or remove it with DELETE.');
        }
        if (method === 'GET' && path === '/api/onboarding') { if (onboarding.manages(user)) await clickup.refresh(user).catch(() => undefined); return json(res, 200, sanitize(await onboarding.checklist(user, url.searchParams.get('refresh') === '1'))); }
        if (method === 'GET' && path === '/api/bootstrap') return json(res, 200, sanitize({
          user, mode: config.mode, version: applicationVersion, onboarding: onboarding.landing(user), sharedExecution: Boolean(config.execution), agentHost: Boolean(agentHost), deliveryRepositories: config.delivery?.policies.map(policy => policy.repositoryId) ?? [], deliveryPublisher: Boolean(config.delivery?.publisher), gateway: config.litellm ? new URL(config.litellm.baseUrl).host : undefined,
          gatewayPolicy: config.gatewayPolicy ?? null,
          observability: config.observability ?? null,
          insight: { events: config.productEvents !== false && user.role !== 'viewer' },
          reports: { target: reports.publicTarget(), demo: config.mode === 'demo' },
          dictation: user.role === 'viewer' ? null : dictation?.offer ?? null,
          repositories: tenants.repositories(user).map(({ id, name, description, baseBranch, trackerUrl, executionOwner }) => ({ id, name, description, baseBranch, trackerUrl, executionOwner: executionOwner ?? 'interactive' })),
          taskSources: tenants.sources(user).map(source => ({ ...publicTaskSource(source, config.ploeg), needsLink: sourceLinkProvider(source) ?? null })),
          administratorTaskSources: tenants.administratorSources(user),
          connects: offeredKinds(config),
          administrators: administratorsToAsk(user, store, person => onboarding.manages(person)),
          trackers: trackerDisplay(),
          teams: config.teams, crews: config.teams, models: config.models, knownModels: config.ploeg?.models ?? (ploeg.isDemo ? demoModels : []),
          runtimes: runtimeKinds.map(id => ({ id, name: id === 'demo' ? 'Demonstration' : id === 'opencode' ? 'OpenCode' : 'Command bridge', available: true })),
          placements: placements(config),
          maxBudgetUsd: config.maxBudgetUsd, maxConcurrentSessions: config.maxConcurrentSessions,
          flags: flags.clientValues(flagContext(user))
        }));
        if (path === '/api/dictation') {
          if (method !== 'POST') fault(405, 'method', 'Send a recording with POST.');
          if (user.role === 'viewer') fault(403, 'forbidden', 'Viewers have nothing to dictate: they cannot send words to an agent.');
          if (!dictation) fault(404, 'dictation_off', 'This workbench has no model that writes down speech. Type it instead.');
          const type = recordingType(req.headers['content-type']);
          if (!type) fault(415, 'content_type', `Send the recording as one of ${dictationTypes.join(', ')}.`);
          return json(res, 200, { text: await dictation!.write(await rawBody(req, dictationLimits.bytes), type!) });
        }
        if (method === 'GET' && path === '/api/status') return json(res, 200, sanitize({ ...await status.report(user), alerts: await notifications.platformAudience(user), ownSilence: await notifications.silence(user), away: notifications.awayUntil(user) ?? null, ...(user.role === 'admin' ? { silentChannels: notifications.standing().silent } : {}), ...personProofLine(attribution.status(user.id, proof?.status(user.id, auth.scope(req) === 'browser' ? auth.signIn(req) : undefined))) }));
        if (method === 'POST' && path === '/api/status/notes') return json(res, 201, sanitize(status.addNote(user, await body(req))));
        const statusNote = path.match(/^\/api\/status\/notes\/([0-9a-f-]{36})\/resolve$/);
        if (method === 'POST' && statusNote) return json(res, 200, sanitize(status.resolveNote(user, statusNote[1])));
        if (method === 'GET' && path === '/api/changelog') return changelogAnswer.serve(req, res);
        if (method === 'GET' && path === '/api/health') return json(res, 200, { status: 'ok', mode: config.mode, version: applicationVersion, ploeg: ploegCompatibility ? { version: 'ploeg' in ploegCompatibility.status ? ploegCompatibility.status.ploeg : null, testedWith: testedPloeg } : undefined, releasedAt: applicationReleasedAt, startedAt: applicationStartedAt, runtimes: runtimeKinds, litellm: Boolean(config.litellm), gateway: config.litellm ? new URL(config.litellm.baseUrl).host : undefined, workspaceBackend: config.mode === 'demo' ? 'demo' : config.runtime.backend, workspaceBackends: placements(config).map(item => item.id), ...(user.role === 'admin' && config.mode === 'live' ? { backup: backups.standing() } : {}) });
        if (method === 'GET' && path === '/api/mcp-servers') return json(res, 200, { servers: config.mcpServers?.ploeg ? [{ id: 'ploeg', label: 'Ploeg', type: 'http', url: config.mcpServers.ploeg.url, oauth: { clientId: config.mcpServers.ploeg.clientId } }] : [] });
        const agentHostToken = path.match(/^\/api\/agent-host\/tokens\/([0-9a-f]{64})$/);
        const agentsWindowLink = path.match(/^\/api\/agent-host\/(sessions|work-items)\/([^/]{1,100})\/link$/);
        if (path === '/api/agent-host' || path === '/api/agent-host/tokens' || path === '/api/agent-host/editor-window' || agentHostToken || agentsWindowLink) {
          if (!agentHost) fault(404, 'agent_host_disabled', 'The agent host is not enabled on this workbench.');
          const address = (config.baseUrl ?? `http://${config.host}:${config.port}`).replace(/^http/, 'ws');
          if (method === 'GET' && path === '/api/agent-host') {
            const attached = agentHost!.attachedClients(user);
            return json(res, 200, { protocolVersion: agentHostProtocolVersion, protocolVersions: agentHostProtocolVersions, address, connectionAuthority: agentHostAuthority(address), provider: 'unfold', clients: attached.length, attached, folders: [...repositoryFolderPaths(config.repositories)].filter(([repositoryId]) => tenants.repository(user, repositoryId)).map(([repositoryId, folder]) => ({ repositoryId, name: config.repositories.find(repo => repo.id === repositoryId)?.name ?? repositoryId, path: folder })), vscodeSetting: { key: 'chat.remoteAgentHosts', entry: { address, name: 'Unfold', connectionToken: '<token from POST /api/agent-host/tokens>' } } });
          }
          if (method === 'GET' && agentsWindowLink) {
            if (user.role === 'viewer') fault(403, 'forbidden', 'Viewers cannot connect an agent host, so they have no Agents window to open.');
            const [, kind, id] = agentsWindowLink;
            let target: AgentsWindowTarget | undefined;
            if (kind === 'sessions') {
              target = agentHost!.sessionLinkTarget(user, id);
              if (!target) fault(404, 'not_found', 'Unfold has no such session, or it is not yours. Open it from the Sessions list.');
            } else {
              try { target = await agentHost!.workItemLinkTarget(user, id); }
              catch (error) { if (error instanceof PloegError) return json(res, error.status, { error: { code: error.code, message: error.message } }); throw error; }
              if (!target) fault(404, 'not_found', 'No Work Item session of yours has this id.');
            }
            return json(res, 200, { ...target!, address, connectionAuthority: agentHostAuthority(address), links: agentsWindowSessionLinks({ session: target!.session, address }) });
          }
          if (method === 'POST' && path === '/api/agent-host/tokens') {
            if (user.role === 'viewer') fault(403, 'forbidden', 'Viewers cannot connect an agent host.');
            const data = await body(req);
            const token = agentHost!.issueToken(user, text(data.label, 'Label', 80, true) || 'agent host', auth.signIn(req));
            return json(res, 201, { token, id: agentHostTokenId(token), address, vscodeSetting: { key: 'chat.remoteAgentHosts', entry: { address, name: 'Unfold', connectionToken: token } } });
          }
          if (path === '/api/agent-host/editor-window' && method === 'PUT') {
            if (user.role === 'viewer') fault(403, 'forbidden', 'Viewers cannot connect an agent host, so they have no Agents window to link from.');
            const window = parseEditorWindow(await body(req));
            if (!window) fault(400, 'invalid_editor_window', 'Send protocol "vscode" or "vscode-insiders" and the numeric windowId from env.asExternalUri.');
            agentHost!.rememberEditorWindow(user, window);
            return json(res, 200, window);
          }
          if (path === '/api/agent-host/editor-window' && method === 'DELETE') return json(res, 200, { forgotten: agentHost!.forgetEditorWindow(user) });
          if (method === 'DELETE' && agentHostToken) {
            if (!agentHost!.revokeToken(user, agentHostToken[1])) fault(404, 'not_found', 'No connection token of yours has this identifier.');
            return json(res, 200, { revoked: true });
          }
          fault(405, 'method', `This address does not take ${method}. The API reference at /api/openapi.yaml lists the methods it takes.`);
        }
        if (method === 'GET' && path === '/api/attestations/public-key') {
          const key = engine.signing();
          res.writeHead(200, { 'Content-Type': 'application/x-pem-file', 'Content-Disposition': 'attachment; filename="unfold-attestation.pub"', 'Cache-Control': 'no-store', 'X-Key-Id': key.id });
          res.end(key.publicPem());
          return;
        }
        if (method === 'GET' && path === '/api/models') return json(res, 200, { models: await engine.describeModels() });
        if (method === 'GET' && path === '/api/links') return json(res, 200, { links: links ? links.describeAll(user.id) : [] });
        const linkRoute = path.match(/^\/api\/links\/([a-z][a-z0-9-]{0,63})$/);
        if (linkRoute && isLinkProvider(linkRoute[1]) && links) {
          const provider = linkRoute[1];
          if (method === 'POST') {
            const browser = auth.beginBrowserFlow(req);
            const url = links.begin(provider, user.id, browser.binding);
            res.setHeader('Set-Cookie', browser.cookie);
            return json(res, 200, { url });
          }
          if (method === 'PUT') { const data = await body(req); return json(res, 200, { link: await links.paste(provider, user.id, typeof data.token === 'string' ? data.token : '') }); }
          if (method === 'DELETE') { await links.revoke(provider, user.id); return json(res, 200, { ok: true }); }
        }
        const linkApprovals = path.match(/^\/api\/links\/([a-z][a-z0-9-]{0,63})\/approvals(?:\/([A-Za-z0-9_-]{16,64}))?$/);
        if (linkApprovals && isLinkProvider(linkApprovals[1]) && links) {
          const [, provider, approval] = linkApprovals;
          if (!approval && method === 'POST') return json(res, 201, sanitize(await links.approve(provider, user.id)));
          if (approval && method === 'GET') return json(res, 200, sanitize(await links.approval(provider, user.id, approval)));
          if (approval && method === 'DELETE') { await links.cancelApproval(user.id, approval); return json(res, 200, { ok: true }); }
        }
        const withUserToken = async (source: NonNullable<AppConfig['taskSources']>[number]) => {
          const provider = sourceLinkProvider(source);
          if (!provider) return source;
          const linked = links ? await links.token(user.id, provider) : undefined;
          if (!linked) fault(409, 'source_unlinked', `Link ${trackerName(source)} under Settings › Connections to use this connection.`);
          return withLinkedToken(source, linked!);
        };
        if (method === 'GET' && path === '/api/task-sources') return json(res, 200, sanitize(tenants.sources(user).map(source => ({ ...publicTaskSource(source, config.ploeg), needsLink: sourceLinkProvider(source) ?? null }))));
        if (method === 'GET' && path === '/api/task-setup') return json(res, 200, { providers: setupProviders(config, links, user.id) });
        const setupRoute = path.match(/^\/api\/task-setup\/([a-z][a-z0-9-]{0,63})\/(scopes|projects\/([a-zA-Z0-9_./-]{1,512}))$/);
        if (method === 'GET' && setupRoute) {
          if (setupRoute[2] === 'scopes') {
            const kind = url.searchParams.get('kind');
            const id = url.searchParams.get('id');
            if (Boolean(kind) !== Boolean(id)) fault(400, 'setup_scope_invalid', 'Send kind and id together, or neither for the top level.');
            return json(res, 200, sanitize(await setupScopes(config, links, user.id, setupRoute[1], kind && id ? { kind, id } : undefined)));
          }
          return json(res, 200, sanitize(await setupProject(config, links, user.id, setupRoute[1], setupRoute[3], tenants.sources(user), (provider, baseUrl) => {
            const found = trackerConnections.forOrigin(user, provider, baseUrl);
            return found ? { id: found.id, tenant: found.tenant, ...(found.account ? { account: found.account } : {}), ...(found.credential ? { token: found.credential } : {}) } : undefined;
          })));
        }
        if (path === '/api/tracker-connections') {
          if (method === 'GET') return json(res, 200, sanitize({ connections: trackerConnections.list(user), manageTenants: trackerConnections.managedTenants(user) }));
          if (method === 'POST') return json(res, 201, sanitize({ connection: await trackerConnections.create(user, await body(req)) }));
          fault(405, 'method', 'List tracker connections with GET and add one with POST.');
        }
        const connectionRoute = path.match(/^\/api\/tracker-connections\/(tc-[a-f0-9]{12})(?:\/(token|check|sources))?$/);
        if (connectionRoute) {
          const [, connectionId, part] = connectionRoute;
          if (!part && method === 'DELETE') { trackerConnections.remove(user, connectionId); return json(res, 200, { removed: connectionId }); }
          if (part === 'token' && method === 'PUT') return json(res, 200, sanitize({ connection: await trackerConnections.replaceToken(user, connectionId, await body(req)) }));
          if (part === 'check' && method === 'GET') return json(res, 200, sanitize(await trackerConnections.check(user, connectionId)));
          if (part === 'sources' && method === 'POST') { const source = trackerConnections.addSource(user, connectionId, await body(req)); await trackerConnections.refreshRoutes(); return json(res, 201, sanitize({ source })); }
          fault(405, 'method', 'This address does not take that method. The API reference at /api/openapi.yaml lists the methods it takes.');
        }
        const connectionSourceRoute = path.match(/^\/api\/tracker-connections\/(tc-[a-f0-9]{12})\/sources\/([a-z0-9][a-z0-9-]{0,63})$/);
        if (connectionSourceRoute) {
          const [, connectionId, sourceId] = connectionSourceRoute;
          if (method === 'PATCH') { const source = trackerConnections.updateSource(user, connectionId, sourceId, await body(req)); await trackerConnections.refreshRoutes(); return json(res, 200, sanitize({ source })); }
          if (method === 'DELETE') { trackerConnections.removeSource(user, connectionId, sourceId); return json(res, 200, { removed: sourceId }); }
          fault(405, 'method', 'Change a task source with PATCH or remove it with DELETE.');
        }
        if (path === '/api/repositories') {
          if (method === 'GET') return json(res, 200, sanitize({ repositories: trackerConnections.repositories.list(user), manageTenants: trackerConnections.managedTenants(user) }));
          if (method === 'POST') { const repository = trackerConnections.repositories.create(user, await body(req)); trackerConnections.sync(); res.setHeader('Location', `/api/repositories/${repository.id}`); return json(res, 201, sanitize({ repository })); }
          fault(405, 'method', 'List stored repositories with GET and add one with POST.');
        }
        const repositoryRoute = path.match(/^\/api\/repositories\/([a-z0-9][a-z0-9-]{0,63})$/);
        if (repositoryRoute) {
          const repositoryId = repositoryRoute[1];
          if (method === 'PATCH') { const repository = trackerConnections.repositories.update(user, repositoryId, await body(req)); trackerConnections.sync(); return json(res, 200, sanitize({ repository })); }
          if (method === 'DELETE') { trackerConnections.repositories.remove(user, repositoryId, usesRepository); trackerConnections.sync(); return json(res, 200, { removed: repositoryId }); }
          fault(405, 'method', 'Change a stored repository with PATCH or remove it with DELETE.');
        }
        if (isBoardRoute(path)) {
          const answer = await boardRoute(boards, { method, path, query: url.searchParams, user, body: () => body(req), origin: new URL(config.baseUrl || `http://${req.headers.host}`).origin });
          return json(res, answer.status, sanitize(answer.body));
        }
        if (isKnowledgeRoute(path)) {
          const answer = await knowledgeRoute(knowledge, { method, path, asker: { user, signIn: auth.scope(req) === 'browser' ? auth.signIn(req) : undefined }, body: () => body(req) });
          return json(res, answer.status, sanitize(answer.body));
        }
        if (isEstimateRoute(path)) {
          const answer = await estimateRoute(estimates, { method, path, user, body: () => body(req, isEstimateRulesRoute(path) ? finishedWorkLimit : undefined) });
          return json(res, answer.status, sanitize(answer.body));
        }
        if (isRefinementRoute(path)) {
          const answer = await refinementRoute(refinements, { method, path, query: url.searchParams, user, body: () => body(req), upload: limit => upload(req, limit, 'refinement_file_too_large') });
          if (answer.location) res.setHeader('Location', answer.location);
          return json(res, answer.status, sanitize(answer.body));
        }
        if (method === 'GET' && isResultsRoute(path)) return json(res, 200, sanitize(await readAgentResults({ ploeg, reach: agentReach, projects: trackerConnections.projects, tenants, demo: () => demoResults(agentStore.list(defaultTenant)) }, user, url.searchParams)));
        if (isPlacementRoute(path)) {
          const answer = await placementsRoute(placementDesk, { method, path, user, body: () => body(req) });
          return json(res, answer.status, sanitize(answer.body));
        }
        if (isAgentRoute(path)) {
          const answer = await agentsRoute(agentDesk, { method, path, user, body: () => body(req), follow: person => placementDesk.bringLists(person) });
          if (answer.location) res.setHeader('Location', answer.location);
          return json(res, answer.status, sanitize(answer.body));
        }
        if (isClientProjectRoute(path)) {
          const connected = await projectSetupRoute(projectSetup, { method, path, user, body: () => body(req) });
          if (connected) { if (connected.location) res.setHeader('Location', connected.location); return json(res, connected.status, sanitize(connected.body)); }
          const permitted = await startPermissionRoute(startPermissionDesk, { method, path, user, body: () => body(req) });
          if (permitted) return json(res, permitted.status, sanitize(permitted.body));
          const talked = await projectConversationRoute(conversations, { method, path, user, body: () => body(req) });
          if (talked) return json(res, talked.status, sanitize(talked.body));
          const coordinated = await coordinationRoute(coordinationDesk, { method, path, user, body: () => body(req) });
          if (coordinated) return json(res, coordinated.status, sanitize(coordinated.body));
          const ordered = await taskOrderRoute(taskOrder, { method, path, user, body: () => body(req) });
          if (ordered) return json(res, ordered.status, sanitize(ordered.body));
          const answer = await clientProjectRoute(projectDesk, { method, path, query: url.searchParams, user, body: () => body(req), upload: limit => upload(req, limit, 'project_file_too_large') });
          if ('file' in answer) return sendDownload(res, answer.file);
          if (answer.location) res.setHeader('Location', answer.location);
          return json(res, answer.status, sanitize(answer.body));
        }
        const checkRoute = path.match(/^\/api\/task-sources\/([a-z0-9-]+)\/check$/);
        if (method === 'GET' && checkRoute) {
          const source = tenants.source(user, checkRoute[1]);
          if (!source) fault(404, 'source_not_found', 'There is no such task connection. Choose one from the Tasks page.');
          return json(res, 200, sanitize(isHeld(source!) ? await testHeldSource(source, () => heldTasks.list(user, source, 1)) : await testSource(await withUserToken(source!), config.ploeg)));
        }
        const handoffRoute = path.match(/^\/api\/task-sources\/([a-z0-9-]+)\/tasks\/([a-zA-Z0-9_-]+)\/(ploeg|handoff)$/);
        if (handoffRoute) {
          const source = tenants.source(user, handoffRoute[1]);
          if (!source) fault(404, 'source_not_found', 'There is no such task connection. Choose one from the Tasks page.');
          if (handoffRoute[3] === 'ploeg' && method === 'GET') return json(res, 200, sanitize(await handoff.status(user, source!, handoffRoute[2], url.searchParams.get('refresh') === '1')));
          if (handoffRoute[3] === 'handoff' && (method === 'POST' || method === 'DELETE')) {
            if (user.role === 'viewer') fault(403, 'forbidden', 'Viewers cannot hand tasks to Ploeg.');
            if (!tenants.mayAct(user, source!)) fault(403, 'forbidden', 'Handing off needs a Developer or Admin membership of the Tenant that owns this connection.');
            if (method === 'DELETE') return json(res, 200, sanitize(await handoff.takeBack(user, source!, handoffRoute[2], text(url.searchParams.get('team'), 'Team', 100))));
            const data = await body(req);
            const keep = data.project === undefined ? () => {} : projectDesk.keeping(user, text(data.project, 'Project', 128));
            const status = await handoff.handOff(user, source!, handoffRoute[2], text(data.team, 'Team', 100), text(data.revision, 'Task revision', 128));
            keep(status.workItems.map(({ id }) => id), source!.name);
            return json(res, 200, sanitize(status));
          }
          fault(405, 'method', `This address does not take ${method}. The API reference at /api/openapi.yaml lists the methods it takes.`);
        }
        if (method === 'GET' && path === '/api/tasks/lookup') return json(res, 200, sanitize(await handoff.lookup(user, url.searchParams.get('provider'), url.searchParams.get('id'), tenants.sources(user))));
        const taskRoute = path.match(/^\/api\/task-sources\/([a-z0-9-]+)\/tasks(?:\/([a-zA-Z0-9_-]+))?$/);
        if (method === 'POST' && taskRoute && !taskRoute[2]) {
          if (user.role === 'viewer') fault(403, 'forbidden', 'Viewers cannot make tickets.');
          const source = tenants.source(user, taskRoute[1]);
          if (!source) fault(404, 'source_not_found', 'There is no such task connection. Choose one from the Tasks page.');
          if (!tenants.mayAct(user, source!)) fault(403, 'forbidden', 'Making a ticket needs a Developer or Admin membership of the Tenant that owns this connection.');
          const ticket = newTicket(await body(req));
          const writing = isHeld(source!) ? { ...(await linkedSource(config, links, user.id, source.provider, source.project)).source, name: source.name } : await withUserToken(source!);
          return json(res, 201, sanitize({ task: await makeTicket(writing, ticket) }));
        }
        if (method === 'GET' && taskRoute) {
          const source = tenants.source(user, taskRoute[1]);
          if (!source) fault(404, 'source_not_found', 'There is no such task connection. Choose one from the Tasks page.');
          const resolved = await withUserToken(source!);
          if (taskRoute[2] && isHeld(resolved)) return json(res, 200, sanitize(presentTask(resolved, await heldTasks.task(user, resolved, taskRoute[2]))));
          if (taskRoute[2]) return json(res, 200, sanitize(presentTask(resolved, await engine.previewTask(await getTask(resolved, taskRoute[2], url.searchParams.get('truncate') === '1'), user))));
          const page = Number(url.searchParams.get('page') ?? 1);
          if (!Number.isSafeInteger(page) || page < 1 || page > 1000) fault(400, 'page', 'Choose a page between 1 and 1000.');
          return json(res, 200, sanitize(isHeld(resolved) ? await heldTasks.list(user, resolved, page) : await listTasks(resolved, page)));
        }
        if (method === 'POST' && path === '/api/task-imports') {
          if (user.role === 'viewer') fault(403, 'forbidden', 'Viewers cannot import tasks.');
          const data = await body(req);
          const sourceId = text(data.sourceId, 'Connection', 64);
          const taskId = text(data.taskId, 'Task', 128);
          const revision = text(data.revision, 'Task revision', 128);
          const teamId = teamInput(data);
          const runtime = text(data.runtime, 'Runtime', 32) as RuntimeKind;
          const source = tenants.source(user, sourceId);
          if (!source) fault(404, 'source_not_found', 'There is no such task connection. Choose one from the Tasks page.');
          if (!tenants.mayAct(user, source!)) fault(403, 'forbidden', 'Importing needs a Developer or Admin membership of the Tenant that owns this connection.');
          if (!config.execution && (source!.executionOwner !== 'interactive' || config.repositories.find(repo => repo.id === source!.repositoryId)?.executionOwner === 'ploeg')) fault(403, 'ploeg_owned', 'Ploeg owns execution for this task connection. Assign its work through the tracker.');
          if (!runtimeKinds.includes(runtime) || !config.teams.some(team => team.id === teamId)) fault(400, 'unknown_profile', 'Choose a configured Team and runtime.');
          if (typeof data.budgetUsd !== 'number' || !Number.isFinite(data.budgetUsd) || data.budgetUsd <= 0 || data.budgetUsd > config.maxBudgetUsd) fault(400, 'budget', `Budget must be greater than zero and at most $${config.maxBudgetUsd}.`);
          const snapshot = await getTask(await withUserToken(source!), taskId);
          if (snapshot.revision !== revision) fault(409, 'task_changed', 'The task changed after your preview. Refresh it and review the updated version.');
          const result = await engine.importTask(snapshot, { teamId, runtime, budgetUsd: data.budgetUsd as number, placement: placementInput(data.placement) }, user, typeof data.bindingRevision === 'string' ? data.bindingRevision : undefined);
          return json(res, result.created ? 201 : 200, sanitize(publicSession(result.session)));
        }
        if (method === 'GET' && path === '/api/sessions') return json(res, 200, sanitize(store.listSessions().filter(session => session.ownerId === user.id || user.role === 'admin').map(publicSession)));
        if (method === 'POST' && path === '/api/sessions') {
          if (user.role === 'viewer') fault(403, 'forbidden', 'Viewers cannot start work.');
          const data = await body(req);
          const runtime = text(data.runtime, 'Runtime', 32) as RuntimeKind;
          const repositoryId = text(data.repositoryId, 'Repository', 64);
          const teamId = teamInput(data);
          if (!runtimeKinds.includes(runtime) || !tenants.repository(user, repositoryId) || !config.teams.some(team => team.id === teamId)) fault(400, 'unknown_profile', 'Choose a configured repository, Team and runtime.');
          if (typeof data.budgetUsd !== 'number' || !Number.isFinite(data.budgetUsd) || data.budgetUsd <= 0 || data.budgetUsd > config.maxBudgetUsd) fault(400, 'budget', `Budget must be greater than zero and at most $${config.maxBudgetUsd}.`);
          const trackerUrl = text(data.trackerUrl, 'Tracker link', 2048, true);
          if (trackerUrl) {
            let parsed: URL;
            try { parsed = new URL(trackerUrl); } catch { return fault(400, 'tracker_url', 'Use an HTTP(S) tracker link.'); }
            if (!['http:','https:'].includes(parsed.protocol) || parsed.username || parsed.password) fault(400, 'tracker_url', 'Use an HTTP(S) tracker link without credentials.');
          }
          const session = engine.create({ approval: data.approval as 'manual' | 'auto' | undefined, model: text(data.model, 'Model', 64, true) || undefined, title: text(data.title, 'Title', 160), objective: text(data.objective, 'Objective', 16000), repositoryId, teamId, runtime, placement: placementInput(data.placement), budgetUsd: data.budgetUsd as number, trackerUrl: trackerUrl || undefined }, user);
          return json(res, 201, sanitize(publicSession(session)));
        }
        if (path === '/api/me/card-identity' || path.startsWith('/api/binder') || path.startsWith('/api/packs') || path === '/api/season' || path.startsWith('/api/cards/')) {
          try {
            if (path === '/api/me/card-identity') {
              if (method === 'GET') return json(res, 200, collection.identity(user));
              if (method === 'PUT') { const data = await body(req); return json(res, 200, collection.setIdentity(user, data.logins)); }
            }
            if (path === '/api/binder' && method === 'GET') return json(res, 200, sanitize(await collection.binder(user)));
            if (path === '/api/binder/seen' && method === 'POST') { const data = await body(req); return json(res, 200, collection.markSeen(user, data.until, data.cards)); }
            const seen = /^\/api\/cards\/([^/]{1,40})\/seen$/.exec(path);
            if (seen && method === 'GET') return json(res, 200, await collection.cardSeen(user, seen[1]));
            if (seen && method === 'POST') { const data = await body(req); return json(res, 200, await collection.markCardSeen(user, seen[1], data.until, data.snapshot)); }
            const world = /^\/api\/cards\/([^/]{1,40})\/world$/.exec(path);
            if (world && method === 'GET') return json(res, 200, await collection.cardWorld(user, world[1]));
            if (world && method === 'PUT') { const data = await body(req); return json(res, 200, await collection.saveCardWorld(user, world[1], data.world)); }
            if (world && method === 'DELETE') return json(res, 200, await collection.resetCardWorld(user, world[1]));
            if (path === '/api/packs' && method === 'GET') return json(res, 200, sanitize(await collection.packs(user)));
            if (path === '/api/packs/odds' && method === 'GET') return json(res, 200, collection.odds());
            const pack = /^\/api\/packs\/([A-Za-z0-9_.:@~-]{1,120})(\/open)?$/.exec(path);
            if (pack && !pack[2] && method === 'GET') return json(res, 200, sanitize(await collection.pack(user, pack[1])));
            if (pack && pack[2] && method === 'POST') { await body(req); return json(res, 200, sanitize(await collection.openPack(user, pack[1]))); }
            if (path === '/api/season' && method === 'GET') return json(res, 200, sanitize(await collection.season(user, url.searchParams.get('team') || undefined, url.searchParams.get('quarter') || undefined)));
            fault(405, 'method', `This address does not take ${method}. The API reference at /api/openapi.yaml lists the methods it takes.`);
          } catch (error) {
            if (error instanceof CollectionError || error instanceof PloegError) return json(res, error.status, { error: { code: error.code, message: error.message } });
            throw error;
          }
        }
        if (path === '/api/handoffs') {
          if (method !== 'GET') fault(405, 'method', 'List your hand-offs with GET.');
          const limit = Number(url.searchParams.get('limit') ?? '') || 20;
          const sources = { records: (userId: string, count: number) => store.actionRecords({ userId, outcome: 'done', handOffs: true, limit: count }), ploeg, tenants, projects: projectDesk, prepared: (userId: string, id: string) => preparedStarts.held(userId, id), demo: config.mode === 'demo' && (!config.ploeg || config.ploeg.demo === true) };
          return json(res, 200, sanitize(await listHandOffs(sources, user, limit, url.searchParams.get('refresh') === '1')));
        }
        if (path === '/api/actions/filters') {
          if (method !== 'GET') fault(405, 'method', 'Read the action filters with GET.');
          const person = user.role === 'admin' ? url.searchParams.get('userId') || undefined : user.id;
          return json(res, 200, sanitize(store.actionFacets(person)));
        }
        if (path === '/api/actions') {
          if (method !== 'GET') fault(405, 'method', 'List actions with GET.');
          const workItem = url.searchParams.get('workItemId');
          const session = url.searchParams.get('sessionId');
          const before = Number(url.searchParams.get('before') ?? '');
          const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') ?? '') || 50));
          const target = workItem ? { kind: 'work-item' as const, id: text(workItem, 'Work Item', 40) } : session ? { kind: 'session' as const, id: text(session, 'Session', 80) } : undefined;
          const outcome = url.searchParams.get('outcome') || undefined;
          if (outcome && !['done', 'refused', 'failed'].includes(outcome)) fault(400, 'outcome', 'Filter by the outcome done, refused or failed.');
          const channel = url.searchParams.get('channel') ? text(url.searchParams.get('channel'), 'Channel', 200) : undefined;
          const { from, to } = actionPeriod(url.searchParams);
          const person = user.role === 'admin' ? url.searchParams.get('userId') || undefined : user.id;
          const actions = store.actionRecords({ userId: person, target, outcome: outcome as 'done' | 'refused' | 'failed' | undefined, channel, from, to, before: Number.isInteger(before) && before > 0 ? before : undefined, limit: limit + 1 });
          return json(res, 200, sanitize({ actions: actions.slice(0, limit).map(record => withTargetName(user, record)), nextBefore: actions.length > limit ? actions[limit - 1].id : null }));
        }
        const prepared = await preparedStartRoute(preparedStartDesk, { method, path, user, body: () => body(req) });
        if (prepared) return json(res, prepared.status, sanitize(prepared.body));
        if (isStartWorkRoute(method, path)) {
          const answer = await startWorkRoute(startWork, { method, path, user, body: () => body(req) });
          return json(res, answer.status, sanitize(answer.body));
        }
        if (isHandoffRoute(path)) {
          const answer = await serveLinkedHandoff(linkedHandoff, { method, path, query: url.searchParams, user, base: config.baseUrl ?? `http://${req.headers.host}`, body: () => body(req) });
          return json(res, answer.status, sanitize(answer.body));
        }
        if (isOwnComputerRoute(path)) return json(res, 200, await ownComputerRoute(ownComputer, { method, path, user }));
        if (isOwnWorkRoute(path)) {
          const answer = await ownWorkRoute(ownWork, { method, path, query: url.searchParams, user, base: (config.baseUrl ?? `http://${req.headers.host}`).replace(/\/+$/, ''), body: () => body(req) });
          return json(res, answer.status, sanitize(answer.body));
        }
        if (isTakeOverRoute(path)) {
          const answer = await takeOverRoute(takeOver, { method, path, user, body: () => body(req) });
          return json(res, answer.status, sanitize(answer.body));
        }
        if (isCockpitRoute(path)) {
          const gone = new AbortController();
          res.once('close', () => gone.abort());
          const answer = await cockpitRoute(cockpits, ploeg, { method, path, query: url.searchParams, user, base: (config.baseUrl ?? `http://${req.headers.host}`).replace(/\/+$/, ''), gone: gone.signal, body: () => body(req) });
          return json(res, answer.status, sanitize(answer.body));
        }
        if (isPermissionRoute(path)) {
          const signIn = auth.scope(req) === 'editor' ? auth.signIn(req) : undefined;
          const answer = await permissionRoute(permissions, { method, path, caller: { user, scope: auth.scope(req), credential: signIn, confirmation: confirmationOf(req.headers['x-unfold-confirmation']) }, body: () => body(req) });
          return json(res, answer.status, sanitize(answer.body));
        }
        if (relayWantsRoute.test(path)) {
          if (method !== 'POST') fault(405, 'method', 'Wait for conversation reads with POST.');
          return json(res, 200, await conversation.relayWants(user, await body(req)));
        }
        const conversed = conversationRoute.exec(path);
        if (conversed) {
          const [, id, wants, want] = conversed;
          if (wants) { if (method !== 'POST') fault(405, 'method', 'Wait for conversation reads with POST.'); return json(res, 200, await conversation.wants(user, id)); }
          if (want) { if (method !== 'POST') fault(405, 'method', 'Hand back a conversation read with POST.'); return json(res, 200, conversation.answer(user, id, want, await body(req))); }
          if (method !== 'GET') fault(405, 'method', 'Read a conversation with GET.');
          const after = url.searchParams.get('after');
          return json(res, 200, sanitize(await conversation.read(user, id, after !== null && /^\d{1,15}$/.test(after) ? Number(after) : null)));
        }
        const linkedSession = /^\/api\/linked-sessions\/([A-Za-z0-9_-]{8,128})(?:\/(agent-trace|traces|suggestions|messages|inbox)|\/work-items\/([1-9][0-9]{0,18}))?$/.exec(path);
        const tracedRevision = /^\/api\/agent-trace\/([0-9a-f]{40}(?:[0-9a-f]{24})?)$/.exec(path);
        if (path === '/api/linked-sessions' || path === '/api/linked-sessions/events' || linkedSession || tracedRevision) {
          const base = config.baseUrl ?? `http://${req.headers.host}`;
          if (path === '/api/linked-sessions/events') {
            if (method !== 'POST') fault(405, 'method', 'Report a session event with POST.');
            const reported = await body(req);
            const answer = await linked.report(user, parseLinkedEvent(reported, new Date()), base, { credentialExpiresAt: auth.editorExpiresAt(req) });
            if (reported.event === 'start' && typeof reported.remoteApproval === 'boolean') permissions.setOptIn(user, answer.session.id, reported.remoteApproval);
            if (reported.event === 'idle' || reported.event === 'end') permissions.settle(answer.session.id);
            return json(res, 200, sanitize(answer));
          }
          if (path === '/api/linked-sessions') {
            if (method !== 'GET') fault(405, 'method', 'List Linked Sessions with GET.');
            const workItem = url.searchParams.get('workItemId');
            if (!workItem) return json(res, 200, sanitize({ sessions: linked.mine(user, base, url.searchParams.get('all') === '1') }));
            const withTelemetry = url.searchParams.get('telemetry') === '1';
            const sessions = await linked.forWorkItem(user, workItem, base, withTelemetry);
            if (!withTelemetry) return json(res, 200, sanitize({ sessions }));
            const detail = await ploeg.detail(user, workItem);
            const owner = tenants.workItemOwner(detail.item.target);
            const ploegRuns = ploegRunUsage(detail.shifts ?? [], dayStart => owner ? linkedUsage.markups.at(owner, 'ploeg-run', dayStart) : 0, Date.now());
            return json(res, 200, sanitize({ sessions, usage: { linkedSessions: await linked.workItemUsage(user, workItem, owner), ploegRuns } }));
          }
          if (tracedRevision) {
            if (method !== 'GET') fault(405, 'method', 'Read Agent Trace records with GET.');
            return json(res, 200, sanitize({ records: await linked.tracesFor(user, tracedRevision[1]) }));
          }
          const [, id, part, workItem] = linkedSession!;
          if (workItem) {
            if (method !== 'PUT' && method !== 'DELETE') fault(405, 'method', 'Link a Work Item with PUT and unlink it with DELETE.');
            return json(res, 200, sanitize({ session: await linked.setLink(user, id, workItem, method === 'PUT', base) }));
          }
          if (part === 'traces') {
            if (method !== 'POST') fault(405, 'method', 'Send an Agent Trace record with POST.');
            const stored = linked.addTrace(user, id, await body(req));
            return json(res, stored.stored ? 201 : 200, stored);
          }
          if (part === 'messages') {
            if (method === 'GET') return json(res, 200, sanitize({ messages: inbox.list(user, id) }));
            if (method !== 'POST') fault(405, 'method', 'List messages with GET and send one with POST.');
            return json(res, 201, sanitize({ message: inbox.send(user, id, (await body(req)).text) }));
          }
          if (part === 'inbox') {
            if (method !== 'POST') fault(405, 'method', 'Collect a session\'s messages with POST.');
            return json(res, 200, sanitize({ messages: await inbox.collect(user, id, await body(req)) }));
          }
          if (method !== 'GET') fault(405, 'method', 'Read a Linked Session with GET.');
          if (part === 'suggestions') return json(res, 200, sanitize({ suggestions: await linked.suggestions(user, id) }));
          if (part === 'agent-trace') {
            const records = await linked.traces(user, id);
            res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="agent-trace-${id}.jsonl"`, 'X-Agent-Trace-Media-Type': agentTraceMediaType });
            res.end(records.map(record => JSON.stringify(record)).join('\n') + (records.length ? '\n' : ''));
            return;
          }
          return json(res, 200, sanitize({ session: await linked.view(user, id, base, url.searchParams.get('telemetry') === '1') }));
        }
        if (path === '/api/me/usage') {
          if (method !== 'GET') fault(405, 'method', 'Read your usage with GET.');
          try { return json(res, 200, sanitize({ usage: await usage.read(user, url.searchParams.get('period') ?? 'month') })); }
          catch (error) { if (error instanceof UsageError) return json(res, error.status, { error: { code: error.code, message: error.message } }); throw error; }
        }
        if (path === '/api/asks') {
          if (method !== 'GET') fault(405, 'method', 'List your Asks with GET.');
          return json(res, 200, sanitize(await asks.mine(user)));
        }
        if (path === '/api/billing' || path.startsWith('/api/billing/')) {
          try {
            const answer = await billingRoute(billing, user, method, path, url.searchParams, () => body(req));
            if ('json' in answer) return json(res, answer.status, sanitize(answer.json));
            res.writeHead(answer.status, { 'Content-Type': answer.file.contentType, 'Content-Disposition': `attachment; filename="${answer.file.filename}"`, 'Cache-Control': 'no-store' });
            res.end(sanitize(answer.file.text)); return;
          } catch (error) { if (error instanceof BillingError) return json(res, error.status, { error: { code: error.code, message: error.message } }); throw error; }
        }
        if (path === '/api/ploeg' || path.startsWith('/api/ploeg/')) {
          const decision = /^\/api\/ploeg\/work-items\/([^/]+)\/(approve|reject|cancel)$/.exec(path);
          const attribution = /^\/api\/ploeg\/work-items\/([^/]+)\/(cracks|evolved)$/.exec(path);
          const crackStep = /^\/api\/ploeg\/work-items\/([^/]+)\/cracks\/([^/]+)\/(confirm|dispute|resolve)$/.exec(path);
          const context = /^\/api\/ploeg\/work-items\/([^/]+)\/context$/.exec(path);
          const contextPicture = /^\/api\/ploeg\/work-items\/([^/]+)\/context\/([^/]+)\/picture$/.exec(path);
          const asked = /^\/api\/ploeg\/work-items\/([^/]+)\/asks$/.exec(path);
          const restart = /^\/api\/ploeg\/work-items\/([^/]+)\/(requeue|notes)$/.exec(path);
          const answered = /^\/api\/ploeg\/work-items\/([^/]+)\/questions\/([^/]+)\/answer$/.exec(path);
          const health = /^\/api\/ploeg\/work-items\/([^/]+)\/runs\/([^/]+)\/health$/.exec(path);
          const course = /^\/api\/ploeg\/work-items\/([^/]+)\/course$/.exec(path);
          const correctionOf = /^\/api\/ploeg\/work-items\/([^/]+)\/correction$/.exec(path);
          const choiceOf = /^\/api\/ploeg\/work-items\/([^/]+)\/choose$/.exec(path);
          const answerTakenOf = /^\/api\/ploeg\/work-items\/([^/]+)\/take-answer$/.exec(path);
          const lookFirstOf = /^\/api\/ploeg\/work-items\/([^/]+)\/look-first$/.exec(path);
          const changeProofOf = /^\/api\/ploeg\/work-items\/([^/]+)\/change-proof(?:\/([^/]+)\/([^/]+))?$/.exec(path);
          const wordingOf = /^\/api\/ploeg\/work-items\/([^/]+)\/wording$/.exec(path);
          const courseVerdict = /^\/api\/ploeg\/work-items\/([^/]+)\/runs\/([^/]+)\/course\/verdict$/.exec(path);
          const wrong = /^\/api\/ploeg\/work-items\/([^/]+)\/runs\/([^/]+)\/health\/judgements\/([A-Za-z0-9-]{1,64})\/wrong$/.exec(path);
          const tripwireRead = /^\/api\/ploeg\/work-items\/([^/]+)\/tripwire$/.exec(path);
          const fireRoutine = /^\/api\/ploeg\/work-items\/([^/]+)\/fire-routine$/.exec(path);
          if (fireRoutine) {
            try {
              if (method !== 'POST') fault(405, 'method', 'Start a Work Item with your Claude routine with POST.');
              return json(res, 200, sanitize(await claudeRoutines.fire(user, fireRoutine[1])));
            } catch (error) {
              if (error instanceof PloegError) return json(res, error.status, { error: { code: error.code, message: error.message } });
              throw error;
            }
          }
          const tripwireVerdict = /^\/api\/ploeg\/work-items\/([^/]+)\/tripwire\/([A-Za-z0-9_-]{1,160})\/verdict$/.exec(path);
          if (tripwireRead || tripwireVerdict) {
            try {
              if (tripwireRead) { if (method !== 'GET') fault(405, 'method', 'Read tripwire hits with GET.'); return json(res, 200, sanitize(await tripwireHits.view(user, tripwireRead[1]))); }
              if (method !== 'POST') fault(405, 'method', 'Mark a tripwire hit with POST.');
              const data = await body(req);
              return json(res, 200, await tripwireHits.verdict(user, tripwireVerdict![1], tripwireVerdict![2], data.verdict));
            } catch (error) {
              if (error instanceof PloegError) return json(res, error.status, { error: { code: error.code, message: error.message } });
              throw error;
            }
          }
          if (health || wrong) {
            try {
              if (health) { if (method !== 'GET') fault(405, 'method', 'Read Run health with GET.'); return json(res, 200, sanitize(await runHealth.health(user, health[1], health[2]))); }
              if (method !== 'POST') fault(405, 'method', 'Report a wrong judgement with POST.');
              return json(res, 202, await runHealth.wrong(user, wrong![1], wrong![2], wrong![3]));
            } catch (error) {
              if (error instanceof PloegError) return json(res, error.status, { error: { code: error.code, message: error.message } });
              throw error;
            }
          }
          if (correctionOf) {
            try {
              if (method !== 'POST') fault(405, 'method', 'Correct the running agent with POST.');
              return json(res, 202, sanitize(await corrections.correct(user, correctionOf[1], await body(req))));
            } catch (error) {
              if (error instanceof PloegError) return json(res, error.status, { error: { code: error.code, message: error.message } });
              throw error;
            }
          }
          if (lookFirstOf) {
            try {
              if (method !== 'GET') fault(405, 'method', 'Read where to look first with GET.');
              return json(res, 200, sanitize(await lookFirst.read(user, lookFirstOf[1])));
            } catch (error) {
              if (error instanceof PloegError) return json(res, error.status, { error: { code: error.code, message: error.message } });
              throw error;
            }
          }
          if (changeProofOf) {
            try {
              if (method !== 'GET') fault(405, 'method', 'Read what shows a change with GET.');
              const [, id, commit, name] = changeProofOf;
              if (!commit) return json(res, 200, sanitize(await changeProofs.read(user, id)));
              return sendAsset(req, res, await changeProofs.file(user, id, commit, name), aWhile);
            } catch (error) {
              if (error instanceof PloegError) return json(res, error.status, { error: { code: error.code, message: error.message } });
              throw error;
            }
          }
          if (wordingOf) {
            try {
              if (method !== 'GET') fault(405, 'method', 'Read which words and amounts change with GET.');
              return json(res, 200, sanitize(await wording.read(user, wordingOf[1])));
            } catch (error) {
              if (error instanceof PloegError) return json(res, error.status, { error: { code: error.code, message: error.message } });
              throw error;
            }
          }
          if (course || courseVerdict) {
            try {
              if (courseVerdict) {
                if (method !== 'POST') fault(405, 'method', 'Say whether an alert was right with POST.');
                const data = await body(req);
                return json(res, 200, await courseAlerts.answer(user, courseVerdict[1], courseVerdict[2], data.verdict));
              }
              if (method !== 'GET') fault(405, 'method', 'Read the course of a Work Item with GET.');
              return json(res, 200, sanitize(courseAlerts.on(await runCourses.course(user, course![1]))));
            } catch (error) {
              if (error instanceof PloegError) return json(res, error.status, { error: { code: error.code, message: error.message } });
              throw error;
            }
          }
          if (asked) {
            try {
              if (method === 'GET') return json(res, 200, sanitize(await asks.about(user, asked[1])));
              if (method !== 'POST') fault(405, 'method', 'Ask with POST; list Asks with GET.');
              const data = await body(req);
              if (data.askModel === true && data.recordOnly === true) fault(400, 'ask_request', 'Choose askModel or recordOnly, not both.');
              return json(res, 201, sanitize(await asks.ask(user, asked[1], data.question, 'internal', { model: data.askModel === true, recordOnly: data.recordOnly === true })));
            } catch (error) {
              if (error instanceof PloegError) return json(res, error.status, { error: { code: error.code, message: error.message } });
              throw error;
            }
          }
          if (method !== 'GET' && !(method === 'POST' && (decision || attribution || crackStep || context || restart || answered || choiceOf || answerTakenOf))) fault(405, 'method', 'Ploeg operator views are read-only except Work Item decisions, restarts, notes, answers, context files and crack attributions.');
          if (method === 'GET' && (restart || answered || choiceOf || answerTakenOf)) fault(405, 'method', 'Restart, leave a note, answer, take an answer or choose a version with POST.');
          try {
            if (method === 'POST' && (decision || attribution || crackStep || context || restart || answered || choiceOf || answerTakenOf)) {
              if (user.role === 'viewer') fault(403, 'forbidden', 'Viewers cannot change Ploeg work.');
              if (answerTakenOf) return json(res, 200, sanitize({ answerTaken: await ploeg.takeAnswer(user, answerTakenOf[1]) }));
              if (choiceOf) {
                const { commandId } = await body(req);
                return json(res, 200, sanitize({ choice: await ploeg.chooseVersion(user, choiceOf[1], commandId === undefined ? randomUUID() : text(commandId, 'Command id', 128)) }));
              }
              if (answered) {
                const data = await body(req);
                const commandId = data.commandId === undefined ? randomUUID() : text(data.commandId, 'Command id', 128);
                const result = await ploeg.answerQuestion(user, answered[1], answered[2], { commandId, answer: text(data.answer, 'Answer', 4096) });
                return json(res, result.replayed ? 200 : 201, sanitize(result));
              }
              if (restart) {
                const data = await body(req);
                const commandId = data.commandId === undefined ? randomUUID() : text(data.commandId, 'Command id', 128);
                if (restart[2] === 'requeue') {
                  const expectedState = text(data.expectedState, 'Expected state', 32);
                  if (!['needs_human', 'stale', 'awaiting_review'].includes(expectedState)) fault(400, 'ploeg_requeue', 'Ploeg restarts only a Work Item that needs you, went stale or waits for review.');
                  if (expectedState === 'awaiting_review' && !(typeof data.note === 'string' && data.note.trim())) fault(400, 'ploeg_requeue', 'Say what is not right yet when you send work back.');
                  return json(res, 200, sanitize(await ploeg.requeue(user, restart[1], { commandId, expectedState: expectedState as PloegState, ...(typeof data.note === 'string' && data.note.trim() ? { note: data.note } : {}), ...(data.resume === true ? { resume: true } : {}) })));
                }
                const note = text(data.text, 'Note', 4096);
                if (ploeg.isDemo && await ploeg.detail(user, restart[1], true)) return json(res, 200, { workItemId: restart[1], noteId: null, commandId, shiftId: null, replayed: false, demo: true, message: demoNoteRefusal });
                const expectedShiftId = data.expectedShiftId === undefined || data.expectedShiftId === null ? undefined : String(data.expectedShiftId);
                return json(res, 201, sanitize({ ...await ploeg.note(user, restart[1], { commandId, text: note, ...(expectedShiftId !== undefined ? { expectedShiftId } : {}) }), demo: false }));
              }
              if (context) {
                const input = contextInput(url.searchParams.get('name'), url.searchParams.get('note') ?? undefined);
                const added = await ploeg.addContext(user, context[1], input.name, input.note, await upload(req, contextUploadLimit, 'context_too_large'));
                return json(res, added.created ? 201 : 200, sanitize({ ...added, context: namedContext(added.context) }));
              }
              const data = await body(req);
              if (decision) return json(res, 200, sanitize(await ploeg.decide(user, decision[1], decision[2] as PloegDecision, typeof data.reason === 'string' ? data.reason : '')));
              if (attribution) return json(res, attribution[2] === 'cracks' ? 201 : 200, sanitize(await ploeg.attribute(user, attribution[1], attribution[2] === 'cracks' ? 'propose' : 'evolved', data)));
              return json(res, 200, sanitize(await ploeg.decideCrack(user, crackStep![1], crackStep![2], crackStep![3] as 'confirm' | 'dispute' | 'resolve', data)));
            }
            const fresh = url.searchParams.get('refresh') === '1';
            const optional = (name: string) => url.searchParams.get(name) || undefined;
            if (path === '/api/ploeg') return json(res, 200, sanitize(await ploeg.overview(user, url.searchParams.get('team') ?? undefined, fresh)));
            if (path === '/api/ploeg/teams') return json(res, 200, sanitize(teamChoices(await ploeg.teams(user, fresh))));
            if (path === '/api/ploeg/agents') return json(res, 200, sanitize(await ploeg.agents(user, url.searchParams.get('window') ?? '7d', optional('team'), fresh)));
            if (path === '/api/ploeg/summary') return json(res, 200, sanitize(await ploeg.summary(user, url.searchParams.get('window') ?? '24h', fresh)));
            if (path === '/api/ploeg/economics') {
              const window = url.searchParams.get('window') ?? '7d';
              if (!isEconomicsWindow(window)) fault(400, 'ploeg_filter', 'Choose a window of 24h, 7d or 30d.');
              if (ploeg.isDemo) return json(res, 200, { demo: true, window });
              return json(res, 200, sanitize(await economicsOf(user, window, fresh)));
            }
            if (path === '/api/ploeg/course-alerts') {
              const window = url.searchParams.get('window') ?? '7d';
              if (!isEconomicsWindow(window)) fault(400, 'ploeg_filter', 'Choose a window of 24h, 7d or 30d.');
              if (ploeg.isDemo) return json(res, 200, { demo: true, window });
              return json(res, 200, sanitize(await readCourseAlertSummary({ alerts: courseAlerts.store, corrections: corrections.store, told: since => notifications.store.toldOffCourse(since) }, ploeg, { window, teams: (await ploeg.teams(user, fresh)).map(team => team.id), reaches: facts => tenants.reachesWorkItem(user, facts.workItem.target), fresh })));
            }
            if (path === '/api/ploeg/deliveries') {
              const window = url.searchParams.get('window') ?? '7d';
              const format = url.searchParams.get('format') ?? 'json';
              if (!isEconomicsWindow(window)) fault(400, 'ploeg_filter', 'Choose a window of 24h, 7d or 30d.');
              if (!['json', 'csv'].includes(format)) fault(400, 'ploeg_filter', 'Choose a format of json or csv.');
              const ledger = ploeg.isDemo ? null : sanitize(await readDeliveryLedger(ploeg, { window, teams: (await ploeg.teams(user, fresh)).map(team => team.id), reaches: facts => tenants.reachesWorkItem(user, facts.workItem.target), calendar: config.acceptanceCalendar, fresh }));
              if (format === 'json') return json(res, 200, ledger ?? { demo: true, window });
              res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="unfold-deliveries-${ledger ? '' : 'demo-'}${window}.csv"`, 'Cache-Control': 'no-store' });
              res.end(deliveriesCsv(ledger?.rows ?? [])); return;
            }
            if (path === '/api/ploeg/cost-export') {
              const reader = readers.readerOf(user);
              if (user.role === 'viewer' && !reader) fault(403, 'forbidden', 'Only operators and administrators export cost.');
              const reachesTarget = (target: Parameters<TenantScope['workItemOwner']>[0]) => reader ? readerReaches(reader, tenants.workItemOwner(target)) : tenants.reachesWorkItem(user, target);
              let query; try { query = focusExportQuery(url.searchParams); } catch (error) { if (error instanceof FocusQueryError) fault(400, 'cost_export_filter', error.message); throw error; }
              const teams = (await ploeg.teams(user, fresh)).map(team => team.id);
              const linkedCosts = () => linkedWorkCharges(linkedUsage, id => linked.store.get(id), query.from, query.to, async id => {
                const { item } = await ploeg.detail(user, id, fresh);
                if (!teams.includes(item.team) || !reachesTarget(item.target)) return undefined;
                return { item: { id: item.id, title: item.title, team: item.team, target: item.target ? { owner: item.target.owner, repo: item.target.repo } : null, externalRef: ploegTrackerReference(item.provider, item.externalId) ?? '' }, owner: tenants.workItemOwner(item.target) };
              });
              const modelsBetween = async (from: number, to: number) => {
                const { runs, truncated } = await ploeg.runsBetween(user, from, to, { fresh, maxPages: 200 });
                return { byRun: new Map(runs.map(run => [run.id, answeredBy(run)])), truncated };
              };
              const result = ploeg.isDemo ? null : sanitize(await readFocusExport(ploeg, query, { teams, reaches: facts => reachesTarget(facts.workItem.target), owner: facts => tenants.workItemOwner(facts.workItem.target), fresh, linked: linkedCosts, models: () => modelsBetween(query.from, query.to), markup: (owner, source, dayStart) => linkedUsage.markups.at(owner, source, dayStart) }));
              const file = focusFile(result, query);
              res.writeHead(200, { 'Content-Type': file.contentType, 'Content-Disposition': `attachment; filename="${file.filename}"`, 'Cache-Control': 'no-store', ...file.headers });
              res.end(file.body); return;
            }
            if (path === '/api/ploeg/runs') return json(res, 200, sanitize(await ploeg.runs(user, { team: optional('team'), state: optional('state'), outcome: optional('outcome'), before: optional('before'), until: optional('until') }, fresh)));
            if (path === '/api/ploeg/events') return json(res, 200, sanitize(withNamedEvents(await ploeg.events(user, { team: optional('team'), before: optional('before'), until: optional('until') }, fresh))));
            if (path === '/api/ploeg/find') {
              const reference = url.searchParams.get('reference')?.trim() ?? '';
              if (!reference || reference.length > lookupLimits.reference) fault(400, 'ploeg_filter', 'Give the id or the link of a tracker task.');
              return json(res, 200, sanitize({ demo: ploeg.isDemo, items: await findWorkItems(user, reference, { trackerItems: (...task) => ploeg.trackerItems(...task), resolve: references.resolve }) }));
            }
            if (path === '/api/ploeg/proposed') return json(res, 200, sanitize(await ploeg.proposed(user, fresh)));
            if (path === '/api/ploeg/now') {
              const now = await ploeg.now(user, fresh);
              const corrected = corrections.underway();
              return json(res, 200, sanitize({ ...now, ...projectDesk.atHand(user, now.waiting.filter(row => !corrected.has(row.id))), ...await courseAlerts.now(user, now.running) }));
            }
            if (path === '/api/ploeg/connections') {
              const { connections, registered } = await connectedRepositories(user, ploeg.connections(user, fresh), targets);
              return json(res, 200, sanitize({ ...connections, registered }));
            }
            if (path === '/api/ploeg/work-items') return json(res, 200, sanitize(await ploeg.lane(user, text(url.searchParams.get('team'), 'Team', 100), url.searchParams.get('state') ?? 'all', url.searchParams.get('cursor') ?? '0', fresh)));
            const card = /^\/api\/ploeg\/work-items\/([^/]+)\/card$/.exec(path);
            if (card) return json(res, 200, sanitize(await ploeg.card(user, card[1], fresh)));
            const versions = /^\/api\/ploeg\/work-items\/([^/]+)\/versions$/.exec(path);
            if (versions) return json(res, 200, sanitize(await workVersions(ploeg, user, versions[1], { fresh, nameOf: id => store.getUser(id)?.name })));
            const stream = /^\/api\/ploeg\/work-items\/([^/]+)\/value-stream$/.exec(path);
            if (stream) return json(res, 200, sanitize(await ploeg.valueStream(user, stream[1], fresh)));
            const runLogs = /^\/api\/ploeg\/work-items\/([^/]+)\/runs\/([^/]+)\/logs$/.exec(path);
            if (runLogs) return json(res, 200, sanitize(await ploeg.runLogs(user, runLogs[1], runLogs[2], optional('after'), fresh)));
            const runTranscript = /^\/api\/ploeg\/work-items\/([^/]+)\/runs\/([^/]+)\/transcript$/.exec(path);
            if (runTranscript) return json(res, 200, sanitize(await ploeg.runTranscript(user, runTranscript[1], runTranscript[2], optional('after'), fresh)));
            const runSteps = /^\/api\/ploeg\/work-items\/([^/]+)\/runs\/([^/]+)\/steps$/.exec(path);
            if (runSteps) return json(res, 200, sanitize(await ploeg.runSteps(user, runSteps[1], runSteps[2], optional('show'), optional('limit'), fresh)));
            const candidates = /^\/api\/ploeg\/work-items\/([^/]+)\/crack-candidates$/.exec(path);
            if (candidates) return json(res, 200, sanitize(await ploeg.crackCandidates(user, candidates[1], fresh)));
            const cracks = /^\/api\/ploeg\/work-items\/([^/]+)\/cracks$/.exec(path);
            if (cracks) return json(res, 200, sanitize(await ploeg.cracks(user, cracks[1], fresh)));
            if (context) {
              const listed = await ploeg.listContext(user, context[1], fresh);
              return json(res, 200, sanitize({ ...listed, context: listed.context.map(item => ({ ...namedContext(item), ...(reports.attachedPicture(item) ? { picture: true } : {}) })) }));
            }
            if (contextPicture) {
              const { context: files } = await ploeg.listContext(user, contextPicture[1]);
              const file = files.find(item => item.id === contextPicture[2]);
              const png = file && reports.attachedPicture(file);
              if (!png) fault(404, 'report_screenshot_gone', 'Unfold has no picture of this file. It deletes the screenshot of a report 90 days after the report was closed.');
              return sendPicture(res, png!);
            }
            const match = /^\/api\/ploeg\/work-items\/([^/]+)$/.exec(path);
            if (match) {
              const detail = withNamedEvents(await ploeg.detail(user, match[1], fresh));
              const [broken, said] = await Promise.all([ploeg.isDemo ? null : connectionWatch.read(user).then(health => holdingBack(health, detail.item), () => null), ploeg.personNotes(detail)]);
              const personNotes = said.map(note => ({ ...note, name: note.by && (store.getUser(note.by)?.name ?? null) }));
              return json(res, 200, sanitize({ ...detail, personNotes, correction: corrections.of(match[1]), ...(broken ? { brokenConnection: repairableBy(user, broken) } : {}) }));
            }
            fault(404, 'not_found', 'Ploeg operator view not found.');
          } catch (error) { if (error instanceof PloegError) return json(res, error.status, { error: { code: error.code, message: error.message } }); throw error; }
        }
        if (path === '/api/card-themes' || path.startsWith('/api/card-themes/') || path === '/api/card-assets' || path.startsWith('/api/card-assets/') || path === '/api/card-art/generate') {
          const administrator = user.role === 'admin';
          const onlyAdministrators = (what: string) => { if (!administrator) fault(403, 'forbidden', `Only administrators can ${what}.`); };
          if (path === '/api/card-themes') {
            if (method !== 'GET') fault(405, 'method', `This address does not take ${method}. The API reference at /api/openapi.yaml lists the methods it takes.`);
            return json(res, 200, sanitize({
              themes: themes.list(), canEdit: administrator, skins: [...themes.skins.values()],
              limits: { assets: assetLimits, maxImageSide, quotaMb: Math.round(themes.quotaBytes / 1024 / 1024) },
              art: { configured: cardArt.configured(), model: administrator ? cardArt.model() : null, maxAttempts: maxArtAttempts, demo: config.mode === 'demo' },
              directory: administrator && themes.directoryPath ? { problems: themes.problems } : null,
            }));
          }
          const themeRoute = /^\/api\/card-themes\/([a-z0-9][a-z0-9-]{0,63})(\/versions(?:\/([1-9]\d{0,8}))?)?$/.exec(path);
          if (themeRoute) {
            const [, id, versions, version] = themeRoute;
            if (versions) {
              if (method !== 'GET') fault(405, 'method', `This address does not take ${method}. The API reference at /api/openapi.yaml lists the methods it takes.`);
              if (version) { const found = themes.version(id, Number(version)); if (!found) fault(404, 'not_found', 'Theme version not found.'); return json(res, 200, found); }
              return json(res, 200, { versions: themes.versions(id) });
            }
            if (method === 'GET') { const found = themes.get(id); if (!found) fault(404, 'not_found', 'Theme not found.'); return json(res, 200, found); }
            if (method === 'PUT') {
              onlyAdministrators('create or change card themes');
              const data = await body(req);
              const existed = Boolean(themes.get(id));
              return json(res, existed ? 200 : 201, themes.save(id, data.theme, data.baseVersion, user));
            }
            if (method === 'DELETE') { onlyAdministrators('delete card themes'); themes.remove(id); return json(res, 200, { ok: true }); }
            fault(405, 'method', `This address does not take ${method}. The API reference at /api/openapi.yaml lists the methods it takes.`);
          }
          if (path === '/api/card-assets') {
            if (method !== 'POST') fault(405, 'method', `This address does not take ${method}. The API reference at /api/openapi.yaml lists the methods it takes.`);
            onlyAdministrators('upload theme assets');
            const purpose = url.searchParams.get('purpose') ?? '';
            return json(res, 201, themes.putAsset(purpose, await upload(req, maxUploadBytes), user));
          }
          const assetRoute = /^\/api\/card-assets\/([a-f0-9]{64})$/.exec(path);
          if (assetRoute) {
            if (method !== 'GET') fault(405, 'method', `This address does not take ${method}. The API reference at /api/openapi.yaml lists the methods it takes.`);
            const asset = themes.asset(assetRoute[1]);
            if (!asset) fault(404, 'not_found', 'Asset not found.');
            return sendAsset(req, res, asset!);
          }
          if (path === '/api/card-art/generate') {
            if (method !== 'POST') fault(405, 'method', `This address does not take ${method}. The API reference at /api/openapi.yaml lists the methods it takes.`);
            onlyAdministrators('generate card art');
            const data = await body(req);
            return json(res, 200, await cardArt.generate(user, data));
          }
          fault(404, 'not_found', 'The API has no such address. The API reference at /api/openapi.yaml lists the addresses it has.');
        }
        const match = path.match(/^\/api\/sessions\/([a-zA-Z0-9_-]+)(?:\/(.*))?$/);
        if (match) {
          const [, id, action = ''] = match;
          const session = visible(id, user);
          if (method === 'GET' && !action) return json(res, 200, sanitize(publicSession(session)));
          if (method === 'GET' && action === 'delivery') return json(res, 200, sanitize(await delivery.view(id, user)));
          if (method === 'GET' && action === 'delivery/download') {
            const content = await delivery.download(id, user);
            res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="canonical-candidate.git.bundle"', 'Content-Length': content.length, 'Cache-Control': 'no-store' }); res.end(content); return;
          }
          if (method === 'GET' && action === 'candidate') return json(res, 200, sanitize(session.candidate ?? unavailableCandidate(['completed', 'failed', 'cancelled'].includes(session.status) ? 'unsupported_workspace' : 'not_ready')));
          if (method === 'GET' && action === 'candidate/download') {
            const format = url.searchParams.get('format');
            if (!['bundle', 'patch', 'manifest', 'attestation', 'trace'].includes(format ?? '')) fault(400, 'candidate_format', 'Choose bundle, patch, manifest, attestation or trace.');
            if (session.candidate?.status !== 'ready') fault(409, 'candidate_unavailable', 'A complete export is not available for this session.');
            if ((format === 'attestation' || format === 'trace') && !session.candidate.formats?.includes(format)) fault(409, 'candidate_unavailable', 'This candidate has no signed attestation.');
            const artifact = await readCandidate(config.dataDir, id, format as 'bundle' | 'patch' | 'manifest' | 'attestation' | 'trace');
            res.writeHead(200, { 'Content-Type': artifact.contentType, 'Content-Length': artifact.content.length, 'Content-Disposition': `attachment; filename="${artifact.filename}"`, 'Cache-Control': 'no-store' });
            res.end(artifact.content);
            return;
          }
          if (method === 'GET' && action === 'history') {
            const after = Math.max(0, Math.floor(Number(url.searchParams.get('after')) || 0));
            return json(res, 200, sanitize(store.events(id, after)));
          }
          if (method === 'GET' && action === 'investigation') return json(res, 200, sanitize(await engine.investigation(id)));
          if (method === 'GET' && action === 'recovery') return json(res, 200, sanitize(await engine.recovery(id, user)));
          if (method === 'GET' && action === 'permissions') return json(res, 200, sanitize(store.permissions(id).map(({ nativeId, ...request }) => request)));
          if (method === 'GET' && action === 'events') {
            if (streams.size >= 100) fault(429, 'streams', 'Unfold is already sending live updates to as many pages as it can. Close Unfold tabs you no longer watch, then reload this one.');
            let cursor = streamCursor(url.searchParams.get('after'), req.headers['last-event-id']);
            res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
            streams.add(res);
            res.write('retry: 1500\n\n');
            let heartbeat = 0;
            const tick = () => {
              try {
                if (!auth.user(req)) { res.end(); return; }
                for (;;) {
                  const page = store.eventPage(id, cursor, eventReplayBatch);
                  for (const event of page) {
                    if (res.writableLength > 1048576) { res.destroy(); return; }
                    res.write(`id: ${event.id}\ndata: ${JSON.stringify(sanitize(event))}\n\n`);
                    cursor = event.id;
                  }
                  if (page.length < eventReplayBatch || res.writableLength > eventReplayBuffered) break;
                }
                if (++heartbeat % 30 === 0) res.write(': heartbeat\n\n');
              } catch { res.end(); }
            };
            tick();
            const timer = setInterval(tick, 500);
            res.on('close', () => { clearInterval(timer); streams.delete(res); });
            return;
          }
          if (method === 'POST') {
            if (user.role === 'viewer') fault(403, 'forbidden', 'Viewers cannot change work.');
            const data = await body(req);
            if (action === 'delivery/verify') return json(res, 200, sanitize(await delivery.verify(id, user)));
            if (action === 'delivery/approve') return json(res, 200, sanitize(await delivery.approve(id, user, data)));
            if (action === 'delivery/publish') return json(res, 200, sanitize(await delivery.publish(id, user, data)));
            if (action === 'run-again') return json(res, 201, sanitize(publicSession(engine.runAgain(id, user))));
            let result: Session;
            if (action === 'deliver') result = await engine.deliver(id, user);
            else if (action === 'capture') result = await engine.capture(id, user);
            else if (action === 'start') result = await engine.start(id, user);
            else if (action === 'pause') result = await engine.pause(id, user);
            else if (action === 'resume') result = await engine.resume(id, user);
            else if (action === 'cancel') result = await engine.cancel(id, user);
            else if (action === 'retry') result = await engine.retry(id, user);
            else if (action === 'close-work-item') result = await engine.closeWorkItem(id, user);
            else if (action === 'review') result = engine.review(id, { decision: data.decision, note: data.note }, user);
            else if (action === 'messages') result = await engine.message(id, text(data.text, 'Instruction', 16000), user);
            else if (action === 'supervision') result = await engine.setSupervision(id, data.supervision, user);
            else if (action === 'approval') result = await engine.setApproval(id, data.approval, user);
            else if (action === 'budget') {
              if (user.role !== 'admin') fault(403, 'forbidden', 'An administrator must authorize additional budget.');
              if (typeof data.amountUsd !== 'number' || !Number.isFinite(data.amountUsd) || data.amountUsd <= 0) fault(400, 'budget', 'Additional budget must be positive.');
              result = await engine.addBudget(id, data.amountUsd as number, user);
            } else if (action.startsWith('permissions/')) {
              if (data.decision !== undefined && !['once','always','reject'].includes(String(data.decision))) fault(400, 'permission', 'Answer the permission request with once, always or reject.');
              if (data.answers !== undefined && (!Array.isArray(data.answers) || data.answers.length > 20 || data.answers.some((answers: unknown) => !Array.isArray(answers) || answers.some(value => typeof value !== 'string' || value.length > 4000)))) fault(400, 'answers', 'Send the answers as at most 20 lists of texts, each text at most 4000 characters.');
              result = await engine.respond(id, action.slice('permissions/'.length), data as any, user);
            } else return fault(404, 'not_found', 'A session takes no such action. The API reference at /api/openapi.yaml lists the actions it takes.');
            return json(res, 200, sanitize(publicSession(result)));
          }
        }
        return fault(404, 'not_found', 'The API has no such address. The API reference at /api/openapi.yaml lists the addresses it has.');
      }
      const builtFile = built && method === 'GET' ? builtAsset.exec(path)?.[1] : undefined;
      if (built && builtFile) return await built.files.serve(req, res, builtFile);
      if (built && method === 'GET' && path === '/') return await built.page.serve(req, res, 'index.html', true);
      const assets: Record<string, string> = { '/': 'index.html', '/app.js': 'app.js', '/shell.js': 'shell.js', '/help.js': 'help.js', '/practice.js': 'practice.js', '/agents-window.js': 'agents-window.js', '/connections.js': 'connections.js', '/styles.css': 'styles.css', '/favicon.svg': 'favicon.svg', '/favicon.ico': 'favicon.ico', '/favicon-16x16.png': 'favicon-16x16.png', '/favicon-32x32.png': 'favicon-32x32.png', '/favicon-dark-32x32.png': 'favicon-dark-32x32.png','/apple-touch-icon.png': 'apple-touch-icon.png', '/android-chrome-192x192.png': 'android-chrome-192x192.png', '/android-chrome-512x512.png': 'android-chrome-512x512.png', '/site.webmanifest': 'site.webmanifest', '/og-image.png': 'og-image.png', '/fonts/archivo-latin-wght-wdth110.woff2': 'fonts/archivo-latin-wght-wdth110.woff2', '/fonts/archivo-latin-ext-wght-wdth110.woff2': 'fonts/archivo-latin-ext-wght-wdth110.woff2', '/fonts/OFL.txt': 'fonts/OFL.txt', '/action-log.js': 'action-log.js', '/sw.js': 'sw.js' };
      const file = assets[path] ?? (browserModule.test(path) ? path.slice(1) : undefined);
      if (method !== 'GET' || !file) return fault(404, 'not_found', 'Unfold has no page at this address. Open Unfold from its start page.');
      await staticFiles.serve(req, res, file, Boolean(assets[path]));
    } catch (error: any) {
      if (res.headersSent) { res.end(); return; }
      const { status, code, message } = publicError(error, error instanceof TaskError || error instanceof PloegError || error instanceof CardArtError || error instanceof AssetError || error instanceof ThemeError || error instanceof DictationError);
      if (status >= 500 && !(error instanceof PloegContractIncompatible)) {
        console.error(JSON.stringify({ level: 'error', event: 'http.failed', message: String(error.message).slice(0, 200).replace(/sk-[\w-]+/g, '[redacted]') }));
        const route = `${req.method || 'GET'} ${routeShape(requestUrl(req).pathname)}`;
        errors.capture(error, { level: 'error', tags: { feature: 'http', route, http_status: status, code: String(error.code || code) }, fingerprint: ['http', route, String(error.code || code)] });
      }
      if (error instanceof TaskError && error.retryAfter) res.setHeader('Retry-After', String(error.retryAfter));
      json(res, status, sanitize({ error: { code, message } }));
    }
  };
  const server = createServer((req, res) => {
    if (computerRelay.handles(req)) { void computerRelay.serve(req, res); return; }
    audit.watch(req, res, auth, () => parsedBodies.get(req));
    const method = req.method || 'GET';
    const requested = requestUrl(req);
    const path = requested.pathname;
    if (!isAction(method, path)) { void handle(req, res); return; }
    const scope = auth.scope(req);
    const signIn = scope === 'editor' || scope === 'browser' ? auth.signIn(req) : undefined;
    const channel = channelOf(scope, scope === 'editor' && signIn ? store.getEditorCredential(signIn)?.label : undefined, req.headers['x-unfold-client']);
    const proof = scope === 'mcp' ? auth.delegatedProof(req) : undefined;
    const context: ActionContext = { via: channel, confirmation: confirmationOf(req.headers['x-unfold-confirmation']), ...(scope ? { scope } : {}), ...(scope === 'browser' && signIn ? { signIn } : {}), ...(proof ? { proof } : {}) };
    const { action, target, alsoNamed } = describeAction(method, path);
    const removed = method === 'DELETE' && target?.kind === 'project' ? trackerConnections.projects.project(target.id)?.name : undefined;
    res.once('finish', () => {
      const user = auth.user(req);
      if (!user || res.statusCode === 401) return;
      const outcome = outcomeOf(res.statusCode);
      const named = context.target && target ? [target.id, ...alsoNamed] : alsoNamed;
      const made = res.statusCode === 201 ? res.getHeader('Location') : undefined;
      try { store.recordAction({ at: new Date().toISOString(), userId: user.id, userName: user.name, role: user.role, channel, action, method, target: context.target ?? target ?? (typeof made === 'string' ? describeAction(method, made).target : null), inputs: recordedInputs({ ...(parsedBodies.get(req) ?? {}), ...(removed && outcome === 'done' ? { name: removed } : {}), ...(named.length ? { alsoNamed: named } : {}), ...(requested.search ? { query: Object.fromEntries(requested.searchParams) } : {}) }) as Record<string, unknown>, confirmation: context.confirmation, status: res.statusCode, outcome }); }
      catch (error) { console.error(JSON.stringify({ level: 'error', event: 'action_record.failed', action, message: String((error as Error).message).slice(0, 300) })); }
    });
    void actionContext.run(context, () => handle(req, res));
  });
  limitRequestBodies(server, requestBodyLimitMs, req => computerRelay.handles(req) || relay?.streamingUpload(req) === true);
  server.headersTimeout = 10000;
  server.on('close', () => notifications.stop());
  server.keepAliveTimeout = keepAliveTimeoutMs;
  return { server, cards, backups, tripwire, courseAlerts, corrections, coordinator, closeStreams: () => { for (const stream of streams) stream.end(); streams.clear(); cockpits.close(); mcp?.close(); }, resumeRefinements: () => refinements.resume(), stopInsight: () => { refinements.close(); conversations.close(); jobs.stop(); audit.stop(); insight.stop(); reports.stop(); flags.close(); tripwire.stop(); courseAlerts.stop(); corrections.stop(); coordinator.stop(); outbound.stop(); billing.stop(); }, reports };
}
