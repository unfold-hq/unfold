const wordPattern = /\p{L}[\p{L}'’-]*/gu;
const wordsOf = (text: string) => (text.normalize('NFC').match(wordPattern) ?? []).map(word => word.replace(/[-'’]+$/, '')).filter(Boolean);
const ours = ['eén', 'epic', 'epics', 'story', 'stories', 'pipeline', 'app', 'setup', 'btw', 'dashboard', 'bijv', 'etc', 'evt', 'incl', 'excl', 'jjjj',
  'api', 'url', 'worker', 'workers', 'webhook', 'webhooks', 'cronjob', 'cronjobs', 'endpoint', 'endpoints', 'sandbox', 'staging', 'deployment', 'rollback', 'backlog', 'timeout', 'fallback', 'sync', 'realtime', 'real-time', 'placeholder', 'placeholders',
  'mockup', 'wireframe', 'responsive', 'layout', 'header', 'footer', 'sidebar', 'checkboxes', 'popup', 'pop-up', 'tooltip', 'toggle', 'toggles', 'slider', 'widget', 'widgets', 'plugin', 'plugins', 'timestamp', 'timestamps'];
const fileName = /[^\s"'“”‘’(]+\.[a-z\d]{2,5}\b/g;
const oftenSaid = 5;
const neverInFront = new Set(['het', 'dit', 'dat', 'deze', 'wij', 'onze', 'hun', 'alle', 'elke', 'geen', 'maar', 'want', 'als', 'dan', 'met', 'van', 'per', 'search']);
const neverAtEnd = new Set(['ter', 'ten', 'een', 'het', 'die', 'dat', 'dit', 'des', 'der', 'den', 'van', 'met', 'per', 'ook', 'nog', 'wel', 'als', 'dan', 'wat', 'wie', 'hoe', 'hij', 'zij', 'wij', 'hem', 'hun', 'ons', 'uit', 'bij', 'tot', 'aan', 'kan', 'wil', 'zal', 'was', 'had', 'zou', 'dus', 'nee']);
const beforeAVerb = new Set(['aan', 'achter', 'bij', 'binnen', 'door', 'langs', 'los', 'mee', 'neer', 'onder', 'over', 'rond', 'samen', 'tegen', 'terug', 'toe', 'tussen', 'uit', 'vast', 'voor', 'weg']);
const freeAtEnd = /^(?:(?:on)?gevoelig|vriendelijk|specifiek|gebaseerd|gericht|gebonden|gestuurd|(?:on)?afhankelijk|vrij|loos|klaar|breed)(?:e|er)?$/;

/** What a dictionary says of a word: whether it holds it, and what kind of word it is. */
export type Dictionary = { correct(word: string): boolean; isNoun(word: string): boolean; isVerb(word: string): boolean };

function oneLetterInside(one: string, other: string): boolean {
  if (Math.abs(one.length - other.length) > 1 || Math.min(one.length, other.length) < 6) return false;
  let start = 0, end = 0;
  while (start < one.length && one[start] === other[start]) start += 1;
  while (end < Math.min(one.length, other.length) - start && one.at(-1 - end) === other.at(-1 - end)) end += 1;
  return start >= 3 && end >= 2 && Math.max(one.length, other.length) - start - end === 1;
}

/**
 * Finds the words in a Dutch text that are wrong, as a function of one text: the dictionary does not know them, the client does not use them and
 * they are no compound. A compound is made of known words and ends in a noun, in a word such as "vrij", or in a verb after a small word such as "door".
 * Two known words written as one are not enough: a word that lost a letter or a space often is that too. A word that differs one letter in the middle from one the client uses all the time is wrong too.
 */
export function wrongDutch({ correct, isNoun, isVerb }: Dictionary, material: readonly string[]): (text: string) => string[] {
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
  const isFront = (front: string, first: boolean) => (front.length > 3 || own.has(front) || first && (beforeAVerb.has(front) || isNoun(front)))
    && (!neverInFront.has(front) && known(front) || front.length >= 5 && /(?:s|en)$/.test(front) && known(front.replace(/(?:s|en)$/, '')));
  const isEnd = (end: string, front: string): boolean => {
    if (ours.includes(end)) return true;
    const fits = isNoun(end) || freeAtEnd.test(end) || beforeAVerb.has(front) && isVerb(end);
    if (end.length < 4) return fits && !neverAtEnd.has(end) && (counted.get(end) ?? 0) >= oftenSaid;
    return known(end) ? fits || !correct(end) : end.length >= 9 && isCompound(end, false);
  };
  const isCompound = (word: string, first = true): boolean => {
    if (/(\p{L})\1\1/u.test(word)) return false;
    for (let cut = 3; cut <= word.length - 3; cut += 1) if (isFront(word.slice(0, cut), first) && isEnd(word.slice(cut), word.slice(0, cut))) return true;
    return false;
  };
  const fine = (word: string): boolean => word.length < 3 || /^\p{Lu}+$/u.test(word) || known(word) || isCompound(word.toLowerCase())
    || (word.includes('-') && word.split('-').every(part => !part || fine(part))) || (/['’]/.test(word) && fine(word.replace(/['’].*$/, '')));
  const looksLikeTheirs = (word: string) => !own.has(word) && often.some(other => oneLetterInside(word, other));
  return text => [...new Set(wordsOf(text.replace(fileName, ' ')))].filter(word => !fine(word) || looksLikeTheirs(word.toLowerCase()));
}
