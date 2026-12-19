import { createHash } from 'node:crypto';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';

/**
 * Where the relay for an Unfold address listens, the same for every plugin of one person: the `unfold-channel` plugin
 * keeps an identical copy in `channel/relay-socket.mjs`, because a plugin cannot import another plugin's files.
 */
export function relaySocket(url, env = process.env, platform = process.platform) {
  if (env.UNFOLD_RELAY_SOCKET) return env.UNFOLD_RELAY_SOCKET;
  const address = String(url ?? '').trim().replace(/\/+$/, '');
  const name = `unfold-relay-${createHash('sha256').update(address).digest('hex').slice(0, 16)}`;
  if (platform === 'win32') return `\\\\.\\pipe\\${name}-${userInfo().username}`;
  return join(env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'unfold-claude-code', `${name}.sock`);
}
