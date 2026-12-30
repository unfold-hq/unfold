/** A skill source or MCP server a Role was given (Ploeg ADR-0199), with the skills or the tools in it. */
export type RoleOffer = { id: string; key: string; name: string; contents: string[] };
/**
 * What the Teams read says a person can choose for one Role (Ploeg ADR-0218). `round` counts from 1 and is null for a
 * Role outside the plan. `skills` and `tools` are null where the installation registers none, and absent from a Ploeg
 * that takes no agent on a Role.
 */
export type RoleFacts = { models?: string[]; model?: string; round?: number | null; writes?: boolean; maxBudgetUsd?: number; skills?: RoleOffer[] | null; tools?: RoleOffer[] | null };
/** What an agent brings to a Role (Ploeg ADR-0216 and ADR-0218). What it leaves out stays as the Role has it. `agent` is Unfold's own agent; Ploeg gives `ref` back as it got it. */
export type Brought = { harness?: string; model?: string; agent?: { ref: string; name: string }; instructions?: string; skills?: string[]; tools?: string[]; maxBudgetUsd?: number; maxMinutes?: number };
/** An agent that does the work of a Role as well, for `tasks` tasks of the Team that Ploeg counts under `ref` (Ploeg ADR-0224). */
export type TrialChoice = Brought & { ref: string; tasks: number };
/** What a person chose for one Role of a Work Item, in `whenStuck` who goes on once when that one gets stuck (Ploeg ADR-0222), and in `trial` who is tried next to it. */
export type RoleChoice = Brought & { role: string; /** That the Role runs on the computer of the person it acts for (Ploeg ADR-0232). */ runsOn?: 'own-computer'; whenStuck?: Brought; trial?: TrialChoice };
/** What the tasks with one label get instead, for the Roles it names (Ploeg ADR-0223). */
export type LabelChoice = { label: string; roles: RoleChoice[] };
/** What the tasks of a List get: `roles` for all of them, and before those the first of `byLabel` whose label a task carries. */
export type ListChoices = { roles: RoleChoice[]; byLabel: LabelChoice[] };

/** An agent people made in Unfold, with the version and the name it had when the work started. */
export type MadeAgent = { id: string; version: number; name: string };
/** What a person chose for one step of a Work Item, as Ploeg gives it back: null where the step kept what it had. `whenStuck` is the agent that goes on when this one gets stuck, `trial` the one that is tried next to it. */
export type ChosenRole = { role: string; harness: string | null; model: string | null; agent: MadeAgent | null; whenStuck?: MadeAgent; trial?: MadeAgent & { ref: string } };

/** What Ploeg gives back for the tasks with one label. */
export type ChosenLabel = { label: string; roles: ChosenRole[] };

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

const agentRef = /^(ag-[0-9a-f]{12})@([1-9]\d{0,8})$/;

function chosenAgent(value: unknown): MadeAgent | null {
  const [, id, version] = isRecord(value) && typeof value.ref === 'string' ? agentRef.exec(value.ref) ?? [] : [];
  return id && isRecord(value) && words(value.name, 80) ? { id, version: Number(version), name: words(value.name, 80) } : null;
}

/** Reads which agent a Run was started with. Nothing is there when it was none, or when Ploeg is older than its record of it. */
export function runMadeAgent(value: unknown): { agent?: MadeAgent } {
  const agent = chosenAgent(value);
  return agent ? { agent } : {};
}

function goesOn(value: unknown): Pick<ChosenRole, 'whenStuck'> {
  const whenStuck = isRecord(value) ? chosenAgent(value.agent) : null;
  return whenStuck ? { whenStuck } : {};
}

function triedAgent(value: unknown): Pick<ChosenRole, 'trial'> {
  const agent = isRecord(value) ? chosenAgent(value.agent) : null;
  return agent && isRecord(value) ? { trial: { ...agent, ref: words(value.ref, 64) } } : {};
}

/** Reads what people chose per step from a Work Item. Nothing is there when nobody chose or when Ploeg is older. */
export function chosenRoles(value: unknown): { roles?: ChosenRole[] } {
  if (!Array.isArray(value) || !value.length) return {};
  const roles = value.slice(0, 50).flatMap(entry => isRecord(entry) && typeof entry.role === 'string' && entry.role ? [{ role: words(entry.role, 100), harness: words(entry.harness, 130) || null, model: words(entry.model, 256) || null, agent: chosenAgent(entry.agent), ...goesOn(entry.whenStuck), ...triedAgent(entry.trial) }] : []);
  return roles.length ? { roles } : {};
}

/** Reads what the tasks with a label get from a binding. */
export function chosenLabels(value: unknown): ChosenLabel[] {
  return Array.isArray(value) ? value.slice(0, 50).flatMap(entry => isRecord(entry) && words(entry.label, 200) ? [{ label: words(entry.label, 200), roles: chosenRoles(entry.roles).roles ?? [] }] : []) : [];
}
