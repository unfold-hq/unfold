import { readFile } from 'node:fs/promises';

const recorded = JSON.parse(await readFile(new URL('../../test/fixtures/session-059675b9.json', import.meta.url), 'utf8'));
const id = '109';
const fixture = { ...recorded, ploeg: { ...recorded.ploeg, item: { ...recorded.ploeg.item, id } }, card: { ...recorded.card, workItemId: id }, session: { ...recorded.session, execution: { ...recorded.session.execution, workItemId: id } } };

/** The 059675b9 worst case, served as the demo's Work Item 109 so every other read of that Work Item still answers. */
export async function run({ page, app, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const detail = route => route.fulfill({ json: { ...fixture.ploeg, demo: false } });
  const card = route => route.fulfill({ json: { card: fixture.card } });
  const health = route => {
    const runId = new URL(route.request().url()).pathname.split('/').at(-2);
    const reason = 'no activity for 41 min';
    route.fulfill({ json: { runId, state: 'running', health: 'off_track', signals: [{ key: 'quiet', health: 'off_track', reason, judged: true }], deciding: 'quiet', reason, combined: { health: 'off_track', source: 'signals' }, judge: null, judgeState: 'off', judgements: 0, history: [], stale: false, asOf: new Date().toISOString(), demo: false } });
  };
  const sessions = async route => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    await route.fulfill({ response, json: [...await response.json(), fixture.session] });
  };
  await page.route(`**/api/ploeg/work-items/${id}`, detail);
  await page.route(`**/api/ploeg/work-items/${id}?*`, detail);
  await page.route(`**/api/ploeg/work-items/${id}/card`, card);
  await page.route(`**/api/ploeg/work-items/${id}/runs/*/health`, health);
  const transcript = async route => route.fulfill({ response: await route.fetch({ url: `${origin}/api/ploeg/work-items/${id}/runs/44/transcript?after=0` }) });
  const unread = route => route.fulfill({ status: 503, json: { error: { code: 'unavailable', message: 'The session cannot be read right now.' } } });
  await page.route('**/api/sessions', sessions);
  await page.route(`**/api/sessions/${fixture.session.id}**`, unread);
  await page.route(`**/api/ploeg/work-items/${id}/runs/*/transcript*`, transcript);
  try {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1040 });
      await page.goto(`${origin}/#work/${id}?lane=all`);
      await page.reload();
      const behind = page.getByRole('list', { name: 'Unfold sessions', exact: true });
      await behind.waitFor();
      const text = (await behind.innerText()).replace(/\s+/g, ' ');
      assert.match(text, /Stopped Implementer finished · stopped: Ploeg holds it for reconciliation/, 'the browser reads the session through the same statechart as VS Code');
      assert.match(text, /Reviewer reader Interrupted/, 'the reader that was cut off reads as interrupted, never as running');
      assert.match(text, /Ploeg still lists its operator Run as running/);
      const whole = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
      assert.doesNotMatch(whole, /0 Rounds/, 'Rounds never read 0 beside Round 1');
      assert.match(whole, /It stopped, for a reason Unfold does not know/);
      await behind.getByRole('link', { name: 'Open the session', exact: true }).focus();
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('href')), `#session/${fixture.session.id}`, 'the session link is reachable by keyboard');
      const [scrollWidth, innerWidth] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
      assert.ok(scrollWidth <= innerWidth, `no horizontal overflow at ${width}px`);
      await behind.scrollIntoViewIfNeeded();
      await screenshot(`work-progress-059675b9-${width}`);
    }
  } finally {
    await page.unroute(`**/api/ploeg/work-items/${id}`, detail);
    await page.unroute(`**/api/ploeg/work-items/${id}?*`, detail);
    await page.unroute(`**/api/ploeg/work-items/${id}/card`, card);
    await page.unroute(`**/api/ploeg/work-items/${id}/runs/*/health`, health);
    await page.unroute('**/api/sessions', sessions);
    await page.unroute(`**/api/sessions/${fixture.session.id}**`, unread);
    await page.unroute(`**/api/ploeg/work-items/${id}/runs/*/transcript*`, transcript);
    await page.setViewportSize({ width: 1440, height: 1040 });
  }
}
