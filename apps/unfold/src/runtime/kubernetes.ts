import { request as httpsRequest } from 'node:https';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { persistRemoteCandidate, unavailableCandidate, type Candidate, type CandidateManifest } from '../candidates.ts';
import { createHash, randomBytes } from 'node:crypto';
import { RuntimeFailure, transportFailure } from '../failures.ts';
import type { AppConfig, Credential, Repository, Session, Workspace, WorkspaceWait, WorkspaceWaitPhase } from '../types.ts';
import { WorkerRelay, relayEndpoint } from './relay.ts';
import { gitRewriteVariables } from './git-access.ts';
import { WebSocket } from 'ws';

type KubernetesConfig = NonNullable<AppConfig['kubernetes']> & {
  ingressFrom?: Record<string, unknown>[]; egress?: Record<string, unknown>[];
  gitSecretName?: string; imagePullSecrets?: string[]; provisionTimeoutMs?: number;
};

type BasicCredentials = { username: string; password: string };
type RelayBinding = { url: string; token: string };
const relayWorker = '/usr/local/lib/unfold/relay-worker.mjs';
type KubernetesObject = Record<string, any>;

export function workspaceName(sessionId: string): string {
  return 'unfold-' + createHash('sha256').update(sessionId).digest('hex').slice(0, 24);
}

const imagePullReasons = new Set(['ErrImagePull', 'ImagePullBackOff', 'InvalidImageName']);
const creatingReasons = new Set(['ContainerCreating', 'PodInitializing']);

/** Reads why a workspace Pod is not ready yet from its scheduling condition and container states. */
export function podWait(pod: KubernetesObject | undefined): { phase: WorkspaceWaitPhase; reason?: string } {
  const scheduled = pod?.status?.conditions?.find((item: any) => item.type === 'PodScheduled');
  if (scheduled?.status === 'False' && scheduled.reason === 'Unschedulable' && !/PersistentVolumeClaim/.test(String(scheduled.message ?? ''))) return { phase: 'capacity', reason: scheduled.message };
  if (scheduled?.status !== 'True') return { phase: 'scheduling' };
  const statuses = [...(pod!.status.initContainerStatuses ?? []), ...(pod!.status.containerStatuses ?? [])];
  const waits = statuses.map((item: any) => item.state?.waiting).filter(Boolean);
  const pulling = waits.find((waiting: any) => imagePullReasons.has(waiting.reason));
  if (pulling) return { phase: 'image_unavailable', reason: [pulling.reason, pulling.message].filter(Boolean).join(': ') };
  const blocked = waits.find((waiting: any) => waiting.reason && !creatingReasons.has(waiting.reason));
  if (blocked) return { phase: 'container_error', reason: [blocked.reason, blocked.message].filter(Boolean).join(': ') };
  const clone = pod!.status.initContainerStatuses?.find((item: any) => item.name === 'clone');
  if (clone?.state?.running) return { phase: 'cloning' };
  if (!clone?.state?.terminated) return { phase: 'creating' };
  const failed = cloneExitCode(pod);
  if (failed !== undefined) return { phase: 'container_error', reason: `The clone container exited with code ${failed}` };
  return { phase: 'starting' };
}

/** The exit code of a workspace Pod's clone container that ended without cloning, or undefined while it has not failed. */
export function cloneExitCode(pod: KubernetesObject | undefined): number | undefined {
  const terminated = pod?.status?.initContainerStatuses?.find((item: any) => item.name === 'clone')?.state?.terminated;
  return terminated && terminated.exitCode !== 0 ? Number(terminated.exitCode ?? -1) : undefined;
}

/** Each phase a starting workspace passed through, entered at `at` milliseconds since the epoch. */
export type StartPhases = Array<{ phase: WorkspaceWaitPhase; at: number }>;

/** How long a starting workspace spent in each phase, in the order it passed through them. */
export function phaseDurations(phases: StartPhases, now = Date.now()): string {
  return phases.map((item, index) => `${item.phase} ${(((phases[index + 1]?.at ?? now) - item.at) / 1000).toFixed(1)} s`).join(', ');
}

/** The detail of a workspace that did not start before its deadline: the timer, the elapsed time and where that time went. */
export function startTimeoutDetail(startedAt: number, limitMs: number, phases: StartPhases, now = Date.now()): string {
  return `workspace_start_timeout fired after ${now - startedAt} ms against a limit of ${limitMs} ms${phases.length ? ` (${phaseDurations(phases, now)})` : ''}`;
}

export function waitFailure(wait: { phase: WorkspaceWaitPhase; reason?: string } | undefined, elapsed?: string): RuntimeFailure {
  if (wait?.phase === 'capacity') return new RuntimeFailure('capacity', 'workspace', 'not_submitted', undefined, wait.reason);
  if (wait?.phase === 'image_unavailable') return new RuntimeFailure('missing_executable', 'workspace', 'not_submitted', undefined, wait.reason);
  if (wait?.phase === 'container_error') return new RuntimeFailure('workspace_setup', 'workspace', 'not_submitted', undefined, wait.reason);
  const still = wait ? `The workspace was still ${wait.phase} when the time limit ran out.${wait.reason ? `\n${wait.reason}` : ''}` : undefined;
  return new RuntimeFailure('timeout', 'workspace', 'not_submitted', undefined, [still, elapsed].filter(Boolean).join('\n') || undefined);
}

