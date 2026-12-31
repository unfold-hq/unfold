import { createHash, randomBytes } from 'node:crypto';

/** Unfold refused or failed a call: `status` is the HTTP status (0 when Unfold could not be reached), `code` Unfold's error code. */
export class UnfoldError extends Error {
  /** @param {number} status @param {string} code @param {string} message */
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** The `X-Unfold-Confirmation` value for text the person agreed to: a fresh id and the SHA-256 of the text, as unfold-mcp sends it. */
export function confirmationFor(text) {
  return `${randomBytes(12).toString('base64url')}:${createHash('sha256').update(text).digest('hex')}`;
}

/** Whether `url` is an http(s) address without credentials, query or fragment. */
export function validUrl(url) {
  return /^https?:\/\/[^\s/?#@]+(?:\/[^\s?#]*)?$/.test(String(url ?? ''));
}

/** What a person reads when something in front of Unfold answered in its place, or '' when Unfold answered itself. */
function gatewaySays(base, status, location, parsed) {
  if (status >= 300 && status < 400) {
    const target = URL.canParse(location ?? '', base) ? new URL(location, base) : null;
    const elsewhere = target && target.origin !== new URL(base).origin ? target.host : '';
    return `Unfold at ${base} did not answer: something in front of it sent the request ${elsewhere ? `to ${elsewhere}` : 'elsewhere'}. Check the address, and whether this computer needs a VPN or an access gateway's sign-in to reach it.`;
  }
  if (!parsed || (status >= 400 && !parsed.error?.code)) return status >= 500 ? `Unfold at ${base} is not available right now (HTTP ${status}).` : `The server at ${base} did not answer as Unfold does (HTTP ${status}). Check the address.`;
  return '';
}

function parsedJson(text) {
  try { return text ? JSON.parse(text) : null; } catch { return null; }
}

/**
 * Unfold's HTTP API as the person behind an editor credential, or behind the session cookie of a password sign-in. Every
 * change carries the mutation header and names this client, so Unfold's action record says where it came from. Error
 * messages never contain the credential.
 */
export class Unfold {
  /** @param {{ url: string, token?: string, cookie?: string, timeoutMs?: number, client?: string, fetch?: typeof fetch }} options */
  constructor({ url, token = '', cookie = '', timeoutMs = 20_000, client = 'unfold-acp-agent', fetch: fetcher = fetch }) {
    this.base = url.replace(/\/+$/, '');
    this.token = token;
    this.cookie = cookie;
    this.timeoutMs = timeoutMs;
    this.client = client;
    this.fetcher = fetcher;
  }

  /** The Unfold page of a Work Item. */
  workItemLink(id) { return `${this.base}/#work/${encodeURIComponent(id)}`; }

  get(path) { return this.call('GET', path); }

  /** A change, with the confirmation the person gave for it when there was one. */
  post(path, body = {}, confirmation) { return this.call('POST', path, body, confirmation); }

  async call(method, path, body, confirmation) {
    const response = await this.send(method, path, { accept: 'application/json', ...(body ? { 'content-type': 'application/json', 'x-unfold-request': '1' } : {}), ...(confirmation ? { 'x-unfold-confirmation': confirmation } : {}) }, body);
    const parsed = parsedJson(await response.text());
    this.refuse(response, parsed);
    return parsed;
  }

  /** Uploads one file, as its bytes. */
  async upload(path, bytes) {
    const response = await this.send('POST', path, { accept: 'application/json', 'content-type': 'application/octet-stream', 'x-unfold-request': '1' }, bytes);
    const parsed = parsedJson(await response.text());
    this.refuse(response, parsed);
    return parsed;
  }

  /** What a route that answers with a file gives, such as a picture: its media type and its bytes. */
  async file(path) {
    const response = await this.send('GET', path, { accept: '*/*' });
    if (!response.ok) this.refuse(response, parsedJson(await response.text()));
    return { type: response.headers.get('content-type') ?? '', bytes: Buffer.from(await response.arrayBuffer()) };
  }

  async send(method, path, headers, body) {
    const sent = { ...headers, 'x-unfold-client': this.client, ...(this.token ? { authorization: `Bearer ${this.token}` } : this.cookie ? { cookie: this.cookie } : {}) };
    try { return await this.fetcher(`${this.base}${path}`, { method, headers: sent, ...(body ? { body: body instanceof Uint8Array ? body : JSON.stringify(body) } : {}), redirect: 'manual', signal: AbortSignal.timeout(this.timeoutMs) }); }
    catch (error) {
      const name = error?.name;
      throw new UnfoldError(0, 'unreachable', name === 'TimeoutError' || name === 'AbortError' ? `Unfold did not answer within ${Math.round(this.timeoutMs / 1000)} seconds.` : `Unfold is unreachable at ${this.base}.`);
    }
  }

  /** Throws what a person reads when the answer is a refusal, or not Unfold's own. */
  refuse(response, parsed) {
    const said = parsed?.error?.message ? this.redact(String(parsed.error.message)) : '';
    const gateway = gatewaySays(this.base, response.status, response.headers.get('location'), parsed);
    if (gateway) throw new UnfoldError(response.status, response.status >= 500 ? 'unavailable' : 'not_unfold', gateway);
    if (response.status === 401) throw new UnfoldError(401, 'unauthenticated', this.token || this.cookie ? 'Unfold refused the sign-in: it expired or was signed out. Sign in again.' : 'Unfold needs a sign-in.');
    if (!response.ok) throw new UnfoldError(response.status, String(parsed?.error?.code ?? ''), said || `Unfold answered ${response.status}.`);
  }

  redact(text) { return [this.token, this.cookie].filter(Boolean).reduce((said, secret) => said.split(secret).join('[redacted]'), text); }
}
