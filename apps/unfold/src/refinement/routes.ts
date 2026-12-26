import { TaskError } from '../task-providers/shared.ts';
import type { User } from '../types.ts';
import type { RefinementDesk } from './desk.ts';
import { materialLimits } from './files.ts';
import type { Refinement } from './types.ts';

/** One request to the refinement routes, as `http.ts` hands it over. */
export type RefinementRequest = { method: string; path: string; query: URLSearchParams; user: User; body: () => Promise<Record<string, unknown>>; upload: (limit: number) => Promise<Buffer> };
export type RefinementAnswer = { status: number; body: unknown; location?: string };

/** Whether a request is one of the refinement routes. */
export const isRefinementRoute = (path: string): boolean => path === '/api/refinements' || path.startsWith('/api/refinements/');

const unknownRoute = (): never => { throw new TaskError(404, 'not_found', 'There is no such address.'); };
const wrong = (message: string): never => { throw new TaskError(405, 'method', message); };

/** Serves the refinement routes. A refusal is thrown with its status and code. */
export async function refinementRoute(desk: RefinementDesk, { method, path, query, user, body, upload }: RefinementRequest): Promise<RefinementAnswer> {
  const [id, part, partId, act, ...more] = path.split('/').slice(3).map(step => { try { return decodeURIComponent(step); } catch { return step; } });
  const changed = (refinement: Refinement, status = 200): RefinementAnswer => ({ status, body: { refinement } });
  if (!id) {
    if (method === 'GET') return { status: 200, body: { refinements: desk.list(user), reads: desk.reads } };
    if (method === 'POST') { const refinement = desk.create(user, await body()); return { status: 201, body: { refinement }, location: `/api/refinements/${refinement.id}` }; }
    return wrong('List refinements with GET and start one with POST.');
  }
  if (more.length) return unknownRoute();
  if (!part) {
    if (method === 'GET') return { status: 200, body: desk.shown(user, id) };
    if (method === 'PATCH') return changed(desk.change(user, id, await body()));
    if (method === 'DELETE') { await desk.remove(user, id); return { status: 200, body: { removed: id } }; }
    return wrong('Read a refinement with GET, change it with PATCH or remove it with DELETE.');
  }
  if (part === 'sheet' && !partId) return method === 'GET' ? { status: 200, body: desk.sheet(user, id) } : wrong('Read the approved Stories with GET.');
  if (part === 'files' && !partId) {
    const name = query.get('name') ?? '';
    if (method === 'GET') { const { content, ...file } = desk.file(user, id, name); return { status: 200, body: { file: { ...file, content: file.kind === 'text' ? content.toString('utf8') : content.toString('base64') } } }; }
    if (method === 'POST') return changed(await desk.addFile(user, id, name, query.get('origin') ?? '', () => upload(materialLimits.upload)), 201);
    if (method === 'DELETE') return changed(desk.removeFile(user, id, name));
    return wrong('Read a file with GET, add one with POST or take it out with DELETE.');
  }
  if (method === 'PATCH') {
    if (part === 'stories' && partId && !act) return changed(desk.changeStory(user, id, partId, await body()));
    if (part === 'epics' && partId && !act) return changed(desk.changeEpic(user, id, partId, await body()));
  }
  if (method !== 'POST') return wrong('Use POST here.');
  if (!partId) {
    if (part === 'notes') return changed(await desk.addText(user, id, await body()), 201);
    if (part === 'read') return changed(desk.read(user, id), 202);
    if (part === 'write') return changed(desk.write(user, id, await body()), 202);
    if (part === 'stop') return changed(await desk.stop(user, id));
    if (part === 'assume') return changed(desk.assumeRest(user, id));
    if (part === 'decide') return changed(desk.decide(user, id, await body()));
    if (part === 'stories') return changed(desk.addStory(user, id, await body()), 201);
    if (part === 'epics') return changed(desk.addEpic(user, id, await body()), 201);
    return unknownRoute();
  }
  if (part === 'questions' && !act) return changed(desk.answer(user, id, partId, await body()));
  if (part === 'aside' && !act) return changed(desk.keep(user, id, partId, await body()));
  if (part === 'stories' && act === 'work') return changed(desk.started(user, id, partId, await body()));
  if (part === 'stories' && act === 'revise') return changed(desk.revise(user, id, partId, await body()), 202);
  return unknownRoute();
}
