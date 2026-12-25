const emptyLine = /^[ \t]*\d+[.:)][ \t]*$\n?/gm;
const ownNumber = /^\s*\d+[.:)]\s+/;

const hasLine = (text, number) => new RegExp(`^[ \\t]*${number}[.:)]`, 'm').test(text);

/** Whether the text has a line for each of `count` numbered marks. */
export const hasMarkLines = (text, count) => Array.from({ length: count }, (_, index) => index + 1).every(number => hasLine(text, number));

/**
 * The text with an empty line `1. ` for each of `count` numbered marks it says nothing about yet, and the place in it
 * where the person goes on typing: behind the first number that was added.
 * @param {string} text
 * @param {number} count
 * @returns {{ text: string, caret: number }}
 */
export function withMarkLines(text, count) {
  const said = text.trimEnd();
  const added = Array.from({ length: count }, (_, index) => index + 1).filter(number => !hasLine(said, number)).map(number => `${number}. `);
  const start = said && added.length ? `${said}\n` : said;
  return { text: start + added.join('\n'), caret: start.length + (added[0]?.length ?? 0) };
}

/** What the person said, without the numbers they wrote nothing behind. */
export const withoutEmptyMarkLines = text => text.replace(emptyLine, '').trim();

/** One line of it without the number of its mark. */
export const withoutMarkNumber = line => line.replace(ownNumber, '');
