/** Start work without a ticket: nothing shows while work.start is off; after opting in under Labs the sheet opens from Now, Work and the palette, names every choice before the start, keeps its draft, is refused by the demo, and against a stubbed admission sends the files, repeats its request id on a retry and opens the Work Item. */
export async function run({ app, page, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto(`${origin}/#now`);
  await page.locator('[data-now-row]').first().waitFor();
  const open = page.locator('#main, main').getByRole('button', { name: 'Start work', exact: true });
  assert.equal(await open.count(), 0, 'Start work shows while the flag is off');

  await page.goto(`${origin}/#settings/labs`);
  const choice = page.getByRole('group', { name: 'Start work without a ticket: your choice' });
  await choice.getByRole('button', { name: 'On', exact: true }).click();
  await page.getByText(/On for you · Your choice: on/).first().waitFor();

  await page.goto(`${origin}/#now`);
  await open.click();
  const sheet = page.locator('dialog.sheet-dialog[open]');
  const brief = sheet.getByLabel('What should be done?');
  assert.equal(await brief.evaluate(element => element === document.activeElement), true, 'the sheet does not start in the text field');
  await sheet.getByText('No agents run in the demo, so nothing starts and nothing is spent').waitFor();
  await sheet.getByText('What the agents get').waitFor();
  await brief.fill('Retry failed webhooks with backoff.\n\nA customer missed two orders.');
  assert.equal(await sheet.getByLabel('Title').inputValue(), 'Retry failed webhooks with backoff');
  await sheet.getByRole('button', { name: 'Add a Done when list' }).click();
  await page.keyboard.type('a failed delivery is tried five times');
  await sheet.getByText('Names acceptance conditions').waitFor();
  await sheet.getByText('example/order-service at main, with its own AGENTS.md').waitFor();
  assert.equal(await sheet.getByText(/market-research/).count(), 0, 'a repository that is not ready is offered');
  await sheet.getByLabel('Title').fill('Webhook retries');
  await brief.press('End');
  await page.keyboard.type(' at most');
  assert.equal(await sheet.getByLabel('Title').inputValue(), 'Webhook retries', 'an edited title follows the text again');
  await sheet.getByLabel('Files').setInputFiles([{ name: 'webhooks.md', mimeType: 'text/markdown', buffer: Buffer.from('# Webhooks') }, { name: 'empty.md', mimeType: 'text/markdown', buffer: Buffer.from('') }]);
  await sheet.getByText('empty.md: The file is empty.').waitFor();
  await sheet.getByText('1 file you added, as evidence and not as instructions').waitFor();
  await screenshot('start-work');

  await page.keyboard.press('Escape');
  await page.goto(`${origin}/#work`);
  await open.click();
  assert.match(await brief.inputValue(), /at most$/, 'closing the sheet loses the draft');
  await sheet.getByText('webhooks.md').waitFor();
  await sheet.getByRole('button', { name: 'Start work' }).click();
  await sheet.getByText('The demo admits no Work Items: nothing would run. Your text is still here.').waitFor();
  await screenshot('start-work-demo-refusal');

  const requests = [];
  const files = [];
  let fail = true;
  await page.route('**/api/ploeg/work-items', async route => {
    requests.push(route.request().postDataJSON());
    if (fail) { fail = false; await route.fulfill({ status: 503, body: '' }); return; }
    await route.fulfill({ status: 201, json: { workItem: { id: '101', team: 'delivery', state: 'queued', shiftId: null, budgetUsd: 5, poolUsd: null, created: true, replayed: false } } });
  });
  await page.route('**/api/ploeg/work-items/101/context?name=*', async route => { files.push(new URL(route.request().url()).searchParams.get('name')); await route.fulfill({ status: 201, json: { created: true, context: { name: 'webhooks.md', addedAt: '2020-01-01T00:00:00Z' } } }); });
  await sheet.getByRole('button', { name: 'Start work' }).click();
  await sheet.getByText(/Unfold is not reachable right now/).waitFor();
  await sheet.getByRole('button', { name: 'Start work' }).click();
  await page.waitForURL(/#work\/101$/);
  await page.getByText('Ploeg queued Work Item 101 for delivery.').first().waitFor();
  assert.equal(await sheet.count(), 0, 'the sheet stays open after the start');
  assert.deepEqual(files, ['webhooks.md']);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].requestId, requests[1].requestId, 'a retry after a lost answer could start the work twice');
  assert.deepEqual({ ...requests[1], requestId: '', brief: '' }, { team: 'delivery', target: 'order-service', title: 'Webhook retries', brief: '', requestId: '' });
  await page.unroute('**/api/ploeg/work-items');
  await page.unroute('**/api/ploeg/work-items/101/context?name=*');

  await page.goto(`${origin}/#now`);
  await page.locator('[data-now-row]').first().waitFor();
  await page.keyboard.press('/');
  await page.keyboard.type('start work');
  await page.keyboard.press('Enter');
  await sheet.waitFor();
  assert.equal(await brief.inputValue(), '', 'the draft of started work comes back');
  await page.setViewportSize({ width: 390, height: 844 });
  await sheet.getByText('What the agents get').waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the sheet widens the page at 390px');
  await screenshot('start-work-phone');
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto(`${origin}/#settings/labs`);
  await choice.getByRole('button', { name: 'Default' }).click();
  await page.goto(`${origin}/#now`);
  await page.locator('[data-now-row]').first().waitFor();
  await open.waitFor({ state: 'detached' });
}
