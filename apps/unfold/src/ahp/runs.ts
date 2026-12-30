
type Json = Record<string, any>;


/** The URIs a client spells a session and its default chat with. */
export type Spelling = { session: string; chat: string };

const sessionUri = /^(unfold|ahp-session):\/([A-Za-z0-9_-]{1,80})$/;
const runChat = /^ahp-chat:\/\/subagent\/([A-Za-z0-9_-]{1,400})\/([^/]{1,600})$/;
const toolCallIdPattern = /^[A-Za-z0-9_.:-]{1,200}$/;

/** The chat VS Code derives for the subagent a tool call spawned: `ahp-chat://subagent/`, the session URI in unpadded base64url, and the tool call id. */
export const runChatChannel = (session: string, toolCallId: string) => `ahp-chat://subagent/${Buffer.from(session).toString('base64url')}/${encodeURIComponent(toolCallId)}`;

/** Parses a Run's chat in either session spelling into the public session id and the tool call that spawned it. */
export function parseRunChannel(uri: string): { id: string; run: string } | undefined {
  const match = runChat.exec(uri);
  if (!match) return undefined;
  const session = sessionUri.exec(Buffer.from(match[1], 'base64url').toString('utf8'));
  let toolCallId: string;
  try { toolCallId = decodeURIComponent(match[2]); } catch { return undefined; }
  return session && toolCallIdPattern.test(toolCallId) ? { id: session[2], run: toolCallId } : undefined;
}

const verdictWords: Record<string, string> = { approve: 'approved', request_changes: 'requested changes', inconclusive: 'gave no clear verdict' };

/** The content by which a tool call names the subagent chat it spawned, which VS Code opens when the call is expanded. */
export function subagentContent(session: string, toolCallId: string, role: string, description: string): Json {
  return { type: 'subagent', resource: runChatChannel(session, toolCallId), title: role, agentName: role, description };
}

/** The `_meta` that makes VS Code render a tool call as a subagent. */
export const subagentMeta = (role: string, description: string): Json => ({ toolKind: 'subagent', subagentDescription: `${role} ${description}`, subagentAgentName: role });

/** What a Role's Run does, as the subagent's description. */
export const runDescription = (mode: 'read' | 'write') => mode === 'read' ? 'reads the change and gives a verdict' : 'writes the change';

/** A reader Run's verdict as words. */
export const verdictText = (verdict: string) => verdictWords[verdict] ?? verdict;

