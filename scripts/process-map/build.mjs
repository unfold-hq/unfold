import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { findProblems } from './checks.mjs';
import { readEntries } from './entries.mjs';
import { readFlags } from './flags.mjs';
import { readActors, readProcesses, readTalks, stepsOf } from './model.mjs';
import { writePages } from './pages.mjs';
import { openRepositories, pinnedPloeg } from './repositories.mjs';
import { diskReader } from './sources.mjs';

const { values: options } = parseArgs({ options: { check: { type: 'boolean' }, output: { type: 'string' }, 'pinned-ploeg': { type: 'boolean' } } });
const here = import.meta.dirname;
const root = resolve(here, '../..');
const source = join(root, 'docs/processes');
const output = resolve(root, options.output ?? '.build/process-map/site');

const brandFiles = ['docs/brand/favicon.svg', 'docs/brand/mark-night.svg', 'apps/unfold/public/fonts/archivo-latin-wght-wdth110.woff2', 'apps/unfold/public/fonts/OFL.txt'];

const likec4 = (...args) => execFileSync(join(here, 'node_modules/.bin/likec4'), args, { cwd: here, stdio: ['ignore', 'pipe', 'inherit'] });
const readJson = (name) => JSON.parse(readFileSync(join(source, name), 'utf8'));

function exportModel() {
  const directory = mkdtempSync(join(tmpdir(), 'process-map-'));
  try {
    const file = join(directory, 'model.json');
    likec4('export', 'json', '--outfile', file, join(source, 'model'));
    return JSON.parse(readFileSync(file, 'utf8'));
  } finally {
    rmSync(directory, { recursive: true });
  }
}

likec4('validate', '--max-warnings', '0', join(source, 'model'));
const exported = exportModel();
const config = readJson('process-map.json');
if (options['pinned-ploeg']) {
  config.repositories.ploeg.ref = pinnedPloeg(readFileSync(join(root, 'apps/unfold/ploeg-release.json'), 'utf8'));
}
const repositories = openRepositories(config.repositories, root);
const files = diskReader(repositories);
const map = {
  config,
  repositories,
  files,
  processes: readProcesses(exported),
  actors: readActors(exported),
  talks: readTalks(exported),
  entries: readEntries(readJson('entries.json'), files),
  flags: readFlags(config.flags, files),
};
const problems = findProblems(map);

if (problems.length > 0) {
  console.error(problems.map((problem) => `✗ ${problem}`).join('\n'));
  console.error(`Problems: ${problems.length}. docs/processes/change-the-map.md explains how to fix them.`);
  process.exit(1);
}

if (!options.check) {
  rmSync(output, { recursive: true, force: true });
  for (const [name, content] of Object.entries(writePages(map))) {
    mkdirSync(dirname(join(output, name)), { recursive: true });
    writeFileSync(join(output, name), content);
  }
  cpSync(join(here, 'assets'), output, { recursive: true });
  for (const name of brandFiles) {
    cpSync(join(root, name), join(output, basename(name)));
  }
  likec4('build', '--base', './', '--use-hash-history', '--output', join(output, 'viewer'), join(source, 'model'));
  console.log(`Written to ${output}`);
}

const steps = map.processes.flatMap(stepsOf);
const ways = map.entries.reduce((count, { found }) => count + found.length, 0);
console.log(`✓ ${map.processes.length} processes, ${steps.length} steps and ${ways} ways in; every source, test and connection was found`);
