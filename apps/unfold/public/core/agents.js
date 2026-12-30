import { language } from './language.js';
const names = Object.freeze({
  openhands: 'OpenHands', 'claude-code': 'Claude Code', 'claude-environment': 'Claude environment', exec: 'Command',
  'openhands-agent-server': 'OpenHands Agent Server', 'acp/openhands': 'OpenHands', 'acp/opencode': 'OpenCode', 'acp/goose': 'goose', 'acp/qwen-code': 'Qwen Code',
  'acp/pi': 'Pi', 'acp/codex': 'Codex', 'acp/hermes': 'Hermes',
});

/**
 * What people call the agent Ploeg names by its harness key (Ploeg ADR-0098), such as `claude-code` or `acp/opencode`.
 * An agent Unfold does not know keeps the name Ploeg gives it.
 * @param {string} key
 * @returns {string}
 */
export function agentName(key) { return names[key] ?? key.replace(/^acp\//, ''); }

/**
 * The agents that build a task, the first one first and each once. '' stands for the Team's own agent; every other one
 * makes a version of the task of its own.
 * @param {{ agent?: string, versions?: string[] }} chosen
 * @returns {string[]}
 */
export function buildersOf({ agent = '', versions = [] }) { return [...new Set([agent, ...versions])]; }

/**
 * What people call the agents that build a task, in one phrase such as `OpenHands and Claude Code`.
 * @param {string[]} builders
 * @param {string[]} own The names of the Team's own agents.
 * @returns {string}
 */
export function builderNames(builders, own = []) {
  return new Intl.ListFormat(language).format(builders.map(key => key ? agentName(key) : own.join(' with ') || 'the Team’s own agent'));
}

/**
 * What several harnesses on one task cost, in one sentence, with the amount where one attempt has a limit.
 * @param {number} count
 * @param {number | null} budgetUsd
 * @param {(usd: number) => string} money
 * @returns {string}
 */
export function versionsCost(count, budgetUsd, money) {
  const cost = budgetUsd === null ? `about ${count} times as much as one` : `at most ${count} × ${money(budgetUsd)} = ${money(count * budgetUsd)} for one attempt`;
  return `${count} harnesses build this, each in a pull request of its own. That costs ${cost}.`;
}

/**
 * The agent a Run worked with and its version, such as `Claude Code 2.1.296`, or '' when Ploeg did not say.
 * @param {{ harness?: string | null, harnessProfile?: string | null, harnessVersion?: string | null }} run
 * @returns {string}
 */
export function runAgent({ harness, harnessProfile, harnessVersion }) {
  if (!harness) return '';
  const version = /\d+(?:\.\d+)+[\w.+-]*/.exec(harnessVersion ?? '')?.[0];
  return [runAgentName({ harness, harnessProfile }), version].filter(Boolean).join(' ');
}

/**
 * The agent a Run worked with, without its version, or '' when Ploeg did not say.
 * @param {{ harness?: string | null, harnessProfile?: string | null }} run
 * @returns {string}
 */
export function runAgentName({ harness, harnessProfile }) { return harness ? agentName(harnessProfile ? `${harness}/${harnessProfile}` : harness) : ''; }
