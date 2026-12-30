/** The Now page: where Unfold opens, a headline that is the number of the Now badge, every Work Item on the page once, five rows with the rest on request, one primary button, a row that opens in place and keeps the focus, a fold that stays open after a reload, handing over with h, Refresh and Try again that keep the focus, an agent off course that is fine, the j, k, Enter and o keys, and a phone. */
export async function run({ page, app, assert, screenshot }) {
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const active = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
  const focusedRow = () => page.evaluate(() => document.activeElement?.matches('[data-now-row]') ? document.activeElement.getAttribute('href') : null);
  const badge = async () => Number(await page.locator('[data-count-for="waiting"]').first().textContent());
  const headline = async () => Number((await page.locator('#now-head-title').textContent()).match(/^(\d+) things wait for you$/)?.[1]);
  const fits = async where => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `Now overflows sideways ${where}`);
  const main = page.locator('main');
  const waiting = main.getByRole('list', { name: 'What waits for you', exact: true });
  const rows = waiting.locator('[data-now-row]');

  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto(base);
  await page.getByRole('heading', { level: 1, name: 'Now', exact: true }).waitFor();
  assert.equal(new URL(page.url()).hash, '#now', 'Unfold does not open on the Now page');
  await rows.first().waitFor();
  await page.locator('.boot-curtain').waitFor({ state: 'detached' });
  assert.equal(await page.getByText('Demo', { exact: true }).filter({ visible: true }).count(), 1, 'the page says once that it is a demo');
  assert.doesNotMatch(await main.innerText(), /\$\d/, 'the demo names a spend');

  await everythingOnce();
  await rowsOpenInPlace();
  await foldStaysAndHandsOver();
  await refreshKeepsTheFocus();
  await phone();
  await offCourseIsFine();
  await keys();
  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto(`${base}/#now`);
  await rows.first().waitFor();
  await screenshot('dashboard');

  async function everythingOnce() {
    assert.equal(await headline(), await badge(), 'the headline and the Now badge disagree');
    assert.equal(await rows.count(), 5, 'more than the first five rows stand open');
    assert.equal(await main.locator('.button.primary').count() + await page.locator('.topbar .button.primary').count(), 1, 'the page has more than one primary button');
    assert.equal(await waiting.locator('li').first().locator('.button.primary').count(), 1, 'the primary button is not on the first row');
    await screenshot('now');

    const rest = page.locator('#now-rest');
    assert.equal(await rest.innerText(), `Show ${await headline() - 5} more`);
    await rest.click();
    assert.equal(await rows.count(), await headline(), 'the rest does not open');
    assert.notEqual(await focusedRow(), null, 'the focus does not go to the first row that opened');
    const links = await main.locator('[data-now-row][href^="#work/"]').evaluateAll(found => found.map(row => row.getAttribute('href')));
    assert.equal(new Set(links).size, links.length, `a Work Item stands on the page twice: ${links.join(', ')}`);
    assert.equal(await main.locator('a[href^="#proposed?id="]').count(), 2, 'Approve or reject does not lead to the proposal it names');
    for (const why of ['Every planned Round ran', 'Budget ran out', 'Reviewer still wants changes']) assert.match(await waiting.innerText(), new RegExp(why, 'i'), `no row says “${why}”`);
  }

  async function rowsOpenInPlace() {
    const arrow = waiting.locator('[data-action="now-open-row"]').first();
    await arrow.click();
    assert.equal(await arrow.getAttribute('aria-expanded'), 'true');
    assert.equal(await waiting.locator('[data-action="now-open-row"][aria-expanded="true"]').count(), 1);
    assert.equal(await arrow.evaluate(element => element === document.activeElement), true, 'the arrow loses the focus');
    await screenshot('now-open-row');
    await waiting.locator('[data-action="now-open-row"]').nth(1).click();
    assert.equal(await waiting.locator('[data-action="now-open-row"][aria-expanded="true"]').count(), 1, 'two rows stand open at once');
    await waiting.locator('[data-action="now-open-row"]').nth(1).click();
    assert.equal(await waiting.locator('[data-action="now-open-row"][aria-expanded="true"]').count(), 0);
  }

  async function foldStaysAndHandsOver() {
    const next = page.locator('#now-next');
    await next.locator(':scope > summary').click();
    await next.locator('[data-action="start-open"]').first().waitFor();
    await page.reload();
    await next.locator('[data-action="start-open"]').first().waitFor();
    await page.locator('.boot').first().waitFor({ state: 'detached' });
    await page.keyboard.press('h');
    const sheet = page.locator('dialog[open] form[data-form="start-handoff"]');
    await sheet.waitFor();
    await screenshot('now-hand-over');
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'detached' });
    await next.locator(':scope > summary').click();
  }

  async function refreshKeepsTheFocus() {
    await page.locator('#now-refresh').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('#now-refresh[aria-busy]'));
    assert.equal(await active(), 'now-refresh', 'Refresh loses keyboard focus');
    const failRunning = async route => { const response = await route.fetch(); const body = await response.json(); await route.fulfill({ response, body: JSON.stringify({ ...body, running: [], errors: { running: 'Ploeg did not answer within 5 seconds.' } }) }); };
    await page.route('**/api/ploeg/now*', failRunning);
    await page.locator('#now-refresh').click();
    await page.locator('#now-retry-running').waitFor();
    assert.equal(await page.locator('#now-work [data-now-row]').count() > 0, true, 'work that waits for its turn left the page with the running Runs');
    assert.match(await page.locator('#now-head').innerText(), /Unfold cannot tell which agents are at work\./);
    assert.equal(await page.locator('#now-refresh').count(), 0, 'Refresh and Try again are offered together');
    await page.unroute('**/api/ploeg/now*', failRunning);
    await page.locator('#now-retry-running').focus();
    await page.keyboard.press('Enter');
    await page.locator('#now-retry-running').waitFor({ state: 'detached' });
    assert.equal(await active(), 'now-refresh', 'a successful Try again drops keyboard focus instead of moving it to Refresh');
  }

  async function phone() {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => scrollTo(0, 0));
    await fits('at 390px');
    assert(await waiting.locator('li').first().evaluate(row => row.getBoundingClientRect().top) < 400, 'the first waiting row is not on the phone’s first screen');
    const arrow = waiting.locator('[data-action="now-open-row"]').first();
    await arrow.click();
    await fits('with a row open at 390px');
    await screenshot('now-phone');
    await arrow.click();
  }

  async function offCourseIsFine() {
    const called = waiting.locator('li').first();
    assert.match(await called.innerText(), /Runs the same command again and again\./, 'Now does not open with the agent that goes off course');
    const before = await badge();
    await called.locator('[data-action="now-open-row"]').click();
    await called.getByRole('button', { name: /is fine$/ }).click();
    await page.waitForFunction(count => Number(document.querySelector('[data-count-for="waiting"]')?.textContent) === count, before - 1);
    assert.equal(await headline(), before - 1, 'an answered alert still counts');
    assert.equal(await main.getByText('Runs the same command again and again.').count(), 0, 'an answered alert still stands on the page');
    assert.equal(await active(), 'page-title', 'keyboard focus is lost with the answered alert');
  }

  async function keys() {
    await page.keyboard.press('j');
    const first = await focusedRow();
    assert(first, 'j did not focus a Now row');
    await page.keyboard.press('Shift+J');
    assert.notEqual(await focusedRow(), first, 'J with Shift or Caps Lock did not move to the next Now row');
    await page.keyboard.press('k');
    assert.equal(await focusedRow(), first, 'k did not move back to the previous Now row');
    await page.locator('#now-row-w-105').focus();
    const forge = 'https://forge.example.invalid/**';
    await page.context().route(forge, route => route.fulfill({ status: 200, contentType: 'text/plain', body: 'pull request' }));
    const [popup] = await Promise.all([page.waitForEvent('popup'), page.keyboard.press('o')]);
    await popup.waitForLoadState();
    assert.match(popup.url(), /\/pulls\/5$/, 'o did not open the pull request of the focused review row');
    await popup.close();
    await page.context().unroute(forge);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.hash.startsWith('#work/105') && document.querySelector('.app-shell')?.dataset.area === 'work');
  }
}
