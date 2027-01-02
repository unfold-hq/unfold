'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { readYaml } = require('./yaml-documents.cjs');
const { CREDENTIALS, CREDENTIAL_FIELDS, credentials } = require('./credentials.mjs');

const root = path.resolve(__dirname, '..');
const read = relative => readYaml(path.join(root, relative));
const workflowDirectory = path.join(root, '.github/workflows');
const workflows = Object.fromEntries(fs.readdirSync(workflowDirectory).map(file => [file, read(`.github/workflows/${file}`)]));
const actionDirectory = path.join(root, '.github/actions');
const actions = Object.fromEntries(fs.readdirSync(actionDirectory).map(name => [name, read(`.github/actions/${name}/action.yml`)]));
const pr = workflows['on_pull_request.yml'];
const source = workflows['on_source_change.yml'];
const train = workflows['on_release_train.yml'];
const publisher = workflows['on_release_published.yml'];
const home = { repository: 'unfold-hq/unfold' };
const guard = "github.repository == 'unfold-hq/unfold'";
const range = { BASE: '${{ github.event.pull_request.base.sha || github.event.merge_group.base_sha }}', HEAD_SHA: '${{ github.event.pull_request.head.sha || github.event.merge_group.head_sha }}' };
const evaluate = (expression, context) => vm.runInNewContext(String(expression).replace(/^\$\{\{\s*|\s*\}\}$/g, '').replace(/needs\.([a-z-]+)/g, "needs['$1']"), { startsWith: (value, prefix) => String(value).startsWith(prefix), always: () => true, ...context, github: { ...home, ...(context.github ?? {}) } });
const allJobs = () => Object.entries(workflows).flatMap(([file, workflow]) => Object.entries(workflow.jobs).map(([name, job]) => ({ file, name, job })));
const text = relative => fs.readFileSync(path.join(root, relative), 'utf8');
const githubTree = () => [...fs.readdirSync(workflowDirectory).map(file => `.github/workflows/${file}`), ...fs.readdirSync(actionDirectory).map(name => `.github/actions/${name}/action.yml`)];
const runShell = (script, env) => {
  const output = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'github-policy-')), 'output');
  fs.writeFileSync(output, '');
  const result = spawnSync('bash', ['-c', script], { encoding: 'utf8', env: { PATH: process.env.PATH, GITHUB_OUTPUT: output, ...env } });
  return { status: result.status, stderr: result.stderr, outputs: Object.fromEntries(fs.readFileSync(output, 'utf8').trim().split('\n').filter(Boolean).map(line => line.split('='))) };
};
const KEYLESS_SIGNER = '^https://github\\.com/unfold-hq/unfold/\\.github/workflows/on_release_published\\.yml@refs/tags/unfold-v0\\.[0-9]+\\.[0-9]+(-rc\\.[0-9]+)?$';

test('the repository runs CI only on GitHub Actions, through the eighteen entry points this test knows', () => {
  assert.deepEqual(Object.keys(workflows).sort(), ['on_agent_standards.yml', 'on_change_film.yml', 'on_desktop_alpha.yml', 'on_desktop_installers.yml', 'on_dns_change.yml', 'on_docs_change.yml', 'on_nightly.yml', 'on_personal_transfer.yml', 'on_ploeg_pin.yml', 'on_pull_request.yml', 'on_release_preview.yml', 'on_release_published.yml', 'on_release_train.yml', 'on_schedule.yml', 'on_site_refresh.yml', 'on_source_change.yml', 'on_stable_promotion.yml', 'on_weekly_overview.yml']);
  assert.ok(!fs.existsSync(path.join(root, '.forgejo')), 'no second CI system runs from .forgejo');
});

test('every job runs only in unfold-hq/unfold, on a GitHub-hosted runner, so the mirror and forks stay inert', () => {
  for (const { file, name, job } of allJobs()) {
    assert.ok(String(job.if ?? '').startsWith(guard), `${file}: ${name} starts its condition with ${guard}`);
    if (file === 'on_release_published.yml' && name === 'unfold-release-build') {
      assert.equal(job['runs-on'], '${{ matrix.runner }}', name);
      assert.deepEqual(job.strategy.matrix.include.filter(entry => entry.runner).map(entry => [entry.arch, entry.runner]), [['amd64', 'ubuntu-24.04'], ['arm64', 'ubuntu-24.04-arm']], 'each platform builds natively on its own GitHub-hosted runner');
    } else if (file === 'on_personal_transfer.yml' && name === 'pickup') {
      assert.equal(job['runs-on'], 'windows-2025', 'the transfer must restore on Windows');
    } else if (file === 'on_desktop_installers.yml') {
      assert.equal(job['runs-on'], { linux: 'ubuntu-24.04', fedora: 'ubuntu-24.04', homebrew: 'macos-26', windows: 'windows-2025' }[name], `${name} starts the app on its own system`);
    } else {
      assert.equal(job['runs-on'], 'ubuntu-24.04', `${file}: ${name}`);
    }
    assert.equal(job.uses, undefined, `${file}: ${name} calls no reusable workflow`);
    assert.ok(Number(job['timeout-minutes']) > 0, `${file}: ${name} has a timeout`);
    for (const forked of [{ repository: 'someone/unfold' }, { repository: 'webgrip/unfold' }]) {
      assert.equal(evaluate(String(job.if).split(' && ')[0], { github: forked }), false, `${file}: ${name} in ${forked.repository}`);
    }
  }
  for (const [file, workflow] of Object.entries(workflows)) {
    assert.deepEqual(workflow.permissions, { contents: 'read' }, `${file} grants read-only by default and widens per job`);
    assert.ok(!('pull_request_target' in workflow.on), `${file}: no workflow runs fork code with repository secrets`);
  }
});

test('no GitHub workflow or action names a Webgrip host, credential, composite or tracker, except the public tool that films a change', () => {
  const film = '.github/workflows/on_change_film.yml';
  const tool = /webgrip\/changeproof(?:\/comment)?@[0-9a-f]{40} # v\d+\.\d+\.\d+$/gm;
  assert.equal(text(film).match(tool)?.length, 2, `${film} names changeproof to film and to comment, by commit`);
  for (const file of githubTree()) {
    const named = file === film ? text(file).replace(tool, '') : text(file);
    assert.doesNotMatch(named, /webgrip|harbor|forgejo|openbao|vikunja|clickup|WEBGRIP_CI_TOKEN|OVSX_PAT|homelab/i, file);
  }
});

test('every action is local or pinned to a full commit, and every image is public and pinned by digest', () => {
  const pinned = /^[a-z0-9-]+\/[a-z0-9-]+(?:\/[a-z0-9/-]+)?@[0-9a-f]{40}$/;
  const checkSteps = (steps, label, composite) => {
    let checkedOut = composite;
    for (const step of steps) {
      if (step.uses?.startsWith('actions/checkout@')) checkedOut = true;
      if (step.uses?.startsWith('./')) {
        assert.ok(checkedOut, `${label}: checkout precedes the local action ${step.uses}`);
        assert.match(step.uses, /^\.\/\.github\/actions\/[a-z0-9-]+$/);
        const action = actions[step.uses.split('/').at(-1)];
        assert.equal(action.runs.using, 'composite');
        checkSteps(action.runs.steps, step.uses, true);
      } else if (step.uses) {
        assert.match(step.uses, pinned, `${label}: ${step.uses}`);
      }
      if (step.run) {
        if (composite) assert.equal(step.shell, 'bash', `${label}: composite steps name their shell`);
        const syntax = spawnSync('bash', ['-n'], { input: step.run, encoding: 'utf8' });
        assert.equal(syntax.status, 0, `${label}: ${syntax.stderr}`);
        for (const [, image] of step.run.matchAll(/(?:docker run [^\n]*?|image=)((?:docker\.io|ghcr\.io|mcr\.microsoft\.com)\/[^\s@]+(?:@\S+)?)/g)) {
          assert.match(image, /@sha256:[0-9a-f]{64}$/, `${label}: ${image}`);
        }
      }
    }
  };
  for (const { file, name, job } of allJobs()) {
    checkSteps(job.steps, `${file}: ${name}`, false);
    for (const image of [job.container?.image, ...Object.values(job.services ?? {}).map(service => service.image)].filter(Boolean)) {
      assert.match(image, /^(?:docker\.io|ghcr\.io|mcr\.microsoft\.com)\/[^@]+@sha256:[0-9a-f]{64}$/, `${file}: ${name}`);
    }
    for (const dependency of [job.needs ?? []].flat()) assert.ok(workflows[file].jobs[dependency], `${file}: ${name} needs a missing ${dependency}`);
    for (const [, dependency] of JSON.stringify(job).matchAll(/needs\.([a-z-]+)\./g)) assert.ok([job.needs ?? []].flat().includes(dependency), `${file}: ${name} reads undeclared dependency ${dependency}`);
  }
});

test('no workflow, action or image build pulls from Docker Hub, so CI needs neither a Docker account nor Docker Hub\'s anonymous rate limit', () => {
  for (const file of githubTree()) {
    assert.doesNotMatch(text(file), /docker\.io|tonistiigi|moby\/buildkit|binfmt|setup-qemu|setup-buildx|buildx create|--privileged|--sbom|dhi\.io/, file);
  }
  assert.doesNotMatch(text('apps/unfold/Dockerfile'), /^# syntax=/m, 'a syntax directive pulls its frontend from Docker Hub');
  for (const [, image] of text('apps/unfold/test/e2e/authentik.compose.yaml').matchAll(/image: \$\{[A-Z_]+:-([^}]+)\}/g)) {
    assert.match(image, /^(?:ghcr\.io|public\.ecr\.aws)\/[^@]+@sha256:[0-9a-f]{64}$/, image);
  }
});

