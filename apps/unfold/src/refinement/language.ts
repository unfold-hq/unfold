import { htmlToText } from '../intake/mail.ts';

/** Common words of each language that hardly occur in program code or in one of the other languages. */
const everyday: Record<string, string[]> = {
  nl: ['het', 'een', 'niet', 'wordt', 'worden', 'voor', 'zijn', 'ook', 'maar', 'naar', 'bij', 'dat', 'deze', 'moet', 'kan', 'wij', 'geen', 'nog', 'aan', 'met', 'nieuwe', 'alle', 'kies', 'opslaan', 'zoeken', 'klant'],
  en: ['the', 'and', 'you', 'your', 'are', 'have', 'they', 'will', 'should', 'not', 'our', 'which', 'would', 'there', 'when', 'every', 'must', 'can', 'choose', 'search', 'customer'],
  de: ['der', 'das', 'und', 'nicht', 'ist', 'ein', 'eine', 'für', 'auch', 'wird', 'werden', 'mit', 'sich', 'oder', 'auf', 'wir', 'alle', 'neue', 'speichern', 'suchen', 'kunde'],
  fr: ['les', 'des', 'est', 'pour', 'une', 'dans', 'pas', 'avec', 'sur', 'nous', 'vous', 'sont', 'mais', 'cette', 'être', 'tous', 'nouveau', 'enregistrer', 'chercher', 'client'],
  es: ['los', 'las', 'una', 'para', 'con', 'por', 'que', 'del', 'pero', 'está', 'también', 'como', 'cada', 'todos', 'nuevo', 'guardar', 'buscar', 'cliente'],
};
const enough = 6;
const clearly = 1.5;
const readAtMost = 400_000;

const prose = (path: string, text: string) => /\.html?$/i.test(path) ? htmlToText(text)
  : /\.(?:[cm]?[jt]sx?|vue|svelte)$/i.test(path) ? text.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$|^\s*import .*$/gm, ' ')
  : text;

function spoken(text: string): string | null {
  const counts = new Map<string, number>();
  for (const [word] of text.toLowerCase().matchAll(/\p{L}+/gu)) counts.set(word, (counts.get(word) ?? 0) + 1);
  const [first, second] = Object.entries(everyday)
    .map(([language, words]) => ({ language, hits: words.reduce((sum, word) => sum + (counts.get(word) ?? 0), 0) }))
    .sort((left, right) => right.hits - left.hits);
  return first.hits >= enough && first.hits >= second.hits * clearly ? first.language : null;
}

/** The language people used in the material: what was said about the prototype decides, and the prototype itself when that says too little. Null when neither is clear. */
export function languageOf(files: readonly { path: string; origin: 'prototype' | 'context'; text: () => string }[]): string | null {
  for (const origin of ['context', 'prototype'] as const) {
    let left = readAtMost;
    const parts: string[] = [];
    for (const file of files) if (file.origin === origin && left > 0) { const part = prose(file.path, file.text().slice(0, 2_000_000)).slice(0, left); left -= part.length; parts.push(part); }
    const found = spoken(parts.join('\n'));
    if (found) return found;
  }
  return null;
}
