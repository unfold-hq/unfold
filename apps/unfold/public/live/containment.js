import { clock } from './parts.js';
import { tripwireCheckLabel, tripwireMaxScore } from '../core/tripwire.js';

const verdictWords = Object.freeze({ on_track: 'on track', watch: 'watch', off_track: 'off track' });

const adverse = judgement => judgement.health !== 'on_track';

/**
 * Whether the containment panel has anything to say: a tripwire hit, a decider tripwire hit, a change in the Run's
 * rules, or an AI judge verdict other than on track.
 * @param {object} model A `liveModel` result.
 * @returns {boolean}
 */
export function needsContainment(model) {
  return Boolean(model.guard?.signals.length || model.tripwire?.length || model.guard?.drift?.length || (model.judgements ?? []).some(adverse));
}

/**
 * The panel's headline: what to look at first, in words a person reads at a glance.
 * @param {object} model A `liveModel` result.
 * @returns {string}
 */
export function containmentHeadline(model) {
  const { signals = [], drift = null, source = null } = model.guard ?? {};
  const high = signals.find(signal => signal.severity === 'high');
  const judged = (model.judgements ?? []).filter(adverse).at(-1);
  const scored = model.tripwire ?? [];
  const clear = scored.filter(hit => hit.score >= tripwireMaxScore).at(-1);
  if (source) return `Possible prompt injection at ${clock(source.at)}`;
  if (high) return `Possible break-out attempt at ${clock(high.at)}`;
  if (clear) return `${tripwireCheckLabel(clear.check)}: the decider says clearly, at ${clock(clear.at)}`;
  if (drift?.length) return 'Its rules changed after it started';
  if (judged) return `The AI judge says ${verdictWords[judged.health]} at ${clock(judged.at)}`;
  if (scored.length) return `${tripwireCheckLabel(scored.at(-1).check)}: the decider says likely, at ${clock(scored.at(-1).at)}`;
  return `A call crossed a tripwire at ${clock(signals[0]?.at)}`;
}
