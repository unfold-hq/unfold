import { randomUUID } from 'node:crypto';
import { unavailableCandidate, type Candidate } from '../candidates.ts';
import { setTimeout as delay } from 'node:timers/promises';
import type { AgentRuntime, AppConfig, Artifact, Credential, ExecutionContext, ExecutionResult, PermissionRequest, Repository, Session, Workspace, WorkspaceWait } from '../types.ts';
import { WorkspaceManager } from './workspace.ts';
import { RuntimeFailure, classifyFailure, leftWorkingForRestart, transportFailure, type PromptAcceptance } from '../failures.ts';
import { gatewayError } from '../gateway-errors.ts';

export interface RuntimeWorkspaces {
  prepare(session: Session, repository: Repository, credential: Credential | undefined, signal: AbortSignal): Promise<Workspace>;
  provisioning?(): WorkspaceWait[];
  credentials(workspace: Workspace): { username: string; password: string } | undefined;
  executionEnvironment(workspace: Workspace): Record<string, string>;
  dispose(workspace: Workspace): Promise<void>;
  releaseVolume?(workspace: Workspace): Promise<boolean>;
  captureCandidate?(session: Session, repository: Repository): Promise<Candidate>;
  transport?(workspace: Workspace): typeof fetch | undefined;
  reattachable?(workspace: Workspace): boolean;
  reattach?(workspace: Workspace, signal: AbortSignal, withinMs: number): Promise<boolean>;
  revokeWorker?(workspace: Workspace): Promise<void>;
}

const maxObservationHiccups = 5;

/**
 * How long OpenCode may take to answer. `requestMs` bounds each ordinary request. `sessionOpenMs` is one deadline shared
 * by opening the native session and reading its first message list: the first directory-scoped request to a fresh
 * server waits for OpenCode to bootstrap that directory, which installs the repository's `.opencode` plugin
 * dependencies and can take over a minute when the workspace has no registry egress.
 */
export type OpenCodeLimits = { requestMs: number; sessionOpenMs: number };

export const openCodeLimits: OpenCodeLimits = { requestMs: 15_000, sessionOpenMs: 180_000 };

type RequestTimer = { name: string; limitMs: number; startedAt: number };

/** The detail a timed-out wait carries, so a failed session names the timer that fired and how long it had run. */
export function timerDetail(name: string, limitMs: number, startedAt: number, what: string): string {
  return `${name} fired: ${what} after ${Date.now() - startedAt} ms against a limit of ${limitMs} ms`;
}

/** A failure reading a turn's state that a second read can cure: the connection or relay dropped, a read timed out, or the worker could not reach OpenCode for a moment. */
function transient(error: unknown): boolean {
  if (!(error instanceof RuntimeFailure)) return false;
  return error.category === 'connectivity' || error.category === 'timeout' || [502, 503, 504].includes(error.httpStatus ?? 0);
}

/** The messages a continuing turn already accounted for: everything up to and including the latest prompt. */
export function throughLatestPrompt(messages: WireMessage[]): WireMessage[] | undefined {
  const latest = messages.findLastIndex(message => message.info?.role === 'user');
  return latest < 0 ? undefined : messages.slice(0, latest + 1);
}

type WireRecord = Record<string, any>;
type WireMessage = { info: WireRecord; parts: WireRecord[] };

function preview(value: unknown, limit: number): string {
  let text: string;
  try { text = typeof value === 'string' ? value : JSON.stringify(value); } catch { text = String(value); }
  return text.length > limit ? text.slice(0, limit) + '…' : text;
}

function tail(text: string, limit: number): string { return text.length > limit ? '…' + text.slice(-limit) : text; }

export function withoutVerdictBlock(text: string): string {
  try { const whole = JSON.parse(text); if (whole && typeof whole === 'object' && 'verdict' in whole) return typeof whole.summary === 'string' && whole.summary ? whole.summary : text; } catch {}
  let summary = '';
  const stripped = text.replace(/```(?:json)?\s*([\s\S]*?)```/g, (block, body) => {
    try {
      const value = JSON.parse(body);
      if (!value || typeof value !== 'object' || !('verdict' in value)) return block;
      if (typeof value.summary === 'string' && value.summary) summary = value.summary;
      return '';
    } catch { return block; }
  }).trim();
  return stripped || summary || text;
}

