const knownClients = { 'claude-code': 'Claude Code', 'claude-ai': 'Claude', 'anthropic/claudeai': 'Claude', claude: 'Claude' };

/**
 * The app a person or their AI client used, as an Action Record names the channel: `browser`, an editor credential's
 * name with the client it names, or `mcp:<client and version>` for `unfold-mcp` over HTTPS. A client Unfold knows goes
 * by the name people know it by, without its version.
 * @param {unknown} channel
 * @returns {string}
 */
export function channelLabel(channel) {
  const text = typeof channel === 'string' ? channel.replace(/[^ -~]/g, '').trim() : '';
  if (!text) return 'an unnamed app';
  if (text === 'browser' || text.startsWith('browser (')) return 'the browser';
  if (!text.startsWith('mcp:')) return text;
  if (text === 'mcp:unnamed client') return 'an MCP client';
  const client = text.slice(4);
  return knownClients[client.replace(/ v?\d[\w.+-]*$/, '').toLowerCase()] ?? client;
}
