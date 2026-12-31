import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();

export function openRepositories(repositories, root) {
  return Object.fromEntries(
    Object.entries(repositories).map(([name, { clone, ref, web }]) => [
      name,
      clone ? { directory: shallowClone(name, clone, ref, root), ref, web } : { directory: root, ref: git('-C', root, 'rev-parse', 'HEAD'), web },
    ]),
  );
}

export function pinnedPloeg(release) {
  const [, version] = JSON.parse(release).contract.match(/:([^:@]+)@/);
  return `v${version}`;
}

function shallowClone(name, url, ref, root) {
  const directory = join(root, '.build/process-map', `${name}-${ref}`);
  if (!existsSync(join(directory, '.git'))) {
    git('-c', 'advice.detachedHead=false', 'clone', '--quiet', '--depth', '1', '--branch', ref, url, directory);
  }
  return directory;
}
