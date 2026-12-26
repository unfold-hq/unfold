/** Feature flags: Settings › Labs lists the clear Work Item page off by default, turning it on replaces the row of steps on a demo Work Item, Default restores it, and an administrator turns it on for everyone or for one Team until the flag follows the settings again. The clear page opens with what waits for you, a step opens its Run in the log, the log filters and it fits a phone. */
export async function run({ app, page, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto(`${origin}/#settings/labs`);
  await page.getByRole('heading', { level: 1, name: 'Labs', exact: true }).waitFor();
  const choice = page.getByRole('group', { name: 'Clear Work Item page: your choice' });
  assert.equal(await choice.getByRole('button', { name: 'Default' }).getAttribute('aria-pressed'), 'true');
  await page.getByRole('heading', { name: 'All feature flags', exact: true }).waitFor();
  assert.ok(await page.getByText('work.clear-page', { exact: true }).first().isVisible(), 'the administrator table does not list the flag');
  await choice.getByRole('button', { name: 'On', exact: true }).click();
  await page.getByText(/On for you · Your choice: on/).waitFor();
  await screenshot('labs');

  await page.goto(`${origin}/#work/102?lane=leased`);
  await page.locator('.wp-latest').waitFor();
  assert.equal(await page.locator('.step-row').count(), 0, 'the row of steps still shows with the flag on');

  await page.goto(`${origin}/#settings/labs`);
  const row = page.locator('.labs-row', { has: page.getByRole('group', { name: 'Clear Work Item page: your choice' }) });
  await row.getByRole('button', { name: 'Default' }).click();
  await row.getByText(/Off for you · The default/).waitFor();
  await page.goto(`${origin}/#work/102?lane=leased`);
  await page.locator('.step-row').waitFor();
  assert.equal(await page.locator('.wp-latest').count(), 0, 'the clear page still shows after choosing Default');

  await page.goto(`${origin}/#settings/labs`);
  const card = page.locator('.flag-card', { has: page.getByText('work.clear-page', { exact: true }) });
  await card.getByText('Change who gets it', { exact: true }).click();
  await card.getByLabel('Who gets it').selectOption('teams');
  const teams = card.getByRole('group', { name: 'Teams' });
  await teams.getByRole('checkbox').first().check();
  await card.getByLabel('Reason').fill('One Team first, from the browser flow');
  await screenshot('override');
  await card.getByRole('button', { name: 'Save' }).click();
  await card.getByText(/^On for Team /).first().waitFor();

  await card.locator('summary').click();
  await card.getByLabel('Who gets it').selectOption('on');
  assert.equal(await teams.count(), 0, 'the Teams still show for a choice for everyone');
  await card.getByLabel('Reason').fill('Everyone, from the browser flow');
  await card.getByRole('button', { name: 'Save' }).click();
  await card.getByText('On for everyone', { exact: true }).first().waitFor();
  await page.goto(`${origin}/#work/102?lane=leased`);
  await page.locator('.wp-latest').waitFor();
  await page.goto(`${origin}/#settings/labs`);
  await card.locator('summary').click();
  await card.getByLabel('Who gets it').selectOption('none');
  await card.getByRole('button', { name: 'Save' }).click();
  await page.locator('#toast').getByText(/work.clear-page follows the settings again/).waitFor();

  await clearPageAnswersWhatWaitsAndWhetherItIsGood({ origin, page, assert, screenshot });
}

async function clearPageAnswersWhatWaitsAndWhetherItIsGood({ origin, page, assert, screenshot }) {
  await page.goto(`${origin}/#settings/labs`);
  const row = page.locator('.labs-row', { has: page.getByRole('group', { name: 'Clear Work Item page: your choice' }) });
  await row.getByRole('button', { name: 'On', exact: true }).click();
  await row.getByText(/Your choice: on/).waitFor();
  await page.goto(`${origin}/#work/105?lane=awaiting_review`);
  const standing = page.getByRole('region', { name: 'Where it stands' });
  await standing.getByText('Ready for your review', { exact: true }).waitFor();
  await standing.getByRole('link', { name: /Open pull request #5/ }).waitFor();
  await page.getByRole('list', { name: 'What speaks for and against it' }).getByText('All passed').waitFor();
  await screenshot('clear-page');

  const step = page.locator('.wp-latest .wp-step-box[data-action="work-run"]').first();
  const runId = await step.getAttribute('data-id');
  await step.click();
  await page.waitForFunction(id => document.getElementById(`work-run-${id}`)?.open === true, runId);
  const errors = page.getByRole('radio', { name: 'Errors only' });
  await errors.check({ force: true });
  await page.waitForFunction(() => document.activeElement?.value === 'trouble' && document.activeElement.checked);
  await page.getByRole('radio', { name: 'Everything' }).check({ force: true });
  const more = page.locator('.wp-more');
  await more.locator('summary').click();
  await more.getByRole('button', { name: 'Check out the branch' }).waitFor();
  await page.getByRole('heading', { name: 'Log', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.wp-more')?.open === false);

  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the clear page is wider than a phone');
  assert.equal(await page.locator('.wp-latest .wp-steps').evaluate(element => getComputedStyle(element).flexDirection), 'column', 'the steps should stand under each other on a phone');
  await screenshot('clear-page-phone');
  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto(`${origin}/#settings/labs`);
  await row.getByRole('button', { name: 'Default' }).click();
  await row.getByText(/The default/).waitFor();
}