/** The API server address and the credential files a Kubernetes API client authenticates with; each defaults to the in-cluster service account. */
export type KubernetesApiConfig = { apiUrl?: string; tokenFile?: string; caFile?: string };

export class KubernetesClient {
  readonly config: KubernetesApiConfig;

  constructor(config: KubernetesApiConfig) { this.config = config; }

  private async endpoint(path: string): Promise<{ url: URL; token: string; ca: Buffer }> {
    const origin = this.config.apiUrl ?? `https://${process.env.KUBERNETES_SERVICE_HOST ?? 'kubernetes.default.svc'}:${process.env.KUBERNETES_SERVICE_PORT_HTTPS ?? '443'}`;
    const url = new URL(path, origin);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Kubernetes API requires HTTPS');
    const [token, ca] = await Promise.all([
      readFile(this.config.tokenFile ?? '/var/run/secrets/kubernetes.io/serviceaccount/token', 'utf8'),
      readFile(this.config.caFile ?? '/var/run/secrets/kubernetes.io/serviceaccount/ca.crt'),
    ]);
    return { url, token: token.trim(), ca };
  }

  /** Opens a WebSocket to a streaming subresource such as `pods/attach` or `pods/exec`, offering the given channel subprotocols in order. The socket is paused so no message is lost before the caller listens and resumes it. */
  async stream(path: string, protocols: string[]): Promise<WebSocket> {
    const { url, token, ca } = await this.endpoint(path);
    url.protocol = 'wss:';
    return new Promise((done, reject) => {
      const socket = new WebSocket(url, protocols, { headers: { authorization: `Bearer ${token}` }, ca, handshakeTimeout: 10_000, maxPayload: 4 * 1024 * 1024 });
      socket.once('open', () => { socket.pause(); done(socket); });
      socket.once('unexpected-response', (request, response) => { response.resume(); request.destroy(); reject(new RuntimeFailure('workspace_setup', 'workspace')); });
      socket.once('error', error => reject(transportFailure(error, 'workspace')));
    });
  }

  async request(path: string, method = 'GET', body?: unknown, allowMissing = false, raw = false): Promise<any> {
    const { url, token, ca } = await this.endpoint(path);
    const payload = body === undefined ? undefined : JSON.stringify(body);
    return new Promise((done, reject) => {
      const req = httpsRequest(url, { method, ca, headers: {
        authorization: `Bearer ${token}`, 'content-type': 'application/json',
        ...(payload === undefined ? {} : { 'content-length': Buffer.byteLength(payload) }),
      } }, response => {
        let size = 0;
        const chunks: Buffer[] = [];
        response.on('data', chunk => {
          size += chunk.length;
          if (size > 4 * 1024 * 1024) req.destroy(new Error('Kubernetes response is too large'));
          else chunks.push(chunk);
        });
        response.on('end', () => {
          if (allowMissing && response.statusCode === 404) { done(undefined); return; }
          if (!response.statusCode || response.statusCode < 200 || response.statusCode >= 300) {
            reject(new RuntimeFailure('workspace_setup', 'workspace', 'not_submitted', response.statusCode, refusalDetail(method, path, response.statusCode, Buffer.concat(chunks).toString('utf8')))); return;
          }
          try { const value = Buffer.concat(chunks).toString('utf8'); done(raw ? value : chunks.length ? JSON.parse(value) : {}); }
          catch { reject(new Error('Kubernetes returned invalid JSON')); }
        });
        response.on('error', error => reject(transportFailure(error, 'workspace')));
      });
      req.setTimeout(10_000, () => req.destroy(new RuntimeFailure('timeout', 'workspace')));
      req.on('error', error => reject(transportFailure(error, 'workspace')));
      req.end(payload);
    });
  }
}

/** What the API server said when it refused a request. A refusal about a Secret keeps only its reason, because a validation message can quote the value it refuses. */
function refusalDetail(method: string, path: string, status: number | undefined, body: string): string {
  let said = '';
  try { const { reason, message } = JSON.parse(body); said = String((/\/secrets(\/|$)/.test(path.split('?')[0]) ? reason : message) ?? ''); } catch {}
  return `Kubernetes ${method} ${path.split('?')[0]} returned HTTP ${status}${said ? `: ${said}` : ''}`;
}

export const cloneProgram = `import{mkdirSync,existsSync}from'node:fs';import{spawnSync}from'node:child_process';
const env={...process.env,GIT_TERMINAL_PROMPT:'0',GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'};
const run=(a)=>{const r=spawnSync('git',a,{env,stdio:['ignore','ignore','pipe'],encoding:'utf8'});if(r.status!==0){process.stderr.write(String(r.stderr??'').slice(-2000));process.exit(1)}};
mkdirSync('/workspace',{recursive:true});
if(!existsSync('/workspace/repository/.git')){run(['clone','--depth','100','--branch',env.BASE_BRANCH,'--',env.REPOSITORY_URL,'/workspace/repository']);run(['-C','/workspace/repository','checkout','-b',env.WORK_BRANCH]);}
for(const p of['.home','.state','.cache','.tmp'])mkdirSync('/workspace/'+p,{recursive:true});
const base=spawnSync('git',['-C','/workspace/repository','rev-parse','HEAD'],{env,encoding:'utf8',stdio:['ignore','pipe','ignore']});if(base.status!==0||! /^[a-f0-9]{40}$/.test(base.stdout.trim()))process.exit(1);process.stdout.write(JSON.stringify({baseSha:base.stdout.trim()})+'\\n');`;

