import { byteRange, contentRange } from '../lib/byte-range.ts';

export const FILM_PATH = '/media/unfold-film';

/**
 * Answers a request for a part of the film. Cloudflare's static assets always send the whole file, and
 * without partial answers a browser cannot jump to a chapter and Safari does not play the film at all.
 */
export async function filmPart(request: Request, whole: Response): Promise<Response> {
  if (whole.status !== 200) return whole;
  const headers = new Headers(whole.headers);
  headers.set('accept-ranges', 'bytes');
  const ifRange = request.headers.get('if-range');
  const stale = ifRange !== null && ifRange !== whole.headers.get('etag');
  const asked = request.method === 'GET' && !stale ? request.headers.get('range') : null;
  if (asked === null) return new Response(whole.body, { status: 200, headers });

  const film = await whole.arrayBuffer();
  const range = byteRange(asked, film.byteLength);
  if (range === undefined) return new Response(film, { status: 200, headers });
  headers.set('content-range', contentRange(range, film.byteLength));
  headers.delete('content-length');
  if (range === 'unsatisfiable') return new Response(null, { status: 416, headers });
  return new Response(film.slice(range.start, range.end + 1), { status: 206, headers });
}
