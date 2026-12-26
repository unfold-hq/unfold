/** The lowest score of a check that is stored and shown as a hit; a check scores from 0 (no) to 3 (clearly yes). */
export const tripwireHitScore = 2;
/** The highest score a check can have. */
export const tripwireMaxScore = 3;

/**
 * How a hit's score reads: "2 of 3" with an eye and the word Likely, "3 of 3" with a warning and the word Clearly.
 * Never colour alone.
 * @param {number} score
 * @returns {{ label: string, word: string, glyph: string, tone: string }}
 */
export function tripwireScoreMeta(score) {
  return score >= tripwireMaxScore ? { label: `${tripwireMaxScore} of ${tripwireMaxScore}`, word: 'Clearly', glyph: 'alert', tone: 'danger' } : { label: `${score} of ${tripwireMaxScore}`, word: 'Likely', glyph: 'eye', tone: 'attention' };
}
