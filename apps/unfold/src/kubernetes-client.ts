import { readFile } from 'node:fs/promises';
import { request as httpsRequest } from 'node:https';

const maxResponseBytes = 4 * 1024 * 1024;
const serviceAccount = '/var/run/secrets/kubernetes.io/serviceaccount';

export type KubernetesApiConfig = { apiUrl?: string; tokenFile?: string; caFile?: string };

/** Asks the Kubernetes API as the pod's own service account. */
export class KubernetesClient {
  readonly config: KubernetesApiConfig;

  constructor(config: KubernetesApiConfig) { this.config = config; }

  private async endpoint(path: string): Promise<{ url: URL; token: string; ca: Buffer }> {
    const origin = this.config.apiUrl ?? `https://${process.env.KUBERNETES_SERVICE_HOST ?? 'kubernetes.default.svc'}:${process.env.KUBERNETES_SERVICE_PORT_HTTPS ?? '443'}`;
    const url = new URL(path, origin);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Kubernetes API requires HTTPS');
    const [token, ca] = await Promise.all([readFile(this.config.tokenFile ?? `${serviceAccount}/token`, 'utf8'), readFile(this.config.caFile ?? `${serviceAccount}/ca.crt`)]);
    return { url, token: token.trim(), ca };
  }

  /** The JSON the API answers, or undefined for a missing object when `allowMissing`; any other refusal throws with its status alone, because a message can quote a Secret. */
  async request(path: string, method = 'GET', body?: unknown, allowMissing = false): Promise<any> {
    const { url, token, ca } = await this.endpoint(path);
    const payload = body === undefined ? undefined : JSON.stringify(body);
    return new Promise((done, reject) => {
      const req = httpsRequest(url, { method, ca, headers: {
        authorization: `Bearer ${token}`, 'content-type': 'application/json',
        ...(payload === undefined ? {} : { 'content-length': Buffer.byteLength(payload) }),
      } }, response => {
        let size = 0;
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxResponseBytes) req.destroy(new Error('Kubernetes response is too large'));
          else chunks.push(chunk);
        });
        response.on('end', () => {
          if (allowMissing && response.statusCode === 404) { done(undefined); return; }
          if (!response.statusCode || response.statusCode < 200 || response.statusCode >= 300) { reject(new Error(`Kubernetes ${method} ${path.split('?')[0]} returned HTTP ${response.statusCode}`)); return; }
          try { done(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
          catch { reject(new Error('Kubernetes returned invalid JSON')); }
        });
        response.on('error', reject);
      });
      req.setTimeout(10_000, () => req.destroy(new Error('Kubernetes did not answer within 10 seconds')));
      req.on('error', reject);
      req.end(payload);
    });
  }
}
