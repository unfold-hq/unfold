/** A skill source or MCP server a Role was given (Ploeg ADR-0199), with the skills or the tools in it. */
export type RoleOffer = { id: string; key: string; name: string; contents: string[] };
/**
 * What the Teams read says a person can choose for one Role (Ploeg ADR-0218). `round` counts from 1 and is null for a
 * Role outside the plan. `skills` and `tools` are null where the installation registers none, and absent from a Ploeg
 * that takes no agent on a Role.
 */
export type RoleFacts = { models?: string[]; model?: string; round?: number | null; writes?: boolean; maxBudgetUsd?: number; skills?: RoleOffer[] | null; tools?: RoleOffer[] | null };
/** What a person chose for one Role of a Work Item (Ploeg ADR-0216 and ADR-0218). What it leaves out stays as the Role has it. `agent` is Unfold's own agent; Ploeg gives `ref` back as it got it. */
export type RoleChoice = { role: string; harness?: string; model?: string; agent?: { ref: string; name: string }; instructions?: string; skills?: string[]; tools?: string[]; maxBudgetUsd?: number; maxMinutes?: number };

/** The name of a model alias, as an admission may name it. */
export const modelPattern = /^[A-Za-z0-9][A-Za-z0-9._:@+-]{0,127}$/;
/** The id of a skill source or an MCP server. */
export const offerPattern = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;

const words = (value: unknown, max: number) => typeof value === 'string' ? value.slice(0, max) : '';
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function offers(value: unknown): RoleOffer[] | null {
  if (!Array.isArray(value)) return null;
  return value.slice(0, 50).flatMap(entry => {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !offerPattern.test(entry.id)) return [];
    const contents = Array.isArray(entry.contents) ? entry.contents.slice(0, 100).map(name => words(name, 128)).filter(Boolean) : [];
    return [{ id: entry.id, key: words(entry.key, 128), name: words(entry.name, 128) || words(entry.key, 128), contents }];
  });
}

/** Reads what a Role of the Teams read leaves to choose. An older Ploeg says less, and then less is there. */
export function roleFacts(role: Record<string, unknown>): RoleFacts {
  return {
    ...(Array.isArray(role.models) ? { models: role.models.slice(0, 100).filter((model): model is string => typeof model === 'string' && modelPattern.test(model)) } : {}),
    ...(typeof role.defaultModel === 'string' && role.defaultModel ? { model: words(role.defaultModel, 256) } : {}),
    ...(role.round === undefined ? {} : { round: Number.isSafeInteger(role.round) && Number(role.round) > 0 ? Number(role.round) : null }),
    ...(typeof role.writes === 'boolean' ? { writes: role.writes } : {}),
    ...(typeof role.maxBudgetUsd === 'number' && Number.isFinite(role.maxBudgetUsd) && role.maxBudgetUsd > 0 ? { maxBudgetUsd: role.maxBudgetUsd } : {}),
    ...(role.skills === undefined ? {} : { skills: offers(role.skills) }),
    ...(role.tools === undefined ? {} : { tools: offers(role.tools) }),
  };
}
