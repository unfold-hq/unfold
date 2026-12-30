// @ts-nocheck
/** The paths a repository that sets no testPaths counts as tests. */
export const defaultTestPaths: readonly string[] = Object.freeze([
  '**/test/**', '**/tests/**', '**/__tests__/**', '**/spec/**', '**/testdata/**',
  '*_test.go', 'test_*.py', '*_test.py',
  '*.test.{js,jsx,ts,tsx,mjs,cjs}', '*.spec.{js,jsx,ts,tsx,mjs,cjs}',
  '*Test.java', '*Tests.java', '*Test.kt', '*Test.php', '*Test.cs', '*Tests.cs', '*_spec.rb', '*_test.exs',
]);

/** The paths a repository that sets no docPaths counts as documentation. */
export const defaultDocPaths: readonly string[] = Object.freeze(['**/docs/**', '**/doc/**', '*.md', '*.mdx', '*.rst', '*.adoc', 'README*', 'CHANGELOG*']);

/** How many patterns one list may hold. */
export const maxPatterns = 100;
/** How long one pattern may be. */
export const maxPatternLength = 256;

const maxBraceAlternatives = 64;
const shown = (pattern: string) => `pattern ${JSON.stringify(pattern)}`;

function expandBraces(raw: string): string[] {
  const open = raw.indexOf('{');
  const close = raw.indexOf('}', Math.max(open, 0));
  if (open < 0 && close < 0) return [raw];
  if (open < 0) throw new Error(`${shown(raw)} has an unmatched }`);
  if (close < 0) throw new Error(`${shown(raw)} has an unmatched {`);
  const inner = raw.slice(open + 1, close);
  if (inner.includes('{')) throw new Error(`${shown(raw)} nests braces`);
  const rest = expandBraces(raw.slice(close + 1));
  const out = inner.split(',').flatMap(choice => rest.map(tail => raw.slice(0, open) + choice + tail));
  if (out.length > maxBraceAlternatives) throw new Error(`${shown(raw)} expands to more than ${maxBraceAlternatives} alternatives`);
  return out;
}

const literal = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
const member = (text: string) => /[\\\][^-]/.test(text) ? `\\${text}` : text;
const piece = /\*+|\?|\\(.)|\[(\^?)((?:\\.|[^\]\\])+)\]|[^*?\\[]+/guy;

function segmentSource(segment: string, raw: string): string {
  let source = '';
  let read = 0;
  for (const match of segment.matchAll(piece)) {
    const [text, escaped, negated, members] = match;
    read = match.index + text.length;
    if (text[0] === '*') source += '[^/]*';
    else if (text === '?') source += '[^/]';
    else if (escaped !== undefined) source += literal(escaped);
    else if (members !== undefined) source += `(?!/)[${negated}${members.replace(/\\(.)|\[/gu, (bare, escaped) => member(escaped ?? bare))}]`;
    else source += literal(text);
  }
  if (read !== segment.length) throw new Error(`${shown(raw)}: syntax error in pattern`);
  return source;
}

function sourceOf(alternative: string, raw: string): string {
  const anchored = alternative.replace(/^\//, '').replace(/\/$/, '/**');
  const segments = (anchored.includes('/') ? anchored : `**/${anchored}`).split('/');
  return segments.map(segment => {
    if (segment === '') throw new Error(`${shown(raw)} has an empty path segment`);
    if (segment === '**') return '(?:/[^/]*)*';
    if (segment.includes('**')) throw new Error(`${shown(raw)}: ** must be a whole path segment`);
    return `/${segmentSource(segment, raw)}`;
  }).join('');
}

/**
 * Compiles one path pattern. A pattern without a slash matches the file name at any depth, any other starts at the root
 * of the repository. `**` spans directories; `*`, `?`, `[...]` and `{a,b}` work within a name.
 */
export function compilePattern(raw: string): RegExp {
  if (raw.trim() !== raw || raw === '' || raw.length > maxPatternLength) throw new Error(`${shown(raw)} must be 1 to ${maxPatternLength} characters without surrounding space`);
  const source = expandBraces(raw).map(alternative => sourceOf(alternative, raw)).join('|');
  try { return new RegExp(`^(?:${source})$`, 'u'); } catch { throw new Error(`${shown(raw)}: syntax error in pattern`); }
}

/** Compiles one named list of patterns into the question whether a file matches one, refusing a list that is too long or names one twice. */
export function matcherOf(field: string, patterns: readonly string[]): (file: string) => boolean {
  if (patterns.length > maxPatterns) throw new Error(`${field}: at most ${maxPatterns} patterns, got ${patterns.length}`);
  const twice = patterns.find((pattern, index) => patterns.indexOf(pattern) !== index);
  if (twice !== undefined) throw new Error(`${field}: ${shown(twice)} is listed twice`);
  const compiled = patterns.map(pattern => {
    try { return compilePattern(pattern); } catch (error) { throw new Error(`${field}: ${(error as Error).message}`); }
  });
  return file => { const path = file.startsWith('/') ? file : `/${file}`; return compiled.some(pattern => pattern.test(path)); };
}