test('the workflows read exactly the secrets the credentials page describes, the Cloudflare deploy token only in the site and documentation deploy jobs and the job that puts the page of a change online, the DNS write token only in the apply job of the dns environment, and the Renovate App only in Renovate', () => {
  const secretsIn = value => [...JSON.stringify(value).matchAll(/secrets\.(\w+)/g)].map(match => match[1]);
  assert.deepEqual([...new Set(secretsIn(workflows))].sort(), credentials(text(CREDENTIALS)).map(({ name }) => name).sort());
  for (const { file, name, job } of allJobs()) {
    const secrets = secretsIn(job);
    if (secrets.includes('CLOUDFLARE_API_TOKEN')) assert.ok((file === 'on_release_published.yml' && name.startsWith('site-')) || (file === 'on_docs_change.yml' && name === 'deploy') || (file === 'on_site_refresh.yml' && name === 'refresh') || (file === 'on_change_film.yml' && name === 'page'), `${file}: ${name} holds the deploy token`);
    if (secrets.includes('CLOUDFLARE_DNS_WRITE_TOKEN')) assert.ok(file === 'on_dns_change.yml' && name === 'apply' && job.environment === 'dns', `${file}: ${name} holds the DNS write token outside the dns environment's apply job`);
    assert.ok(!secrets.some(secret => secret.startsWith('RENOVATE_APP_')), 'Renovate credentials stay outside Actions');
    if (secrets.some(secret => secret.startsWith('PLOEG_PIN_APP_'))) assert.ok(file === 'on_ploeg_pin.yml' && name === 'auto-merge', `${file}: ${name} holds the Ploeg pin App key`);
  }
});

test('every secret on the credentials page says what it is for, what stops without it, who can replace it, how, and when it ends', () => {
  for (const { name, fields } of credentials(text(CREDENTIALS))) {
    assert.deepEqual(Object.keys(fields), CREDENTIAL_FIELDS, name);
    assert.match(fields.Ends, /^(\d{4}-\d{2}-\d{2}|unknown|never|not set)$/, name);
  }
});

test('Renovate runs outside delivery and the runner contract covers only this repository', () => {
  assert.equal(workflows['on_renovate.yml'], undefined);
  const runner = JSON.parse(text('.github/renovate-runner.json'));
  const { packageRules } = JSON.parse(text('renovate.json'));
  assert.ok(!packageRules.some(rule => rule.groupSlug === 'all-non-major' && rule.automerge));
  assert.deepEqual([runner.platform, runner.repositories, runner.autodiscover, runner.onboarding, runner.requireConfig], ['github', ['unfold-hq/unfold'], false, false, 'required']);
});

test('Renovate runs full pull request checks before automerge and limits ordinary runtime automerge to allowlisted non-majors', () => {
  const renovate = JSON.parse(text('renovate.json'));
  assert.equal(renovate.automerge, false);
  assert.equal(renovate.platformAutomerge, false);
  assert.equal(renovate.rebaseWhen, 'conflicted');
  const automatic = [...renovate.packageRules, renovate.vulnerabilityAlerts, renovate.lockFileMaintenance]
    .filter(rule => rule.automerge);
  for (const rule of automatic) {
    assert.ok(rule.addLabels.includes('full-ci'), rule.description);
    assert.notEqual(rule.platformAutomerge, true);
    assert.ok(!rule.matchUpdateTypes?.includes('major'), rule.description);
  }
  const runtime = automatic.find(rule => rule.groupSlug === 'reviewed-runtime');
  assert.deepEqual(runtime.matchPackageNames, ['dictionary-nl', 'nspell', '@astrojs/sitemap']);
  assert.deepEqual(runtime.matchDepTypes, ['dependencies']);
  assert.deepEqual(runtime.matchUpdateTypes, ['minor', 'patch']);
  assert.equal(runtime.minimumReleaseAge, '3 days');
  assert.ok(renovate.packageRules.some(rule =>
    rule.groupSlug === 'typescript-compiler' && rule.automerge === false && rule.matchPackageNames.includes('typescript')));
});

test('the Renovate runner allows every command a rule runs after an update, and a watched agent standard renders its pages', () => {
  const { allowedCommands } = JSON.parse(text('.github/renovate-runner.json'));
  const { packageRules } = JSON.parse(text('renovate.json'));
  const allows = command => allowedCommands.some(pattern => new RegExp(pattern).test(command.replaceAll('{{{newVersion}}}', '1.2.3')));
  const commands = packageRules.flatMap(rule => rule.postUpgradeTasks?.commands ?? []);
  assert.deepEqual(commands.filter(command => !allows(command)), [], 'Renovate skips a command the runner does not list and fails the update');
  const standard = packageRules.find(rule => rule.matchDepTypes?.includes('agent-standard')).postUpgradeTasks;
  const render = text('mise.toml').match(/^\[tasks\.agent-standards\]\nrun = "(.+)"$/m)[1];
  assert.deepEqual(standard.commands.slice(-2), ['uv run --frozen python scripts/ploeg-contract.py fetch', render], 'Renovate renders with the command people run, after it unpacks the Ploeg bundle whose decisions the catalogue names');
  assert.deepEqual(standard.fileFilters, ['apps/unfold/docs/research/agent-standards/*.md']);
});

test('a pull request that brings a browser proof is filmed without write access, a secret or a say in the gate', () => {
  const workflow = workflows['on_change_film.yml'];
  assert.deepEqual(Object.keys(workflow.on).sort(), ['pull_request']);
  assert.ok(workflow.on.pull_request.paths.includes('apps/unfold/proof/**'));
  const { film } = workflow.jobs;
  assert.deepEqual(Object.keys(workflow.jobs), ['film', 'page', 'comment']);
  assert.equal(film.permissions, undefined, 'it keeps the read-only default');
  assert.doesNotMatch(JSON.stringify(film), /secrets\./);
  assert.equal(film.steps[0].with['persist-credentials'], false);
  assert.equal(film.container.image, workflows['on_nightly.yml'].jobs['browser-suite'].container.image, 'one Playwright image runs the browser flows and the film');
  const tool = film.steps.at(-1);
  assert.equal(tool.with.publish, 'false', 'the job that runs the change posts nothing');
  assert.ok(text('.github/workflows/on_change_film.yml').includes(`${tool.uses} # ${tool.with.version}\n`), 'the action and the program it installs are one release');
});

test('the film reaches the pull request through a job that may write and runs none of the change, and never for a fork', () => {
  const workflow = workflows['on_change_film.yml'];
  const { film, comment } = workflow.jobs;
  assert.deepEqual(comment.permissions, { contents: 'write', 'pull-requests': 'write' });
  assert.doesNotMatch(JSON.stringify(comment), /secrets\./);
  assert.equal(comment.steps.length, 1, 'it checks nothing out and runs one tool');
  const [tool] = comment.steps;
  assert.deepEqual([tool.uses.replace('/comment@', '@'), tool.with.version], [film.steps.at(-1).uses, film.steps.at(-1).with.version], 'both jobs use one release');
  assert.equal(tool.with.place, 'description');
  assert.equal(tool.with['media-branch'], 'changeproof-pictures', 'pictures stay off the code\'s branches');
  const runs = (repository, url) => evaluate(comment.if.replaceAll('film-url', 'film_url'), { cancelled: () => false, needs: { film: { outputs: { film_url: url } } }, github: { event: { pull_request: { head: { repo: { full_name: repository } } } } } });
  assert.equal(runs('unfold-hq/unfold', 'https://example.test/film'), true);
  assert.equal(runs('someone/unfold', 'https://example.test/film'), false);
  assert.equal(runs('unfold-hq/unfold', ''), false, 'without a film there is nothing to show');
});

test('the page of a change goes online through a job that installs its tools from the base and runs none of the change, and never for a fork', () => {
  const { page } = workflows['on_change_film.yml'].jobs;
  assert.equal(page.permissions, undefined, 'it keeps the read-only default');
  const checkouts = page.steps.filter(step => step.uses?.startsWith('actions/checkout@'));
  assert.deepEqual(checkouts.map(step => step.with), [{ ref: '${{ github.event.pull_request.base.sha }}', 'persist-credentials': false }]);
  const holders = page.steps.filter(step => JSON.stringify(step).includes('secrets.'));
  assert.deepEqual(holders.map(step => step.id), ['publish'], 'one step holds the deploy token');
  assert.match(holders[0].run, /wrangler preview .*--name "pr-\$NUMBER"/, 'it makes a preview of its own Worker and deploys nothing');
  assert.doesNotMatch(holders[0].run, /wrangler deploy/);
  assert.ok(page.steps.some(step => step.run?.includes('--frozen-lockfile --ignore-scripts')));
  const runs = (repository, url) => evaluate(page.if.replaceAll('page-url', 'page_url'), { cancelled: () => false, needs: { film: { outputs: { page_url: url } } }, github: { event: { pull_request: { head: { repo: { full_name: repository } } } } } });
  assert.equal(runs('unfold-hq/unfold', 'https://example.test/page'), true);
  assert.equal(runs('someone/unfold', 'https://example.test/page'), false);
  assert.equal(runs('unfold-hq/unfold', ''), false);
});

