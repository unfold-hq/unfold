import { COUNT_PATH } from '../config/counts.ts';
import { deleteOldCounts, handleCount, type CountEnv } from './count.ts';
import { FILM_PATH, filmPart } from './film.ts';
import { deleteExpired, handleSignup, type SignupEnv } from './signup.ts';

/** The bindings wrangler.toml gives the site's Worker. */
export type Env = SignupEnv & CountEnv;

/** The part of a Worker's execution context the scheduled job uses. */
export interface WaitUntil {
  waitUntil(promise: Promise<unknown>): void;
}

export const SIGNUP_PATH = '/api/signup';

/** Routes a request that reached the Worker: only what run_worker_first lists does, which is /api/* and the film. */
export async function route(request: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname === SIGNUP_PATH) return handleSignup(request, env);
  if (pathname === COUNT_PATH) return handleCount(request, env);
  const asset = await env.ASSETS.fetch(request);
  return pathname.startsWith(FILM_PATH) ? filmPart(request, asset) : asset;
}

/** Runs the daily retention jobs. */
export function scheduled(env: Env, context: WaitUntil): void {
  const now = new Date();
  context.waitUntil(deleteExpired(env.SIGNUPS, now));
  context.waitUntil(deleteOldCounts(env.SIGNUPS, now));
}
