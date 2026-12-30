
type Json = Record<string, any>;

/**
 * The bounds of live command output: the characters one `tool.output` event may add, the longest unfinished line held back
 * for redaction, the output a command keeps for a snapshot, and the preview a finished tool call carries.
 */
export const liveOutputLimits = Object.freeze({ chunk: 16_384, heldLine: 4096, kept: 64_000, preview: 4000 });

/** The terminal channel of one team command: `ahp-terminal:/<session>/<command>`, the session in its public spelling. */
export const terminalChannel = (publicId: string, commandId: string) => `ahp-terminal:/${publicId}/${commandId}`;

/** Parses a terminal channel into the session's public id and the command's id. */
export function parseTerminalChannel(uri: string): { sessionId: string; commandId: string } | undefined {
  const match = /^ahp-terminal:\/([A-Za-z0-9_-]{1,80})\/(\d{1,15})$/.exec(uri);
  return match ? { sessionId: match[1], commandId: match[2] } : undefined;
}

/** The reason every client action on a terminal is refused. */
export const readOnlyTerminal = 'This terminal is a read-only record of a command the team ran in its sandbox. Unfold takes no input, resizing, clearing or renaming from a client, and never opens a shell in a sandbox.';

/** The reason `createTerminal` and `disposeTerminal` are refused on a team command's terminal. */
export const noClientTerminals = 'A team command\'s terminal belongs to its session. Unfold neither opens nor closes it for a client.';

/** The reason a client's own terminal refuses every action. */
export const noClientShell = 'This terminal starts no shell. Write in the session\'s chat to steer its team.';

/** The most terminals one connection may hold. VS Code asks for one each time it shows a session of this host. */
export const maxClientTerminals = 16;

const clientTerminalPattern = /^[a-z][a-z0-9+.-]{0,40}:\/[A-Za-z0-9_./-]{1,200}$/;
const teamNamespacePattern = /^ahp-terminal:\/[^/]*\//;

/**
 * Whether a URI a client names for a terminal of its own is one this host holds for it: any well-formed URI outside the
 * team's namespace. The team's namespace is `ahp-terminal:/<session>/<command>`, so in that scheme a client's own terminal
 * has one path segment, which is what VS Code 1.151 names (`ahp-terminal:/<uuid>`); earlier releases name `agenthost-terminal:/<uuid>`.
 */
export const clientTerminalUri = (uri: unknown): uri is string => typeof uri === 'string' && clientTerminalPattern.test(uri) && !teamNamespacePattern.test(uri);

/** What a client's own terminal shows, since it runs nothing: where the team's commands appear instead. */
export const clientTerminalNotice = [
  '\x1b[1mUnfold · read-only\x1b[0m',
  '',
  'Teams run their commands in isolated sandboxes, never on this machine.',
  'Each command appears as its own terminal on the tool call that ran it:',
  'open one from the session\'s chat to see the command and its output.',
  '',
  '\x1b[2mThis terminal starts no shell. Write in the session\'s chat to steer a team.\x1b[0m',
  '',
].join('\r\n');

/** A client's own terminal as AHP 0.9 defines it: the notice as plain output, claimed by that client, running until the client disposes it. */
export function clientTerminalState(clientId: string, name: unknown): Json {
  const title = typeof name === 'string' && name.trim() ? name.trim().slice(0, maxTitle) : 'Unfold';
  return { title, content: [{ type: 'unclassified', value: clientTerminalNotice }], lifecycle: { status: 'running' }, claim: { kind: 'client', clientId }, supportsCommandDetection: false, isPty: false };
}

const maxTitle = 120;

