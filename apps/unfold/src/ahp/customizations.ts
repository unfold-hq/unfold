
type Json = Record<string, any>;


export const pluginRefusal = 'Unfold does not load plugins from VS Code. A session\'s agent runs in an isolated workspace with only the tools its repository is granted through the gateway, and a plugin can bring hooks, MCP servers and their credentials, which Unfold neither reads nor forwards. Ask the workbench owner to grant the tools to the repository instead.';

export const readOnlyRefusal = 'Unfold decides a session\'s MCP servers from its repository configuration; they cannot be started, stopped, enabled or disabled from a client.';

const readOnlyActions = new Set(['session/customizationToggled', 'session/mcpServerStartRequested', 'session/mcpServerStopRequested', 'session/mcpServerBackgroundRequested']);

/** Why the host refuses a client action on a session's customizations, or undefined for any other action. */
export function customizationRefusal(actionType: unknown): string | undefined {
  return readOnlyActions.has(String(actionType)) ? readOnlyRefusal : undefined;
}

/** Why the host refuses a `root/configChanged`: VS Code's **Add Remote Plugin** sends the host's plugin list in it. */
export function rootConfigRefusal(config: unknown): string | undefined {
  const customizations = config && typeof config === 'object' ? (config as Json).customizations : undefined;
  return Array.isArray(customizations) && customizations.length ? pluginRefusal : undefined;
}

