import type { RefinementAnswer, RefinementRequest } from '../refinement/routes.ts';
import { TaskError } from '../task-providers/shared.ts';
import type { EstimateDesk } from './desk.ts';

const ofRefinement = /^\/api\/refinements\/([^/]+)\/estimate$/, ofContract = /^\/api\/refinements\/([^/]+)\/contract$/, ofTenant = /^\/api\/estimate-rules\/([^/]+)$/;

/** The largest body a Tenant's finished work may have. */
export const finishedWorkLimit = 8 * 1024 * 1024;
export type EstimateRequest = Pick<RefinementRequest, 'method' | 'path' | 'user' | 'body'>;

/** Whether a request is about an estimate, the contract that was opened with it, or how a Tenant estimates. */
export const isEstimateRoute = (path: string): boolean => [ofRefinement, ofContract, ofTenant].some(route => route.test(path));
/** Whether a request may carry finished work, which is larger than other requests. */
export const isEstimateRulesRoute = (path: string): boolean => ofTenant.test(path);

const wrong = (message: string): never => { throw new TaskError(405, 'method', message); };
const named = (part: string) => { try { return decodeURIComponent(part); } catch { return part; } };

/** Serves the estimate routes. A refusal is thrown with its status and code. */
export async function estimateRoute(desk: EstimateDesk, { method, path, user, body }: EstimateRequest): Promise<RefinementAnswer> {
  const refinement = ofRefinement.exec(path)?.[1];
  if (refinement) {
    if (method === 'GET') return { status: 200, body: desk.shown(user, named(refinement)) };
    if (method === 'PATCH') return { status: 200, body: desk.decide(user, named(refinement), await body()) };
    return wrong('Read an estimate with GET or change what it stands on with PATCH.');
  }
  const contract = ofContract.exec(path)?.[1];
  if (contract) {
    if (method === 'POST') return { status: 200, body: desk.openedContract(user, named(contract), await body()) };
    if (method === 'DELETE') return { status: 200, body: desk.forgetContract(user, named(contract)) };
    return wrong('Keep that a contract was opened with POST or forget it with DELETE.');
  }
  const tenant = named(ofTenant.exec(path)?.[1] ?? '');
  if (method === 'GET') return { status: 200, body: { rules: desk.rules(user, tenant) } };
  if (method === 'PUT') return { status: 200, body: { rules: desk.setRules(user, tenant, await body()) } };
  if (method === 'DELETE') { desk.removeRules(user, tenant); return { status: 200, body: { removed: tenant } }; }
  return wrong('Read how estimates are made with GET, set it with PUT or remove it with DELETE.');
}
