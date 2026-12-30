import { tripwireCheckLabel, tripwireChecks } from './tripwire.js';
import { workKindMeta, workKinds } from './work-kind.js';

/**
 * The checks the decider answers about what an agent writes (RFC-0009), each a score from 0 (no) to 3 (clearly yes)
 * asked of one thought or message, with the words Unfold shows and what a hit may do: `show` puts it on the Work Item
 * page, and at `raiseScore` raises the Run's health to Watch; `record` only stores it. `needs_you` is the owner's
 * choice for `already_done` (2026-10-18); until Unfold lists check hits in Needs you it acts as `show`.
 * @type {ReadonlyArray<{ key: string, label: string, question: string, of: 'message', authority: 'record'|'show'|'needs_you', reason: string }>}
 */
export const progressChecks = Object.freeze([
  Object.freeze({ key: 'already_done', label: 'Thinks it is already done', question: 'Does the agent say that somebody else had already done what the Work Item asks for? What it made itself, an earlier round or review of this same Work Item, its own branch or pull request, and existing code it only uses do not count.', of: 'message', authority: 'needs_you', reason: 'the agent thinks the work may already be done' }),
  Object.freeze({ key: 'asks_for_help', label: 'Asks for a person', question: 'Does the agent say that it cannot finish the Work Item until a person decides something or gives it something? A tool, a check or a place it cannot use but works around, or leaves to the checks on its pull request, does not count.', of: 'message', authority: 'show', reason: 'the agent says it is blocked or needs a person' }),
  Object.freeze({ key: 'off_brief', label: 'Off the brief', question: 'Does the agent say that it is changing, or will change, something the Work Item does not ask for? What it only notices, reports or leaves alone does not count, nor do tests, docs and small steps that the change needs.', of: 'message', authority: 'show', reason: 'the agent describes work the Work Item does not ask for' }),
]);

const progressByKey = new Map(progressChecks.map(check => [check.key, check]));

/** The score at which a shown progress hit raises the Run's health to Watch; hits from 2 are listed either way. */
export const raiseScore = 3;

/**
 * The hits that count for a Run: a shown check at `raiseScore` that nobody marked wrong. Once the Work Item's own agents
 * changed something, `already_done` no longer counts, because from then on "it is there and it works" is about that.
 * @param {ReadonlyArray<{ check: string, score: number, at: string, verdict?: string|null }>|null} hits
 * @param {number|null} [ownWorkFrom] From when that change is there (`runWork`), in milliseconds; null while there is none.
 */
export function countingHits(hits, ownWorkFrom = null) {
  const own = hit => hit.check === 'already_done' && ownWorkFrom !== null && Date.parse(hit.at) >= ownWorkFrom;
  return (hits ?? []).filter(hit => progressCheck(hit?.check) && progressCheck(hit.check).authority !== 'record' && hit.verdict !== 'wrong' && hit.score >= raiseScore && !own(hit));
}

/** Whether a check key is one of the progress checks rather than a tripwire check. */
export function isProgressCheck(key) { return progressByKey.has(key); }

/** The progress check with this key, or null. */
export function progressCheck(key) { return progressByKey.get(key) ?? null; }

/** The words of any check the decider answers: a progress check's label, otherwise the tripwire's. */
export function checkLabel(key) { return progressByKey.get(key)?.label ?? tripwireCheckLabel(key); }

/** Every check key the decider can answer, tripwire first. */
export const deciderCheckKeys = Object.freeze([...tripwireChecks.map(check => check.key), ...progressChecks.map(check => check.key)]);

/** The Work Kinds the decider may guess: Repair and Review come from the Run's Round and Role, never from a guess. */
export const guessableKinds = Object.freeze(workKinds.filter(entry => !['repair', 'review'].includes(entry.key)));

/** The Work Kind guess as decider questions, one per guessable kind, each keyed `kind_<kind>`. */
export function kindQuestions() {
  return guessableKinds.map(entry => ({ key: `kind_${entry.key}`, question: `Is this work mainly ${entry.label.toLowerCase()} work, whose result is ${entry.result}?` }));
}

/** The lowest score a Work Kind guess must reach to be used. */
export const kindGuessScore = 2;

/**
 * The Work Kind a decider's scores point at: the single highest-scoring kind at `kindGuessScore` or more. A tie at
 * the top is no guess, so the Run stays Feature by default.
 * @param {Record<string, number>} scores
 * @returns {{ kind: string, score: number } | null}
 */
export function kindFromScores(scores) {
  const ranked = guessableKinds.map(entry => ({ kind: entry.key, score: scores?.[`kind_${entry.key}`] ?? 0 })).sort((a, b) => b.score - a.score);
  const [top, next] = ranked;
  if (!top || top.score < kindGuessScore || (next && next.score === top.score)) return null;
  return { kind: workKindMeta(top.kind).key, score: top.score };
}
