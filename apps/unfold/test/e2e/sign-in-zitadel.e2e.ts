import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, type Browser, type Page } from 'playwright';
import { addPerson, setRoles, setTokenLifetime, startExample, submitCredentials, type Example, type Person } from './zitadel.ts';

const log = (line: string) => process.stderr.write(`[zitadel-e2e] ${line}\n`);
const renewedBeforeExpirySeconds = 30;

let example: Example;
let browser: Browser;
let olga: Person;
let noor: Person;

async function openUnfold(): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  await page.goto(example.unfoldUrl);
  await page.getByRole('link', { name: /zitadel/i }).or(page.getByRole('button', { name: /zitadel/i })).first().click();
  return page;
}

async function signIn(person: Person): Promise<Page> {
  const page = await openUnfold();
  await submitCredentials(page, example, person);
  await page.waitForURL(url => url.origin === example.unfoldUrl);
  await page.getByLabel(`Account and theme, ${person.login}`).waitFor();
  return page;
}

function ask(page: Page, method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  return page.evaluate(async ([method, path, body]) => {
    const response = await fetch(path!, { method: method!, headers: { 'x-unfold-request': '1', 'content-type': 'application/json' }, ...(body ? { body } : {}) });
    return { status: response.status, body: await response.json().catch(() => null) };
  }, [method, path, body === undefined ? undefined : JSON.stringify(body)]);
}

const startGitHubConnection = (page: Page) => ask(page, 'POST', '/api/onboarding/github/flows', {});

before(async () => {
  example = await startExample(log);
  olga = await addPerson(example, 'Olga', ['unfold-operators', 'unfold/default/member']);
  noor = await addPerson(example, 'Noor', []);
  browser = await chromium.launch({ headless: true, ...(process.env.UNFOLD_CHROMIUM_BIN ? { executablePath: process.env.UNFOLD_CHROMIUM_BIN } : {}), args: ['--host-resolver-rules=MAP *.localhost 127.0.0.1', '--no-proxy-server'] });
}, { timeout: 600_000 });

after(async () => {
  await browser?.close();
  await example?.close();
}, { timeout: 120_000 });

test('an administrator signs in at Zitadel and connects GitHub, and Ploeg records it as proven by their sign-in', async () => {
  const page = await signIn(example.administrator);
  const { body: { user } } = await ask(page, 'GET', '/api/bootstrap');
  assert.equal(user.role, 'admin');
  await page.context().route('https://github.com/**', route => route.fulfill({ contentType: 'text/html', body: 'GitHub' }));
  await page.goto(`${example.unfoldUrl}/#settings/connections/github`);
  await page.getByRole('button', { name: 'Continue to GitHub' }).click();
  await page.waitForURL(/\/api\/onboarding\/github\/continue\//);
  const sentToGitHub = page.waitForRequest(/^https:\/\/github\.com\/settings\/apps\/new\?state=/);
  await page.getByRole('button', { name: 'Continue to GitHub' }).click();
  const form = new URLSearchParams((await sentToGitHub).postData()!);
  assert.equal(JSON.parse(form.get('manifest')!).redirect_url, `${example.unfoldUrl}/api/onboarding/github/callback`);
  assert.deepEqual(await example.audit(), [{ actor: user.id, action: 'connection.flow_started', attribution: { via: 'browser', actor: user.id, proof: 'proven', consumer: 'unfold' } }]);
  await page.goto(example.unfoldUrl);
  assert.equal((await ask(page, 'GET', '/api/status')).body.personProof.state, 'proven');
  await page.context().close();
});

test('an administrator can run the script again: it finds what it made and leaves the client secret alone', async () => {
  const again = await example.configure('again', '--admin', example.administrator.login);
  assert.equal(again.failed, false, again.said);
  assert.match(again.said, /kept its client secret/);
  assert.equal(await example.file('again/installation.yaml'), await example.file('settings/installation.yaml'));
  await assert.rejects(example.file('again/credentials.env'), { code: 'ENOENT' });
});

test('the script leaves a Zitadel with long access tokens alone until told to shorten them', async () => {
  await setTokenLifetime(example, 3600);
  const refused = await example.configure('long');
  assert.equal(refused.failed, true);
  assert.match(refused.said, /live 3600 seconds.*--set-token-lifetime/);
  const shortened = await example.configure('long', '--set-token-lifetime');
  assert.match(shortened.said, /now live 300 seconds instead of 3600/);
});

test('an operator signs in but starts no connection', async () => {
  const page = await signIn(olga);
  assert.equal((await ask(page, 'GET', '/api/bootstrap')).body.user.role, 'operator');
  const before = (await example.audit()).length;
  assert.equal((await startGitHubConnection(page)).status, 403);
  assert.equal((await example.audit()).length, before);
  await page.context().close();
});

test('a person without a role in the Unfold project is told at Unfold to ask for access', async () => {
  const page = await openUnfold();
  await submitCredentials(page, example, noor);
  await page.getByText('No access yet?').waitFor();
  assert.equal(new URL(page.url()).origin, example.unfoldUrl);
  assert.equal((await ask(page, 'GET', '/api/bootstrap')).status, 401);
  await page.context().close();
});

test('the proof outlives the access token, and ends when the person loses the role in Zitadel', async () => {
  await setTokenLifetime(example, renewedBeforeExpirySeconds + 2);
  const page = await signIn(example.administrator);
  await delay(3000);
  const renewed = await startGitHubConnection(page);
  assert.equal(renewed.status, 201, JSON.stringify(renewed.body));
  assert.equal((await example.audit()).at(-1)!.attribution!.proof, 'proven');
  await setRoles(example, example.administrator, ['unfold-operators']);
  await delay(3000);
  const before = (await example.audit()).length;
  const refused = await startGitHubConnection(page);
  assert.equal(refused.status, 403, JSON.stringify(refused.body));
  assert.equal((await example.audit()).filter(entry => entry.action === 'connection.flow_started').length, before);
  await page.context().close();
});