test('a pull request runs the push\'s checks without write access or secrets, and builds and scans the image contexts from a fork too', () => {
  assert.deepEqual(Object.keys(pr.on).sort(), ['merge_group', 'pull_request', 'workflow_dispatch']);
  assert.deepEqual(Object.keys(pr.jobs).sort(), ['agent-trace', 'agents-check', 'benchmark', 'build-contexts', 'checks', 'checks-unfold', 'gate', 'ploeg-pin', 'release-policy', 'vscode-integration', 'warnings']);
  for (const workflow of [pr, source, train]) {
    const job = workflow.jobs['checks-unfold'];
    assert.deepEqual(job.strategy, { 'fail-fast': false, matrix: { shard: [1, 2] } });
    assert.equal(job.steps.at(-1).with.shard, '${{ matrix.shard }}');
  }
  assert.equal(actions.verify.runs.steps.find(step => step.run?.includes('mise run verify')).env.UNFOLD_TEST_SHARD, '${{ inputs.shard }}');
  const withoutCondition = ({ if: _, needs, ...job }) => job;
  for (const name of ['checks', 'checks-unfold']) assert.deepEqual(withoutCondition(pr.jobs[name]), withoutCondition(source.jobs[name]), name);
  assert.deepEqual(pr.jobs.warnings, source.jobs.warnings);
  const pin = pr.jobs['ploeg-pin'].steps.map(step => step.run).filter(Boolean);
  for (const step of source.jobs['ploeg-pin'].steps.filter(step => step.run)) assert.ok(pin.includes(step.run));
  assert.equal(pin.filter(command => command.includes('ploeg-contract.py fetch')).length, 1);
  assert.ok(pin.some(command => command.includes('docs.py --domain-check')));
  assert.ok(pin.some(command => command.includes('docs.py --stage-only')));
  assert.ok(pr.jobs['agents-check'].steps.some(step => step.run === 'mise run agents-check'));
  assert.ok(pr.jobs['release-policy'].steps.some(step => step.uses === './.github/actions/release-policy'));
  for (const [name, job] of Object.entries(pr.jobs)) {
    assert.deepEqual(job.permissions, name === 'benchmark' ? { actions: 'read' } : undefined);
    const secrets = [...JSON.stringify(job).matchAll(/secrets\.([A-Z_]+)/g)].map(match => match[1]);
    assert.deepEqual(secrets, [], name);
  }
  assert.deepEqual(pr.jobs['build-contexts'].steps.at(-1), { uses: './.github/actions/build-contexts' }, 'the image context takes no credential, so no pull request skips it');
  const contexts = actions['build-contexts'];
  assert.equal(contexts.inputs, undefined);
  assert.doesNotMatch(JSON.stringify(contexts), /docker login|dhi\.io|DOCKERHUB/);
  const gates = contexts.runs.steps.filter(step => step.uses === './.github/actions/cve-gate');
  assert.deepEqual(gates.map(step => [step.with['image-name'], step.with['image-source'], step.with['budgets-file']]), [['unfold', 'docker', 'apps/unfold/ops/security/cve-budgets.yaml']], 'the image is held to its CVE budget before a merge');
  const verify = actions.verify.runs.steps.find(step => /mise run verify/.test(step.run ?? ''));
  assert.equal(verify.env.UNFOLD_REQUIRE_IMPORT_NOTES, 'true');
});

test('a pull request and a merge group count only the CVE findings the base commit\'s image lacks, and the release train, the run on development and the publication hold the absolute budget', () => {
  const contexts = actions['build-contexts'];
  const gates = contexts.runs.steps.filter(step => step.uses === './.github/actions/cve-gate');
  const baseBuild = contexts.runs.steps.find(step => step.name === 'Container build contexts of the base commit');
  assert.equal(baseBuild.env.BASE_SHA, range.BASE, 'the base is the commit the pull request or the merge group lands on');
  assert.doesNotMatch(baseBuild.run, /docker login|secrets\.|GITHUB_TOKEN/);
  const comparing = ['pull_request', 'merge_group'];
  const absolute = [...new Set([...Object.keys(train.on), ...Object.keys(source.on), 'workflow_dispatch', 'push'])];
  assert.ok(absolute.includes('schedule') && absolute.includes('workflow_run') && absolute.includes('push'));
  for (const event_name of [...comparing, ...absolute]) {
    const compares = comparing.includes(event_name);
    assert.equal(evaluate(baseBuild.if, { github: { event_name } }), compares, `base build on ${event_name}`);
    assert.deepEqual(gates.map(step => evaluate(step.with['baseline-ref'], { github: { event_name } })), compares ? ['unfold:base'] : [''], `baseline on ${event_name}`);
  }
  assert.match(baseBuild.run, /--tag unfold:base /, 'the base build tags the image the gate compares with');
  assert.equal(actions['cve-gate'].inputs['baseline-ref'].default, '', 'the gate is absolute unless a caller names a base image');
  for (const { file, name, job } of allJobs()) {
    for (const step of job.steps.filter(step => step.uses === './.github/actions/cve-gate')) assert.equal(step.with['baseline-ref'], undefined, `${file}: ${name} holds the absolute budget`);
  }
  for (const workflow of [train, source]) assert.deepEqual(workflow.jobs['build-contexts'].steps.at(-1), { uses: './.github/actions/build-contexts' }, 'the train and the run on development call the same action, which derives its mode from the event');
  assert.ok(publisher.jobs['unfold-release-image'].steps.some(step => step.uses === './.github/actions/cve-gate'), 'publication still runs the gate');
});

test('a pull request that changes Unfold for people carries a release note, and every image ships the notes of its release', () => {
  assert.ok(pr.jobs.gate.needs.includes('release-policy'));
  assert.match(pr.jobs['release-policy'].steps.at(-1).run, /apps\/unfold\/scripts\/changelog\.ts require --base/);
  const published = read('.github/workflows/on_release_published.yml');
  const steps = published.jobs['unfold-release-build'].steps;
  assert.equal(steps[0].with['fetch-depth'], 0, 'resolving the notes reads every release tag');
  const resolve = steps.findIndex(step => /changelog\.ts resolve/.test(step.run ?? ''));
  assert.ok(resolve > 0 && resolve < steps.findIndex(step => step.id === 'build'), 'the notes are resolved before the image is built');
});

test('a pull request scans only the commits it adds for secrets, with the repository\'s gitleaks rules and the docs scan\'s pinned image', () => {
  const job = pr.jobs['release-policy'];
  assert.equal(job.steps[0].with['fetch-depth'], 0, 'the base commit must be in the clone for the range to resolve');
  const scan = job.steps.find(step => step.run?.includes('ghcr.io/gitleaks/'));
  assert.deepEqual(scan.env, range);
  assert.match(scan.run, /--network none/);
  assert.match(scan.run, / git \/repo --config \/repo\/\.gitleaks\.toml --log-opts="\$\{BASE:-origin\/development\}\.\.\$\{HEAD_SHA:-HEAD\}"/);
  const image = image => image.match(/ghcr\.io\/gitleaks\/gitleaks:\S+/)[0];
  assert.equal(image(scan.run), image(workflows['on_docs_change.yml'].jobs.build.steps.map(step => step.run ?? '').join('\n')), 'one gitleaks release scans the docs and the pull requests');
  assert.doesNotMatch(JSON.stringify(job), /gitleaks-action|GITLEAKS_LICENSE/);
});

test('a merge group runs the pull request checks against the queue\'s base and head, and the gate reports on it', () => {
  assert.equal(pr.on.merge_group, null);
  assert.deepEqual(pr.jobs['agent-trace'].steps.at(-1).env, range);
  assert.deepEqual(pr.jobs['release-policy'].steps.at(-1).env, range);
  assert.doesNotMatch(pr.jobs.gate.if, /event_name|pull_request/, 'the gate reports on every event, the merge group included');
});

const heavy = ['build-contexts', 'checks', 'checks-unfold'];
const fullRun = "github.event_name != 'pull_request' || github.base_ref != 'development' || contains(github.event.pull_request.labels.*.name, 'full-ci')";
const evaluateFull = (expression, { event_name, base_ref, labels = [] }) => evaluate(String(expression).replace('github.event.pull_request.labels.*.name', 'labels'), { github: { event_name, base_ref }, labels, contains: (list, value) => list.includes(value) });
const events = [
  [{ event_name: 'merge_group' }, true],
  [{ event_name: 'workflow_dispatch' }, true],
  [{ event_name: 'pull_request', base_ref: 'development' }, false],
  [{ event_name: 'pull_request', base_ref: 'development', labels: ['dependencies'] }, false],
  [{ event_name: 'pull_request', base_ref: 'development', labels: ['full-ci'] }, true],
  [{ event_name: 'pull_request', base_ref: 'main' }, true],
];

