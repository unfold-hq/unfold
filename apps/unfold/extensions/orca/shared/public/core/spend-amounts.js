/**
 * A Team's spend cap rounded to cents, as every hand-off confirmation states it.
 * @param {number} usd
 * @returns {number}
 */
export function capAmount(usd) { return Math.round(usd * 100) / 100; }

/**
 * What is left of a Team's spend cap rounded down to cents, so no confirmation says more is left than Ploeg reported.
 * @param {number} usd
 * @returns {number}
 */
export function capLeft(usd) { return Math.floor(usd * 100 + 1e-6) / 100; }

/**
 * When a cap's UTC period ends and the cap resets, as `2026-10-31 00:00 UTC`.
 * @param {string} iso
 * @returns {string}
 */
export function capResets(iso) { return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`; }
