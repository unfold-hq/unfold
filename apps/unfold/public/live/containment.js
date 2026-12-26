import { clock } from './parts.js';

/**
 * Whether the containment panel has anything to say: a tripwire hit or a change in the Run's rules.
 * @param {object} model A `liveModel` result.
 * @returns {boolean}
 */
export function needsContainment(model) {
  return Boolean(model.guard?.signals.length || model.guard?.drift?.length);
}

/**
 * The panel's headline: what to look at first, in words a person reads at a glance.
 * @param {object} model A `liveModel` result.
 * @returns {string}
 */
export function containmentHeadline(model) {
  const { signals = [], drift = null, source = null } = model.guard ?? {};
  const high = signals.find(signal => signal.severity === 'high');
  if (source) return `Possible prompt injection at ${clock(source.at)}`;
  if (high) return `Possible break-out attempt at ${clock(high.at)}`;
  if (drift?.length) return 'Its rules changed after it started';
  return `A call crossed a tripwire at ${clock(signals[0]?.at)}`;
}
