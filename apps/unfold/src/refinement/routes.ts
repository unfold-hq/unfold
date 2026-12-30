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

type Handler = (desk: RefinementDesk, request: RefinementRequest, ids: string[]) => RefinementAnswer | Promise<RefinementAnswer>;

const changed = (refinement: Refinement, status = 200): RefinementAnswer => ({ status, body: { refinement } });
const named = (query: URLSearchParams) => query.get('name') ?? '';

const routes: [RegExp, Partial<Record<string, Handler>>][] = [
  [/^\/api\/refinements$/, {
    GET: (desk, { user }) => ({ status: 200, body: { refinements: desk.list(user), reads: desk.reads, readers: desk.readers } }),
    POST: async (desk, { user, body }) => { const refinement = desk.create(user, await body()); return { ...changed(refinement, 201), location: `/api/refinements/${refinement.id}` }; },
  }],
  [/^\/api\/refinements\/([^/]+)$/, {
    GET: (desk, { user }, [id]) => ({ status: 200, body: desk.shown(user, id) }),
    PATCH: async (desk, { user, body }, [id]) => changed(desk.change(user, id, await body())),
    DELETE: async (desk, { user }, [id]) => { await desk.remove(user, id); return { status: 200, body: { removed: id } }; },
  }],
  [/^\/api\/refinements\/([^/]+)\/sheet$/, { GET: (desk, { user }, [id]) => ({ status: 200, body: desk.sheet(user, id) }) }],
  [/^\/api\/refinements\/([^/]+)\/files$/, {
    GET: (desk, { user, query }, [id]) => { const { content, ...file } = desk.file(user, id, named(query)); return { status: 200, body: { file: { ...file, content: content.toString(file.kind === 'text' ? 'utf8' : 'base64') } } }; },
    POST: async (desk, { user, query, upload }, [id]) => changed(await desk.addFile(user, id, named(query), query.get('origin') ?? '', () => upload(materialLimits.upload)), 201),
    DELETE: (desk, { user, query }, [id]) => changed(desk.removeFile(user, id, named(query))),
  }],
  [/^\/api\/refinements\/([^/]+)\/notes$/, { POST: async (desk, { user, body }, [id]) => changed(await desk.addText(user, id, await body()), 201) }],
  [/^\/api\/refinements\/([^/]+)\/read$/, { POST: async (desk, { user, body }, [id]) => changed(desk.read(user, id, await body()), 202) }],
  [/^\/api\/refinements\/([^/]+)\/again$/, { POST: async (desk, { user, body }, [id]) => { const refinement = desk.again(user, id, await body()); return { ...changed(refinement, 202), location: `/api/refinements/${refinement.id}` }; } }],
  [/^\/api\/refinements\/([^/]+)\/write$/, { POST: async (desk, { user, body }, [id]) => changed(desk.write(user, id, await body()), 202) }],
  [/^\/api\/refinements\/([^/]+)\/refresh$/, { POST: (desk, { user }, [id]) => changed(desk.refresh(user, id), 202) }],
  [/^\/api\/refinements\/([^/]+)\/stop$/, { POST: async (desk, { user }, [id]) => changed(await desk.stop(user, id)) }],
  [/^\/api\/refinements\/([^/]+)\/seen$/, { POST: (desk, { user }, [id]) => { desk.seen(user, id); return { status: 200, body: { seen: id } }; } }],
  [/^\/api\/refinements\/([^/]+)\/assume$/, { POST: async (desk, { user, body }, [id]) => changed(desk.assumeRest(user, id, await body())) }],
  [/^\/api\/refinements\/([^/]+)\/decide$/, { POST: async (desk, { user, body }, [id]) => changed(desk.decide(user, id, await body())) }],
  [/^\/api\/refinements\/([^/]+)\/questions\/([^/]+)$/, { POST: async (desk, { user, body }, [id, question]) => changed(desk.answer(user, id, question, await body())) }],
  [/^\/api\/refinements\/([^/]+)\/aside\/([^/]+)$/, { POST: async (desk, { user, body }, [id, entry]) => changed(desk.keep(user, id, entry, await body())) }],
  [/^\/api\/refinements\/([^/]+)\/clashes$/, { POST: (desk, { user }, [id]) => changed(desk.changeClashes(user, id), 202) }],
  [/^\/api\/refinements\/([^/]+)\/clashes\/([^/]+)$/, { DELETE: (desk, { user }, [id, clash]) => changed(desk.leaveClash(user, id, clash)) }],
  [/^\/api\/refinements\/([^/]+)\/wishes$/, { POST: async (desk, { user, body }, [id]) => changed(desk.wish(user, id, await body()), 202) }],
  [/^\/api\/refinements\/([^/]+)\/wishes\/([^/]+)$/, {
    POST: async (desk, { user, body }, [id, wish]) => changed(desk.decideWish(user, id, wish, await body())),
    DELETE: (desk, { user }, [id, wish]) => changed(desk.removeWish(user, id, wish)),
  }],
  [/^\/api\/refinements\/([^/]+)\/wishes\/([^/]+)\/answer$/, { POST: async (desk, { user, body }, [id, wish]) => changed(desk.answerWish(user, id, wish, await body()), 202) }],
  [/^\/api\/refinements\/([^/]+)\/essence$/, { PATCH: async (desk, { user, body }, [id]) => changed(desk.changeEssence(user, id, await body())) }],
  [/^\/api\/refinements\/([^/]+)\/epics$/, { POST: async (desk, { user, body }, [id]) => changed(desk.addEpic(user, id, await body()), 201) }],
  [/^\/api\/refinements\/([^/]+)\/epics\/([^/]+)$/, { PATCH: async (desk, { user, body }, [id, epic]) => changed(desk.changeEpic(user, id, epic, await body())) }],
  [/^\/api\/refinements\/([^/]+)\/stories$/, { POST: async (desk, { user, body }, [id]) => changed(desk.addStory(user, id, await body()), 201) }],
  [/^\/api\/refinements\/([^/]+)\/stories\/([^/]+)$/, { PATCH: async (desk, { user, body }, [id, story]) => changed(desk.changeStory(user, id, story, await body())) }],
  [/^\/api\/refinements\/([^/]+)\/stories\/([^/]+)\/revise$/, { POST: async (desk, { user, body }, [id, story]) => changed(desk.revise(user, id, story, await body()), 202) }],
  [/^\/api\/refinements\/([^/]+)\/stories\/([^/]+)\/change$/, { DELETE: (desk, { user }, [id, story]) => changed(desk.putBack(user, id, story)) }],
  [/^\/api\/refinements\/([^/]+)\/stories\/([^/]+)\/work$/, { POST: async (desk, { user, body }, [id, story]) => changed(desk.started(user, id, story, await body())) }],
];

/** A part of an address as it was meant, or as it stands when it is no valid encoding. */
export const decoded = (part: string) => { try { return decodeURIComponent(part); } catch { return part; } };

/** Serves the refinement routes. A refusal is thrown with its status and code. */
export async function refinementRoute(desk: RefinementDesk, request: RefinementRequest): Promise<RefinementAnswer> {
  for (const [pattern, handlers] of routes) {
    const found = pattern.exec(request.path);
    if (!found) continue;
    const handler = handlers[request.method];
    if (!handler) throw new TaskError(405, 'method', `Use ${Object.keys(handlers).join(', ')} here.`);
    return handler(desk, request, found.slice(1).map(decoded));
  }
  throw new TaskError(404, 'not_found', 'There is no such address.');
}
