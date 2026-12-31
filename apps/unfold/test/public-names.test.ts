import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const unknownNameCodes = ['TS2304', 'TS2305', 'TS2552', 'TS18004'];
const compilerOptions = { allowJs: true, checkJs: true, noEmit: true, strict: false, skipLibCheck: true, types: [], target: 'esnext', module: 'esnext', moduleResolution: 'bundler', lib: ['esnext', 'dom', 'dom.iterable', 'webworker'] };

async function scratch(t: TestContext): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'unfold-public-names-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function unknownNames(directory: string, include: string): Promise<string[]> {
  const project = join(directory, 'tsconfig.json');
  await writeFile(project, JSON.stringify({ compilerOptions, include: [include] }));
  const checked = spawnSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', project, '--pretty', 'false'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  assert.equal(checked.error, undefined);
  assert.doesNotMatch(checked.stdout, /error TS(5\d{3}|18003)\b/, 'the compiler accepted its options and found files');
  return checked.stdout.split('\n').filter(line => unknownNameCodes.some(code => line.includes(`error ${code}:`)) && !line.startsWith('public/vendor/'));
}

test('every name the browser code uses exists', async t => {
  assert.deepEqual(await unknownNames(await scratch(t), join(root, 'public/**/*.js')), []);
});

test('a name that is only exported under an alias counts as unknown', async t => {
  const directory = await scratch(t);
  await writeFile(join(directory, 'view.js'), 'const long = 1;\nexport { long as short };\nshort;\n');
  const found = await unknownNames(directory, join(directory, '*.js'));
  assert.equal(found.length, 1);
  assert.match(found[0], /Cannot find name 'short'/);
});
