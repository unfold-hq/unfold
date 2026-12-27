import { byteLength, pathMatch, quote, trimSpace, utf8 } from './go-strings.ts';

/** The paths that count as sensitive ground on a Work Target that sets no sensitivePaths (Ploeg `rarity.DefaultSensitivePaths`). */
export const defaultSensitivePaths: readonly string[] = Object.freeze([
  '**/migrations/**',
  '**/*.sql',
  '**/schema*.json',
  '**/*.proto',
  '**/openapi*.{yml,yaml,json}',
  'Dockerfile',
  '**/helm/**',
  '**/.github/workflows/**',
  '**/.forgejo/workflows/**',
]);

/** The paths left out of counted lines on a Work Target that sets no sizeExclude: lockfiles, generated files and vendored code (Ploeg `rarity.DefaultSizeExclude`). */
export const defaultSizeExclude: readonly string[] = Object.freeze([
  'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb',
  'go.sum', 'go.work.sum', 'Cargo.lock', 'poetry.lock', 'Pipfile.lock', 'uv.lock', 'composer.lock',
  'Gemfile.lock', 'mise.lock', 'flake.lock', 'packages.lock.json',
  '*.pb.go', '*_pb2.py', '*.gen.go', '*_generated.go', 'zz_generated*', '*.min.js', '*.min.css', '*.map', '*.snap',
  '**/__snapshots__/**', '**/generated/**',
  '**/vendor/**', '**/node_modules/**', '**/third_party/**', '**/dist/**',
]);

/** How many patterns one list of rules may hold. */
export const maxPatterns = 100;
/** How long one pattern may be, in UTF-8 bytes. */
export const maxPatternLength = 256;

/** A compiled path pattern (Ploeg `rarity.Pattern`): a pattern without a slash matches the file name at any depth, any other is anchored at the repository root; `**` spans directories, `*`, `?` and `[...]` work within a segment as Go's `path.Match`, `{a,b}` lists alternatives and a trailing slash matches everything below. */
export type Pattern = { readonly alternatives: readonly (readonly string[])[]; match(file: string): boolean };

/** One Work Target's path rules. An absent or null list uses the default; an empty list means none. attentionPaths are always sensitive on top. */
export type FileRules = { sensitivePaths?: readonly string[] | null; attentionPaths?: readonly string[] | null; sizeExclude?: readonly string[] | null };

/** One changed file and the lines it added and removed; a null count is one the forge did not report (Ploeg `rarity.FileLines`). */
export type FileLines = { path: string; additions?: number | null; deletions?: number | null };

/** The path questions of one set of rules (Ploeg `rarity.Matcher`). */
export type FileMatcher = {
  sensitive(file: string): boolean;
  excluded(file: string): boolean;
  countedLines(files: readonly FileLines[], total: number | null | undefined, truncated: boolean): number | null;
};

const maxBraceAlternatives = 64;

function expandBraces(raw: string): string[] {
  const open = raw.indexOf('{');
  if (open < 0) {
    if (raw.includes('}')) throw new Error(`pattern ${quote(raw)} has an unmatched }`);
    return [raw];
  }
  const close = raw.indexOf('}', open);
  if (close < 0) throw new Error(`pattern ${quote(raw)} has an unmatched {`);
  const inner = raw.slice(open + 1, close);
  if (inner.includes('{')) throw new Error(`pattern ${quote(raw)} nests braces`);
  const rest = expandBraces(raw.slice(close + 1));
  const out: string[] = [];
  for (const choice of inner.split(',')) {
    for (const tail of rest) {
      out.push(raw.slice(0, open) + choice + tail);
      if (out.length > maxBraceAlternatives) throw new Error(`pattern ${quote(raw)} expands to more than ${maxBraceAlternatives} alternatives`);
    }
  }
  return out;
}

function matchSegments(pattern: readonly Uint8Array[], parts: readonly Uint8Array[], p: number, q: number): boolean {
  if (p === pattern.length) return q === parts.length;
  if (pattern[p] === doubleStar) {
    for (let i = q; i <= parts.length; i++) if (matchSegments(pattern, parts, p + 1, i)) return true;
    return false;
  }
  if (q === parts.length) return false;
  let ok: boolean;
  try {
    ok = pathMatch(pattern[p]!, parts[q]!);
  } catch {
    ok = false;
  }
  return ok && matchSegments(pattern, parts, p + 1, q + 1);
}

