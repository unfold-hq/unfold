import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const versionPattern = '\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?';
const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const namePattern = name => new RegExp(`(?<![\\w@/.-])${escapeRegExp(name)}(\\s+)(${versionPattern})(?![\\w-]|\\.\\w)`, 'g');

export function shippedPackages(lockfile) {
  const packages = new Map();
  for (const [path, entry] of Object.entries(lockfile.packages ?? {})) {
    if (!path.startsWith('node_modules/') || entry.dev || entry.devOptional || entry.link) continue;
    const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
    const versions = packages.get(name) ?? new Set();
    versions.add(entry.version);
    packages.set(name, versions);
  }
  return [...packages].map(([name, versions]) => ({ name, versions: [...versions].sort() })).sort((a, b) => a.name.localeCompare(b.name));
}

export function noticeDrift(notice, packages) {
  const drift = [];
  for (const { name, versions } of packages) {
    const named = [...notice.matchAll(namePattern(name))].map(match => match[2]);
    for (const version of versions) if (!named.includes(version)) drift.push({ name, version, named });
  }
  return drift;
}

export function refreshNotice(notice, packages) {
  return packages.reduce((text, { name, versions }) => {
    if (versions.length !== 1) return text;
    return text.replace(namePattern(name), (match, space) => `${name}${space}${versions[0]}`);
  }, notice);
}

export const describeDrift = ({ name, version, named }) =>
  named.length
    ? `NOTICE names ${name} ${named.join(', ')}, but the image ships ${name} ${version} from package-lock.json; run npm run notice`
    : `NOTICE does not name the runtime dependency ${name} ${version} that the image ships; add a line for it, then run npm run notice`;

export function readShipped(directory = root) {
  return shippedPackages(JSON.parse(readFileSync(resolve(directory, 'package-lock.json'), 'utf8')));
}

function main(argv) {
  const write = argv.includes('--write');
  if (!write && !argv.includes('--check')) {
    process.stderr.write('usage: node scripts/notice.mjs --write | --check\n');
    return 2;
  }
  const noticePath = resolve(root, 'NOTICE');
  const packages = readShipped();
  const before = readFileSync(noticePath, 'utf8');
  const after = write ? refreshNotice(before, packages) : before;
  if (after !== before) writeFileSync(noticePath, after);
  const drift = noticeDrift(after, packages);
  for (const entry of drift) process.stderr.write(`${describeDrift(entry)}\n`);
  if (!drift.length) process.stdout.write(`NOTICE names ${packages.map(({ name, versions }) => `${name} ${versions.join(', ')}`).join('; ') || 'no runtime dependency'}${after !== before ? ' (updated)' : ''}.\n`);
  return drift.length ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main(process.argv.slice(2));
