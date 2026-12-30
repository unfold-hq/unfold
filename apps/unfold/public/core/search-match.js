const word = /[\p{L}\p{N}]/u;
const combining = /[\u0300-\u036f]/g;

function fold(text) {
  const source = String(text ?? '');
  let folded = '';
  const map = [];
  for (let index = 0; index < source.length; index++) {
    const part = source[index].normalize('NFD').replace(combining, '').toLowerCase();
    for (let offset = 0; offset < part.length; offset++) { folded += part[offset]; map.push(index); }
  }
  map.push(source.length);
  return { folded, map };
}

const boundary = (text, at) => at === 0 || !word.test(text[at - 1]);

function subsequence(token, text, prefer) {
  const positions = [];
  for (const char of token) {
    const last = positions.length ? positions[positions.length - 1] : -1;
    let found = -1;
    for (let at = last + 1; at < text.length; at++) {
      if (text[at] !== char) continue;
      if (found === -1) found = at;
      if (!prefer || at === last + 1 || boundary(text, at)) { found = at; break; }
    }
    if (found === -1) return null;
    positions.push(found);
  }
  const chunks = [];
  for (const at of positions) {
    const chunk = chunks[chunks.length - 1];
    if (chunk && at === chunk[1]) chunk[1] = at + 1;
    else chunks.push([at, at + 1]);
  }
  return { chunks, span: positions[positions.length - 1] - positions[0] };
}

function readable({ chunks }, text) {
  if (chunks.every(([start]) => boundary(text, start))) return true;
  return chunks.length === 2 && boundary(text, chunks[0][0]) && chunks[0][1] - chunks[0][0] >= 3;
}

function matchToken(token, text, starts = false) {
  const anchored = starts || token.length === 1;
  let best = null;
  for (let at = text.indexOf(token); at !== -1; at = text.indexOf(token, at + 1)) {
    if (anchored && !boundary(text, at)) continue;
    const score = 60 + (at === 0 ? 30 : boundary(text, at) ? 20 : 0) + (token.length === text.length ? 20 : 0) - Math.min(at, 40) * 0.25;
    if (!best || score > best.score) best = { score, ranges: [[at, at + token.length]] };
  }
  if (best || anchored || /^[0-9]+$/.test(token)) return best;
  const hit = [subsequence(token, text, true), subsequence(token, text, false)].find(candidate => candidate && readable(candidate, text));
  if (!hit) return null;
  return { score: Math.max(1, Math.min(45, 36 - hit.chunks.length * 2 - hit.span * 0.2)), ranges: hit.chunks };
}

/** Ranges in reading order, joined where they touch. */
export function joinRanges(ranges) {
  const sorted = ranges.filter(([start, end]) => Number.isInteger(start) && Number.isInteger(end) && end > start).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [];
  for (const [start, end] of sorted) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

/**
 * Scores `entry` against `query`. Every word of the query must match one of the entry's fields: its `label`,
 * `meta` (unless the entry is `quiet`), `parent` or hidden `keywords`, in falling weight. A word matches the
 * parent and keywords only at the start of one of their words, and a one-letter word only at the start of a
 * word of the label or parent. Longer words match the label and meta as a substring (best at the start of a
 * word) or, weaker and never for digits, as a subsequence whose pieces start words (`nh` for "needs human") or
 * that continues a prefix of three letters (`prefs`). Case and accents are ignored. Returns null without a
 * match, otherwise `base` (the match alone), `score` (`base` plus `entry.boost`) and the character ranges to
 * highlight in the label, meta and parent.
 * @returns {{ score: number, base: number, label: number[][], meta: number[][], parent: number[][] } | null}
 */
export function matchEntry(query, entry) {
  const tokens = fold(query).folded.split(/\s+/).filter(Boolean);
  const boost = Number(entry.boost) || 0;
  if (!tokens.length) return { score: boost, base: 0, label: [], meta: [], parent: [] };
  const fields = [['label', entry.label, 1, false], ['meta', entry.quiet ? '' : entry.meta, 0.8, false], ['parent', entry.parent, 0.7, true], ['keywords', entry.keywords, 0.6, true]].map(([name, text, weight, starts]) => ({ name, weight, starts, ...fold(text) }));
  const ranges = { label: [], meta: [], parent: [], keywords: [] };
  let total = 0;
  for (const token of tokens) {
    let best = null;
    for (const field of fields) {
      if (!field.folded || (token.length === 1 && !['label', 'parent'].includes(field.name))) continue;
      const hit = matchToken(token, field.folded, field.starts);
      if (hit && (!best || hit.score * field.weight > best.score)) best = { score: hit.score * field.weight, field, ranges: hit.ranges };
    }
    if (!best) return null;
    total += best.score;
    ranges[best.field.name].push(...best.ranges.map(([start, end]) => [best.field.map[start], best.field.map[end - 1] + 1]));
  }
  const base = total / tokens.length + (fields[0].folded === tokens.join(' ') ? 25 : 0);
  return { score: base + boost, base, label: joinRanges(ranges.label), meta: joinRanges(ranges.meta), parent: joinRanges(ranges.parent) };
}

/** Scores one text against `query` like {@link matchEntry} does for a label: `{ score, ranges }`, or null without a match. */
export function fuzzyMatch(query, text) {
  const match = matchEntry(query, { label: text });
  return match && { score: match.score, ranges: match.label };
}

/** The text of an unknown value, trimmed; empty for anything that is no text. */
export const text = value => typeof value === 'string' ? value.trim() : '';

/** An unknown value as a list; empty for anything that is no list. */
export const list = value => Array.isArray(value) ? value : [];
