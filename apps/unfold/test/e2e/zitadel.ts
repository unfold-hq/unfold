import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { Page } from 'playwright';

const run = promisify(execFile);
const unfoldRoot = fileURLToPath(new URL('../../', import.meta.url));
const exampleFiles = ['compose.yaml', 'Caddyfile', 'configure.mjs', 'example.mjs'];
const checkoutOverImage = ['src', 'public', 'examples', 'docs/contracts', 'node_modules', 'package.json', 'ploeg-release.json'];
/** The published image whose Node runtime the checkout runs in; `checkoutOverImage` replaces everything Unfold in it. */
const imageVersion = process.env.UNFOLD_E2E_IMAGE_VERSION ?? '0.4.0-rc.222';

/** Someone who can type a password at the example's Zitadel. */
export type Person = { login: string; password: string };

/** One row of Ploeg's audit log. */
export type AuditEntry = { actor: string; action: string; attribution: { actor: string; proof: string; consumer: string } | null };

/** The running example of `ops/zitadel`, with this checkout's Unfold in it. */
export type Example = {
  unfoldUrl: string;
  zitadelUrl: string;
  administrator: Person;
  zitadel(method: string, path: string, body?: unknown): Promise<any>;
  audit(): Promise<AuditEntry[]>;
  /** Runs `configure.mjs` as an administrator does against their own Zitadel, writing to `out` in the example's directory. */
  configure(out: string, ...flags: string[]): Promise<{ failed: boolean; said: string }>;
  file(path: string): Promise<string>;
  close(): Promise<void>;
};

/**
 * Starts the example with the two commands its how-to page gives, in a copy of `ops/zitadel` and as its own Compose
 * project. It takes the example's own port, so an example someone left running has to stop first.
 */
export async function startExample(log: (line: string) => void): Promise<Example> {
  const directory = await mkdtemp(join(tmpdir(), 'unfold-zitadel-e2e-'));
  await Promise.all(exampleFiles.map(name => cp(join(unfoldRoot, 'ops/zitadel', name), join(directory, name))));
  const volumes = checkoutOverImage.map(name => `${join(unfoldRoot, name)}:/app/${name}:ro`);
  await writeFile(join(directory, 'compose.override.yaml'), JSON.stringify({ services: { configure: { volumes }, unfold: { volumes } } }));
  const project = `unfold-e2e-zitadel-${randomBytes(4).toString('hex')}`;
  const { COMPOSE_PROFILES, ...inherited } = process.env;
  const env = { ...inherited, COMPOSE_PROJECT_NAME: project };
  const docker = async (args: string[], more: Record<string, string> = {}) => (await run('docker', ['compose', ...args], { cwd: directory, env: { ...env, ...more }, maxBuffer: 16 * 1024 * 1024 })).stdout;
  const close = async () => {
    if (process.env.UNFOLD_E2E_KEEP) { log(`kept the example in ${directory}; remove it with: docker compose -p ${project} down -v`); return; }
    await docker(['--profile', '*', 'down', '--volumes', '--remove-orphans', '--timeout', '5'], { UNFOLD_VERSION: imageVersion }).catch(error => log(`compose down failed: ${error.message}`));
    await rm(directory, { recursive: true, force: true });
  };
  try {
    log(`starting the example as compose project ${project}`);
    await docker(['run', '--rm', 'configure'], { UNFOLD_VERSION: imageVersion });
    await docker(['up', '--wait']);
    log('the example is up');
    const { baseUrl: unfoldUrl, auth: { oidc: { issuer: zitadelUrl } } } = JSON.parse(await readFile(join(directory, 'settings/unfold.json'), 'utf8'));
    const ca = await readFile(join(directory, 'settings/ca.crt'), 'utf8');
    const token = (await docker(['exec', '-T', 'zitadel-login', 'cat', '/tokens/configure'])).trim();
    return {
      unfoldUrl,
      zitadelUrl,
      administrator: { login: 'ada@example.com', password: 'Example-only-1' },
      zitadel: (method, path, body) => callOnLoopback(method, `${zitadelUrl}${path}`, ca, token, body),
      audit: async () => (await docker(['exec', '-T', 'ploeg-database', 'psql', '-U', 'postgres', 'ploeg', '-tAc', "select jsonb_build_object('actor', actor, 'action', action, 'attribution', detail->'attribution') from audit_log where detail ? 'attribution' order by id"])).trim().split('\n').filter(Boolean).map(line => JSON.parse(line)),
      configure: (out, ...flags) => docker(['run', '--rm', '--no-deps', '--user', `${process.getuid!()}:${process.getgid!()}`, '-e', 'ZITADEL_TOKEN', '-e', 'NODE_EXTRA_CA_CERTS=/app/ops/zitadel/settings/ca.crt', '--entrypoint', 'node', 'configure', '/app/ops/zitadel/configure.mjs', '--zitadel', zitadelUrl, '--unfold', unfoldUrl, '--out', `/app/ops/zitadel/${out}`, ...flags], { ZITADEL_TOKEN: token }).then(said => ({ failed: false, said }), error => ({ failed: true, said: String(error.stderr) })),
      file: path => readFile(join(directory, path), 'utf8'),
      close,
    };
  } catch (error) {
    const logs = await docker(['logs', '--tail', '10']).catch(() => '');
    await close();
    throw Object.assign(error as Error, { message: `${(error as Error).message}\n${logs}` });
  }
}