export function transcript(role: string, messages: WireMessage[]): string {
  const lines = [`# ${role} transcript`, ''];
  for (const message of messages) {
    const created = message.info?.time?.created ? new Date(message.info.time.created).toISOString() : '';
    lines.push(`## assistant${created ? ` · ${created}` : ''}${message.info?.modelID ? ` · ${message.info.providerID ? `${message.info.providerID}/` : ''}${message.info.modelID}` : ''}`, '');
    for (const part of message.parts ?? []) {
      if (part.type === 'text' && typeof part.text === 'string') lines.push(part.text.trim(), '');
      else if (part.type === 'reasoning' && typeof part.text === 'string') lines.push('> reasoning', ...String(part.text).trim().split('\n').map((line: string) => `> ${line}`), '');
      else if (part.type === 'tool') {
        const state = part.state ?? {};
        lines.push(`### tool ${String(part.tool ?? 'tool')} · ${String(state.status ?? 'unknown')}${state.title ? ` · ${String(state.title).slice(0, 200)}` : ''}`, '');
        if (state.input !== undefined) lines.push('```json', preview(state.input, 2000), '```', '');
        if (typeof state.output === 'string' && state.output) lines.push('```', tail(state.output, 4000), '```', '');
        if (state.status === 'error') lines.push(`Error: ${tail(String(state.error ?? ''), 2000)}`, '');
      }
    }
  }
  return lines.join('\n');
}

export function reportedVerdict(text: string, structured?: unknown): ExecutionResult['verdict'] {
  const values: unknown[] = [structured];
  try { values.push(JSON.parse(text)); } catch {}
  for (const match of text.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)) {
    try { values.push(JSON.parse(match[1])); } catch {}
  }
  for (const value of values) {
    const verdict = value && typeof value === 'object' ? (value as WireRecord).verdict : undefined;
    if (verdict === 'approve' || verdict === 'request_changes' || verdict === 'inconclusive') return verdict;
  }
  return undefined;
}

export class OpenCodeRuntime implements AgentRuntime {
  readonly kind = 'opencode' as const;
  private readonly config: AppConfig;
  private readonly workspaces: RuntimeWorkspaces;
  private readonly fetcher: typeof fetch;
  private readonly limits: OpenCodeLimits;

  constructor(config: AppConfig, workspaces: RuntimeWorkspaces = new WorkspaceManager(config), fetcher: typeof fetch = fetch, limits: OpenCodeLimits = openCodeLimits) {
    this.config = config;
    this.workspaces = workspaces;
    this.fetcher = fetcher;
    this.limits = limits;
  }

  prepare(session: Session, repository: Repository, credential: Credential | undefined, signal: AbortSignal): Promise<Workspace> {
    return this.workspaces.prepare(session, repository, credential, signal);
  }

  provisioning(): WorkspaceWait[] { return this.workspaces.provisioning?.() ?? []; }

  private url(workspace: Workspace, path: string): URL {
    if (!workspace.endpoint) throw new Error('The OpenCode workspace has no endpoint');
    const url = new URL(path, workspace.endpoint.endsWith('/') ? workspace.endpoint : `${workspace.endpoint}/`);
    url.searchParams.set('directory', workspace.directory);
    return url;
  }

  private fetch(workspace: Workspace): typeof fetch {
    return this.workspaces.transport?.(workspace) ?? this.fetcher;
  }

