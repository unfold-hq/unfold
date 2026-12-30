const OPENING = /(^|[\s([{\u2013\u2014/])(["'])/g;

/** Straight quotes turned into the ones a typesetter uses; Markdown bodies get them from Astro, front matter and release notes do not. */
export function curly(text: string): string {
  return text
    .replace(
      OPENING,
      (_match, before: string, quote: string) => before + (quote === '"' ? '“' : '‘'),
    )
    .replaceAll('"', '”')
    .replaceAll("'", '’');
}
