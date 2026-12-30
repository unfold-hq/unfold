const skillSources = ['ploeg', 'registry', 'plugin', 'repository'] as const;
const toolSources = ['registry', 'gateway'] as const;

/** A skill an agent was given. `from` names the skill source, plugin or folder it came from. */
export type EquippedSkill = { name: string; source: typeof skillSources[number]; from?: string };
export type EquippedTool = { name: string; source: typeof toolSources[number] };
export type EquippedPlugin = { name: string; version?: string };
/**
 * What a Run's agent was given to work with when its prompt started (Ploeg ADR-0225): offered, never proven used.
 * `omitted` counts what did not fit in Ploeg's record.
 */
export type RunEquipment = { skills: EquippedSkill[]; tools: EquippedTool[]; plugins: EquippedPlugin[]; instructions: string[]; omitted: number };

const most = { skills: 200, tools: 100, plugins: 50, instructions: 200 };
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const word = (value: unknown) => typeof value === 'string' && value.length <= 256 && !value.includes('\0') ? value.trim() : '';
const list = (value: unknown, limit: number): unknown[] => Array.isArray(value) ? value.slice(0, limit) : [];
const oneOf = <T extends string>(value: unknown, allowed: readonly T[]) => allowed.find(entry => entry === value);

function skill(value: unknown): EquippedSkill[] {
  if (!isRecord(value)) return [];
  const name = word(value.name), source = oneOf(value.source, skillSources), from = word(value.from);
  return name && source ? [{ name, source, ...(from ? { from } : {}) }] : [];
}

function tool(value: unknown): EquippedTool[] {
  if (!isRecord(value)) return [];
  const name = word(value.name), source = oneOf(value.source, toolSources);
  return name && source ? [{ name, source }] : [];
}

function plugin(value: unknown): EquippedPlugin[] {
  if (!isRecord(value)) return [];
  const name = word(value.name), version = word(value.version);
  return name ? [{ name, ...(version ? { version } : {}) }] : [];
}

/** Reads what a Run's agent was given. Nothing is there when Ploeg does not say, as for a Run from before it kept this. */
export function runEquipment(value: unknown): { equipment?: RunEquipment } {
  if (!isRecord(value)) return {};
  return {
    equipment: {
      skills: list(value.skills, most.skills).flatMap(skill),
      tools: list(value.tools, most.tools).flatMap(tool),
      plugins: list(value.plugins, most.plugins).flatMap(plugin),
      instructions: list(value.instructions, most.instructions).map(word).filter(Boolean),
      omitted: Number.isSafeInteger(value.omitted) && (value.omitted as number) > 0 ? value.omitted as number : 0,
    },
  };
}
