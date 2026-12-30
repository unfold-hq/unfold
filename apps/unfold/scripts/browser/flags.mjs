/** Feature flags: Settings › Labs says when there is nothing to try, and an administrator turns a flag on for one Team, then for everyone, and lets it follow the settings again, with every change listed under the flags. */
export async function run({ app, page, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto(`${origin}/#settings/labs`);
  await page.getByRole('heading', { level: 1, name: 'Labs', exact: true }).waitFor();
  await page.locator('#labs').getByText('Nothing in Labs right now', { exact: true }).waitFor();
  await page.getByRole('heading', { name: /^All feature flags/ }).waitFor();
  await screenshot('labs');

  const flag = page.locator('.row-fold', { has: page.locator('#flag-projects-task-order') });
  const audit = page.locator('#flag-audit');
  await flag.getByText('Follows the settings', { exact: true }).waitFor();
  await flag.locator('summary').click();
  await flag.getByLabel('Who gets it').selectOption('teams');
  const teams = flag.getByRole('group', { name: 'Teams' });
  await teams.getByRole('checkbox').first().check();
  await flag.getByLabel('Reason').fill('One Team first, from the browser flow');
  await screenshot('override');
  await flag.getByRole('button', { name: 'Save' }).click();
  await flag.getByText(/^On for Team /).first().waitFor();
  await audit.getByText(/One Team first, from the browser flow/).waitFor();

  assert.equal(await flag.locator('details').evaluate(line => line.open), true, 'Saving closed the line a person was working in');
  await flag.getByLabel('Who gets it').selectOption('on');
  assert.equal(await teams.count(), 0, 'the Teams still show for a choice for everyone');
  await flag.getByLabel('Reason').fill('Everyone, from the browser flow');
  await flag.getByRole('button', { name: 'Save' }).click();
  await flag.getByText(/^On for everyone, by /).first().waitFor();

  await page.reload();
  await flag.getByText(/^On for everyone, by /).first().waitFor();
  await flag.locator('summary').click();
  await flag.getByLabel('Who gets it').selectOption('none');
  await flag.getByRole('button', { name: 'Save' }).click();
  await page.locator('#toast').getByText(/projects.task-order follows the settings again/).waitFor();
  await flag.getByText('Follows the settings', { exact: true }).waitFor();

  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the flags are wider than a phone');
  await page.setViewportSize({ width: 1440, height: 1040 });
}
