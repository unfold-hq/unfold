/** Rage clicks, dead clicks and U-turns from real clicks and route changes, the clicks that must stay quiet, and a notice that was opened. */
export async function run({ page, app, assert }) {
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const posted = [];
  await page.route('**/api/insight/events', async route => {
    posted.push(...(route.request().postDataJSON()?.events ?? []));
    await route.continue();
  });
  const flush = async () => {
    const before = posted.length;
    await page.waitForTimeout(250);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.visibilityState;
    });
    await page.waitForFunction(() => true);
    for (let tries = 0; tries < 20 && posted.length === before; tries++) await page.waitForTimeout(50);
  };
  const named = (name, element) => posted.filter(event => event.name === name && (element === undefined || event.props?.element === element));
  const route = async (target, title) => {
    await page.evaluate(next => { location.hash = next; }, target);
    try {
      await page.waitForFunction(([next, heading]) => location.hash.split('?')[0] === `#${next.split('?')[0]}` && document.getElementById('page-title')?.textContent.trim() === heading, [target, title]);
    } catch (error) {
      const where = await page.evaluate(() => ({ hash: location.hash, title: document.getElementById('page-title')?.textContent.trim() ?? null, dialog: document.querySelector('dialog[open]')?.id ?? null, busy: document.querySelector('[aria-busy="true"]') !== null }));
      throw new Error(`Wanted #${target} titled ${title}; the page is at ${JSON.stringify(where)}`, { cause: error });
    }
  };

  await page.goto(`${base}/#now`);
  await page.waitForFunction(() => document.getElementById('page-title'));
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => {
    for (const [index, name] of ['probe.inert', 'probe.dead'].entries()) {
      const element = document.createElement('div');
      element.dataset.insight = name;
      element.style.cssText = `position:fixed;left:${400 + index * 200}px;bottom:24px;width:120px;height:48px;z-index:9999;user-select:none;background:transparent`;
      document.body.append(element);
    }
  });

  const inert = page.locator('[data-insight="probe.inert"]');
  for (let index = 0; index < 4; index++) await inert.click({ position: { x: 20 + index * 5, y: 20 }, delay: 0 });
  await page.locator('[data-insight="probe.dead"]').click();
  await flush();
  assert.equal(named('ui.rage_click', 'probe.inert').length, 1, 'four quick clicks on one spot are one rage click');
  assert.equal(named('ui.dead_click', 'probe.dead').length, 1, 'a click on a named element that changes nothing is a dead click');
  assert.equal(named('ui.rage_click', 'probe.inert')[0].screen, 'now');

  const deadBefore = named('ui.dead_click').length;
  const rageBefore = named('ui.rage_click').length;
  const menu = page.locator('#account-menu > summary');
  await menu.click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  const text = page.locator('#now-head .standing-sub');
  await text.click({ clickCount: 3 });
  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  await flush();
  assert.equal(named('ui.dead_click').length, deadBefore, 'a click that opens a menu is not a dead click');
  assert.equal(named('ui.rage_click').length, rageBefore, 'triple-click text selection is not a rage click');

  const { item, title } = await page.locator('main a[href^="#work/"]').first().evaluate(link => ({ item: /#work\/(\d+)/.exec(link.getAttribute('href'))?.[1], title: link.textContent.trim() }));
  assert(item, 'the demo Now page links a Work Item');
  for (let visit = 0; visit < 2; visit++) {
    await route(`work/${item}`, title);
    await route('now', 'Now');
  }
  await flush();
  const turns = named('ui.u_turn');
  assert.equal(turns.length, 1, 'leaving a Work Item quickly twice is one U-turn');
  assert.equal(turns[0].workItemId, Number(item));
  await route(`work/${item}?notice=question`, title);
  assert.doesNotMatch(new URL(page.url()).hash, /notice=/, 'a notice leaves no trace in the address');
  await flush();
  assert.deepEqual(named('notice.opened').map(({ workItemId, props }) => ({ workItemId, props })), [{ workItemId: Number(item), props: { trigger: 'question' } }], 'opening a notice is counted once');
  for (const event of posted.filter(entry => entry.name.startsWith('ui.'))) assert(!JSON.stringify(event).includes('Mark as caught up'), 'no screen text travels');
  await page.unroute('**/api/insight/events');
}