test('a pull request to development runs the fast jobs, and the merge queue, a manual run, a full-ci label or a pull request to main run every job', () => {
  assert.deepEqual(pr.on.pull_request.types, ['opened', 'synchronize', 'reopened', 'labeled'], 'adding the full-ci label starts a full run');
  assert.equal(pr.jobs.benchmark.if, `${guard} && github.event_name == 'workflow_dispatch'`);
  for (const [name, job] of Object.entries(pr.jobs)) {
    if (['benchmark', 'gate', 'warnings'].includes(name)) continue;
    assert.deepEqual(job.needs, ['benchmark']);
    for (const [event, full] of events) {
      const allowed = duplicate => evaluate(job.if.replace('github.event.pull_request.labels.*.name', 'labels'), {
        github: event, labels: event.labels ?? [], contains: (list, value) => list.includes(value),
        cancelled: () => false, needs: { benchmark: { outputs: { duplicate } } },
      });
      const manual = event.event_name === 'workflow_dispatch';
      assert.equal(allowed(manual ? 'false' : ''), full || !heavy.includes(name), name);
      if (manual) {
        assert.equal(allowed('true'), false);
        assert.equal(allowed(''), false);
      }
    }
  }
  const fast = pr.jobs['ploeg-pin'].steps.at(-1);
  for (const [event, full] of events) assert.equal(evaluateFull(fast.if, event), !full);
  assert.ok(fast.run.includes('npm ci'));
  for (const task of ['test/dutch.test.mjs', 'scripts/scheduled-ci.test.mjs', 'design:check', 'icons:check', 'license:check', 'npm run typecheck']) assert.ok(fast.run.includes(task), task);
  assert.deepEqual(pr.jobs['vscode-integration'].steps.at(-1), { if: "steps.scope.outputs.run == 'true'", uses: './.github/actions/vscode-integration' }, 'the pull request runs the suite through the same action as the weekly run');
  assert.equal(actions['vscode-integration'].runs.steps.find(step => step.id === 'suite').run, 'xvfb-run -a mise run vscode-integration', 'the extension runs in a real, headless VS Code');
  assert.deepEqual(actions['vscode-integration'].runs.steps.at(-1).if, 'always()', 'each leg writes its own result to the job summary, red or green');
  assert.deepEqual(pr.jobs['vscode-integration'].steps.find(step => step.id === 'scope').env, { EVENT: '${{ github.event_name }}', ...range }, 'the suite reads the same range as the other pull request checks');
});

test('the VS Code integration suite also runs weekly and on command against the current Stable and Insiders, one leg each, blocking nothing', () => {
  const schedule = workflows['on_schedule.yml'];
  assert.deepEqual(Object.keys(schedule.on).sort(), ['schedule', 'workflow_dispatch']);
  const job = schedule.jobs['vscode-integration'];
  assert.equal(job.if, guard);
  assert.deepEqual(job.strategy, { 'fail-fast': false, matrix: { target: ['stable', 'insiders'] } }, 'a red Insiders leg does not cancel the Stable one');
  assert.deepEqual(job.steps.at(-1), { uses: './.github/actions/vscode-integration', with: { targets: '${{ matrix.target }}' } });
  assert.deepEqual(job.permissions, undefined, 'it keeps the workflow\'s read-only token');
  assert.equal(job.env.MISE_AUTO_INSTALL, 'false');
  for (const { file, name, job: other } of allJobs()) assert.ok(![].concat(other.needs ?? []).includes('vscode-integration') || file === 'on_pull_request.yml' || name === 'report', `${file}: nothing but the issue report waits for the weekly run`);
  assert.equal(actions['vscode-integration'].inputs.targets.default, 'stable,insiders');
});

test('the process map is checked on a pull request against the Ploeg it names, and every week against the Ploeg Unfold is pinned to', () => {
  const commands = job => job.steps.map(step => step.run).filter(Boolean);
  const onPullRequest = commands(pr.jobs['agents-check']);
  assert.ok(onPullRequest.includes('mise exec node -- npm --prefix scripts/process-map test'));
  assert.ok(onPullRequest.includes('mise exec node -- npm --prefix scripts/process-map run check'));
  assert.ok(commands(workflows['on_schedule.yml'].jobs['process-map']).includes('mise exec node -- node scripts/process-map/build.mjs --check --pinned-ploeg'));
});

test('manual benchmarks defer to active full checks without cancelling an earlier run', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'benchmark-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  assert.match(pr.concurrency.group, /github.event_name == 'workflow_dispatch' && github.run_id/);
  const step = pr.jobs.benchmark.steps[0];
  assert.match(step.run, /runs\?head_sha=\$GITHUB_SHA/);
  const simulate = (runs, skipped = 'false') => {
    const script = `gh() {
      if [[ "$*" == *"/jobs?"* ]]; then echo "$SKIPPED"; else printf '%s' "$RUNS"; fi
    }
    ${step.run}`;
    const env = { ...process.env, RUNS: runs, SKIPPED: skipped, GITHUB_RUN_ID: '20', GITHUB_OUTPUT: path.join(directory, 'output'), GITHUB_STEP_SUMMARY: path.join(directory, 'summary') };
    fs.writeFileSync(env.GITHUB_OUTPUT, '');
    const result = spawnSync('bash', ['-c', script], { env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return fs.readFileSync(env.GITHUB_OUTPUT, 'utf8').trim();
  };
  assert.equal(simulate(''), 'duplicate=false');
  assert.equal(simulate('20 workflow_dispatch self\n21 workflow_dispatch later'), 'duplicate=false');
  assert.equal(simulate('19 workflow_dispatch earlier'), 'duplicate=true');
  assert.equal(simulate('21 merge_group queue'), 'duplicate=true');
  assert.equal(simulate('19 pull_request fast', 'true'), 'duplicate=false');
  assert.equal(simulate('19 pull_request full'), 'duplicate=true');
});

test('the pull request gate waits for every job except the advisory ones, and passes only when each that had to run succeeded', () => {
  const gate = pr.jobs.gate;
  const advisory = ['agent-trace', 'warnings'];
  assert.deepEqual([...gate.needs].sort(), Object.keys(pr.jobs).filter(name => name !== 'gate' && !advisory.includes(name)).sort());
  assert.equal(gate.if, `${guard} && always() && needs.benchmark.outputs.duplicate != 'true'`);
  const step = gate.steps.find(candidate => candidate.run);
  assert.equal(step.env.FULL, `\${{ ${fullRun} }}`, 'the gate asks for the heavy jobs exactly when they run');
  for (const [event, full] of events) assert.equal(evaluateFull(step.env.FULL, event), full, JSON.stringify(event));
  const run = (needs, full) => spawnSync('bash', ['-eo', 'pipefail', '-c', step.run], { env: { ...process.env, FULL: String(full), NEEDS: JSON.stringify(needs, null, 2) }, encoding: 'utf8' }).status;
  const all = value => Object.fromEntries(gate.needs.map(name => [name, { result: value, outputs: {} }]));
  assert.equal(run({ ...all('success'), benchmark: { result: 'skipped' } }, true), 0);
  assert.equal(run({ ...all('success'), benchmark: { result: 'failure' } }, true), 1);
  const fast = Object.fromEntries(Object.entries(all('success')).map(([name, need]) => [name, heavy.includes(name) ? { ...need, result: 'skipped' } : need]));
  for (const full of [true, false]) {
    assert.equal(run(all('success'), full), 0, `full=${full}`);
    for (const failed of ['failure', 'cancelled', 'skipped']) {
      assert.equal(run({ ...all('success'), 'release-policy': { result: failed, outputs: {} } }, full), 1, `fast job ${failed}, full=${full}`);
    }
    for (const failed of ['failure', 'cancelled']) {
      for (const name of heavy) assert.equal(run({ ...all('success'), [name]: { result: failed, outputs: {} } }, full), 1, `${name} ${failed}, full=${full}`);
    }
    assert.equal(run({}, full), 1);
  }
  assert.equal(run(fast, false), 0, 'a fast run passes with the heavy jobs skipped');
  assert.equal(run(fast, true), 1, 'the merge queue never passes with a heavy job skipped');
  for (const name of heavy) assert.equal(run({ ...all('success'), [name]: { result: 'skipped', outputs: {} } }, true), 1, `${name} skipped in a full run`);
});

const repeatedByTheTrain = ['checks', 'checks-unfold', 'build-contexts', 'ploeg-pin'];

test('the release train repeats the push\'s checks only when no push check passed on the head, and releases nothing after a failed one', () => {
  const evaluated = (name, { unreleased = 'true', checked = 'false', unfold_pending = 'true', site_pending = 'true', failed = false, stopped = false } = {}) => evaluate(train.jobs[name].if, {
    github: { ref_name: 'development' },
    vars: { UNFOLD_RELEASES_ENABLED: 'true' },
    needs: { pending: { outputs: { unreleased, checked, unfold_pending, site_pending } } },
    failure: () => failed,
    cancelled: () => stopped,
  });
  for (const name of repeatedByTheTrain) {
    assert.equal(source.jobs[name].if, guard, `${name}: a push run never skips it, so a push run that passed ran it`);
    assert.deepEqual(train.jobs[name].steps.at(-1), source.jobs[name].steps.at(-1), `${name}: the train repeats what the push ran`);
    assert.equal(evaluated(name), true, name);
    assert.equal(evaluated(name, { checked: 'true' }), false, `${name} after a push check that passed`);
    assert.equal(evaluated(name, { checked: '' }), true, `${name} without an answer`);
    assert.equal(evaluated(name, { unreleased: 'false' }), false, `${name} with nothing to release`);
  }
  for (const name of ['release', 'site-release']) {
    assert.equal(evaluated(name, { checked: 'true' }), true, name);
    assert.equal(evaluated(name, { failed: true }), false, `${name} after a failed check`);
    assert.equal(evaluated(name, { stopped: true }), false, `${name} in a cancelled run`);
  }
  assert.equal(evaluated('release', { unfold_pending: 'false' }), false, 'a site-only change skips Unfold');
  assert.equal(evaluated('site-release', { unfold_pending: 'false' }), true, 'the site can release independently');
  assert.equal(evaluated('site-release', { site_pending: 'false' }), false, 'an Unfold-only change skips the site');
  assert.equal(evaluated('release', { site_pending: 'false' }), true, 'Unfold can release independently');
  assert.deepEqual(train.jobs.pending.permissions, { contents: 'read', actions: 'read' });
  assert.deepEqual(train.jobs.pending.outputs.checked, '${{ steps.checked.outputs.checked }}');
  const lookup = train.jobs.pending.steps.find(step => step.id === 'checked');
  assert.deepEqual([lookup.run, lookup.env.HEAD], ['sh scripts/release-train.sh checked "$HEAD"', '${{ steps.pending.outputs.sha }}']);
});

test('the release train believes only a push check on development that passed on the exact commit', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'release-train-'));
  const asked = path.join(directory, 'asked');
  const answer = (body, status = 0) => {
    fs.writeFileSync(path.join(directory, 'gh'), `#!/bin/sh\nprintf '%s\\n' "$*" > '${asked}'\nprintf '%s' '${body}'\nexit ${status}\n`, { mode: 0o755 });
    return runShell(`sh ${root}/scripts/release-train.sh checked 0123abc`, { PATH: `${directory}:${process.env.PATH}`, GITHUB_REPOSITORY: 'unfold-hq/unfold' });
  };
  for (const [body, status, checked] of [['1', 0, 'true'], ['2', 0, 'true'], ['0', 0, 'false'], ['', 0, 'false'], ['null', 0, 'false'], ['1', 1, 'false']]) {
    const result = answer(body, status);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.outputs, { checked }, `${JSON.stringify(body)} with exit ${status}`);
  }
  const query = new URL(fs.readFileSync(asked, 'utf8').split(' ')[1], 'https://api.github.com');
  assert.equal(query.pathname, '/repos/unfold-hq/unfold/actions/workflows/on_source_change.yml/runs');
  assert.deepEqual(Object.fromEntries(query.searchParams), { head_sha: '0123abc', branch: 'development', event: 'push', status: 'success', per_page: '1' });
});

