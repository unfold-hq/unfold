const pages = [['now', 'Nu'], ['projects', 'Projecten'], ['tasks', 'Taken'], ['take-on', 'Oppakken'], ['proposed', 'Voorgesteld'], ['runs', 'Runs'], ['agents', 'Agents'], ['activity', 'Activiteit'], ['insights', 'Inzicht'], ['status', 'Status'], ['reports', 'Meldingen'], ['settings/connections', 'Koppelingen'], ['settings/ploegs', 'Ploegs'], ['settings/notifications', 'Berichten'], ['settings/usage', 'Jouw gebruik'], ['settings/environment', 'Omgeving'], ['settings/admin', 'Beheer'], ['settings/people', 'Mensen']];
const workItems = ['work/102', 'work/105', 'work/107', 'work/109', 'work/110'];

/** Unfold in Dutch: chosen in Preferences and kept over a reload, every page opened in it at desktop and phone width with its Dutch heading, a script error on none and nothing wider than the screen, one question asked by keyboard, back to English, and the choice on the sign-in page of the live server. */
export async function run({ page, app, live, assert, screenshot }) {
  const written = () => page.evaluate(() => document.documentElement.lang);
  const open = path => page.evaluate(hash => { location.hash = hash; }, path);
  const heading = name => page.getByRole('heading', { level: 1, name, exact: true }).waitFor();
  const loaded = () => page.waitForFunction(() => ![...document.querySelectorAll('#app [aria-busy="true"], #app .skeleton')].some(part => part.checkVisibility()));
  const holds = async path => {
    await loaded();
    assert.equal(await page.locator('#toast').textContent(), '', `${path} in Dutch reports an error`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${path} in Dutch is wider than the screen`);
  };
  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto(`http://127.0.0.1:${app.server.address().port}/#settings/preferences`);
  await heading('Preferences');
  assert.equal(await written(), 'en', 'Unfold does not start in English');
  await page.getByRole('group', { name: 'Language' }).getByRole('radio', { name: 'Nederlands', exact: true }).click();
  await heading('Voorkeuren');
  assert.equal(await written(), 'nl');
  await page.reload();
  await heading('Voorkeuren');
  await screenshot('preferences-in-dutch');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1040 });
    for (const [path, name] of pages) { await open(path); await heading(name); await holds(path); }
    for (const path of workItems) {
      await open(path);
      await page.getByRole('heading', { name: 'Vastgelegd', exact: true }).waitFor();
      await holds(path);
    }
    await screenshot(`work-item-in-dutch-${width}`);
  }
  await page.setViewportSize({ width: 1440, height: 1040 });
  await open('now');
  await heading('Nu');
  await page.keyboard.press('Control+k');
  await page.keyboard.type('voorkeuren');
  await page.keyboard.press('Enter');
  await heading('Voorkeuren');
  await page.getByRole('group', { name: 'Taal' }).getByRole('radio', { name: 'English', exact: true }).click();
  await heading('Preferences');
  assert.equal(await written(), 'en');
  await page.goto(`http://127.0.0.1:${live.server.address().port}`);
  await page.getByRole('button', { name: 'Nederlands', exact: true }).click();
  await page.getByRole('button', { name: 'Inloggen', exact: true }).waitFor();
  await screenshot('sign-in-in-dutch');
  await page.getByRole('button', { name: 'English', exact: true }).click();
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
}
