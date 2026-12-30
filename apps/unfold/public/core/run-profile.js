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
  const key = run.harnessProfile ? `${run.harness}/${run.harnessProfile}` : run.harness;
  const name = run.harness === ownClaude ? 'Claude Code' : agentName(key);
  const version = runAgent(run).match(/\s(\d+(?:\.\d+)+[\w.+-]*)$/)?.[1] ?? '';
  return { key, name, version };
}

/**
 * Who did a Run: the agent people made for it, the harness, the model it thinks with and the machine that model runs on. A part Ploeg did not report is
 * null, never guessed. A Run in a person's own Claude Code uses the model that person chose on their own plan, so the
 * gateway model its Role names is left out.
 * @param {{ harness?: string|null, harnessProfile?: string|null, harnessVersion?: string|null, configuredModel?: string, insteadOf?: string, reservedModels?: string[], usage?: { inputTokens?: number|null, outputTokens?: number|null, models?: string[] }|null, agent?: { id: string, version: number, name: string } }} run
 * @returns {{ made: { id: string, version: number, name: string }|null, harness: { key: string, name: string, version: string }|null, model: { name: string, gatewayName: string, insteadOf: string, runsOn: string, ownHardware: boolean|null, ownPlan: boolean }|null }}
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
