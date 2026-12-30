/** The letters that fit a screen of 320 pixels beside the hang of `.code-line`. */
const LONGEST_KEPT = 21;

function visibleLength(word: string): number {
  return word.replace(/&[^;]+;/g, '.').length;
}

function keepWords(code: string): string {
  return code.replace(/[^\s<>]+/g, (word) =>
    /[-/?]/.test(word) && visibleLength(word) <= LONGEST_KEPT
      ? `<span class="code-word">${word}</span>`
      : word,
  );
}

function hangLines(code: string): string {
  return code
    .replace(/\n$/, '')
    .split(/(?<=\n)/)
    .map((line) => `<span class="code-line">${line}</span>`)
    .join('');
}

/** Lets code that is wider than a phone break between its words only, and marks each line so that what wraps can hang. */
export function codeLines(html: string): string {
  return html.replace(
    /(<pre[^>]*>)?(<code[^>]*>)([^<]*)(<\/code>)/g,
    (_match, block: string | undefined, open: string, code: string, close: string) =>
      block
        ? `${block}${open}${hangLines(keepWords(code))}${close}`
        : `${open}${keepWords(code)}${close}`,
  );
}
