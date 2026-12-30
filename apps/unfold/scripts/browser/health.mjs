import { openSection } from './sections.mjs';

export async function run({ app, page, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  for (const [width, height, scheme] of [[1440, 1040, 'light'], [320, 720, 'dark']]) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(`${origin}/#work/102?lane=leased`);
    const standing = page.locator('#work-standing');
    await standing.getByRole('heading', { name: 'The agent runs the same command again and again', exact: true }).waitFor();
    assert.match(await standing.innerText(), /The same command ran \d+ times in the last \d+ tool calls\./, 'the page does not open with what is wrong with the agent at work');
    const row = page.locator('#work-run-51');
    await openSection(page, 'work-run-facts-51');
    const health = page.locator('#work-run-course-51');
    await health.waitFor();
    const signal = health.locator('.row-item').first();
    assert.match(await signal.innerText(), /^Off track\s+The same command ran \d+ times/, 'the running demo Run shows its health word with the reason');
    assert.equal(await signal.locator('svg.icon').count(), 1, 'the health has a glyph, never colour alone');
    assert.match(await health.innerText(), /Demo: computed from illustrative data\. No judge runs in the demo\./);
    assert.equal(await health.getByText(/AI judge/).count(), 0, 'the demo never shows a judge verdict');
    const wide = await page.evaluate(() => [...document.querySelectorAll('#work-run-51, #work-run-51 *')].filter(element => element.getBoundingClientRect().right > innerWidth + 1).slice(-6).map(element => `${element.tagName}.${element.className} ${Math.round(element.getBoundingClientRect().right)}`));
    assert.deepEqual(wide, [], `the running Run's row runs past the viewport at ${width}px`);
    assert.equal(await page.locator('section[id^="work-run-course-"]').count(), 1, 'only the Run at work shows how it goes');
    await screenshot(`run-health-${width}-${scheme}`);
  }
  await page.emulateMedia({ colorScheme: null });
  await page.setViewportSize({ width: 1440, height: 1040 });
}