const doubleStar = utf8('**');

function splitFile(file: string): Uint8Array[] {
  return (file.startsWith('/') ? file.slice(1) : file).split('/').map(utf8);
}

/** Parses one pattern as Ploeg's `rarity.Compile`, throwing an Error with Go's message when it is malformed. */
export function compilePattern(raw: string): Pattern {
  if (trimSpace(raw) !== raw || raw === '' || byteLength(raw) > maxPatternLength) {
    throw new Error(`pattern ${quote(raw)} must be 1 to ${maxPatternLength} characters without surrounding space`);
  }
  const alternatives: string[][] = [];
  for (let alt of expandBraces(raw)) {
    if (alt.startsWith('/')) alt = alt.slice(1);
    if (alt.endsWith('/')) alt += '**';
    if (!alt.includes('/')) alt = `**/${alt}`;
    const segments = alt.split('/');
    for (const s of segments) {
      if (s === '') throw new Error(`pattern ${quote(raw)} has an empty path segment`);
      if (s === '**') continue;
      if (s.includes('**')) throw new Error(`pattern ${quote(raw)}: ** must be a whole path segment`);
      try {
        pathMatch(s, '');
      } catch (error) {
        throw new Error(`pattern ${quote(raw)}: ${(error as Error).message}`);
      }
    }
    alternatives.push(segments);
  }
  const compiled = alternatives.map(segments => segments.map(s => (s === '**' ? doubleStar : utf8(s))));
  return Object.freeze({
    alternatives: Object.freeze(alternatives.map(segments => Object.freeze(segments))),
    match(file: string): boolean {
      const parts = splitFile(file);
      return compiled.some(alt => matchSegments(alt, parts, 0, 0));
    },
  });
}

/** Compiles one named list of patterns, refusing more than `maxPatterns`, a duplicate or a malformed pattern with Go's messages. */
export function compilePatterns(field: string, patterns: readonly string[]): Pattern[] {
  if (patterns.length > maxPatterns) throw new Error(`${field}: at most ${maxPatterns} patterns, got ${patterns.length}`);
  const seen = new Set<string>();
  const out: Pattern[] = [];
  for (const raw of patterns) {
    if (seen.has(raw)) throw new Error(`${field}: pattern ${quote(raw)} is listed twice`);
    seen.add(raw);
    try {
      out.push(compilePattern(raw));
    } catch (error) {
      throw new Error(`${field}: ${(error as Error).message}`);
    }
  }
  return out;
}

/** Whether any pattern matches file. */
export function matchAny(patterns: readonly Pattern[], file: string): boolean {
  return patterns.some(p => p.match(file));
}

/** Validates one Work Target's rules and returns their matcher, as Ploeg's `rarity.Rules.Compile`. */
export function compileFileRules(rules: FileRules = {}): FileMatcher {
  const sensitive = [
    ...compilePatterns('sensitivePaths', rules.sensitivePaths ?? defaultSensitivePaths),
    ...compilePatterns('attentionPaths', rules.attentionPaths ?? []),
  ];
  const exclude = compilePatterns('sizeExclude', rules.sizeExclude ?? defaultSizeExclude);
  const excluded = (file: string) => matchAny(exclude, file);
  return Object.freeze({
    sensitive: (file: string) => matchAny(sensitive, file),
    excluded,
    countedLines(files: readonly FileLines[], total: number | null | undefined, truncated: boolean): number | null {
      let counted = 0;
      let left = 0;
      let complete = true;
      let anyExcluded = false;
      for (const f of files) {
        const skip = excluded(f.path);
        anyExcluded = anyExcluded || skip;
        if (f.additions == null || f.deletions == null) {
          complete = false;
          continue;
        }
        if (skip) left += f.additions + f.deletions;
        else counted += f.additions + f.deletions;
      }
      if (truncated && total != null) return Math.max(0, total - left);
      if (complete && !truncated) return counted;
      if (!anyExcluded && !truncated && total != null) return total;
      return null;
    },
  });
}
