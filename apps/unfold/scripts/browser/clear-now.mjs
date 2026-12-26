/** The clear Now page: turning it on under Labs turns the loop off, the headline equals the Now badge, no Work Item stands on the page twice, only the first row has the primary button, the rest opens on request, a row opens and closes on its arrow and keeps the focus, a fold stays open after a reload, h opens the hand-off sheet, and nothing widens the page at 390px. */
export async function run({ app, page, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const choose = async (name, label) => {
    await page.goto(`${origin}/#settings/labs`);
    await page.getByRole('group', { name: `${name}: your choice` }).getByRole('button', { name: label, exact: true }).click();
  };
  await page.setViewportSize({ width: 1440, height: 1040 });
  await choose('The loop on Now', 'On');
  await page.getByText(/On for you · Your choice: on/).first().waitFor();
  await choose('Clear Now page', 'On');
  await page.waitForFunction(() => document.querySelector('[role="group"][aria-label="The loop on Now: your choice"] [aria-pressed="true"]')?.textContent.trim() === 'Off');

  await page.goto(`${origin}/#now`);
  const clear = page.locator('.nc');
  await clear.locator('[data-now-row]').first().waitFor();
  await page.locator('.boot').first().waitFor({ state: 'detached' });
  assert.equal(await page.locator('.now-loop').count(), 0, 'the loop still shows');
  const counted = Number((await clear.locator('#now-clear-head').textContent()).match(/^(\d+) things wait for you$/)?.[1]);
  assert.equal(Number(await page.locator('[data-count-for="waiting"]').first().textContent()), counted, 'the headline and the Now badge disagree');
  const waiting = clear.locator('.nc-list[aria-labelledby="now-clear-head"]');
  assert.equal(await waiting.locator('[data-now-row]').count(), 5, 'more than the first five rows stand open');
  assert.equal(await clear.locator('.button.primary').count(), 1, 'more than one primary button');
  await screenshot('clear-now');

  await clear.locator('#now-clear-rest').click();
  assert.ok(await waiting.locator('[data-now-row]').count() > 5, 'the rest does not open');
  assert.equal(await page.evaluate(() => document.activeElement?.matches('[data-now-row]')), true, 'the focus does not go to the first row that opened');
  const links = await clear.locator('[data-now-row][href^="#work/"]').evaluateAll(rows => rows.map(row => row.getAttribute('href')));
  assert.equal(new Set(links).size, links.length, `a Work Item stands on the page twice: ${links.join(', ')}`);

  const arrow = waiting.locator('[data-action="now-open-row"]').first();
  await arrow.click();
  assert.equal(await arrow.getAttribute('aria-expanded'), 'true');
  assert.equal(await waiting.locator('.nc-more').count(), 1);
  assert.equal(await arrow.evaluate(element => element === document.activeElement), true, 'the arrow loses the focus');
  await screenshot('clear-now-open');
  await arrow.click();
  assert.equal(await waiting.locator('.nc-more').count(), 0);

  const next = clear.locator('#now-next');
  await next.locator('summary').click();
  await next.locator('[data-action="start-open"]').first().waitFor();
  await page.reload();
  await next.locator('[data-action="start-open"]').first().waitFor();
  await page.locator('.boot').first().waitFor({ state: 'detached' });
  await page.keyboard.press('h');
  const sheet = page.locator('dialog[open] form[data-form="start-handoff"]');
  await sheet.waitFor();
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'detached' });
  await next.locator('summary').click();

  await page.setViewportSize({ width: 390, height: 844 });
  await clear.locator('[data-now-row]').first().waitFor();
  assert.ok(await fits(), 'the clear page widens the page at 390px');
  await arrow.click();
  assert.ok(await fits(), 'an open row widens the page at 390px');
  await screenshot('clear-now-phone');

  await page.setViewportSize({ width: 1440, height: 1040 });
  await choose('Clear Now page', 'Default');
  await choose('The loop on Now', 'Default');
  await page.goto(`${origin}/#now`);
  await page.locator('.now-waiting [data-now-row]').first().waitFor();
  assert.equal(await clear.count(), 0, 'Default leaves the clear page on');
}
