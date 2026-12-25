import type { IncomingMessage } from 'node:http';

const origin = 'http://localhost';

/**
 * The address a request asks for, whatever the client sent. A path is taken as a path, so `//host/api/users` never
 * reads as `/api/users`, and a target that is no address at all reads as a page Unfold does not have.
 */
export function requestUrl(req: Pick<IncomingMessage, 'url'>): URL {
  const target = req.url || '/';
  if (target.startsWith('/')) return new URL(`${origin}${target}`);
  return URL.parse(target) ?? new URL(`${origin}/${encodeURIComponent(target)}`);
}
