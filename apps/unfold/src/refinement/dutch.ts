const wordPattern = /\p{L}[\p{L}'’-]*/gu;
const wordsOf = (text: string) => (text.normalize('NFC').match(wordPattern) ?? []).map(word => word.replace(/[-'’]+$/, '')).filter(Boolean);
const ours = ['eén', 'epic', 'epics', 'story', 'stories', 'pipeline', 'app', 'setup', 'btw', 'dashboard'];
const oftenSaid = 5;

function oneLetterInside(one: string, other: string): boolean {
  if (Math.abs(one.length - other.length) > 1 || Math.min(one.length, other.length) < 6) return false;
  let start = 0, end = 0;
  while (start < one.length && one[start] === other[start]) start += 1;
  while (end < Math.min(one.length, other.length) - start && one.at(-1 - end) === other.at(-1 - end)) end += 1;
  return start >= 3 && end >= 2 && Math.max(one.length, other.length) - start - end === 1;
}

/**
 * Finds the words in a Dutch text that are wrong, as a function of one text: `correct` does not know them, the client does not use them and
 * they are not two known words written as one. A word that differs one letter in the middle from one the client uses all the time is wrong too.
 */
export function wrongDutch(correct: (word: string) => boolean, material: readonly string[]): (text: string) => string[] {
  const counted = new Map<string, number>();
  for (const text of material) for (const word of wordsOf(text)) counted.set(word.toLowerCase(), (counted.get(word.toLowerCase()) ?? 0) + 1);
  const own = new Set([...counted.keys(), ...ours]);
  const often = [...counted].filter(([word, times]) => times >= oftenSaid && word.length >= 6 && !word.includes('-')).map(([word]) => word);
  const seen = new Map<string, boolean>();
  const known = (word: string): boolean => {
    const before = seen.get(word);
    if (before !== undefined) return before;
    const answer = own.has(word.toLowerCase()) || correct(word) || correct(word.toLowerCase());
    seen.set(word, answer);
    return answer;
  };
  const isFront = (front: string) => known(front) || (front.length >= 5 && /(?:s|e|en)$/.test(front) && known(front.replace(/(?:s|en|e)$/, '')));
  const isEnd = (end: string): boolean => end.length >= 4 ? known(end) || (end.length >= 9 && compound(end)) : ours.includes(end) || (counted.get(end) ?? 0) >= oftenSaid;
  const compound = (word: string): boolean => {
    for (let cut = 3; cut <= word.length - 3; cut += 1) if (isFront(word.slice(0, cut)) && isEnd(word.slice(cut))) return true;
    return false;
  };
  const fine = (word: string): boolean => word.length < 3 || /^\p{Lu}+$/u.test(word) || known(word) || compound(word.toLowerCase())
    || (word.includes('-') && word.split('-').every(part => !part || fine(part))) || (/['’]/.test(word) && fine(word.replace(/['’].*$/, '')));
  const looksLikeTheirs = (word: string) => !own.has(word) && often.some(other => oneLetterInside(word, other));
  return text => [...new Set(wordsOf(text))].filter(word => !fine(word) || looksLikeTheirs(word.toLowerCase()));
}