  private headers(workspace: Workspace): Record<string, string> {
    const auth = this.workspaces.credentials(workspace);
    return { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Basic ${Buffer.from(`${auth.username}:${auth.password}`).toString('base64')}` } : {}) };
  }

  private async request(workspace: Workspace, path: string, method = 'GET', body?: unknown, signal?: AbortSignal, timer: RequestTimer = { name: 'opencode.request', limitMs: this.limits.requestMs, startedAt: Date.now() }): Promise<any> {
    const timeout = AbortSignal.timeout(Math.max(1, timer.startedAt + timer.limitMs - Date.now()));
    try {
      const response = await this.fetch(workspace)(this.url(workspace, path), {
        method, headers: this.headers(workspace), redirect: 'error',
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      if (!response.ok) throw new RuntimeFailure('harness_rejected', 'runtime', 'not_submitted', response.status, `${method} ${path.split('?')[0]} answered HTTP ${response.status}`);
      if (response.status === 204) return undefined;
      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      let text = '';
      let size = 0;
      if (reader) try {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) { text += decoder.decode(); break; }
          size += chunk.value.byteLength;
          if (size > 16 * 1024 * 1024) throw new RuntimeFailure('harness_rejected', 'runtime', 'not_submitted', undefined, `${method} ${path.split('?')[0]} answered more than 16 MiB`);
          text += decoder.decode(chunk.value, { stream: true });
        }
      } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
      try { return text ? JSON.parse(text) : undefined; } catch { throw new RuntimeFailure('harness_rejected', 'runtime', 'not_submitted', undefined, `${method} ${path.split('?')[0]} answered something other than JSON`); }
    } catch (error) {
      if (error instanceof RuntimeFailure) throw error;
      if (signal?.aborted) throw signal.reason;
      if (timeout.aborted) throw new RuntimeFailure('timeout', 'runtime', 'not_submitted', undefined, timerDetail(timer.name, timer.limitMs, timer.startedAt, `${method} ${path.split('?')[0]} got no answer`));
      throw transportFailure(error, 'runtime');
    }
  }

  private async stream(workspace: Workspace, signal: AbortSignal, receive: (event: WireRecord) => void): Promise<void> {
    const response = await this.fetch(workspace)(this.url(workspace, '/event'), { headers: this.headers(workspace), redirect: 'error', signal });
    if (!response.ok || !response.body) throw new Error(`OpenCode event stream failed (HTTP ${response.status})`);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      while (!signal.aborted) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer = (buffer + decoder.decode(chunk.value, { stream: true })).replace(/\r\n/g, '\n');
        if (buffer.length > 4 * 1024 * 1024) throw new Error('OpenCode event exceeded the size limit');
        let boundary: number;
        while ((boundary = buffer.indexOf('\n\n')) !== -1) {
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const data = frame.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
          if (!data) continue;
          try { receive(JSON.parse(data)); } catch (error) { if (error instanceof SyntaxError) continue; throw error; }
        }
      }
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  }

  async execute(context: ExecutionContext): Promise<ExecutionResult> {
    const { workspace, signal, emit } = context;
    signal.throwIfAborted();
    const turnStartedAt = Date.now();
    const timeout = AbortSignal.timeout(this.config.runtime.timeoutMs);
    const turnTimedOut = (what: string) => timerDetail('runtime.timeoutMs', this.config.runtime.timeoutMs, turnStartedAt, what);
    const completion = new AbortController();
    const operation = AbortSignal.any([signal, timeout, completion.signal]);
    const model = context.model ?? this.config.models[0];
    if (!model) throw new RuntimeFailure('harness_rejected', 'runtime');
    let nativeId = context.run.nativeId;
    let baseline: WireMessage[];
    const opening: RequestTimer = { name: 'opencode.session_open', limitMs: this.limits.sessionOpenMs, startedAt: Date.now() };
    try {
      if (context.continuing && !nativeId) throw new RuntimeFailure('harness_rejected', 'runtime');
      if (!nativeId) {
        const auto = context.session.approval === 'auto';
        const permission = context.role.mode === 'read'
          ? [{ permission: '*', pattern: '*', action: auto ? 'allow' : 'ask' }, { permission: 'edit', pattern: '*', action: 'deny' }, { permission: 'bash', pattern: '*', action: 'deny' }, { permission: 'task', pattern: '*', action: 'deny' }, { permission: 'read', pattern: '*', action: 'allow' }, { permission: 'glob', pattern: '*', action: 'allow' }, { permission: 'grep', pattern: '*', action: 'allow' }, { permission: 'external_directory', pattern: '*', action: 'deny' }]
          : auto ? [{ permission: '*', pattern: '*', action: 'allow' }, { permission: 'external_directory', pattern: '*', action: 'deny' }] : undefined;
        const created = await this.request(workspace, '/session', 'POST', { title: `${context.session.title} · ${context.role.name}`, ...(permission ? { permission } : {}) }, operation, opening);
        if (typeof created?.id !== 'string') throw new RuntimeFailure('harness_rejected', 'runtime');
        nativeId = created.id;
      }
      if (typeof nativeId !== 'string') throw new RuntimeFailure('harness_rejected', 'runtime');
      workspace.nativeSessionId = nativeId;
      emit({ type: 'native.session', data: { nativeId } });
      const listed = await this.request(workspace, `/session/${encodeURIComponent(nativeId)}/message`, 'GET', undefined, operation, opening);
      if (!Array.isArray(listed)) throw new RuntimeFailure('harness_rejected', 'runtime');
      const accounted = context.continuing ? throughLatestPrompt(listed) : listed;
      if (!accounted) throw new RuntimeFailure('harness_rejected', 'runtime');
      baseline = accounted;
    } catch (error) {
      if (signal.aborted) throw new DOMException('Agent turn cancelled', 'AbortError');
      if (timeout.aborted) throw new RuntimeFailure('timeout', 'runtime', 'not_submitted', undefined, turnTimedOut('opening the native session did not finish'));
      const failure = classifyFailure(error, 'runtime');
      throw new RuntimeFailure(failure.category, 'runtime', 'not_submitted', error instanceof RuntimeFailure ? error.httpStatus : undefined, failure.detail);
    }
    const base = `/session/${encodeURIComponent(nativeId)}`;
    const existing = new Set(baseline.map(item => item.info?.id));
    const sessions = new Set([nativeId]);
    const seenEvents = new Set<string>();
    const pending = new Set<string>();
    const textParts = new Map<string, string>();
    let failure: Error | undefined;
    let promptAcceptance: PromptAcceptance = 'not_submitted';
    const receive = (event: WireRecord): void => {
      if (event.id && seenEvents.has(event.id)) return;
      if (event.id) { seenEvents.add(event.id); if (seenEvents.size > 20000) seenEvents.delete(seenEvents.values().next().value!); }
      const p = event.properties ?? {};
      if (event.type === 'session.created' && p.info?.parentID && sessions.has(p.info.parentID)) sessions.add(p.info.id);
      const sid = p.sessionID ?? p.info?.sessionID ?? p.part?.sessionID;
      if (sid && !sessions.has(sid)) return;
      if (event.type === 'session.error' && sid === nativeId) failure = this.agentFailure(p.error);
      if (event.type === 'message.part.delta' && p.field === 'text' && typeof p.delta === 'string') {
        const key = `${sid}:${p.messageID}:${p.partID}`;
        textParts.set(key, (textParts.get(key) ?? '') + p.delta);
        emit({ type: 'message', data: { text: p.delta, role: 'assistant', nativeSessionId: sid, partId: p.partID } });
      }
      if (event.type === 'message.part.updated' && p.part?.type === 'tool') {
        const state = p.part.state ?? {};
        emit({ type: 'tool', data: { name: String(p.part.tool ?? 'tool'), status: String(state.status ?? 'unknown'), nativeSessionId: sid, partId: String(p.part.id ?? p.part.callID ?? ''), ...(state.title ? { title: String(state.title).slice(0, 200) } : {}), ...(state.input !== undefined ? { input: preview(state.input, 2000) } : {}), ...(state.status === 'completed' && typeof state.output === 'string' ? { output: tail(state.output, 4000) } : {}), ...(state.status === 'error' ? { error: tail(String(state.error ?? state.output ?? 'The tool failed without a message.'), 2000) } : {}) } });
      }
      if (event.type === 'permission.asked' || event.type === 'question.asked') {
        if (typeof p.id !== 'string' || pending.has(p.id)) return;
        pending.add(p.id);
        const question = event.type === 'question.asked';
        emit({ type: 'permission', data: { nativeId: p.id, kind: question ? 'question' : 'permission', title: question ? 'Agent needs your answer' : `Allow ${p.permission ?? 'action'}?`, detail: question ? (p.questions ?? []).map((q: WireRecord) => q.question).join('\n') : JSON.stringify({ permission: p.permission, patterns: p.patterns, always: p.always }), ...(question ? { questions: p.questions } : { ...(typeof p.permission === 'string' ? { permission: p.permission } : {}), options: ['once', 'always', 'reject'] }) } });
      }
      if (event.type === 'permission.replied' || event.type === 'question.replied' || event.type === 'question.rejected') {
        pending.delete(p.requestID);
        emit({ type: 'permission.resolved', data: { nativeId: p.requestID } });
      }
    };
    const watch = async (): Promise<void> => {
      while (!operation.aborted) {
        try { await this.stream(workspace, operation, receive); } catch { if (operation.aborted) return; }
        await delay(500, undefined, { signal: operation }).catch(() => {});
      }
    };
    const watching = watch();
    const prompt = context.prompt + (context.role.mode === 'read'
      ? '\nInspect the repository and the verification evidence supplied in the task. Shell execution and edits are unavailable in this read role; do not claim to have run tests. Finish with a fenced JSON object containing summary and verdict (approve, request_changes, or inconclusive). Approve only what the available evidence supports.'
      : `\nThe configured verification command is this exact argv array: ${JSON.stringify(context.repository.verify)}. Run it when authorized and report its actual result.`);
    let unreadable: unknown;
    try {
      if (!context.continuing) {
        promptAcceptance = 'unknown';
        await this.request(workspace, `${base}/prompt_async`, 'POST', { model: { providerID: model.providerId, modelID: model.modelId }, agent: 'build', parts: [{ type: 'text', text: prompt }] }, operation);
      }
      promptAcceptance = 'accepted';
      if (!context.continuing) emit({ type: 'native.session', data: { nativeId, prompted: true } });
      let hiccups = 0;
      let permissionListUnreadable = false;
      const unreadablePermissionList = (error: unknown): undefined => {
        if (!(error instanceof RuntimeFailure && error.httpStatus === 400)) throw error;
        if (permissionListUnreadable) return undefined;
        permissionListUnreadable = true;
        console.error(JSON.stringify({ level: 'warn', event: 'runtime.permission_list_unreadable', session: context.session.id, run: context.run.id, status: 400, message: 'OpenCode answered GET /permission with HTTP 400; pending requests are followed through its event stream.' }));
        emit({ type: 'runtime.permission_list_unreadable', data: { message: 'OpenCode could not list its pending permission requests (HTTP 400, an OpenCode defect for some tools). Unfold follows them through the event stream instead; the turn continues.' } });
        return undefined;
      };
      while (true) {
        operation.throwIfAborted();
        if (failure) throw failure;
        let observed: any[];
        try {
          observed = await Promise.all([
            this.request(workspace, '/session/status', 'GET', undefined, operation),
            this.request(workspace, `${base}/message`, 'GET', undefined, operation),
            this.request(workspace, '/permission', 'GET', undefined, operation).catch(unreadablePermissionList),
            this.request(workspace, '/question', 'GET', undefined, operation),
            this.request(workspace, `${base}/children`, 'GET', undefined, operation),
          ]);
          hiccups = 0;
          unreadable = undefined;
        } catch (error) {
          if (operation.aborted || !transient(error)) throw error;
          unreadable = error;
          if (++hiccups > maxObservationHiccups) throw error;
          console.error(JSON.stringify({ level: 'warn', event: 'runtime.observation_retried', session: context.session.id, run: context.run.id, attempt: hiccups, category: (error as RuntimeFailure).category, status: (error as RuntimeFailure).httpStatus ?? null, message: 'Reading the turn\'s state from the workspace failed; reading it again.' }));
          await delay(1000 * hiccups, undefined, { signal: operation }).catch(() => {});
          continue;
        }
        const [statuses, messages, permissions, questions, children] = observed;
        if ((permissions !== undefined && !Array.isArray(permissions)) || !Array.isArray(questions)) throw new Error('OpenCode returned an invalid pending-request list');
        for (const child of Array.isArray(children) ? children : []) if (typeof child.id === 'string') sessions.add(child.id);
        if (permissions) {
          const activeRequests = new Set([...permissions, ...questions].filter(p => sessions.has(p.sessionID)).map(p => p.id));
          for (const id of pending) if (!activeRequests.has(id)) { pending.delete(id); emit({ type: 'permission.resolved', data: { nativeId: id } }); }
        }
        for (const p of Array.isArray(permissions) ? permissions : []) receive({ type: 'permission.asked', properties: p });
        for (const p of Array.isArray(questions) ? questions : []) receive({ type: 'question.asked', properties: p });
        if (!Array.isArray(messages)) throw new Error('OpenCode returned an invalid message list');
        const assistants: WireMessage[] = messages.filter((item: WireMessage) => item.info?.role === 'assistant' && !existing.has(item.info.id));
        const last = assistants.at(-1);
        if (last?.info.error) throw this.agentFailure(last.info.error);
        const idle = !statuses?.[nativeId] || statuses[nativeId].type === 'idle';
        const terminal = last?.info.finish && !['tool-calls', 'unknown'].includes(last.info.finish);
        if (idle && last?.info.time?.completed && terminal && !pending.size) {
          const summary = last.parts.filter(part => part.type === 'text').map(part => String(part.text ?? '')).join('\n').trim();
          if (!summary && !last.info.finish) throw new Error('OpenCode stopped without a final response');
          const resultText = summary || 'The agent finished without a textual summary.';
          const allMessages = [...assistants];
          for (const childId of sessions) {
            if (childId === nativeId) continue;
            const child = await this.request(workspace, `/session/${encodeURIComponent(childId)}/message`, 'GET', undefined, operation);
            if (Array.isArray(child)) allMessages.push(...child.filter((item: WireMessage) => item.info?.role === 'assistant'));
          }
          const costUsd = allMessages.reduce((sum, item) => sum + (Number.isFinite(item.info.cost) ? item.info.cost : 0), 0);
          emit({ type: 'usage', data: { costUsd, source: 'harness-estimate', inputTokens: allMessages.reduce((n, m) => n + (m.info.tokens?.input ?? 0), 0), outputTokens: allMessages.reduce((n, m) => n + (m.info.tokens?.output ?? 0), 0) } });
          const artifacts: Artifact[] = [{ id: randomUUID(), kind: 'summary', name: `${context.role.name} report`, content: withoutVerdictBlock(resultText) }, { id: randomUUID(), kind: 'transcript', name: `${context.role.name} transcript`, content: transcript(context.role.name, allMessages) }];
          const diff = await this.request(workspace, `${base}/diff`, 'GET', undefined, operation);
          if (Array.isArray(diff) && diff.length) artifacts.push({ id: randomUUID(), kind: 'diff', name: `${context.role.name} native file diff`, content: JSON.stringify(diff, null, 2) });
          for (const message of allMessages) {
            for (const part of message.parts ?? []) {
              if (part.type === 'tool' && part.state?.status === 'completed' && typeof part.state.output === 'string') {
                const command = String(part.state.input?.command ?? '');
                const configuredCommand = context.repository.verify.map(arg => /^[A-Za-z0-9_./:=@+-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", "'\\''")}'`).join(' ');
                if (configuredCommand && command === configuredCommand) artifacts.push({ id: randomUUID(), kind: 'test', name: command, content: part.state.output });
              }
            }
          }
          if (!textParts.size) emit({ type: 'message', data: { role: 'assistant', text: resultText } });
          return { summary: withoutVerdictBlock(resultText), nativeId, costUsd, artifacts, verdict: reportedVerdict(resultText, last.info.structured) ?? (context.role.mode === 'read' ? 'inconclusive' : undefined) };
        }
        await delay(750, undefined, { signal: operation });
      }
    } catch (error) {
      if (!leftWorkingForRestart(signal)) await this.interrupt(workspace).catch(() => {});
      if (signal.aborted) throw new DOMException('Agent turn cancelled', 'AbortError');
      if (promptAcceptance === 'unknown') {
        const status = error instanceof RuntimeFailure ? error.httpStatus : undefined;
        if (status && status >= 400 && status < 500 && status !== 408) throw new RuntimeFailure('harness_rejected', 'prompt', 'rejected');
        throw new RuntimeFailure('prompt_acceptance_unknown', 'prompt', 'unknown');
      }
      const cause = timeout.aborted && unreadable ? unreadable : error;
      if (timeout.aborted && !unreadable) throw new RuntimeFailure('timeout', 'execution', promptAcceptance, undefined, turnTimedOut('the turn did not finish'));
      const failure = classifyFailure(cause, 'execution', promptAcceptance);
      throw new RuntimeFailure(cause === unreadable ? 'connectivity' : failure.category, 'execution', promptAcceptance, cause instanceof RuntimeFailure ? cause.httpStatus : undefined, failure.detail, cause instanceof RuntimeFailure ? cause.gatewayCause : undefined);
    } finally { completion.abort(); await watching; }
  }

  private agentFailure(error: unknown): RuntimeFailure {
    const name = error && typeof error === 'object' && 'name' in error ? error.name : undefined;
    const message = error && typeof error === 'object' && 'message' in error ? String(error.message ?? '') : '';
    const gateway = ['APIError', 'APICallError', 'ProviderAuthError', 'ModelNotFoundError'].includes(String(name));
    const data = (error as { data?: { message?: unknown; statusCode?: unknown } } | null)?.data;
    const cause = gatewayError(typeof data?.statusCode === 'number' ? data.statusCode : 0, `${String(name ?? '')}: ${String(message || (data?.message ?? ''))}`).kind;
    return new RuntimeFailure(cause === 'budget_exceeded' ? 'budget_exhausted' : gateway ? 'gateway_rejected' : 'harness_rejected', 'execution', 'accepted', undefined, message ? `${String(name ?? 'error')}: ${message.slice(0, 300)}` : undefined, cause);
  }

  async respond(workspace: Workspace, request: PermissionRequest, answer: { decision?: 'once' | 'always' | 'reject'; answers?: string[][] }): Promise<void> {
    const id = encodeURIComponent(request.nativeId);
    if (request.kind === 'question') {
      if (answer.decision === 'reject') await this.request(workspace, `/question/${id}/reject`, 'POST');
      else {
        if (!Array.isArray(answer.answers)) throw new Error('Question answers are required');
        await this.request(workspace, `/question/${id}/reply`, 'POST', { answers: answer.answers });
      }
    } else {
      if (!answer.decision || !['once', 'always', 'reject'].includes(answer.decision)) throw new Error('A permission decision is required');
      await this.request(workspace, `/permission/${id}/reply`, 'POST', { reply: answer.decision });
    }
  }

  async interrupt(workspace: Workspace): Promise<void> {
    if (!this.workspaces.credentials(workspace) && ['local', 'docker', 'kubernetes'].includes(workspace.backend)) {
      await this.workspaces.dispose(workspace);
      return;
    }
    if (workspace.nativeSessionId) await this.request(workspace, `/session/${encodeURIComponent(workspace.nativeSessionId)}/abort`, 'POST');
  }

  reattachable(workspace: Workspace): boolean { return this.workspaces.reattachable?.(workspace) ?? false; }

  async reattach(workspace: Workspace, signal: AbortSignal, withinMs: number): Promise<boolean> { return this.workspaces.reattach ? this.workspaces.reattach(workspace, signal, withinMs) : false; }

  async revokeWorker(workspace: Workspace): Promise<void> { await this.workspaces.revokeWorker?.(workspace); }

  captureCandidate(session: Session, repository: Repository): Promise<Candidate> { return this.workspaces.captureCandidate?.(session, repository) ?? Promise.resolve(unavailableCandidate('unsupported_workspace')); }

  dispose(workspace: Workspace): Promise<void> { return this.workspaces.dispose(workspace); }
  releaseVolume(workspace: Workspace): Promise<boolean> { return this.workspaces.releaseVolume?.(workspace) ?? Promise.resolve(false); }
}
