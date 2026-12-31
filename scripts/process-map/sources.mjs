import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const pattern = /^(?<repository>[a-z0-9-]+):(?<path>[^#\s]+)(?:#(?:"(?<text>[^"]+)"|(?<symbol>[^\s"]+)))?$/;

export const parseSource = (source) => source.match(pattern)?.groups;

export function diskReader(repositories) {
  const cache = new Map();
  const locate = ({ repository, path }) => join(repositories[repository].directory, path);
  return {
    file(source) {
      const location = locate(source);
      if (!cache.has(location)) {
        cache.set(location, existsSync(location) && statSync(location).isFile() ? readFileSync(location, 'utf8') : undefined);
      }
      return cache.get(location);
    },
    names(source) {
      const location = locate(source);
      return existsSync(location) ? readdirSync(location, { recursive: true }).map(String).sort() : [];
    },
  };
}

export function sourceProblem(source, repositories, files) {
  const parsed = parseSource(source);
  if (!parsed) {
    return `write "${source}" as repository:path, repository:path#symbol or repository:path#"text"`;
  }
  if (!(parsed.repository in repositories)) {
    return `repository "${parsed.repository}" is not in process-map.json`;
  }
  const content = files.file(parsed);
  if (content === undefined) {
    return `${parsed.path} does not exist in ${parsed.repository} at ${repositories[parsed.repository].ref}`;
  }
  const wanted = parsed.text ?? parsed.symbol;
  return wanted && lineOf(content, parsed) === undefined ? `${parsed.path} does not contain ${wanted}` : undefined;
}

export function sourceLink(source, repositories, files) {
  const parsed = parseSource(source);
  const { ref, web } = repositories[parsed.repository];
  const line = parsed.path.endsWith('.md') ? undefined : lineOf(files.file(parsed) ?? '', parsed);
  const name = parsed.path.split('/').at(-1);
  return {
    label: parsed.symbol ? `${parsed.symbol} in ${name}` : name,
    detail: parsed.text ?? `${parsed.repository}: ${parsed.path}`,
    href: web.replace('{ref}', ref).replace('{path}', parsed.path) + (line ? `#L${line}` : ''),
  };
}

export function headingOf(source, files) {
  const parsed = parseSource(source);
  return files.file(parsed)?.match(/^# (.+)$/m)?.[1].replaceAll('`', '') ?? parsed.path.split('/').at(-1);
}

const definition = /^\s*(?:export |default |async |private |public |protected |static |readonly )*(?:func|function|class|const|let|type|interface|def)\b/;

function lineOf(content, { text, symbol }) {
  if (!text && !symbol) {
    return undefined;
  }
  const contains = text ? (line) => line.includes(text) : (line) => wholeWord(symbol).test(line);
  const lines = content.split('\n');
  const defined = lines.findIndex((line) => contains(line) && definition.test(line));
  const first = defined === -1 ? lines.findIndex(contains) : defined;
  return first === -1 ? undefined : first + 1;
}

const wholeWord = (word) => new RegExp(`(?<![\\w-])${RegExp.escape(word)}(?![\\w-])`);
