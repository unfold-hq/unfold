type Json = Record<string, unknown>;
/** One text in an answer of the model, and how to put another in its place. */
export type Spot = { text: string; put: (text: string) => void };

const scripts: [string, RegExp][] = ['Han', 'Hiragana', 'Katakana', 'Hangul', 'Cyrillic', 'Arabic', 'Hebrew', 'Thai', 'Devanagari'].map(name => [name, new RegExp(`\\p{Script=${name}}`, 'u')]);
const copied = new Set(['quote', 'path', 'id', 'words']);

/** Finds the scripts other than the Latin one that none of `known` uses, as a test for one text. */
export function foreignTo(known: readonly string[]): (text: string) => boolean {
  const foreign = scripts.filter(([, letters]) => !known.some(text => letters.test(text)));
  return text => foreign.some(([, letters]) => letters.test(text));
}

/** The texts in an answer that `wrong` picks out. What is copied from the material, such as a quote or a path, is left alone. */
export function spotsIn(value: Json | unknown[], wrong: (text: string) => boolean): Spot[] {
  return Object.entries(value).flatMap(([key, inside]): Spot[] => {
    if (typeof inside === 'string') return !copied.has(key) && wrong(inside) ? [{ text: inside, put: text => { (value as Json)[key] = text; } }] : [];
    return inside && typeof inside === 'object' ? spotsIn(inside as Json, wrong) : [];
  });
}
