/** Agents people make: the demo's examples, a new one that says what is missing, a harness dragged and a model pressed, skills, a limit refused beside its field, a second version, a copy, one on each step of a start, and removing, at 1440 and 390 pixels. */
export async function run({ app, page, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const noSidewaysScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const agents = page.getByRole('navigation', { name: 'Your agents' });
  const bench = page.locator('.agent-bench');
  const parts = page.getByRole('group', { name: 'Parts' });
  const focused = () => page.evaluate(() => document.activeElement?.id);
  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto(`${origin}/#agents`);
  await agents.getByRole('link', { name: /Careful reviewer/ }).waitFor();
  await page.getByText('Opening your workbench').waitFor({ state: 'hidden' });
  await page.locator('.agent-words').getByText('The program that does the work.').waitFor();
  assert.ok(await noSidewaysScroll(), 'the page widens at 1440px');
  await screenshot('agents');

  await agents.getByRole('link', { name: 'New agent' }).click();
  await bench.getByRole('button', { name: 'Make the agent' }).click();
  await bench.getByText('Give the agent a name.').waitFor();
  assert.equal(await focused(), 'agent-name', 'the field that stops the save has no focus');
  await bench.getByLabel('Name').fill('Try builder');
  await page.dragAndDrop('#part-harness-claude-code', '[data-slot="harness"]');
  await bench.getByText('Claude Code does the work.').waitFor();
  await parts.getByRole('button', { name: 'Model' }).click();
  await bench.getByRole('button', { name: /Kimi K3/ }).last().click();
  await bench.getByText('Claude Code does the work and Kimi K3 does the thinking.').waitFor();
  await bench.getByText('No Claude model is used.').waitFor();
  await parts.getByRole('button', { name: 'Skills' }).click();
  await bench.locator('.part-card', { hasText: 'Money and rounding' }).click();
  await bench.locator('[data-slot="skills"]').getByText('Money and rounding').waitFor();
  await parts.getByRole('button', { name: 'Rules' }).click();
  await bench.getByLabel('What it must watch for').fill('Watch the cents. <img src=x onerror=alert(1)>');
  await bench.locator('#agent-usd').fill('0');
  await bench.getByRole('button', { name: 'Make the agent' }).click();
  await bench.getByText('Write an amount of at least 0.10, or leave it empty.').waitFor();
  assert.equal(await focused(), 'agent-usd', 'the limit that stops the save has no focus');
  await bench.locator('#agent-usd').fill('2,50');
  await bench.getByRole('button', { name: 'Make the agent' }).click();
  await page.waitForURL(/#agents\/ag-[0-9a-f]{12}$/);
  await bench.getByText('Made. Choose it at a step when you start work.').waitFor();
  assert.equal(await bench.getByLabel('What it must watch for').inputValue(), 'Watch the cents. <img src=x onerror=alert(1)>');

  await parts.getByRole('button', { name: 'Harness' }).click();
  await page.locator('#part-harness-openhands').click();
  await agents.getByText('Not saved yet').waitFor();
  await bench.getByRole('button', { name: 'Save' }).click();
  await bench.getByText('Saved as version 2. Work that started with version 1 keeps it.').waitFor();
  await bench.getByRole('button', { name: 'Make a copy' }).click();
  await page.waitForFunction(() => document.querySelector('#agent-name')?.value === 'Try builder copy');

  await page.goto(`${origin}/#now`);
  await page.locator('[data-now-row]').first().waitFor();
  await page.locator('#main, main').getByRole('button', { name: 'Start work', exact: true }).click();
  const sheet = page.locator('dialog.sheet-dialog[open]');
  await sheet.getByLabel('Build').selectOption({ label: 'Try builder: OpenHands with Kimi K3' });
  await sheet.getByText('Try builder does Build.').waitFor();
  assert.equal(await sheet.getByLabel('Harness', { exact: true }).count(), 0, 'a step with an agent still asks for a harness');
  await sheet.getByLabel('Review').selectOption({ label: 'Careful reviewer: Claude Code with Kimi K3' });
  await sheet.getByText(/Build and Review use the same model, Kimi K3\./).waitFor();
  await sheet.getByLabel('What should be done?').fill('Round every invoice once.');
  const requests = [];
  await page.route('**/api/ploeg/work-items', async route => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, json: { workItem: { id: '101', team: 'delivery', state: 'queued', shiftId: null, budgetUsd: 5, poolUsd: null, created: true, replayed: false } } });
  });
  await screenshot('agents-steps');
  await sheet.getByRole('button', { name: 'Start work' }).click();
  await page.waitForURL(/#work\/101(\?|$)/);
  assert.deepEqual(requests[0].steps.map(({ role, version }) => [role, version]), [['implementer', 2], ['reviewer', 1]]);
  assert.equal(requests[0].agent, undefined, 'a start with an agent on the building step also names a harness');
  await page.unroute('**/api/ploeg/work-items');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/#agents`);
  await agents.getByRole('link', { name: /Try builder/ }).waitFor();
  assert.ok(await noSidewaysScroll(), 'the list widens at 390px');
  assert.equal(await bench.isVisible(), false, 'a phone shows an agent before one is chosen');
  await screenshot('agents-phone');
  await agents.getByRole('link', { name: /Try builder/ }).click();
  await bench.waitFor();
  assert.equal(await agents.isVisible(), false, 'a phone keeps the list above the agent');
  assert.ok(await noSidewaysScroll(), 'the agent widens at 390px');
  await screenshot('agent-phone');
  await bench.getByRole('button', { name: 'Remove' }).click();
  await page.locator('#confirm-dialog').getByRole('button', { name: 'Remove agent' }).click();
  await page.waitForURL(/#agents$/);
  await agents.getByRole('link', { name: /Try builder/ }).waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 1440, height: 1040 });
}
