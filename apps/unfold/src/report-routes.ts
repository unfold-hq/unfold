import type { IncomingMessage } from 'node:http';
import { PloegError } from './ploeg.ts';
import { ReportError } from './report-error.ts';
import { type ReportContext, type ReportService, parseReport } from './reports.ts';
import { TaskError } from './tasks.ts';
import type { User } from './types.ts';

const refreshWaitMs = 2500;

export type ReportRequest = { method: string; path: string; query: URLSearchParams; user: User; req: IncomingMessage; body(): Promise<Record<string, unknown>>; filed(context: ReportContext): void };
/** A JSON answer with its status, or the PNG of a report. */
export type ReportAnswer = { status: number; body: unknown } | { png: Uint8Array };

const briefly = (work: Promise<unknown>): Promise<unknown> => Promise.race([work.catch(() => undefined), new Promise(done => setTimeout(done, refreshWaitMs).unref())]);

/** Serves the report routes: a person's own reports, and for administrators the ones no tracker took. Returns undefined for any other request. */
export async function reportRoute(reports: ReportService, request: ReportRequest): Promise<ReportAnswer | undefined> {
  const { method, path, query, user, body } = request;
  try {
    if (method === 'GET' && path === '/api/reports') {
      await briefly(reports.refresh(user));
      const mine = reports.mine(user);
      const desk = reports.deskCounts(user);
      return { status: 200, body: { reports: mine, updates: mine.filter(report => report.unread).length, ...(desk ? { desk } : {}) } };
    }
    if (method === 'POST' && path === '/api/reports') {
      const parsed = await parseReport(request.req);
      const outcome = await reports.submit(user, parsed);
      request.filed(parsed.context);
      return { status: 201, body: outcome };
    }
    if (method === 'POST' && path === '/api/reports/seen') { reports.seen(user); return { status: 200, body: { updates: 0 } }; }
    if (method === 'GET' && path === '/api/reports/similar') return { status: 200, body: { reports: reports.similar(user, (query.get('q') ?? '').slice(0, 4000), query.get('route')?.slice(0, 200) || undefined) } };
    if (method === 'GET' && path === '/api/reports/inbox') {
      await briefly(reports.refreshWork(user));
      return { status: 200, body: { reports: reports.inbox(user), target: reports.publicTarget() } };
    }
    const report = /^\/api\/reports\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\/(screenshot|replies|opened|answers|work|file))?$/.exec(path);
    if (!report) return undefined;
    const [, id, part] = report;
    if (method === 'GET' && !part) return { status: 200, body: { report: reports.detail(user, id) } };
    if (method === 'GET' && part === 'screenshot') return { png: reports.screenshot(user, id) };
    if (method !== 'POST') return undefined;
    if (part === 'replies') { const { text, reopen } = await body(); return { status: 201, body: { report: await reports.reply(user, id, text, reopen === true) } }; }
    if (part === 'opened') return { status: 200, body: { report: reports.opened(user, id) } };
    if (part === 'answers') { const { text, outcome } = await body(); return { status: 201, body: { report: reports.answer(user, id, { text, outcome }) } }; }
    if (part === 'work') return { status: 201, body: { report: await reports.startedWork(user, id, (await body()).workItemId) } };
    if (part === 'file') return { status: 201, body: await reports.fileNow(user, id) };
    return undefined;
  } catch (error) {
    if (error instanceof ReportError || error instanceof TaskError || error instanceof PloegError) return { status: error.status, body: { error: { code: error.code, message: error.message } } };
    throw error;
  }
}
