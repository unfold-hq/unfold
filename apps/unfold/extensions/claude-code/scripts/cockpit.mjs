import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const segment = value => encodeURIComponent(value).replace(/[.!~*'()]/g, mark => `%${mark.charCodeAt(0).toString(16).toUpperCase()}`);

function t3Environment(home) {
  try { return readFileSync(join(home, 'userdata', 'environment-id'), 'utf8').trim(); } catch { return ''; }
}

function t3Code(env, home) {
  const thread = String(env.T3CODE_THREAD_ID ?? '').trim();
  if (!thread && env.CLAUDE_CODE_ENTRYPOINT !== 't3-code' && env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE !== 'T3 Code') return null;
  const environment = thread ? t3Environment(env.T3CODE_HOME || join(home, '.t3')) : '';
  return { app: 't3-code', ...(environment ? { url: `https://app.t3.codes/threads/${segment(environment)}/${segment(thread)}` } : {}) };
}

/**
 * The cockpit the agent runs in, read from what that app puts in the environment of the agents it starts, with the
 * address that opens the thread there when the app has one; null in a plain terminal or an app Unfold does not know.
 */
export function cockpitOf(env = process.env, home = homedir()) {
  if (env.ORCA_WORKTREE_ID || env.ORCA_PANE_KEY || env.ORCA_AGENT_SESSION_ID) return { app: 'orca' };
  return t3Code(env, home);
}
