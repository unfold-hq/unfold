import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const dockerfile = await readFile(fileURLToPath(new URL('../Dockerfile', import.meta.url)), 'utf8');
const agentDockerfile = await readFile(fileURLToPath(new URL('../ops/agent/Dockerfile', import.meta.url)), 'utf8');

function installedInTheImage(): string[] {
  const install = /apk add [^\n]*--root \/rootfs [^\n]*\\\n\s+([^\\]+)\\/.exec(dockerfile);
  assert.ok(install, 'the rootfs stage installs the packages of the image');
  return install[1].trim().split(/\s+/);
}

function httpsCheck(): string[] {
  const line = dockerfile.split('\n').find(candidate => candidate.startsWith('RUN [') && candidate.includes("'ls-remote'"));
  assert.ok(line, 'the build checks that git can open an HTTPS connection');
  return JSON.parse(line.slice('RUN '.length)) as string[];
}

function runHttpsCheck(path: string) {
  const [, ...args] = httpsCheck();
  return spawnSync(process.execPath, args, { encoding: 'utf8', env: { PATH: path } });
}

test('git in the image uses the libcurl that speaks HTTP and HTTPS only, so SQLite, Kerberos and LDAP stay out of the image', () => {
  const packages = installedInTheImage();
  assert.ok(packages.includes('git'));
  assert.ok(packages.includes('libcurl-minimal'), 'without it git pulls in libcurl-openssl4, whose LDAP and Kerberos stack carries sqlite-libs');
});

test('git in the agent image uses the same libcurl, and its build stops when sqlite-libs comes back or git cannot open an HTTPS connection', () => {
  const install = /^RUN apk add --no-cache ([^\\\n]*\bgit\b[^\\\n]*)/m.exec(agentDockerfile);
  assert.ok(install, 'the agent image installs git');
  assert.ok(install[1].split(/\s+/).includes('libcurl-minimal'));
  assert.match(agentDockerfile, /&& ! apk info -e sqlite-libs/);
  assert.match(agentDockerfile, /^RUN git ls-remote https:\/\/127\.0\.0\.1:1\/ 2>&1 \| grep 'Failed to connect'$/m);
});

test('the image build accepts a git that speaks HTTPS and stops on one that does not', async () => {
  const working = runHttpsCheck(process.env.PATH ?? '');
  assert.equal(working.status, 0, working.stderr);
  const directory = await mkdtemp(join(tmpdir(), 'unfold-git-without-https-'));
  try {
    const git = join(directory, 'git');
    await writeFile(git, '#!/bin/sh\necho "git: \'remote-https\' is not a git command" >&2\nexit 128\n');
    await chmod(git, 0o755);
    const broken = runHttpsCheck([directory, dirname('/bin/sh')].join(':'));
    assert.notEqual(broken.status, 0);
    assert.match(broken.stderr, /git cannot open an HTTPS connection: git: 'remote-https' is not a git command/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