const askpassProgram = '#!/usr/bin/env node\nprocess.stdout.write((process.argv[2]??" ").toLowerCase().includes("username")?process.env.GIT_USERNAME??"":process.env.GIT_PASSWORD??"");\n';

const healthProgram = `fetch('http://127.0.0.1:4096/global/health',{headers:{authorization:'Basic '+Buffer.from(process.env.OPENCODE_SERVER_USERNAME+':'+process.env.OPENCODE_SERVER_PASSWORD).toString('base64')},signal:AbortSignal.timeout(2000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))`;

export function workspaceManifests(config: AppConfig, session: Session, repository: Repository, credential: Credential, basic: BasicCredentials, managed: Record<string, unknown>, relay?: RelayBinding): KubernetesObject[] {
  if (!config.kubernetes) throw new Error('Kubernetes workspace configuration missing');
  const k = config.kubernetes as KubernetesConfig;
  const name = workspaceName(session.id);
  const labels = { 'app.kubernetes.io/name': 'unfold-agent', 'unfold/session': name };
  const metadata = { name, namespace: k.namespace, labels };
  const secret = {
    apiVersion: 'v1', kind: 'Secret', metadata, type: 'Opaque',
    stringData: { LITELLM_API_KEY: credential.key, OPENCODE_SERVER_USERNAME: basic.username, OPENCODE_SERVER_PASSWORD: basic.password, 'opencode.json': JSON.stringify(managed), askpass: askpassProgram, ...(relay ? { UNFOLD_RELAY_TOKEN: relay.token } : {}), ...(repository.access ? { 'git-username': repository.access.username, 'git-password': repository.access.password } : {}) },
  };
  const pvc = { apiVersion: 'v1', kind: 'PersistentVolumeClaim', metadata, spec: {
    accessModes: ['ReadWriteOnce'], resources: { requests: { storage: k.storageSize } },
    ...(k.storageClass ? { storageClassName: k.storageClass } : {}),
  } };
  const valueFrom = (key: string) => ({ secretKeyRef: { name, key } });
  const env = [
    { name: 'LITELLM_API_KEY', valueFrom: valueFrom('LITELLM_API_KEY') },
    { name: 'LITELLM_BASE_URL', value: config.litellm?.baseUrl ?? '' },
    { name: 'OPENCODE_SERVER_USERNAME', valueFrom: valueFrom('OPENCODE_SERVER_USERNAME') },
    { name: 'OPENCODE_SERVER_PASSWORD', valueFrom: valueFrom('OPENCODE_SERVER_PASSWORD') },
    { name: 'OPENCODE_CONFIG', value: '/etc/opencode/opencode.json' },
    { name: 'OPENCODE_CONFIG_CONTENT', valueFrom: valueFrom('opencode.json') },
    { name: 'HOME', value: '/workspace/.home' }, { name: 'XDG_DATA_HOME', value: '/workspace/.state' },
    { name: 'XDG_CONFIG_HOME', value: '/workspace/.home/.config' }, { name: 'XDG_CACHE_HOME', value: '/workspace/.cache' },
    { name: 'TMPDIR', value: '/workspace/.tmp' }, { name: 'GIT_TERMINAL_PROMPT', value: '0' },
    { name: 'OPENCODE_DISABLE_AUTOUPDATE', value: 'true' }, { name: 'OPENCODE_DISABLE_SHARE', value: 'true' },
    { name: 'GIT_AUTHOR_NAME', value: 'Unfold' }, { name: 'GIT_AUTHOR_EMAIL', value: 'agent@localhost' }, { name: 'GIT_COMMITTER_NAME', value: 'Unfold' }, { name: 'GIT_COMMITTER_EMAIL', value: 'agent@localhost' },
  ];
  const rewrites = gitRewriteVariables(k.gitRewrites);
  const envFrom = (k.agentSecrets ?? []).map(secretName => ({ secretRef: { name: secretName } }));
  const relayEnv = relay ? [{ name: 'UNFOLD_RELAY_URL', value: relay.url }, { name: 'UNFOLD_RELAY_TOKEN', valueFrom: valueFrom('UNFOLD_RELAY_TOKEN') }, { name: 'UNFOLD_RELAY_TARGET', value: 'http://127.0.0.1:4096' }] : [];
  const serveCommand = relay ? ['node', relayWorker, '--', 'opencode', 'serve', '--hostname', '127.0.0.1', '--port', '4096'] : ['opencode', 'serve', '--hostname', '0.0.0.0', '--port', '4096'];
  const securityContext = { runAsNonRoot: true, runAsUser: 1000, runAsGroup: 1000, allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ['ALL'] }, seccompProfile: { type: 'RuntimeDefault' } };
  const pod = { apiVersion: 'v1', kind: 'Pod', metadata, spec: {
    automountServiceAccountToken: false, enableServiceLinks: false, restartPolicy: 'Never', terminationGracePeriodSeconds: 30,
    ...(k.userNamespaces ? { hostUsers: false } : {}),
    ...(k.runtimeClassName ? { runtimeClassName: k.runtimeClassName } : {}),
    securityContext: { fsGroup: 1000, fsGroupChangePolicy: 'OnRootMismatch', seccompProfile: { type: 'RuntimeDefault' } },
    ...(k.imagePullSecrets?.length ? { imagePullSecrets: k.imagePullSecrets.map(name => ({ name })) } : {}),
    initContainers: [{ name: 'clone', image: k.image, imagePullPolicy: k.pullPolicy ?? 'IfNotPresent', securityContext,
      command: ['node', '--input-type=module', '-e', cloneProgram], env: [
        { name: 'REPOSITORY_URL', value: repository.url }, { name: 'BASE_BRANCH', value: repository.baseBranch }, { name: 'WORK_BRANCH', value: session.branch },
        ...(repository.access ? [
          { name: 'GIT_ASKPASS', value: '/clone-auth/askpass' },
          { name: 'GIT_USERNAME', valueFrom: valueFrom('git-username') },
          { name: 'GIT_PASSWORD', valueFrom: valueFrom('git-password') },
        ] : k.gitSecretName && !repository.stored ? [
          { name: 'GIT_ASKPASS', value: '/clone-auth/askpass' },
          { name: 'GIT_USERNAME', valueFrom: { secretKeyRef: { name: k.gitSecretName, key: 'username' } } },
          { name: 'GIT_PASSWORD', valueFrom: { secretKeyRef: { name: k.gitSecretName, key: 'password' } } },
        ] : []),
        ...rewrites,
      ], volumeMounts: [{ name: 'workspace', mountPath: '/workspace' }, { name: 'clone-auth', mountPath: '/clone-auth', readOnly: true }],
      resources: { requests: { cpu: '100m', memory: '128Mi' }, limits: { cpu: k.cpu, memory: k.memory } },
    }],
    containers: [{ name: 'agent', image: k.image, imagePullPolicy: k.pullPolicy ?? 'IfNotPresent', securityContext,
      command: serveCommand, workingDir: '/workspace/repository', env: [...env, ...rewrites, ...relayEnv], ...(envFrom.length ? { envFrom } : {}),
      ...(relay ? {} : { ports: [{ name: 'http', containerPort: 4096 }] }),
      startupProbe: { exec: { command: ['node', '-e', healthProgram] }, periodSeconds: 2, failureThreshold: 90, timeoutSeconds: 3 },
      readinessProbe: { exec: { command: ['node', '-e', healthProgram] }, periodSeconds: 10, timeoutSeconds: 3 },
      resources: { requests: { cpu: k.cpuRequest ?? k.cpu, memory: k.memoryRequest ?? k.memory }, limits: { cpu: k.cpu, memory: k.memory } },
      volumeMounts: [{ name: 'workspace', mountPath: '/workspace' }, { name: 'config', mountPath: '/etc/opencode', readOnly: true }, { name: 'tmp', mountPath: '/tmp' }],
    }],
    volumes: [ { name: 'workspace', persistentVolumeClaim: { claimName: name } },
      { name: 'config', secret: { secretName: name, items: [{ key: 'opencode.json', path: 'opencode.json' }], defaultMode: 292 } },
      { name: 'clone-auth', secret: { secretName: name, items: [{ key: 'askpass', path: 'askpass' }], defaultMode: 365 } }, { name: 'tmp', emptyDir: { sizeLimit: '256Mi' } } ],
  } };
  const service = { apiVersion: 'v1', kind: 'Service', metadata, spec: { type: 'ClusterIP', selector: labels, ports: [{ name: 'http', port: 4096, targetPort: 4096 }] } };
  const networkPolicy = { apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy', metadata, spec: {
    podSelector: { matchLabels: labels }, policyTypes: ['Ingress', 'Egress'],
    ingress: relay ? [] : [{ from: k.ingressFrom ?? [{ podSelector: { matchLabels: { 'app.kubernetes.io/name': 'unfold' } } }], ports: [{ protocol: 'TCP', port: 4096 }] }],
    egress: [ { to: [{ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': 'kube-system' } }, podSelector: { matchLabels: { 'k8s-app': 'kube-dns' } } }], ports: [{ protocol: 'UDP', port: 53 }, { protocol: 'TCP', port: 53 }] }, ...(k.egress ?? []) ],
  } };
  return relay ? [secret, pvc, networkPolicy, pod] : [secret, pvc, service, networkPolicy, pod];
}

const candidateServerProgram = `
import { createServer as makeExportServer } from 'node:http';
import { timingSafeEqual as candidateEqual } from 'node:crypto';
const exportOptions={dataDir:process.env.CANDIDATE_EXPORT_DIR||'/exports',sessionId:process.env.CANDIDATE_SESSION,repositoryId:process.env.CANDIDATE_REPOSITORY,directory:'/workspace/repository',baseSha:process.env.CANDIDATE_BASE,timeoutMs:120000};
const exportResult=await captureLocalCandidate(exportOptions);
const exportAuth=Buffer.from('Basic '+Buffer.from(process.env.OPENCODE_SERVER_USERNAME+':'+process.env.OPENCODE_SERVER_PASSWORD).toString('base64'));
makeExportServer(async(req,res)=>{const received=Buffer.from(req.headers.authorization??'');if(received.length!==exportAuth.length||!candidateEqual(received,exportAuth)){res.writeHead(401);res.end();return;}
if(req.method!=='GET'){res.writeHead(405);res.end();return;}
res.setHeader('Cache-Control','no-store');
if(req.url==='/health'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(exportResult));return;}
const format=({'/manifest':'manifest','/bundle':'bundle','/patch':'patch'})[req.url];
if(!format||exportResult.status!=='ready'){res.writeHead(404);res.end();return;}
try{const file=await readCandidate(process.env.CANDIDATE_EXPORT_DIR||'/exports',process.env.CANDIDATE_SESSION,format);res.setHeader('Content-Type',file.contentType);res.setHeader('Content-Length',file.content.length);res.end(file.content);}catch{res.writeHead(500);res.end();}
}).listen(4096,'0.0.0.0');`;

export function candidateExportProgram(): string {
  return stripTypeScriptTypes(readFileSync(new URL('../candidates.ts', import.meta.url), 'utf8')) + candidateServerProgram;
}

export function candidateExportManifest(config: AppConfig, session: Session, repository: Repository, relay?: RelayBinding): KubernetesObject {
  if (!config.kubernetes) throw new Error('Kubernetes workspace configuration missing');
  const k = config.kubernetes; const name = workspaceName(session.id);
  const helper = stripTypeScriptTypes(readFileSync(new URL('../candidates.ts', import.meta.url), 'utf8'));
  const valueFrom = (key: string) => ({ secretKeyRef: { name, key } });
  return { apiVersion: 'v1', kind: 'Pod', metadata: { name, namespace: k.namespace, labels: { 'app.kubernetes.io/name': 'unfold-agent', 'unfold/session': name, 'unfold/purpose': 'candidate-export' } }, spec: {
    automountServiceAccountToken: false, enableServiceLinks: false, restartPolicy: 'Never', activeDeadlineSeconds: 240, terminationGracePeriodSeconds: 20,
    ...(k.userNamespaces ? { hostUsers: false } : {}),
    ...(k.runtimeClassName ? { runtimeClassName: k.runtimeClassName } : {}),
    securityContext: { fsGroup: 1000, fsGroupChangePolicy: 'OnRootMismatch', seccompProfile: { type: 'RuntimeDefault' } },
    ...(k.imagePullSecrets?.length ? { imagePullSecrets: k.imagePullSecrets.map(name => ({ name })) } : {}),
    containers: [{ name: 'candidate-export', image: k.image, imagePullPolicy: k.pullPolicy ?? 'IfNotPresent',
      command: relay ? ['node', relayWorker, '--', 'node', '--input-type=module', '-e', helper + candidateServerProgram] : ['node', '--input-type=module', '-e', helper + candidateServerProgram],
      env: [{ name: 'CANDIDATE_SESSION', value: session.id }, { name: 'CANDIDATE_REPOSITORY', value: repository.id }, { name: 'CANDIDATE_BASE', value: session.workspace?.metadata?.baseSha ?? '' },
        { name: 'OPENCODE_SERVER_USERNAME', valueFrom: valueFrom('OPENCODE_SERVER_USERNAME') }, { name: 'OPENCODE_SERVER_PASSWORD', valueFrom: valueFrom('OPENCODE_SERVER_PASSWORD') },
        ...(relay ? [{ name: 'UNFOLD_RELAY_URL', value: relay.url }, { name: 'UNFOLD_RELAY_TOKEN', valueFrom: valueFrom('UNFOLD_RELAY_TOKEN') }, { name: 'UNFOLD_RELAY_TARGET', value: 'http://127.0.0.1:4096' }] : [])],
      securityContext: { runAsNonRoot: true, runAsUser: 1000, runAsGroup: 1000, allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ['ALL'] }, seccompProfile: { type: 'RuntimeDefault' } },
      ports: [{ name: 'http', containerPort: 4096 }],
      resources: { requests: { cpu: '100m', memory: '256Mi' }, limits: { cpu: k.cpu, memory: '512Mi' } },
      volumeMounts: [{ name: 'workspace', mountPath: '/workspace', readOnly: true }, { name: 'exports', mountPath: '/exports' }, { name: 'tmp', mountPath: '/tmp' }],
    }],
    volumes: [{ name: 'workspace', persistentVolumeClaim: { claimName: name, readOnly: true } }, { name: 'exports', emptyDir: { sizeLimit: '512Mi' } }, { name: 'tmp', emptyDir: { sizeLimit: '16Mi' } }],
  } };
}

export async function captureInPlace(relay: WorkerRelay, config: AppConfig, session: Session, repository: Repository, basic: BasicCredentials, baseSha: string): Promise<Candidate> {
  const transport = relay.fetcher(session.id);
  const control = async (path: string, body?: unknown, timeoutMs = 30_000) => {
    const response = await transport(`http://workspace${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: body === undefined ? '{}' : JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new Error(`control ${path} returned HTTP ${response.status}`);
    return response.json() as Promise<any>;
  };
  try { const stopped = await control('/__unfold/stop-child', undefined, 60_000); if (stopped?.stopped !== true) return unavailableCandidate('stop_unconfirmed'); } catch { return unavailableCandidate('stop_unconfirmed'); }
  try {
    await control('/__unfold/run', { argv: ['node', '--input-type=module', '-e', candidateExportProgram()], env: { CANDIDATE_SESSION: session.id, CANDIDATE_REPOSITORY: repository.id, CANDIDATE_BASE: baseSha, CANDIDATE_EXPORT_DIR: '/workspace/.exports', OPENCODE_SERVER_USERNAME: basic.username, OPENCODE_SERVER_PASSWORD: basic.password } });
    const read = async (path: string, maximum: number): Promise<Buffer> => {
      const response = await transport(`http://workspace${path}`, { headers: { authorization: 'Basic ' + Buffer.from(`${basic.username}:${basic.password}`).toString('base64') }, signal: AbortSignal.timeout(60_000) });
      if (!response.ok || !response.body) throw new Error('Candidate export unavailable');
      const chunks: Buffer[] = []; let size = 0;
      for await (const chunk of response.body) { size += chunk.length; if (size > maximum) { await response.body.cancel().catch(() => {}); throw new Error('Candidate export is too large'); } chunks.push(Buffer.from(chunk)); }
      return Buffer.concat(chunks);
    };
    const deadline = Date.now() + 180_000; let result: Candidate | undefined;
    while (Date.now() < deadline) {
      try { result = JSON.parse((await read('/health', 16384)).toString()) as Candidate; break; } catch {}
      const status = await control('/__unfold/status').catch(() => undefined);
      if (status && status.child === false) return unavailableCandidate('capture_failed');
      await new Promise(done => setTimeout(done, 500));
    }
    if (!result || result.status !== 'ready') return unavailableCandidate(result?.reason);
    const manifest = JSON.parse((await read('/manifest', 8 * 1024 * 1024)).toString()) as CandidateManifest;
    if (manifest.sessionId !== session.id || manifest.repositoryId !== repository.id || manifest.baseSha !== baseSha) return unavailableCandidate('capture_failed');
    const bundle = await read('/bundle', 128 * 1024 * 1024);
    const patch = await read('/patch', 128 * 1024 * 1024);
    return await persistRemoteCandidate(config.dataDir, session.id, manifest, bundle, patch);
  } catch { return unavailableCandidate('capture_failed'); }
  finally { await control('/__unfold/stop-child', undefined, 30_000).catch(() => {}); }
}

const cloneCredentialKeys = ['git-username', 'git-password'];

/**
 * Removes the clone credentials from a workspace's Secret once its clone container has finished, so the person's
 * forge token outlives the clone only in the workbench, never in the cluster.
 */
export async function removeCloneCredentials(client: Pick<KubernetesClient, 'request'>, path: string): Promise<boolean> {
  const secret = await client.request(path, 'GET', undefined, true);
  if (!secret || !cloneCredentialKeys.some(key => secret.data?.[key] !== undefined || secret.stringData?.[key] !== undefined)) return false;
  for (const field of ['data', 'stringData']) if (secret[field]) for (const key of cloneCredentialKeys) delete secret[field][key];
  await client.request(path, 'PUT', secret);
  return true;
}

function secretCredentials(secret: KubernetesObject | undefined): BasicCredentials | undefined {
  const read = (key: string) => typeof secret?.data?.[key] === 'string' ? Buffer.from(secret.data[key], 'base64').toString('utf8') : undefined;
  const username = read('OPENCODE_SERVER_USERNAME');
  const password = read('OPENCODE_SERVER_PASSWORD');
  return username && password ? { username, password } : undefined;
}

export class KubernetesWorkspaces {
  readonly config: AppConfig;
  readonly kube: KubernetesConfig;
  readonly client: KubernetesClient;
  readonly passwords = new Map<string, BasicCredentials>();
  readonly tokens = new Map<string, string>();
  readonly relay: WorkerRelay;
  readonly waits = new Map<string, WorkspaceWait>();

  constructor(config: AppConfig, client?: KubernetesClient, relay: WorkerRelay = new WorkerRelay()) {
    if (!config.kubernetes) throw new Error('Kubernetes workspace configuration missing');
    this.config = config; this.kube = config.kubernetes as KubernetesConfig; this.relay = relay;
    this.client = client ?? new KubernetesClient(this.kube);
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(this.kube.namespace)) throw new Error('Invalid workspace namespace');
    if (this.kube.transport === 'pull' && !this.kube.relayUrl) throw new Error('kubernetes.transport pull requires kubernetes.relayUrl');
  }

  credentials(workspace: Workspace): BasicCredentials | undefined { return this.passwords.get(workspace.id); }

  provisioning(): WorkspaceWait[] { return [...this.waits.values()]; }

  private observe(sessionId: string, wait: { phase: WorkspaceWaitPhase; reason?: string }): void {
    const current = this.waits.get(sessionId);
    this.waits.set(sessionId, { sessionId, phase: wait.phase, since: current?.phase === wait.phase ? current.since : new Date().toISOString(), ...(wait.reason ? { reason: wait.reason } : {}) });
  }

  private relayBinding(sessionId: string): RelayBinding | undefined {
    if (this.kube.transport !== 'pull') return undefined;
    let token = this.tokens.get(sessionId);
    if (!token) { token = this.relay.register(sessionId); this.tokens.set(sessionId, token); }
    return { url: `${this.kube.relayUrl!.replace(/\/$/, '')}${this.relay.basePath}${sessionId}`, token };
  }

  path(kind: string, name?: string): string {
    const resource = ({ Secret: 'secrets', Pod: 'pods', Service: 'services', PersistentVolumeClaim: 'persistentvolumeclaims', NetworkPolicy: 'networkpolicies' } as Record<string, string>)[kind];
    if (!resource) throw new Error('Unsupported workspace resource');
    return `${kind === 'NetworkPolicy' ? '/apis/networking.k8s.io/v1' : '/api/v1'}/namespaces/${this.kube.namespace}/${resource}${name ? '/' + name : ''}`;
  }

  async removePod(name: string): Promise<void> {
    await this.client.request(this.path('Pod', name), 'DELETE', { gracePeriodSeconds: 20 }, true);
    const until = Date.now() + 40_000;
    while (Date.now() < until) {
      if (!(await this.client.request(this.path('Pod', name), 'GET', undefined, true))) return;
      await new Promise(done => setTimeout(done, 300));
    }
    throw new RuntimeFailure('timeout', 'workspace');
  }

  async prepare(session: Session, repository: Repository, credential: Credential | undefined, signal: AbortSignal, managed: Record<string, unknown>): Promise<Workspace> {
    if (!credential) throw new Error('Kubernetes workspaces require a budgeted credential');
    const name = workspaceName(session.id);
    const basic = { username: 'opencode', password: randomBytes(32).toString('base64url') };
    const phases: StartPhases = [];
    const enter = (wait: { phase: WorkspaceWaitPhase; reason?: string }) => {
      if (phases.at(-1)?.phase !== wait.phase) phases.push({ phase: wait.phase, at: Date.now() });
      this.observe(session.id, wait);
    };
    await this.removePod(name);
    const relay = this.relayBinding(session.id);
    const manifests = workspaceManifests(this.config, session, repository, credential, basic, managed, relay);
    try {
      for (const object of manifests) {
        signal.throwIfAborted();
        const existing = await this.client.request(this.path(object.kind, name), 'GET', undefined, true);
        if (existing && object.kind === 'PersistentVolumeClaim') continue;
        if (existing) {
          const replacement: KubernetesObject = { ...object, metadata: { ...object.metadata, resourceVersion: existing.metadata.resourceVersion } };
          if (object.kind === 'Service') replacement.spec = { ...object.spec, clusterIP: existing.spec.clusterIP };
          await this.client.request(this.path(object.kind, name), 'PUT', replacement);
        } else await this.client.request(this.path(object.kind), 'POST', object);
      }
      const limitMs = this.kube.provisionTimeoutMs ?? 180_000;
      const startedAt = Date.now();
      const deadline = startedAt + limitMs;
      while (Date.now() < deadline) {
        signal.throwIfAborted();
        const pod = await this.client.request(this.path('Pod', name));
        const cloneExit = cloneExitCode(pod);
        if (cloneExit !== undefined) throw await this.cloneFailure(name, cloneExit);
        if (pod.status?.phase === 'Failed' || pod.status?.phase === 'Succeeded') throw new Error('Workspace agent exited before readiness');
        if (pod.status?.conditions?.some((item: any) => item.type === 'Ready' && item.status === 'True')) {
          if (repository.access) await removeCloneCredentials(this.client, this.path('Secret', name));
          if (relay && !this.relay.connected(session.id, 5000)) { enter({ phase: 'connecting' }); await new Promise(done => setTimeout(done, 500)); continue; }
          this.passwords.set(session.id, basic);
          let baseSha = session.workspace?.metadata?.baseSha;
          if (!baseSha && !session.workspace) {
            const log = await this.client.request(this.path('Pod', name) + '/log?container=clone', 'GET', undefined, false, true);
            const record = typeof log === 'string' ? JSON.parse(log.trim()) : undefined;
            if (record && typeof record.baseSha === 'string' && /^[a-f0-9]{40}$/.test(record.baseSha)) baseSha = record.baseSha;
          }
          return { id: session.id, backend: 'kubernetes', directory: '/workspace/repository', endpoint: relay ? relayEndpoint(session.id) : `http://${name}.${this.kube.namespace}.svc:4096`, metadata: { namespace: this.kube.namespace, pod: name, transport: relay ? 'pull' : 'service', ...(baseSha ? { baseSha } : {}) } };
        }
        enter(podWait(pod));
        await new Promise(done => setTimeout(done, 500));
      }
      throw waitFailure(this.waits.get(session.id), startTimeoutDetail(startedAt, limitMs, phases));
    } catch (error) {
      await this.dispose({ id: session.id, backend: 'kubernetes', directory: '/workspace/repository' }).catch(() => {});
      throw error;
    } finally {
      this.waits.delete(session.id);
    }
  }

  private async cloneFailure(name: string, exitCode: number): Promise<RuntimeFailure> {
    const log = await this.client.request(this.path('Pod', name) + '/log?container=clone&tailLines=40', 'GET', undefined, false, true).catch(() => '');
    return new RuntimeFailure('workspace_setup', 'workspace', 'not_submitted', undefined, `git clone inside the workspace Pod exited with code ${exitCode}\n${typeof log === 'string' ? log : ''}`);
  }

  async captureCandidate(session: Session, repository: Repository): Promise<Candidate> {
    const workspace = session.workspace;
    const basic = workspace ? this.passwords.get(workspace.id) : undefined;
    if (!workspace || !basic || !workspace.endpoint) return unavailableCandidate('unsupported_workspace');
    const baseSha = workspace.metadata?.baseSha;
    if (!baseSha || !/^[a-f0-9]{40}$/.test(baseSha)) return unavailableCandidate('base_unavailable');
    if (workspace.metadata?.transport === 'pull') return captureInPlace(this.relay, this.config, session, repository, basic, baseSha);
    try { await this.removePod(workspaceName(workspace.id)); } catch { return unavailableCandidate('stop_unconfirmed'); }
    try {
      const relay = this.relayBinding(session.id);
      await this.client.request(this.path('Pod'), 'POST', candidateExportManifest(this.config, session, repository, relay));
      const transport = relay ? this.relay.fetcher(session.id) : fetch;
      const read = async (path: string, maximum: number): Promise<Buffer> => {
        const response = await transport(new URL(path, relay ? 'http://workspace' : workspace.endpoint), { headers: { authorization: 'Basic ' + Buffer.from(`${basic.username}:${basic.password}`).toString('base64') }, signal: AbortSignal.timeout(15000), redirect: 'error' });
        if (!response.ok || !response.body) throw new Error('Candidate export unavailable');
        const chunks: Buffer[] = []; let size = 0;
        for await (const chunk of response.body) { size += chunk.length; if (size > maximum) { await response.body.cancel().catch(() => {}); throw new Error('Candidate export is too large'); } chunks.push(Buffer.from(chunk)); }
        return Buffer.concat(chunks);
      };
      const deadline = Date.now() + 180000; let result: Candidate | undefined;
      while (Date.now() < deadline) {
        const pod = await this.client.request(this.path('Pod', workspaceName(workspace.id)));
        if (['Failed', 'Succeeded'].includes(pod.status?.phase)) return unavailableCandidate('capture_failed');
        if (pod.status?.phase === 'Running') {
          try { result = JSON.parse((await read('/health', 16384)).toString()) as Candidate; break; } catch {}
        }
        await new Promise(done => setTimeout(done, 500));
      }
      if (!result || result.status !== 'ready') return unavailableCandidate(result?.reason);
      const manifest = JSON.parse((await read('/manifest', 8 * 1024 * 1024)).toString()) as CandidateManifest;
      if (manifest.sessionId !== session.id || manifest.repositoryId !== repository.id || manifest.baseSha !== baseSha) return unavailableCandidate('capture_failed');
      const bundle = await read('/bundle', 128 * 1024 * 1024);
      const patch = await read('/patch', 128 * 1024 * 1024);
      return await persistRemoteCandidate(this.config.dataDir, session.id, manifest, bundle, patch);
    } catch { return unavailableCandidate('capture_failed'); }
  }

  /**
   * Takes back a pull-transport workspace that kept working while the workbench restarted. Its OpenCode credentials
   * come from the workspace's own Secret, and its worker must reconnect to the relay with the credential it holds.
   */
  async reattach(workspace: Workspace, signal: AbortSignal, withinMs: number): Promise<boolean> {
    if (workspace.metadata?.transport !== 'pull' || this.kube.transport !== 'pull') return false;
    const name = workspaceName(workspace.id);
    const pod = await this.client.request(this.path('Pod', name), 'GET', undefined, true);
    if (!pod || pod.metadata?.deletionTimestamp || ['Failed', 'Succeeded'].includes(pod.status?.phase)) return false;
    const basic = secretCredentials(await this.client.request(this.path('Secret', name), 'GET', undefined, true));
    if (!basic) return false;
    await this.relay.waitForWorker(workspace.id, signal, withinMs);
    this.passwords.set(workspace.id, basic);
    return true;
  }

  async releaseVolume(workspace: Workspace): Promise<boolean> {
    await this.dispose(workspace);
    const claim = this.path('PersistentVolumeClaim', workspaceName(workspace.id));
    const annotations = this.kube.volumeDeleteAnnotations ?? {};
    if (Object.keys(annotations).length) {
      const current = await this.client.request(claim, 'GET', undefined, true);
      if (!current) return true;
      current.metadata = { ...current.metadata, annotations: { ...(current.metadata?.annotations ?? {}), ...annotations } };
      await this.client.request(claim, 'PUT', current);
    }
    await this.client.request(claim, 'DELETE', undefined, true);
    return true;
  }

  async dispose(workspace: Workspace): Promise<void> {
    const name = workspaceName(workspace.id);
    await this.removePod(name);
    for (const kind of ['Secret', 'Service', 'NetworkPolicy']) await this.client.request(this.path(kind, name), 'DELETE', undefined, true);
    this.passwords.delete(workspace.id);
    this.tokens.delete(workspace.id);
    this.relay.unregister(workspace.id);
  }
}
