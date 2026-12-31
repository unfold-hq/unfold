declare module 'nspell' {
  /** The flags of every word in the dictionary, and what each flag that makes other forms of a word puts at its end. */
  type Spelling = { correct(word: string): boolean; data: Record<string, string[]>; rules: Record<string, { entries: { add: string; remove: RegExp | ''; match: RegExp | '' }[] }> };
  export default function nspell(dictionary: { aff: Uint8Array; dic: Uint8Array }): Spelling;
}
