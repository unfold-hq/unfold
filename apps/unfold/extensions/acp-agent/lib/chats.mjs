import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const keptForMs = 90 * 24 * 60 * 60 * 1000;
const chatId = /^unfold-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Whether this agent, or an earlier start of it, gave out this ACP session id for a chat. */
export function isOwnChat(id) { return chatId.test(String(id ?? '')); }

/** Where the agent keeps what each chat follows: `$XDG_STATE_HOME/unfold/acp-agent`, readable by the user only. */
export function chatFolder(env = process.env) {
  return join(env.XDG_STATE_HOME || join(env.HOME || homedir(), '.local', 'state'), 'unfold', 'acp-agent');
}

/**
 * What a chat follows, or null. An editor stops this agent when a chat is idle or interrupted and starts it again for the
 * same chat, so what the chat follows outlives the process. Only an id and the address of its Unfold are kept.
 * @returns {Promise<{ kind: 'work' | 'session', id: string } | null>}
 */
export async function followedBy(chat, url, folder = chatFolder()) {
  if (!isOwnChat(chat)) return null;
  const kept = await readFile(join(folder, chat), 'utf8').then(JSON.parse).catch(() => null);
  if (kept?.url !== url || !['work', 'session'].includes(kept.kind) || !/^[A-Za-z0-9-]{1,64}$/.test(kept.id)) return null;
  return { kind: kept.kind, id: kept.id };
}

/** Keeps, or with `followed` null forgets, what a chat follows. A chat that did not change for ninety days is forgotten too. */
export async function rememberChat(chat, url, followed, folder = chatFolder(), now = Date.now()) {
  if (!isOwnChat(chat)) return;
  await mkdir(folder, { recursive: true, mode: 0o700 });
  for (const name of (await readdir(folder)).filter(isOwnChat)) {
    const { mtimeMs } = await stat(join(folder, name)).catch(() => ({ mtimeMs: now }));
    if (now - mtimeMs > keptForMs) await rm(join(folder, name), { force: true });
  }
  if (!followed) return rm(join(folder, chat), { force: true });
  const temporary = join(folder, `${chat}.${process.pid}.tmp`);
  await writeFile(temporary, `${JSON.stringify({ url, kind: followed.kind, id: followed.id })}\n`, { mode: 0o600 });
  await rename(temporary, join(folder, chat));
}
