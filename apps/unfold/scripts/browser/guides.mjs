import { guidesFor } from '../../public/core/guides.js';

const demoOperator = { demo: true, admin: true, acts: true, starts: false, tracker: '', handOver: 'button' };

/** How do I…: the page with every guide, a guide opened by its address, every step of every guide finding what it points at in the demo and keeping it clear of the panel, the tour on a phone, the panel following the person to the next page, surviving a reload and closing with Escape, and the tour offered on a first visit. */
export async function run({ page, app, assert, screenshot }) {
  const url = hash => `http://127.0.0.1:${app.server.address().port}/#${hash}`;
  const panel = page.locator('#guide');
  const target = page.locator('[data-guide-target]');
  const next = panel.locator('#guide-next');
  const show = async id => {
    await page.evaluate(hash => { location.hash = hash; }, `guides/${id}`);
    await page.locator(`#how-${id}[open]`).getByRole('button', { name: /^Show me how to / }).click();
    await panel.waitFor();
  };
  const pointing = () => page.evaluate(() => {
    const rings = [...document.querySelectorAll('[data-guide-target]')].map(element => element.getBoundingClientRect());
    const box = document.getElementById('guide').getBoundingClientRect();
    if (rings.length !== 1) return `points at ${rings.length} things`;
    const [ring] = rings;
    const middle = { x: ring.left + ring.width / 2, y: ring.top + Math.min(ring.height, innerHeight / 3) / 2 };
    if (ring.top >= innerHeight || ring.bottom <= 0) return 'leaves what it points at off the screen';
    if (middle.x > box.left && middle.x < box.right && middle.y > box.top && middle.y < box.bottom) return 'covers what it points at with the panel';
    return '';
  });
  const pointsClearly = async where => {
    const deadline = Date.now() + 8000;
    let wrong = await pointing();
    while (wrong && Date.now() < deadline) { await page.waitForTimeout(50); wrong = await pointing(); }
    assert.equal(wrong, '', `${where} ${wrong}`);
  };

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(url('now'));
  await page.locator('.boot-curtain').waitFor({ state: 'detached' });
  await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'How do I…', exact: true }).click();
  await page.getByRole('heading', { level: 1, name: 'How do I…', exact: true }).waitFor();
  const guides = guidesFor(demoOperator).flatMap(group => group.guides);
  assert.equal(await page.locator('.guide-entry').count(), guides.length, 'the page shows every guide of a demo operator');
  assert.equal(await page.locator('.guide-entry[open]').count(), 0);
  await screenshot('guides');

  for (const guide of guides) {
    await show(guide.id);
    for (const index of guide.steps.keys()) {
      const where = `${guide.id}, step ${index + 1}`;
      await pointsClearly(where);
      if (guide.steps.length > 1) assert.equal(await panel.locator('#guide-count').textContent(), `Step ${index + 1} of ${guide.steps.length}`);
      if (guide.id === 'answer') await screenshot(`guides-answer-${index + 1}`);
      assert.equal(await next.textContent(), index === guide.steps.length - 1 ? 'Done' : 'Next');
      await next.click();
    }
    await panel.waitFor({ state: 'hidden' });
    assert.equal(await target.count(), 0, `${guide.id} takes its ring with it`);
  }

  await show('review');
  await target.waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'guide', 'the panel takes the focus, so a screen reader reads it');
  await target.locator('a[href^="#work/"]').first().click();
  await panel.getByText('Step 2 of 3', { exact: true }).waitFor();
  await page.locator('#work-status[data-guide-target]').waitFor();
  await page.reload();
  await panel.getByText('Step 2 of 3', { exact: true }).waitFor();
  await page.locator('#work-status[data-guide-target]').waitFor();
  await page.evaluate(() => { location.hash = 'runs'; });
  await panel.getByText('You see this when you open a Work Item.', { exact: true }).waitFor();
  await page.reload();
  await panel.getByText('Step 2 of 3', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => location.hash), '#runs', 'a reload leaves the person on the page they opened');
  await panel.getByRole('button', { name: 'Back', exact: true }).click();
  await page.locator('.now-group[data-group="review"][data-guide-target]').waitFor();
  await panel.getByRole('button', { name: 'Next', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.locator('#work-status[data-guide-target]').waitFor();
  await page.waitForFunction(() => document.activeElement?.id === 'guide-next', undefined, { timeout: 4000 });
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'main', 'closing gives the focus back to the page');
  await page.reload();
  await page.locator('#work-status').waitFor();
  assert(await panel.isHidden(), 'a closed guide stays closed');

  await page.setViewportSize({ width: 390, height: 844 });
  await show('tour');
  for (let step = 1; step <= 6; step += 1) {
    await panel.getByText(`Step ${step} of 6`, { exact: true }).waitFor();
    if (step === 2) await panel.getByText('The demo runs no agents, so it has no Hand to button.', { exact: true }).waitFor();
    else await pointsClearly(`on a phone, step ${step} of the tour`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `step ${step} of the tour overflows at 390px`);
    if (step === 4) await screenshot('guides-tour-390');
    await next.click();
  }
  await panel.waitFor({ state: 'hidden' });

  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto(url('guides'));
  await page.evaluate(() => { const saved = JSON.parse(localStorage.getItem('unfold.prefs') || '{}'); delete saved.lastVisit; localStorage.setItem('unfold.prefs', JSON.stringify(saved)); sessionStorage.removeItem('unfold.nowSince'); history.replaceState(null, '', '#now'); });
  await page.reload();
  await page.getByRole('button', { name: 'Show me around', exact: true }).click();
  await panel.getByText('Step 1 of 6', { exact: true }).waitFor();
  await page.locator('.tasks-list-card[data-guide-target]').waitFor();
  await panel.getByRole('button', { name: 'Close this guide', exact: true }).click();
  await panel.waitFor({ state: 'hidden' });
}
