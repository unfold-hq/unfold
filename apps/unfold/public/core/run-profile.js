import { agentName, runAgent } from './agents.js';
import { modelName } from './format.js';

const ownClaude = 'claude-environment', ownComputer = 'own-computer';
const claudeModel = /^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d{1,2}))?(?:$|-(?!\d)|-\d{8}$)/;
const capital = text => `${text[0].toUpperCase()}${text.slice(1)}`;

let known = [];

/**
 * Sets what people call the gateway's models and where each runs, from the bootstrap's `knownModels` (`ploeg.models` in
 * the configuration).
 * @param {{ names: string[], label: string, runsOn: string, ownHardware: boolean }[]} list
 */
export function setKnownModels(list) {
  known = (Array.isArray(list) ? list : []).filter(entry => entry && Array.isArray(entry.names) && typeof entry.label === 'string' && typeof entry.runsOn === 'string');
}

function entryOf(name) {
  return known.find(entry => entry.names.includes(name)) ?? known.find(entry => entry.names.some(each => modelName(each) === modelName(name))) ?? null;
}

/**
 * What people call a gateway model: the configured label, `Claude Opus 5.5` for an Anthropic name, or the name without
 * its gateway path.
 * @param {string} name
 * @returns {string}
 */
export function modelLabel(name) {
  const entry = entryOf(name);
  if (entry) return entry.label;
  const short = modelName(name);
  const claude = claudeModel.exec(short);
  return claude ? `Claude ${capital(claude[1])} ${[claude[2], claude[3]].filter(Boolean).join('.')}` : short;
}

/**
 * Where a gateway model runs as the configuration says it, or null for a model it does not name.
 * @param {string} name
 * @returns {{ runsOn: string, ownHardware: boolean } | null}
 */
export function modelPlace(name) {
  const entry = entryOf(name);
  return entry ? { runsOn: entry.runsOn, ownHardware: entry.ownHardware } : null;
}

/** The models that answered a Run. A call the gateway refused is recorded too, without a token, and no model saw that one. */
function answeredBy({ usage }) {
  return usage && usage.inputTokens === 0 && usage.outputTokens === 0 ? [] : usage?.models ?? [];
}

function modelOf(run) {
  if (run.harness === ownComputer) return null;
  if (run.harness === ownClaude) return { name: 'Claude', gatewayName: '', insteadOf: '', runsOn: 'Anthropic', ownHardware: false, ownPlan: true };
  const answered = answeredBy(run);
  const set = run.insteadOf ?? run.configuredModel ?? run.reservedModels?.[0] ?? '';
  const other = run.insteadOf ? answered.find(name => modelLabel(name) !== modelLabel(run.insteadOf)) : undefined;
  const used = other ?? (set && entryOf(set) ? set : answered[0] ?? set);
  if (!used) return null;
  const entry = entryOf(used);
  return { name: modelLabel(used), gatewayName: other ?? (set || used), insteadOf: other ? modelLabel(run.insteadOf) : '', runsOn: entry?.runsOn ?? '', ownHardware: entry ? entry.ownHardware : null, ownPlan: false };
}

function harnessOf(run) {
  if (!run.harness) return null;
  const name = run.harness === ownClaude ? 'Claude Code' : agentName(run.harnessProfile ? `${run.harness}/${run.harnessProfile}` : run.harness);
  const version = runAgent(run).match(/\s(\d+(?:\.\d+)+[\w.+-]*)$/)?.[1] ?? '';
  return { name, version };
}

/**
 * Who did a Run: the agent people made for it, the harness, the model it thinks with and the machine that model runs on. A part Ploeg did not report is
 * null, never guessed. A Run in a person's own Claude Code uses the model that person chose on their own plan, so the
 * gateway model its Role names is left out.
 * @param {{ harness?: string|null, harnessProfile?: string|null, harnessVersion?: string|null, configuredModel?: string, insteadOf?: string, reservedModels?: string[], usage?: { inputTokens?: number|null, outputTokens?: number|null, models?: string[] }|null, agent?: { id: string, version: number, name: string } }} run
 * @returns {{ made: { id: string, version: number, name: string }|null, harness: { name: string, version: string }|null, model: { name: string, gatewayName: string, insteadOf: string, runsOn: string, ownHardware: boolean|null, ownPlan: boolean }|null }}
 */
export function runProfile(run) { return { made: run.agent ?? null, harness: harnessOf(run), model: modelOf(run) }; }

/**
 * The harness of a Run and its version in one line, such as `OpenCode 1.19.6`, or '' when Ploeg did not say.
 * @param {object} run
 * @returns {string}
 */
export function harnessWords(run) {
  const harness = harnessOf(run);
  return harness ? [harness.name, harness.version].filter(Boolean).join(' ') : '';
}

/**
 * A profile in one line, such as `Careful reviewer · OpenHands · Qwen4 35B · DGX Spark`, or '' when nothing is known.
 * @param {object} run
 * @returns {string}
 */
export function profileWords(run) {
  const { made, harness, model } = runProfile(run);
  return [made?.name, harness?.name, model?.name, model?.runsOn].filter(Boolean).join(' · ');
}

/**
 * The Runs of a Work Item that started, together per agent, harness, model and machine: the one at work first, then the one that
 * worked last. Each holds what its Runs took and the Roles they had. Tokens and cost are null when no Run reported them.
 * @param {object[]} runs Runs of a `liveModel`, oldest first, each with its `profile`.
 * @returns {object[]}
 */
export function lineups(runs) {
  const found = new Map();
  for (const run of runs) {
    if (run.startedAt === null || (!run.profile?.made && !run.profile?.harness && !run.profile?.model)) continue;
    const { made, harness, model } = run.profile;
    const key = JSON.stringify([made?.id, harness?.name, model?.name, model?.runsOn, model?.insteadOf]);
    const lineup = found.get(key) ?? { roles: new Map(), seconds: 0, tokens: null, costUsd: null };
    const role = lineup.roles.get(run.role) ?? { role: run.role, runs: 0, seconds: 0, startedAt: null };
    lineup.roles.set(run.role, { ...role, runs: role.runs + 1, seconds: role.seconds + run.seconds, startedAt: run.state === 'running' ? run.startedAt : role.startedAt });
    const read = run.tokensIn === null && run.tokensOut === null ? null : (run.tokensIn ?? 0) + (run.tokensOut ?? 0);
    found.set(key, {
      ...lineup, made, harness: harness?.version || !lineup.harness ? harness : lineup.harness, model, seconds: lineup.seconds + run.seconds, lastAt: run.startedAt,
      working: Boolean(lineup.working) || run.state === 'running',
      tokens: read === null ? lineup.tokens : (lineup.tokens ?? 0) + read, costUsd: run.costUsd === null ? lineup.costUsd : (lineup.costUsd ?? 0) + run.costUsd,
    });
  }
  return [...found.values()].map(lineup => ({ ...lineup, roles: [...lineup.roles.values()] })).sort((a, b) => Number(b.working) - Number(a.working) || b.lastAt - a.lastAt);
}
