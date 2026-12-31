import { changeRequest } from './change-request.js';
import { repairCauses } from './round-cause.js';
import { runProfile } from './run-profile.js';
import { outcomeOf } from './states.js';

const isAmount = value => typeof value === 'number' && Number.isFinite(value);
/** What `openAgent` is told when no agent shows what it is built from. */
export const closedAgent = 'none';

/** What an agent of a Role may do, in two words. */
export const agentTask = run => run.writes === false ? 'Only reads' : 'Changes code';

/** What a Run that ended well delivered, in the words of its forge, or '' when it said nothing. */
function delivered(run, detail) {
  if (run.outcome === 'pr_opened' || run.outcome === 'pr_updated') {
    const address = detail.item.pullRequest?.url || run.links?.at(-1);
    return `${run.outcome === 'pr_opened' ? 'Opened' : 'Updated'} the ${changeRequest(address).noun}`;
  }
  return outcomeOf(run)?.label ?? '';
}

/**
 * What an agent does or did, as a few words for its block: what its step says about itself, such as a verdict or that
 * it waits, and otherwise what it works on or delivered.
 * @param {object} step An agent step of `workSteps`.
 * @param {object} run Its Ploeg Run.
 * @param {object} detail The Work Item detail it belongs to.
 * @returns {string}
 */
export function agentDid(step, run, detail) {
  if (step.note) return step.note;
  if (run.state === 'running') return run.writes === false ? 'Reads the change' : 'Works on the code';
  return delivered(run, detail);
}

/** Every agent of the steps, oldest first, those that share the block of earlier agents too. */
const agentSteps = steps => steps.flatMap(step => step.kind === 'earlier' ? step.folded ?? [] : step.kind === 'agent' ? [step] : []);

/**
 * The agents of the steps of which Ploeg says what they are, oldest first. Empty in the demo, where no model works.
 * @param {object[]} steps The steps of `workSteps`.
 * @param {object} detail The Ploeg Work Item detail.
 * @param {{ id: string, harness?: string|null, model?: string, agents?: { key: string }[] }[]} [roles] The Roles of its Team, for an agent that waits.
 */
export function workAgents(steps, detail, roles = []) {
  if (detail.demo) return [];
  return agentSteps(steps).map(step => workAgent(step, detail, roles)).filter(agent => agent && (agent.made || agent.harness || agent.model));
}

/**
 * The agent whose build shows under the blocks: the one a person opened, otherwise the one that works or waits now,
 * otherwise the last one. Null when nobody is known, or when a person closed it.
 * @param {ReturnType<typeof workAgents>} agents
 * @param {string|null} [chosen] The Run a person opened, or `none`.
 */
export function openAgent(agents, chosen = null) {
  if (chosen === closedAgent) return null;
  return agents.find(agent => agent.runId === chosen) ?? agents.findLast(agent => agent.status === 'current') ?? agents.at(-1) ?? null;
}

/** What a click on an agent's block leaves open: that agent, or nothing when it was open already. */
export const nextOpenAgent = (runId, open) => open === runId ? closedAgent : runId;

/** The harness a Role starts with: the one a person chose for the whole task where the Role may use it, otherwise its own. */
function harnessFor(item, role) {
  const wanted = item.harness && role?.agents?.some(({ key }) => key === item.harness) ? item.harness : role?.harness;
  return wanted ?? '';
}

/** A Run that waits, with what it will start with: what a person chose for its Role, and for the rest what its Team gives that Role. Everything Ploeg already says about the Run wins. */
function planned(run, { item }, roles) {
  if (run.state !== 'pending') return run;
  const choice = item.roles?.find(({ role }) => role === run.role);
  const own = roles.find(({ id }) => id === run.role);
  const [harness, harnessProfile] = (choice?.harness ?? harnessFor(item, own)).split('/');
  const model = choice?.model ?? own?.model;
  return {
    ...run,
    ...(!run.harness && harness ? { harness, ...(harnessProfile ? { harnessProfile } : {}) } : {}),
    ...(!run.configuredModel && model ? { configuredModel: model } : {}),
    ...(!run.agent && choice?.agent ? { agent: choice.agent } : {}),
  };
}

/** Whether LiteLLM gave a Run its key. An agent that waits has none yet and gets one where the others of its task did. */
const throughGateway = (run, { runs }) => Boolean(run.keyAlias) || (run.state === 'pending' && runs.some(entry => entry.keyAlias));

/**
 * One agent of a Work Item as the page draws it: who it is, what it is built from and what it did. A part nobody
 * reported is null or empty, never guessed. `gateway` says that its calls go through LiteLLM, which a Run in a person's
 * own Claude Code does not use.
 * @param {object} step An agent step of `workSteps`.
 * @param {object} detail The Ploeg Work Item detail.
 * @param {object[]} roles The Roles of its Team, as the Teams read gives them.
 */
function workAgent(step, detail, roles) {
  const run = (detail.runs ?? []).find(entry => String(entry.id) === step.runId);
  if (!run) return null;
  const { made, harness, model } = runProfile(planned(run, detail, roles));
  const { inputTokens: read, outputTokens: written, costUsd } = run.usage ?? {};
  return {
    runId: step.runId, role: step.label, round: run.round, task: agentTask(run), did: agentDid(step, run, detail), why: repairCauses(detail).get(step.runId)?.text ?? '',
    made, harness, model, gateway: throughGateway(run, detail) && !model?.ownPlan,
    own: run.harness === 'claude-environment', usage: run.usage, harnessVersion: run.harnessVersion, harnessAgent: run.harnessAgent, ploegdVersion: run.ploegdVersion,
    equipment: run.equipment ?? null, limits: { usd: isAmount(run.authorizedUsd) && run.authorizedUsd > 0 ? run.authorizedUsd : null, seconds: run.limits?.promptSeconds ?? null },
    status: step.status, waiting: run.state === 'pending', seconds: step.seconds ?? null, startedAt: run.state === 'pending' ? null : step.startedAt, tries: step.tries ?? 1,
    tokens: isAmount(read) || isAmount(written) ? (read ?? 0) + (written ?? 0) : null, costUsd: isAmount(costUsd) ? costUsd : null,
  };
}
