import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CREDENTIALS, credentialExpiries } from './credentials.mjs';

export const OVERVIEW_TITLE = 'Weekly CI overview';
export const RENOVATE_STALE_DAYS = 7;
export const EXPIRY_WINDOW_DAYS = 30;
export const CVE_BUDGETS = 'apps/unfold/ops/security/cve-budgets.yaml';
export const VEX_STATEMENTS = 'apps/unfold/ops/vex/statements';
export const FLAG_REGISTRY = 'apps/unfold/src/flag-registry.json';
const GREEN = new Set(['success', 'skipped', 'neutral']);
const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE_SIZE = 100;

export const failureTitle = workflow => `Scheduled run failing: ${workflow}`;

export function issueAction(failed, existing) {
  if (failed) return existing ? 'comment' : 'open';
  return existing ? 'close' : 'none';
}

export function githubClient({ token, apiUrl, repository, fetchImpl = fetch }) {
  return async (method, path, body) => {
    const response = await fetchImpl(`${apiUrl}/repos/${repository}${path}`, {
      method,
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) throw Object.assign(new Error(`${method} ${path} answered ${response.status}: ${await response.text()}`), { status: response.status });
    return response.status === 204 ? null : response.json();
  };
}

async function allPages(request, path) {
  const items = [];
  for (let page = 1; ; page += 1) {
    const separator = path.includes('?') ? '&' : '?';
    const batch = await request('GET', `${path}${separator}per_page=${PAGE_SIZE}&page=${page}`);
    items.push(...batch);
    if (batch.length < PAGE_SIZE) return items;
  }
}

export async function openIssueTitled(request, title) {
  const issues = await allPages(request, '/issues?state=open');
  return issues.filter(issue => !issue.pull_request && issue.title === title).sort((a, b) => a.number - b.number)[0];
}

export async function report({ request, repoUrl, workflow, failed, runUrl }) {
  const title = failureTitle(workflow);
  const existing = await openIssueTitled(request, title);
  const action = issueAction(failed, existing);
  if (action === 'open') {
    await request('POST', '/issues', { title, body: `The scheduled run of **${workflow}** failed: ${runUrl}\n\nEvery further failed scheduled run adds a comment here, and the next scheduled run that passes closes this issue. [CI and release workflows](${repoUrl}/blob/development/docs/operations/ci.md#scheduled-runs-report-themselves) explains it.` });
  } else if (action === 'comment') {
    await request('POST', `/issues/${existing.number}/comments`, { body: `The scheduled run failed again: ${runUrl}` });
  } else if (action === 'close') {
    await request('POST', `/issues/${existing.number}/comments`, { body: `The scheduled run passed: ${runUrl}` });
    await request('PATCH', `/issues/${existing.number}`, { state: 'closed', state_reason: 'completed' });
  }
  return { action, number: existing?.number };
}

export const workflowFile = workflowRef => workflowRef?.match(/\/\.github\/workflows\/([^/@]+)@/)?.[1];

export function scheduledWorkflows(root, self) {
  const directory = join(root, '.github/workflows');
  return readdirSync(directory).filter(file => /\.ya?ml$/.test(file) && file !== self).sort().flatMap(file => {
    const text = readFileSync(join(directory, file), 'utf8');
    if (!/^ {2}schedule:\s*$/m.test(text)) return [];
    const name = text.match(/^name:\s*['"]?(.*?)['"]?\s*$/m)?.[1] ?? file;
    return [{ file, name }];
  });
}

export function notGreen(workflows, latestRuns) {
  return workflows.flatMap(workflow => {
    const run = latestRuns[workflow.file];
    if (!run) return [{ ...workflow, conclusion: 'no completed scheduled run', url: undefined }];
    return GREEN.has(run.conclusion) ? [] : [{ ...workflow, conclusion: run.conclusion, url: run.html_url, at: run.created_at }];
  });
}

export function staleRenovate(pulls, now, days = RENOVATE_STALE_DAYS) {
  return pulls
    .filter(pull => /^renovate/i.test(pull.user?.login ?? '') || (pull.head?.ref ?? '').startsWith('renovate/'))
    .filter(pull => now.getTime() - new Date(pull.created_at).getTime() > days * DAY_MS)
    .map(pull => ({ number: pull.number, title: pull.title, url: pull.html_url, ageDays: Math.floor((now.getTime() - new Date(pull.created_at).getTime()) / DAY_MS) }))
    .sort((a, b) => b.ageDays - a.ageDays);
}

export function budgetExpiries(text, file = CVE_BUDGETS) {
  const found = [];
  let image;
  for (const line of text.split('\n')) {
    const key = line.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (key) image = key[1];
    const until = line.match(/^\s+until:\s*['"]?(\d{4}-\d{2}-\d{2})/);
    if (until) found.push({ file, date: until[1], what: `the CVE budget of \`${image}\` returns from \`mode: report\` to \`enforce\`` });
  }
  return found;
}

export function vexExpiries(text, file) {
  const byDate = new Map();
  for (const statement of JSON.parse(text).statements ?? []) {
    for (const [, date] of JSON.stringify(statement).matchAll(/Expires (\d{4}-\d{2}-\d{2})/g)) {
      const names = byDate.get(date) ?? new Set();
      names.add(statement.vulnerability?.name ?? 'an unnamed vulnerability');
      byDate.set(date, names);
    }
  }
  return [...byDate].map(([date, names]) => ({ file, date, what: `${names.size} OpenVEX statement${names.size === 1 ? '' : 's'} need${names.size === 1 ? 's' : ''} a re-review (${[...names].sort().join(', ')})` }));
}

export function flagExpiries(text, file = FLAG_REGISTRY) {
  return Object.entries(JSON.parse(text).flags ?? {}).flatMap(([key, { metadata }]) => (metadata?.expires ? [{ file, date: metadata.expires, what: `the feature flag \`${key}\` reaches its removal date, and from the day after \`npm run check\` fails and nothing merges` }] : []));
}

export function repositoryExpiries(root) {
  const vexDirectory = join(root, VEX_STATEMENTS);
  return [
    ...budgetExpiries(readFileSync(join(root, CVE_BUDGETS), 'utf8')),
    ...readdirSync(vexDirectory).filter(file => file.endsWith('.json')).sort().flatMap(file => vexExpiries(readFileSync(join(vexDirectory, file), 'utf8'), relative(root, join(vexDirectory, file)))),
    ...flagExpiries(readFileSync(join(root, FLAG_REGISTRY), 'utf8')),
    ...credentialExpiries(readFileSync(join(root, CREDENTIALS), 'utf8')),
  ];
}

export function dueWithin(expiries, now, days = EXPIRY_WINDOW_DAYS) {
  const limit = now.getTime() + days * DAY_MS;
  return expiries.filter(({ date }) => !date || new Date(`${date}T00:00:00Z`).getTime() <= limit).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
}

const isoDay = date => date.toISOString().slice(0, 10);

export function overviewBody({ repoUrl, now, failing, renovate, expiring, runUrl }) {
  const lines = [`Updated ${isoDay(now)} by the weekly overview${runUrl ? ` ([run](${runUrl}))` : ''}. [CI and release workflows](${repoUrl}/blob/development/docs/operations/ci.md#the-weekly-ci-overview) explains each list.`, ''];
  lines.push('## Scheduled workflows whose latest scheduled run is not green', '');
  lines.push(...(failing.length ? failing.map(item => `- **${item.name}** (\`${item.file}\`): ${item.url ? `[${item.conclusion}](${item.url}) on ${isoDay(new Date(item.at))}` : item.conclusion}`) : ['None.']), '');
  lines.push(`## Renovate pull requests open for more than ${RENOVATE_STALE_DAYS} days`, '');
  lines.push(...(renovate.length ? renovate.map(pull => `- [#${pull.number}](${pull.url}) ${pull.title} (${pull.ageDays} days)`) : ['None.']), '');
  lines.push(`## Dates in the repository due within ${EXPIRY_WINDOW_DAYS} days, or missing`, '');
  lines.push(...(expiring.length ? expiring.map(expiry => `- ${expiry.date ?? 'No date'}${expiry.date < isoDay(now) ? ' (passed)' : ''}: ${expiry.what}, in [\`${expiry.file}\`](${repoUrl}/blob/development/${expiry.file})`) : ['None.']), '');
  return lines.join('\n');
}

async function latestScheduledRun(request, file) {
  try {
    const { workflow_runs: runs } = await request('GET', `/actions/workflows/${file}/runs?event=schedule&status=completed&per_page=1`);
    return runs[0];
  } catch (error) {
    if (error.status === 404) return undefined;
    throw error;
  }
}

export async function overview({ request, repoUrl, root, now, runUrl, self }) {
  const workflows = scheduledWorkflows(root, self);
  const latestRuns = {};
  for (const workflow of workflows) {
    latestRuns[workflow.file] = await latestScheduledRun(request, workflow.file);
  }
  const failing = notGreen(workflows, latestRuns);
  const renovate = staleRenovate(await allPages(request, '/pulls?state=open'), now);
  const expiring = dueWithin(repositoryExpiries(root), now);
  const body = overviewBody({ repoUrl, now, failing, renovate, expiring, runUrl });
  const attention = failing.length + renovate.length + expiring.length;
  const existing = await openIssueTitled(request, OVERVIEW_TITLE);
  if (!existing) {
    const created = await request('POST', '/issues', { title: OVERVIEW_TITLE, body });
    return { action: 'open', number: created.number, attention };
  }
  await request('PATCH', `/issues/${existing.number}`, { body });
  if (attention > 0) await request('POST', `/issues/${existing.number}/comments`, { body: `${attention} item${attention === 1 ? '' : 's'} need${attention === 1 ? 's' : ''} attention this week; the issue description lists them.` });
  return { action: 'update', number: existing.number, attention };
}

async function main(command, env) {
  const request = githubClient({ token: env.GITHUB_TOKEN, apiUrl: env.GITHUB_API_URL ?? 'https://api.github.com', repository: env.GITHUB_REPOSITORY });
  const repoUrl = `${env.GITHUB_SERVER_URL ?? 'https://github.com'}/${env.GITHUB_REPOSITORY}`;
  const runUrl = `${repoUrl}/actions/runs/${env.GITHUB_RUN_ID}`;
  if (command === 'report') {
    if (!['true', 'false'].includes(env.FAILED)) throw new Error(`FAILED must be true or false, not ${env.FAILED}`);
    return report({ request, repoUrl, workflow: env.GITHUB_WORKFLOW, failed: env.FAILED === 'true', runUrl });
  }
  if (command === 'overview') return overview({ request, repoUrl, root: fileURLToPath(new URL('..', import.meta.url)), now: new Date(), runUrl, self: workflowFile(env.GITHUB_WORKFLOW_REF) });
  throw new Error('usage: scheduled-ci.mjs report|overview');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2], process.env).then(result => console.log(JSON.stringify(result)), error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
