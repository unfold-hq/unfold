import { request as plainRequest, type IncomingHttpHeaders, type IncomingMessage, type OutgoingHttpHeaders, type ServerResponse } from 'node:http';
import { request as tlsRequest } from 'node:https';
import { relayPath, ticketForm } from './own-computer.ts';

const ticketHeader = 'x-ploeg-computer-ticket';
const families = new Set(['ploegd', 'forge', 'model', 'mcp']);
/** A model can think this long before the next word of its answer. */
const silenceMs = 30 * 60_000;
const openAtOnce = 512;
const ofThisHop = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'expect', 'host']);
const ofUnfold = /^(?:cookie|set-cookie|forwarded|x-forwarded-.*|x-real-ip|x-unfold-.*)$/;
const climbs = /(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i;

function passed(headers: IncomingHttpHeaders): OutgoingHttpHeaders {
  const named = new Set(String(headers.connection ?? '').toLowerCase().split(',').map(name => name.trim()));
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !ofThisHop.has(name) && !named.has(name) && !ofUnfold.test(name)));
}

type Door = { place: number; path: string };
/** The Ploeg a relay's address is for, with the family and the rest as it was sent, or null for one the gateway has no door for. */
function doorOf(sent: string): Door | null {
  const [, place, rest = ''] = /^(?:\/ploeg-([1-9][0-9]{0,5}))?(\/.*)$/.exec(sent.slice(relayPath.length)) ?? [];
  const [path = ''] = rest.split('?', 1), parts = path.split('/');
  return families.has(parts[1] ?? '') && parts.length > 2 && !climbs.test(path) ? { place: Number(place ?? 0), path: rest } : null;
}

/**
 * Passes the requests of a sandbox on a person's computer to the computer listener of Ploeg's credential gateway, byte
 * for byte in both directions (Ploeg ADR-0232). It has no sign-in: the gateway knows the Run by the ticket, refuses a
 * request without a live one, and holds it to what the same Run may do on the cluster. No cookie of Unfold goes along.
 */
export class ComputerRelay {
  private readonly gatewayOf: (place: number) => string | undefined;
  private open = 0;

  constructor(gatewayOf: (place: number) => string | undefined) { this.gatewayOf = gatewayOf; }

  /** Whether a request is for the relay. */
  handles(req: IncomingMessage): boolean { return String(req.url).startsWith(`${relayPath}/`); }

  /** Serves one request, and settles when its answer is through or was cut off. */
  async serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const door = doorOf(String(req.url));
    const gateway = door && this.gatewayOf(door.place);
    if (!gateway) return refuse(res, 404, 'relay_not_found', 'Nothing is served here.');
    if (!ticketForm.test(String(req.headers[ticketHeader] ?? ''))) return refuse(res, 401, 'relay_ticket', 'This address takes the ticket of a Run on a person’s own computer.');
    if (this.open >= openAtOnce) return refuse(res, 503, 'relay_busy', 'Too many requests are open. Try again.');
    this.open += 1;
    try { await this.pass(new URL(gateway), door.path, req, res); }
    catch { if (res.headersSent) res.destroy(); else refuse(res, 400, 'relay_request', 'This request cannot be passed on.'); }
    finally { this.open -= 1; }
  }

  private pass(gateway: URL, door: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
    return new Promise(resolve => {
      const ask = gateway.protocol === 'https:' ? tlsRequest : plainRequest;
      const asked = ask({ protocol: gateway.protocol, hostname: gateway.hostname.replace(/^\[|\]$/g, ''), port: gateway.port, method: req.method, path: door, headers: { ...passed(req.headers), host: gateway.host }, timeout: silenceMs });
      const cutOff = (status: number, code: string, message: string) => {
        asked.destroy();
        if (res.headersSent) res.destroy(); else refuse(res, status, code, message);
        resolve();
      };
      asked.once('response', answer => {
        res.writeHead(answer.statusCode ?? 502, { ...passed(answer.headers), 'x-accel-buffering': 'no', 'x-content-type-options': 'nosniff' });
        res.flushHeaders();
        answer.once('error', () => cutOff(502, 'relay_failed', 'The credential gateway broke off.'));
        answer.pipe(res);
      });
      asked.once('timeout', () => cutOff(504, 'relay_timeout', 'The credential gateway did not answer.'));
      asked.once('error', () => cutOff(502, 'relay_failed', 'The credential gateway cannot be reached.'));
      res.once('close', () => { asked.destroy(); resolve(); });
      req.once('error', () => asked.destroy());
      req.pipe(asked);
    });
  }
}

function refuse(res: ServerResponse, status: number, code: string, message: string): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).end(JSON.stringify({ error: { code, message } }));
}