test('the release train versions Unfold and the site from a checked development head, with the repository\'s own toolchain', () => {
  assert.deepEqual(Object.keys(train.on).sort(), ['schedule', 'workflow_dispatch', 'workflow_run']);
  assert.match(train.on.schedule[0].cron, /^\d+ \* \* \* \*$/);
  assert.deepEqual(train.on.workflow_run, { workflows: [workflows['on_source_change.yml'].name.replace(/[[\]*?+!]/g, '\\$&')], types: ['completed'], branches: ['development'] });
  assert.deepEqual(train.concurrency, { group: 'release-train', 'cancel-in-progress': false });
  assert.deepEqual(Object.keys(train.jobs).sort(), ['build-contexts', 'checks', 'checks-unfold', 'pending', 'ploeg-pin', 'release', 'report', 'site-release']);
  for (const ref_name of ['development', 'main', 'topic']) {
    for (const gate of ['', 'false', 'true']) {
      const context = { github: { ref_name }, vars: { UNFOLD_RELEASES_ENABLED: gate }, needs: { pending: { outputs: { unfold_pending: 'true', site_pending: 'true' } } }, failure: () => false, cancelled: () => false };
      for (const name of ['pending', 'release', 'site-release']) assert.equal(evaluate(train.jobs[name].if, context), ref_name === 'development' && gate === 'true', `${name} ${ref_name} ${gate}`);
    }
  }
  for (const [event_name, conclusion, starts] of [['schedule', undefined, true], ['workflow_dispatch', undefined, true], ['workflow_run', 'success', true], ['workflow_run', 'failure', false], ['workflow_run', 'cancelled', false]]) {
    const context = { github: { ref_name: 'development', event_name, event: { workflow_run: { conclusion } } }, vars: { UNFOLD_RELEASES_ENABLED: 'true' } };
    assert.equal(evaluate(train.jobs.pending.if, context), starts, `${event_name} ${conclusion}`);
  }
  for (const name of ['checks', 'checks-unfold', 'build-contexts', 'ploeg-pin']) {
    assert.deepEqual(train.jobs[name].needs, ['pending']);
    assert.equal(train.jobs[name].steps[0].with.ref, '${{ needs.pending.outputs.sha }}', name);
  }
  assert.deepEqual(train.jobs.release.needs, ['pending', 'checks', 'checks-unfold', 'build-contexts', 'ploeg-pin']);
  assert.deepEqual(train.jobs['site-release'].needs, train.jobs.release.needs);
  for (const [name, directory] of [['release', 'apps'], ['site-release', 'apps/site']]) {
    const job = train.jobs[name];
    assert.deepEqual(job.permissions, { contents: 'write', actions: 'write' }, name);
    const at = predicate => job.steps.findIndex(predicate);
    const install = at(step => step.run === 'mise exec node -- npm ci --prefix scripts/release-config --omit=dev --ignore-scripts --no-audit --no-fund');
    const head = at(step => step.id === 'head');
    const release = at(step => step.id === 'release');
    const dispatch = at(step => /^gh workflow run on_release_published\.yml /.test(step.run ?? ''));
    assert.ok(install >= 0 && install < head && head < release && release === dispatch - 1 && dispatch === job.steps.length - 1, name);
    if (name === 'release') assert.ok(at(step => step.uses === './.github/actions/release-policy') > install && at(step => step.uses === './.github/actions/release-policy') < head);
    assert.equal(job.steps[release].if, "steps.head.outputs.current == 'true'");
    assert.equal(job.steps[release]['working-directory'], directory, name);
    assert.equal(job.steps[release].env.GITHUB_TOKEN, '${{ github.token }}');
    assert.match(job.steps[release].run, /scripts\/release-config\/node_modules\/semantic-release\/bin\/semantic-release\.js"$/);
    assert.equal(job.steps[dispatch].run, 'gh workflow run on_release_published.yml --repo "$GITHUB_REPOSITORY" --ref "$TAG" -f tag="$TAG"', 'a tag GITHUB_TOKEN pushes starts no workflow, but a dispatch at that tag does, and signs under the tag ref');
    assert.equal(job.steps[dispatch].if, "steps.release.outputs.tag != ''");
  }
  const stable = source.jobs['site-release'];
  assert.deepEqual(stable.steps.slice(-2).map(step => step.run), train.jobs['site-release'].steps.slice(-2).map(step => step.run));
  for (const ref of ['refs/heads/development', 'refs/heads/main']) {
    for (const event_name of ['push', 'workflow_dispatch']) assert.equal(evaluate(stable.if, { github: { event_name, ref }, vars: { UNFOLD_RELEASES_ENABLED: 'true' } }), event_name === 'push' && ref === 'refs/heads/main');
  }
  for (const { file, job } of allJobs()) {
    if (JSON.stringify(job).includes('semantic-release.js')) assert.ok(['on_release_train.yml', 'on_source_change.yml', 'on_release_preview.yml'].includes(file), file);
  }
  assert.match(workflows['on_release_preview.yml'].jobs.preview.steps.at(-1).run, /semantic-release\.js" --dry-run$/);
});

test('the release configuration files Unfold\'s release as a draft, so publication attaches its assets before GitHub makes it immutable', () => {
  process.env.GITHUB_TOKEN ||= 'github-workflow-policy-test';
  for (const [file, draft] of [['apps/.releaserc.cjs', true], ['apps/site/.releaserc.cjs', false]]) {
    delete require.cache[path.join(root, file)];
    const config = require(path.join(root, file));
    const github = config.plugins.find(plugin => Array.isArray(plugin) && plugin[0] === '@semantic-release/github');
    assert.deepEqual(github[1], { successComment: false, failComment: false, releasedLabels: false, draftRelease: draft }, file);
    delete require.cache[path.join(root, file)];
  }
});

test('publication signs keyless only in on_release_published.yml at a release tag, after the CVE gate, under the identity the cluster admits', () => {
  assert.deepEqual(Object.keys(publisher.on).sort(), ['release', 'workflow_dispatch']);
  assert.deepEqual(publisher.on.release.types, ['published']);
  for (const { file, name, job } of allJobs()) {
    const signs = /cosign (?:sign|attest)|attest-build-provenance/.test(JSON.stringify(job));
    if (signs) {
      assert.equal(file, 'on_release_published.yml', `${file}: ${name} signs outside the admitted workflow`);
      assert.equal(job.permissions['id-token'], 'write', name);
      assert.ok(job.needs.includes('parse-release-tag'), `${name} signs only a parsed release tag`);
    }
  }
  const parse = publisher.jobs['parse-release-tag'].steps[0].run;
  const valid = 'unfold-v0.4.0-rc.5';
  assert.equal(runShell(parse, { WORKFLOW_EVENT: 'workflow_dispatch', RELEASE_TAG: valid, SELECTED_REF: `refs/tags/${valid}` }).status, 0);
  assert.equal(runShell(parse, { WORKFLOW_EVENT: 'workflow_dispatch', RELEASE_TAG: valid, SELECTED_REF: 'refs/heads/development' }).status, 1, 'a dispatch on a branch would sign under a branch identity');
  const image = publisher.jobs['unfold-release-image'];
  const at = predicate => image.steps.findIndex(predicate);
  const digest = at(step => step.id === 'digest');
  const gate = at(step => step.uses === './.github/actions/cve-gate');
  const sign = at(step => /cosign sign --yes "\$REF"/.test(step.run ?? ''));
  assert.ok(digest < gate && gate < sign, 'the CVE gate runs on the pushed digest before anything signs it');
  assert.equal(image.steps[gate].with['budgets-file'], 'apps/unfold/ops/security/cve-budgets.yaml');
  const identities = [...JSON.stringify(publisher).matchAll(/--certificate-identity-regexp '([^']+)'/g)].map(match => match[1].replace(/\\\\/g, '\\'));
  assert.ok(identities.length >= 2);
  for (const identity of identities) assert.equal(identity, KEYLESS_SIGNER);
  const registry = text('scripts/release_registry.py').match(/^GITHUB_SIGNER = r'(.+)'$/m)[1];
  assert.equal(registry, KEYLESS_SIGNER, 'the publisher verifies the identity the workflow signs with');
  const platforms = publisher.jobs['unfold-release-build'];
  assert.deepEqual(image.needs, ['parse-release-tag', 'unfold-release-build']);
  assert.deepEqual(platforms.permissions, { contents: 'read', packages: 'write' }, 'a platform build pushes one platform and signs nothing');
  const buildStep = platforms.steps.find(step => step.id === 'build');
  assert.match(buildStep.run, /docker buildx build --builder default /);
  assert.match(buildStep.run, /--platform "linux\/\$ARCH"/);
  assert.match(buildStep.run, /--label org\.opencontainers\.image\.source="\$SOURCE"/);
  assert.match(buildStep.run, /--provenance=mode=max/);
  assert.match(buildStep.run, /--output "type=image,name=\$\{IMAGE\}:build-\$\{VERSION\}-\$\{ARCH\},push=true"/, 'the docker driver cannot push by digest, so each platform pushes under its own build tag');
  const pushedTags = [...buildStep.run.matchAll(/name=\$\{IMAGE\}:([^,"]+)/g)].map(match => match[1].replace('${VERSION}', '0.4.0-rc.134').replace('${ARCH}', 'arm64'));
  assert.deepEqual(pushedTags, ['build-0.4.0-rc.134-arm64']);
  for (const tag of pushedTags) assert.doesNotMatch(tag, /^v?\d/, 'a platform tag never reads as a version, or a consumer\'s Renovate takes it for a newer release than the multi-platform index');
  assert.equal(buildStep.env.SOURCE, 'https://github.com/unfold-hq/unfold');
  const merge = at(step => step.id === 'merge');
  for (const { arch } of platforms.strategy.matrix.include) {
    assert.equal(platforms.outputs[arch], `\${{ steps.build.outputs.${arch} }}`);
    assert.equal(image.steps[merge].env[arch.toUpperCase()], `\${{ needs.unfold-release-build.outputs.${arch} }}`);
  }
  assert.ok(merge < digest, 'the index is tagged before its digest is resolved, gated and signed');
  assert.match(image.steps[digest].run, /digest="\$\(python3 scripts\/published_digest\.py unfold "\$VERSION"\)"/, 'GHCR can answer "not found" for a tag it accepted a moment ago, so the digest is read by the script that waits for it');
  assert.doesNotMatch(JSON.stringify(image), /imagetools inspect \\"\$IMAGE:\$VERSION/, 'no step reads the new tag without waiting');
  assert.match(image.steps[merge].run, /docker buildx imagetools create \\\n\s+--annotation index:org\.opencontainers\.image\.source="\$SOURCE"/);
  assert.equal(image.steps[merge].env.SOURCE, 'https://github.com/unfold-hq/unfold');
  const signing = image.steps[sign].run;
  assert.match(signing, /cosign attest --yes --type cyclonedx --predicate "\$\{RUNNER_TEMP\}\/sbom\.cdx\.json" "\$REF"/);
  assert.match(signing, /for arch in amd64 arm64; do[\s\S]+cosign attest --yes --type cyclonedx --predicate "\$\{RUNNER_TEMP\}\/sbom-\$arch\.cdx\.json" "\$IMAGE@\$platform"/, 'each platform image carries its own signed SBOM');
});

test('a stable release takes the image its candidate signed and never builds one', () => {
  const steps = publisher.jobs['unfold-release-build'].steps;
  const at = predicate => steps.findIndex(predicate);
  const copy = at(step => step.run === 'mise exec cosign@2.6.5 -- python3 scripts/stable_release.py copy-image unfold "$VERSION"');
  const probe = at(step => step.id === 'probe');
  const build = at(step => step.id === 'build');
  assert.ok(copy > at(step => step.name === 'Sign in to GHCR') && copy < probe && probe < build, 'the probe finds the copied image, so nothing builds');
  const contains = (value, part) => value.includes(part);
  for (const [version, copies] of [['0.4.0', true], ['0.4.0-rc.213', false]]) {
    for (const step of [copy - 1, copy]) assert.equal(evaluate(steps[step].if, { contains, needs: { 'parse-release-tag': { outputs: { version } } } }), copies, version);
  }
  const refusal = steps[build].run.split('\n').slice(0, 2).join('\n');
  assert.equal(runShell(refusal, { VERSION: '0.4.0' }).status, 1);
  assert.match(runShell(refusal, { VERSION: '0.4.0' }).stderr, /never builds one/);
  assert.equal(runShell(refusal, { VERSION: '0.4.0-rc.213' }).status, 0);
  assert.equal(steps[0].with['fetch-depth'], 0, 'the candidate is found by its tag on the same commit');
  assert.equal(publisher.jobs['unfold-release-distribute'].steps[0].with['fetch-depth'], 0);
});

test('only a person starts a promotion, on development, and it tags nothing before the release issue and the stable environment let it', () => {
  const promotion = workflows['on_stable_promotion.yml'];
  assert.deepEqual(Object.keys(promotion.on), ['workflow_dispatch']);
  assert.deepEqual(Object.entries(promotion.on.workflow_dispatch.inputs).map(([name, input]) => [name, input.required]), [['candidate', true], ['issue', true]]);
  assert.deepEqual(promotion.permissions, { contents: 'read' });
  const { check, 'cve-budget': budget, promote } = promotion.jobs;
  assert.deepEqual(Object.keys(promotion.jobs), ['check', 'cve-budget', 'promote']);
  assert.deepEqual(check.permissions, { contents: 'read', issues: 'read' });
  assert.deepEqual([promote.needs, promote.environment, promote.permissions], [['check', 'cve-budget'], 'stable', { contents: 'write', actions: 'write', issues: 'read' }]);
  assert.deepEqual([budget.needs, budget.permissions], [['check'], { contents: 'read', packages: 'read' }]);
  for (const job of [check, budget, promote]) {
    for (const ref_name of ['development', 'main']) for (const enabled of ['true', '']) assert.equal(evaluate(job.if, { github: { ref_name }, vars: { UNFOLD_RELEASES_ENABLED: enabled } }), ref_name === 'development' && enabled === 'true');
  }
  for (const job of [check, promote]) assert.equal(job.steps[0].with['fetch-depth'], 0);
  const gate = job => job.steps.find(step => step.uses === './.github/actions/cve-gate').with;
  const published = publisher.jobs['unfold-release-image'];
  assert.equal(budget.steps[0].with.ref, '${{ inputs.candidate }}', 'the budgets and OpenVEX statements are the ones the publication reads at that commit');
  assert.deepEqual({ ...gate(budget), 'image-ref': '' }, { ...gate(published), 'image-ref': '' }, 'a finding that would stop the publication stops the promotion before a tag exists');
  assert.equal(check.steps.at(-1).run, 'python3 scripts/stable_release.py check "$CANDIDATE" "$ISSUE"');
  assert.deepEqual(promote.steps.slice(1).map(step => step.run), ['python3 scripts/stable_release.py promote "$CANDIDATE" "$ISSUE"', train.jobs.release.steps.at(-1).run]);
  for (const { file, name, job } of allJobs()) if (file !== 'on_stable_promotion.yml') assert.doesNotMatch(JSON.stringify(job), /stable_release\.py promote|git tag|git\/refs/, `${file}: ${name} creates no release tag`);
});

test('the chart follows the image, the extension verifies before Open VSX and the Marketplace publish it keylessly, and the distributor publishes the release last', () => {
  const chart = publisher.jobs['unfold-release-publish-chart'];
  assert.deepEqual(chart.needs, ['parse-release-tag', 'unfold-release-image']);
  const publish = chart.steps.at(-1);
  assert.match(publish.run.trimEnd(), /mise exec helm cosign@[\d.]+ -- python3 scripts\/publish_chart\.py unfold "\$VERSION"$/);
  assert.equal(publisher.jobs['unfold-release-image'].outputs.digest, '${{ steps.digest.outputs.digest }}');
  assert.equal(publish.env.UNFOLD_IMAGE_DIGEST, '${{ needs.unfold-release-image.outputs.digest }}');
  const extension = publisher.jobs['unfold-release-publish-extension'];
  const at = predicate => extension.steps.findIndex(predicate);
  const stamp = at(step => step.run === 'node apps/unfold/scripts/stamp-version.mjs "$VERSION"');
  const name = at(step => /python3 scripts\/extension_version\.py "\$VERSION"/.test(step.run ?? ''));
  const pack = at(step => /npm run package -- --out/.test(step.run ?? ''));
  const verify = at(step => /cosign verify-blob --bundle/.test(step.run ?? ''));
  const attach = at(step => /gh release upload/.test(step.run ?? ''));
  const openVsx = at(step => /ovsx publish/.test(step.run ?? ''));
  const marketplace = at(step => /vsce publish/.test(step.run ?? ''));
  assert.ok(stamp >= 0 && stamp < name && name < pack && pack < verify && verify < attach && attach < openVsx && openVsx < marketplace);
  assert.match(extension.steps[marketplace].run, /npx --no-install vsce publish --packagePath "unfold-\$\{VERSION\}\.vsix" --skip-duplicate --oidc/, 'the Marketplace gets the same VSIX as Open VSX');
  assert.ok(extension.steps[marketplace].run.indexOf('python3 scripts/extension_version.py --paused') < extension.steps[marketplace].run.indexOf('vsce publish'), 'a paused Marketplace is skipped before vsce runs');
  assert.match(extension.steps[pack].run, /npm pkg set version="\$EXTENSION_VERSION"\n\s+npm run package -- --out "\$vsix"/, 'the one VSIX carries the version every registry accepts');
  assert.doesNotMatch(JSON.stringify(extension), /unfold-marketplace-/, 'no second VSIX');
  assert.doesNotMatch(JSON.stringify(extension), /VSCE_PAT|AZURE_|azure-credential/, 'the Marketplace publishes with Trusted Publishing, never a stored credential');
  assert.match(extension.steps[openVsx].run, /npx --no-install ovsx publish --packagePath "unfold-\$\{VERSION\}\.vsix" --skip-duplicate --trusted-publishing/);
  assert.equal(extension.permissions['id-token'], 'write', 'Trusted Publishing trades the job\'s OIDC identity for a publish token');
  assert.equal(JSON.parse(text('apps/unfold/extensions/vscode/package.json')).publisher, 'unfold-hq');
  const distribute = publisher.jobs['unfold-release-distribute'];
  assert.deepEqual(distribute.needs, ['parse-release-tag', 'unfold-release-image', 'unfold-release-publish-chart', 'unfold-release-publish-extension']);
  assert.equal(distribute.steps.at(-1).run, 'mise exec cosign@2.6.5 -- python3 scripts/publish_release.py unfold "$VERSION"');
  for (const [name, job] of Object.entries(publisher.jobs).filter(([name]) => name !== 'parse-release-tag' && !name.startsWith('site-'))) {
    for (const version of ['0.4.0-rc.5', '']) assert.equal(evaluate(job.if, { needs: { 'parse-release-tag': { outputs: { version } } } }), version !== '', name);
  }
});

test('Unfold Insiders is packaged, verified, signed, attested and attached to the release, and goes to no registry', () => {
  const extension = publisher.jobs['unfold-release-publish-extension'];
  const at = predicate => extension.steps.findIndex(predicate);
  const pack = at(step => /npm run package -- --out/.test(step.run ?? ''));
  const insiders = at(step => /npm run package:insiders -- --out "\$PWD\/\$insiders"/.test(step.run ?? ''));
  const verify = at(step => step.env?.VSIX_PATH === 'extensions/vscode/unfold-insiders-${{ needs.parse-release-tag.outputs.version }}.vsix');
  const sign = at(step => /cosign verify-blob --bundle/.test(step.run ?? ''));
  const attest = at(step => (step.uses ?? '').startsWith('actions/attest-build-provenance@'));
  const attach = at(step => /gh release upload/.test(step.run ?? ''));
  assert.ok(pack >= 0 && pack < insiders && insiders < verify && verify < sign && sign < attest && attest < attach, 'the Insiders VSIX follows the regular one through every step up to the release');
  assert.match(extension.steps[insiders].run, /npm pkg set version="\$EXTENSION_VERSION"\n\s+npm run package:insiders/);
  assert.match(extension.steps[verify].run, /scripts\/insiders\.mjs --manifest[\s\S]+extension:verify/);
  assert.match(extension.steps[sign].run, /for vsix in "unfold-\$\{VERSION\}\.vsix" "unfold-insiders-\$\{VERSION\}\.vsix"; do/);
  assert.match(extension.steps[attest].with['subject-path'], /unfold-insiders-\$\{\{ needs\.parse-release-tag\.outputs\.version \}\}\.vsix/);
  assert.match(extension.steps[attach].run, /"\$insiders" "\$\{insiders\}\.sha256" "\$\{insiders\}\.sigstore\.json"/);
  const publications = githubTree().map(text).flatMap(workflow => [...workflow.matchAll(/(?:ovsx|vsce)\s+publish\b[^\n]*/g)].map(match => match[0]));
  assert.ok(publications.length >= 2, 'both registry publications are found');
  for (const publication of publications) {
    assert.match(publication, /--packagePath "unfold-\$\{VERSION\}\.vsix"/, `${publication} names the regular VSIX`);
    assert.doesNotMatch(publication, /insiders/i, `${publication} never takes the Insiders VSIX`);
  }
  for (const index of [at(step => /ovsx publish/.test(step.run ?? '')), at(step => /vsce publish/.test(step.run ?? ''))]) assert.doesNotMatch(extension.steps[index].run, /insiders/i);
});

test('a site or Unfold release candidate deploys to staging and a stable site release to unfoldhq.dev, with wrangler and the live checks', () => {
  const gate = publisher.jobs['site-release-tag'].steps[0];
  const run = (tag, extra = {}) => runShell(gate.run, { WORKFLOW_EVENT: 'release', RELEASE_TAG: tag, RELEASES_ENABLED: 'true', CLOUDFLARE_API_TOKEN: 'token', CLOUDFLARE_ACCOUNT_ID: 'account', ...extra });
  for (const tag of ['unfold-site-v0.1.0-rc.1', 'unfold-v0.4.0-rc.34']) assert.deepEqual(run(tag).outputs, { channel: 'prerelease' }, tag);
  assert.deepEqual(run('unfold-site-v1.2.3').outputs, { channel: 'stable' });
  assert.deepEqual(run('unfold-site-v1.2.3', { RELEASES_ENABLED: '' }).outputs, { channel: 'none' });
  assert.deepEqual(run('unfold-v0.4.0').outputs, { channel: 'none' }, 'the candidate behind a stable release already redeployed staging');
  for (const tag of ['unfold-v1.0.0', 'unfold-v0.4', 'unfold-site-v0.1.0-rc.0']) assert.notEqual(run(tag).status, 0, tag);
  assert.notEqual(run('unfold-site-v0.1.0', { CLOUDFLARE_API_TOKEN: '' }).status, 0);
  assert.notEqual(run('unfold-site-v0.1.0', { WORKFLOW_EVENT: 'workflow_dispatch', SELECTED_REF: 'refs/heads/development' }).status, 0);
  for (const [name, channel, origin, flag] of [['site-deploy-staging', 'prerelease', 'https://staging.unfoldhq.dev', ' --env staging'], ['site-deploy-production', 'stable', 'https://unfoldhq.dev', '']]) {
    const job = publisher.jobs[name];
    for (const gateChannel of ['none', 'prerelease', 'stable']) assert.equal(evaluate(job.if, { needs: { 'site-release-tag': { outputs: { channel: gateChannel } } } }), gateChannel === channel, `${name} ${gateChannel}`);
    assert.equal(job.steps.find(step => step.name === 'Build the release').env.UNFOLD_SITE_URL, origin);
    assert.equal(job.steps.find(step => step.name === 'Deploy with wrangler').run, `mise exec -- corepack pnpm exec wrangler deploy${flag}`);
    const edge = job.steps.at(-1);
    assert.equal(edge.uses, './.github/actions/edge-verify');
    assert.equal(edge.with.origin, origin);
    assert.deepEqual(edge.with['smoke-paths'].trim().split('\n'), ['/', '/nl', '/try', '/changes', '/media/share/en/home.png', '/robots.txt', '/sitemap-index.xml', '/favicon.svg', '/demo/', '/privacy', '/nl/privacy']);
    assert.equal(edge.with['not-found-path'], '/this-page-does-not-exist');
    assert.equal(job.steps[0].with['fetch-depth'], 0, `${name}: the build reads the release tags to say what is new`);
  }
});

test('every day the public site is rebuilt from trunk with a new film, the newest releases and the demo as it is now', () => {
  const refresh = workflows['on_site_refresh.yml'];
  assert.deepEqual(Object.keys(refresh.on).sort(), ['push', 'schedule', 'workflow_dispatch']);
  assert.deepEqual(refresh.on.push, { branches: ['development'], paths: ['apps/site/src/data/desktop-alpha.json', 'apps/site/src/pages/updates/desktop/alpha.json.ts'] });
  assert.match(refresh.on.schedule[0].cron, /^\d+ \d+ \* \* \*$/);
  const job = refresh.jobs.refresh;
  for (const [ref, runs] of [['refs/heads/development', true], ['refs/heads/main', false], ['refs/heads/feat/site', false], ['refs/tags/unfold-site-v1.0.0', false]]) {
    assert.equal(evaluate(job.if, { github: { repository: 'unfold-hq/unfold', ref } }), runs, ref);
  }
  assert.deepEqual(job.concurrency, workflows['on_release_published.yml'].jobs['site-deploy-production'].concurrency, 'a refresh and a stable release never deploy at the same time');
  assert.equal(job.steps[0].with['fetch-depth'], 0);
  const names = job.steps.map(step => step.name);
  const [record, build, deploy] = ['Record the film in Unfold as it is now', 'Build the site with the newest releases and demo', 'Deploy with wrangler'].map(name => names.indexOf(name));
  assert.ok(record > 0 && record < build && build < deploy, 'nothing goes live before the film and the build passed');
  assert.equal(job.steps[build].env.UNFOLD_SITE_URL, 'https://unfoldhq.dev');
  assert.equal(job.steps[build].run, 'mise exec -- corepack pnpm run build:release');
  assert.equal(job.steps[deploy].run, 'mise exec -- corepack pnpm exec wrangler deploy');
  assert.equal(job.steps.at(-1).uses, './.github/actions/edge-verify');
  assert.equal(job.steps.at(-1).with.origin, 'https://unfoldhq.dev');
});

test('the unfoldhq.dev zone is previewed and checked for drift with the read-only DNS token alone', () => {
  const dns = workflows['on_dns_change.yml'];
  assert.deepEqual(dns.on.push.paths, ['apps/site/ops/dns/**', '.github/workflows/on_dns_change.yml', '.github/actions/dnscontrol/**']);
  assert.deepEqual(Object.keys(dns.jobs).sort(), ['apply', 'dns', 'report']);
  const job = dns.jobs.dns;
  assert.deepEqual(job.env, { CLOUDFLARE_API_TOKEN: '${{ secrets.CLOUDFLARE_DNS_READ_TOKEN }}', CLOUDFLARE_ACCOUNT_ID: '${{ secrets.CLOUDFLARE_ACCOUNT_ID }}' });
  assert.equal(job.environment, undefined);
  const commands = job.steps.map(step => step.run ?? '').join('\n');
  assert.match(commands, /dnscontrol preview --creds creds\.json/);
  assert.match(commands, /--expect-no-changes/);
  assert.doesNotMatch(commands, /dnscontrol push/);
});

test('only a push to development applies the zone, from the dns environment, after the preview and the deletion guard', () => {
  const apply = workflows['on_dns_change.yml'].jobs.apply;
  assert.equal(apply.needs, 'dns');
  assert.equal(apply.environment, 'dns');
  assert.equal(apply.env, undefined, 'the write token reaches only the steps that call Cloudflare');
  const event = (event_name, ref) => ({ github: { event_name, ref } });
  assert.equal(evaluate(apply.if, event('push', 'refs/heads/development')), true);
  for (const [name, ref] of [['schedule', 'refs/heads/development'], ['workflow_dispatch', 'refs/heads/development'], ['push', 'refs/heads/main'], ['pull_request', 'refs/pull/1/merge']]) {
    assert.equal(evaluate(apply.if, event(name, ref)), false, `${name} on ${ref} applies nothing`);
  }
  const steps = apply.steps;
  const index = predicate => steps.findIndex(predicate);
  const token = index(step => step.id === 'token');
  const guard = index(step => step.id === 'guard');
  const push = index(step => /dnscontrol push/.test(step.run ?? ''));
  assert.ok(token === 0 && token < guard && guard < push, 'the token check, the guard and the push run in that order');
  assert.equal(steps.filter(step => /dnscontrol push/.test(step.run ?? '')).length, 1);
  assert.equal(steps[push].if, "steps.guard.outputs.apply == 'true'");
  assert.match(steps[guard].run, /dnscontrol preview --creds creds\.json/);
  assert.match(steps[guard].run, /node "\$\{GITHUB_WORKSPACE\}\/scripts\/dns-apply-guard\.mjs" preview\.txt messages\.txt/);
  assert.match(steps[guard].run, /git log --format=%B "\$\{range\}"/);
  assert.equal(steps[guard].env.BEFORE, '${{ github.event.before }}');
  assert.match(steps[push].run, /--expect-no-changes/);
  for (const step of steps.slice(1)) assert.equal(step.if?.startsWith('steps.'), true, `${step.name ?? step.uses} waits for the token check`);
  const checkout = steps.find(step => step.uses?.startsWith('actions/checkout@'));
  assert.deepEqual(checkout.with, { 'fetch-depth': 0, 'persist-credentials': false });
  const holders = steps.filter(step => JSON.stringify(step).includes('secrets.CLOUDFLARE_DNS_WRITE_TOKEN')).map(step => step.id ?? step.name);
  assert.deepEqual(holders, ['token', 'guard', 'Push']);
  const tokenCheck = env => runShell(steps[token].run, { GITHUB_STEP_SUMMARY: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dns-summary-')), 'summary'), ...env });
  const missing = tokenCheck({ TOKEN: '' });
  assert.equal(missing.status, 0, 'a missing write token never fails the push');
  assert.deepEqual(missing.outputs, { present: 'false' });
  assert.deepEqual(tokenCheck({ TOKEN: 'set' }).outputs, { present: 'true' });
});

test('Ploeg\'s pin pull request merges itself once green: the newest gets auto-merge as a GitHub App, never as GITHUB_TOKEN, and the older ones close', () => {
  const pin = workflows['on_ploeg_pin.yml'];
  assert.deepEqual(pin.on.pull_request.branches, ['development']);
  const job = pin.jobs['auto-merge'];
  assert.deepEqual(job.permissions, { contents: 'read' }, 'the job token writes nothing; the App token arms the merge');
  const mint = job.steps.find(step => step.uses?.startsWith('actions/create-github-app-token@'));
  assert.ok(mint, 'auto-merge armed by GITHUB_TOKEN never joins the merge queue');
  assert.deepEqual([mint.id, mint.with.repositories, mint.with['permission-contents'], mint.with['permission-pull-requests']], ['app', 'unfold', 'write', 'write']);
  const step = job.steps.at(-1);
  assert.equal(step.run, 'python3 scripts/release_train_pin.py');
  assert.equal(step.env.GITHUB_REPOSITORY_API, '${{ github.api_url }}/repos/${{ github.repository }}');
  assert.equal(step.env.PIN_MERGE_TOKEN, '${{ steps.app.outputs.token }}');
  assert.doesNotMatch(JSON.stringify(job), /github\.token|secrets\.GITHUB_TOKEN/);
  const pull = (head_ref, full_name) => ({ github: { event_name: 'pull_request', head_ref, event: { pull_request: { head: { repo: { full_name } } } } } });
  const condition = job.if.replace(/github\.repository(?! ==)/g, "'unfold-hq/unfold'");
  assert.equal(evaluate(condition, pull('ploeg/0.2.0-rc.80', 'unfold-hq/unfold')), true);
  assert.equal(evaluate(condition, pull('ploeg/0.2.0-rc.80', 'someone/unfold')), false, 'a fork never reaches a write token');
  assert.equal(evaluate(condition, pull('feat/ploeg', 'unfold-hq/unfold')), false);
  for (const { file, name, job: other } of allJobs()) {
    if (other !== job) assert.doesNotMatch(JSON.stringify(other), /release_train_pin\.py/, `${file}: ${name}`);
  }
});

test('every scheduled workflow reports its scheduled run in one issue, and only that job and the weekly overview may write issues', () => {
  const scheduled = Object.entries(workflows).filter(([, workflow]) => workflow.on.schedule).map(([file]) => file).sort();
  assert.deepEqual(scheduled, ['on_agent_standards.yml', 'on_desktop_alpha.yml', 'on_dns_change.yml', 'on_nightly.yml', 'on_release_train.yml', 'on_schedule.yml', 'on_site_refresh.yml', 'on_weekly_overview.yml']);
  const condition = `${guard} && github.event_name == 'schedule' && !cancelled()`;
  for (const file of scheduled) {
    const { report, ...others } = workflows[file].jobs;
    assert.ok(report, `${file} has a report job`);
    assert.deepEqual([report.needs].flat().sort(), Object.keys(others).sort(), `${file}: report waits for every other job, so any red job opens the issue`);
    assert.equal(report.if, condition, file);
    for (const [event_name, runs] of [['schedule', true], ['workflow_dispatch', false], ['push', false], ['workflow_run', false]]) {
      assert.equal(evaluate(report.if, { github: { event_name }, cancelled: () => false }), runs, `${file}: ${event_name}`);
    }
    assert.equal(evaluate(report.if, { github: { event_name: 'schedule' }, cancelled: () => true }), false, `${file}: a cancelled run reports nothing`);
    assert.deepEqual(report.permissions, { contents: 'read', issues: 'write' }, file);
    assert.deepEqual(report.steps.at(-1), { uses: './.github/actions/scheduled-run-issue', with: { failed: "${{ contains(needs.*.result, 'failure') || contains(needs.*.result, 'cancelled') }}" } }, file);
  }
  const reportStep = actions['scheduled-run-issue'].runs.steps.at(-1);
  assert.equal(reportStep.run, 'mise exec node -- node scripts/scheduled-ci.mjs report');
  assert.deepEqual(reportStep.env, { GITHUB_TOKEN: '${{ github.token }}', FAILED: '${{ inputs.failed }}' });
  for (const { file, name, job } of allJobs()) {
    if (name === 'report' || (file === 'on_weekly_overview.yml' && name === 'overview')) continue;
    assert.notEqual(job.permissions?.issues, 'write', `${file}: ${name} cannot write issues`);
  }
});

test('the weekly overview updates its one issue on Monday morning from the repository\'s own script', () => {
  const weekly = workflows['on_weekly_overview.yml'];
  assert.deepEqual(Object.keys(weekly.on).sort(), ['schedule', 'workflow_dispatch']);
  assert.match(weekly.on.schedule[0].cron, /^\d+ [6-9] \* \* 1$/, 'Monday morning, after the weekly runs of on_schedule and on_agent_standards');
  const job = weekly.jobs.overview;
  assert.equal(job.if, guard);
  assert.deepEqual(job.permissions, { contents: 'read', actions: 'read', issues: 'write', 'pull-requests': 'read' });
  assert.deepEqual(job.steps.at(-1), { name: 'Update the Weekly CI overview issue', env: { GITHUB_TOKEN: '${{ github.token }}' }, run: 'mise exec node -- node scripts/scheduled-ci.mjs overview' });
});

test('the GitHub templates hold no tracker line, and the owner reviews the GitHub configuration', () => {
  assert.doesNotMatch(text('.github/pull_request_template.md'), /Ticket:|CU-|VIK-/);
  assert.match(text('.github/CODEOWNERS'), /^\/\.github\/ @ryangr0$/m);
  assert.match(text('SECURITY.md'), /security\/advisories\/new/);
  for (const form of fs.readdirSync(path.join(root, '.github/ISSUE_TEMPLATE'))) assert.doesNotMatch(text(`.github/ISSUE_TEMPLATE/${form}`), /webgrip|forgejo|vikunja|clickup/i, form);
});
