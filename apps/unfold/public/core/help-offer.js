const savedKey = 'unfold.help';
const ignoredLimit = 3;

/**
 * What this browser remembers about offering help. `opened` is whether the person ever opened Help, `day` the last day
 * it was offered, `ignored` how often in a row they let the offer pass and `off` whether they closed one.
 * @typedef {{ opened: boolean, day: string, ignored: number, off: boolean }} OfferMemory
 */

/** @type {OfferMemory} */
const nothing = Object.freeze({ opened: false, day: '', ignored: 0, off: false });

/** Reads the memory from what was stored; anything that is not a memory counts as none. */
export function offerMemory(stored) {
  let saved;
  try { saved = JSON.parse(stored ?? 'null'); } catch { return nothing; }
  if (!saved || typeof saved !== 'object') return nothing;
  return { opened: saved.opened === true, day: typeof saved.day === 'string' ? saved.day : '', ignored: Number.isSafeInteger(saved.ignored) ? saved.ignored : 0, off: saved.off === true };
}

/**
 * Whether Help may offer itself, once a day at most, never again after the person closed an offer or let three pass.
 * `new` is for somebody who never saw Unfold before and lands on a page other than Now, as from a message. `stuck` is for
 * somebody who keeps pressing something that does nothing or goes back and forth.
 * @param {'new' | 'stuck'} kind
 * @param {OfferMemory} memory
 * @param {{ today: string, firstVisit: boolean }} moment
 */
export function mayOffer(kind, memory, { today, firstVisit }) {
  if (memory.off || memory.day === today || memory.ignored >= ignoredLimit) return false;
  return kind === 'stuck' || (firstVisit && !memory.opened);
}

/** The memory after an offer was shown: passed by, until {@link afterOpened} says otherwise. */
export const afterOffered = (memory, today) => ({ ...memory, day: today, ignored: memory.ignored + 1 });

/** The memory after the person opened Help. */
export const afterOpened = memory => ({ ...memory, opened: true, ignored: 0 });

/** The memory after the person closed an offer. */
export const afterClosed = memory => ({ ...memory, off: true });

/** The memory of this browser. */
export function readOfferMemory() {
  try { return offerMemory(localStorage.getItem(savedKey)); } catch { return nothing; }
}

/** Stores the memory of this browser; without storage it lasts for this page only. */
export function keepOfferMemory(memory) {
  try { localStorage.setItem(savedKey, JSON.stringify(memory)); } catch { return; }
}
