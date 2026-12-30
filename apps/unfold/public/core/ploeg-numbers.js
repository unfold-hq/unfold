const size = 10n ** 12n;
const number = id => { try { return BigInt(id); } catch { return null; } };

/** Which connected Ploeg an id is from: 0 for the first, and for anything that is no number (`src/ploeg-ids.ts`). */
export const placeOf = id => Number((number(id) ?? 0n) / size);

/** The newest or, with `lowest`, the oldest id of each Ploeg among `ids`, by place. */
export function idByPlace(ids, { lowest = false } = {}) {
  const found = new Map();
  for (const id of ids) {
    const value = number(id);
    if (value === null) continue;
    const place = placeOf(id), held = found.get(place);
    if (held === undefined || (lowest ? value < held : value > held)) found.set(place, value);
  }
  return found;
}

/** Whether an id is newer than the newest one known of its own Ploeg. */
export const isNewer = (id, known) => BigInt(id) > (known.get(placeOf(id)) ?? -1n);

/**
 * Puts the newest row first. Within one Ploeg the id says which is newer; between two only the moment does, so a list
 * that spans several goes by `momentOf`.
 */
export function newestFirst(rows, momentOf) {
  const byId = (a, b) => { const x = number(a.id), y = number(b.id); return x === null || y === null || x === y ? 0 : x < y ? 1 : -1; };
  const moment = row => { const at = Date.parse(momentOf(row) ?? ''); return Number.isNaN(at) ? Infinity : at; };
  const several = idByPlace(rows.map(row => row.id)).size > 1;
  return several ? (a, b) => { const x = moment(a), y = moment(b); return x === y ? byId(a, b) : x < y ? 1 : -1; } : byId;
}

/** The cursor before which a list has everything it shows now, for each Ploeg in it (`src/ploeg-cursor.ts`). */
export function cursorAbove(ids) {
  const tops = [...idByPlace(ids)].sort(([a], [b]) => a - b);
  if (!tops.length) return null;
  if (tops.length === 1 && tops[0][0] === 0) return String(tops[0][1] + 1n);
  return tops.map(([place, id]) => `${place}:${id + 1n}`).join(',');
}

const longNumber = /(?<![\d.-])([1-9]\d?)000(\d{9})(?![\d.])/g;
/**
 * A text with each number of another Ploeg's work as people read it: `2-109` is number 109 in the second Ploeg. The
 * first Ploeg's numbers are what they are.
 */
export const readableNumbers = text => text.replace(longNumber, (all, place, own) => Number(own) ? `${Number(place) + 1}-${Number(own)}` : all);

/** The id behind a number as people read and type it: `109`, `#109` or `2-109`; null for anything else. */
export function typedNumber(text) {
  const [, place, own] = /^#?(?:([2-9]|[1-9]\d)-)?([1-9]\d{0,8})$/.exec(String(text ?? '').trim()) ?? [];
  if (!own) return null;
  return String(BigInt(place ? Number(place) - 1 : 0) * size + BigInt(own));
}

const left = 'textarea, input, [contenteditable], [data-exact-numbers]';
const shownIn = ['title', 'aria-label'];
function shorten(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    if (node.parentElement?.closest(left)) return;
    const text = readableNumbers(node.data);
    if (text !== node.data) node.data = text;
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE || node.matches(left)) return;
  for (const name of shownIn) { const value = node.getAttribute(name); if (value) { const text = readableNumbers(value); if (text !== value) node.setAttribute(name, text); } }
  for (const child of node.childNodes) shorten(child);
}

/** Keeps every number on the page readable while Unfold is connected to more than one Ploeg. Links and fields keep the whole id. */
export function watchNumbers(root = document.documentElement) {
  shorten(root);
  const observer = new MutationObserver(changes => { for (const change of changes) { if (change.type === 'childList') for (const node of change.addedNodes) shorten(node); else shorten(change.target); } });
  observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: shownIn });
  return observer;
}

let watching;
/** Starts {@link watchNumbers} once, for as long as this page is open. */
export function keepNumbersReadable() { watching ??= watchNumbers(); }