function callOnLoopback(method: string, url: string, ca: string, token: string, body: unknown): Promise<any> {
  return new Promise((resolve, reject) => {
    const call = request(url, { method, ca, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, lookup: (_host, _options, done) => done(null, [{ address: '127.0.0.1', family: 4 }]) }, response => {
      let text = '';
      response.setEncoding('utf8').on('data', chunk => { text += chunk; }).on('end', () => response.statusCode === 200 || response.statusCode === 201 ? resolve(JSON.parse(text)) : reject(new Error(`Zitadel ${method} ${url} answered ${response.statusCode}: ${text.slice(0, 600)}`)));
    });
    call.on('error', reject).end(body === undefined ? undefined : JSON.stringify(body));
  });
}

/** Creates a person in the example's organisation, holding `roles` in the Unfold project; without any they hold nothing there. */
export async function addPerson(example: Example, name: string, roles: string[]): Promise<Person> {
  const person = { login: `${name.toLowerCase()}@example.com`, password: `Aa1-${randomBytes(12).toString('base64url')}` };
  const { org } = await example.zitadel('GET', '/management/v1/orgs/me');
  const { userId } = await example.zitadel('POST', '/zitadel.user.v2.UserService/AddHumanUser', { username: person.login, organization: { orgId: org.id }, profile: { givenName: name, familyName: 'Example' }, email: { email: person.login, isVerified: true }, password: { password: person.password, changeRequired: false } });
  if (roles.length) await example.zitadel('POST', '/zitadel.authorization.v2.AuthorizationService/CreateAuthorization', { userId, organizationId: org.id, projectId: await unfoldProject(example), roleKeys: roles });
  return person;
}

/** Replaces what a person holds in the Unfold project, as an administrator does on the project's page in Zitadel. */
export async function setRoles(example: Example, person: Person, roles: string[]): Promise<void> {
  const { authorizations } = await example.zitadel('POST', '/zitadel.authorization.v2.AuthorizationService/ListAuthorizations', { filters: [{ projectId: { id: await unfoldProject(example) } }] });
  const held = authorizations.find((entry: any) => entry.user.preferredLoginName === person.login);
  await example.zitadel('POST', '/zitadel.authorization.v2.AuthorizationService/UpdateAuthorization', { id: held.id, roleKeys: roles });
}

async function unfoldProject(example: Example): Promise<string> {
  const { projects } = await example.zitadel('POST', '/zitadel.project.v2.ProjectService/ListProjects', { filters: [{ projectNameFilter: { projectName: 'Unfold', method: 'TEXT_FILTER_METHOD_EQUALS' } }] });
  return projects[0].projectId;
}

/** Makes every access token Zitadel issues from now on live this long. */
export async function setTokenLifetime(example: Example, seconds: number): Promise<void> {
  const { settings: { idTokenLifetime, refreshTokenIdleExpiration, refreshTokenExpiration } } = await example.zitadel('GET', '/admin/v1/settings/oidc');
  await example.zitadel('PUT', '/admin/v1/settings/oidc', { accessTokenLifetime: `${seconds}s`, idTokenLifetime, refreshTokenIdleExpiration, refreshTokenExpiration });
}

/** Types a person's login name and password on Zitadel's own sign-in page. */
export async function submitCredentials(page: Page, example: Example, person: Person): Promise<void> {
  await page.waitForURL(url => url.origin === example.zitadelUrl);
  await page.getByRole('textbox').first().fill(person.login);
  await page.keyboard.press('Enter');
  await page.locator('input[type=password]').first().fill(person.password);
  await page.keyboard.press('Enter');
}
