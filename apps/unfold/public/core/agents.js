const names = Object.freeze({
  openhands: 'OpenHands', 'claude-code': 'Claude Code', 'claude-environment': 'Claude environment', exec: 'Command',
  'acp/openhands': 'OpenHands', 'acp/opencode': 'OpenCode', 'acp/goose': 'goose', 'acp/qwen-code': 'Qwen Code',
});

/**
 * What people call the agent Ploeg names by its harness key (Ploeg ADR-0098), such as `claude-code` or `acp/opencode`.
 * An agent Unfold does not know keeps the name Ploeg gives it.
 * @param {string} key
 * @returns {string}
 */
export function agentName(key) { return names[key] ?? key.replace(/^acp\//, ''); }

/**
 * The agent a Run worked with and its version, such as `Claude Code 2.1.296`, or '' when Ploeg did not say.
 * @param {{ harness?: string | null, harnessProfile?: string | null, harnessVersion?: string | null }} run
 * @returns {string}
 */
export function runAgent({ harness, harnessProfile, harnessVersion }) {
  if (!harness) return '';
  const version = /\d+(?:\.\d+)+[\w.+-]*/.exec(harnessVersion ?? '')?.[0];
  return [agentName(harnessProfile ? `${harness}/${harnessProfile}` : harness), version].filter(Boolean).join(' ');
}
