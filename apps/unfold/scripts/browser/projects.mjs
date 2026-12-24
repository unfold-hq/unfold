/** Projects: the demo's labelled example shows what agents get, a new project asks one question at a time and refuses a taken name, editing keeps its text when the sheet closes, a file is added, and work started from the project carries it, which against a stubbed admission sends the project and names a file Ploeg refused; removing asks first, at desktop and phone widths. */
export async function run({ app, page, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const noSidewaysScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto(`${origin}/#now`);
  await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Projects' }).first().click();
  const example = page.getByRole('link', { name: /Order service \(example\)/ });
  await example.getByText('example/order-service').waitFor();
  await screenshot('projects');
  await example.click();
  await page.getByRole('heading', { name: 'Order service (example)', level: 1 }).waitFor();
  await page.getByText('Amounts are whole cents. Never add or compare them as floating-point numbers.').first().waitFor();
  await page.getByText('The exact text agents read').click();
  await page.getByText(/Where it and the task above disagree, follow the task\./).waitFor();
  await page.getByRole('link', { name: 'terms.md' }).waitFor();
  await page.getByText(/At most \D+5[.,]00 for one attempt/).first().waitFor();
  await screenshot('project');

  await page.goto(`${origin}/#projects`);
  await page.getByRole('link', { name: 'New project' }).click();
  await page.getByRole('heading', { name: 'Where is the code?' }).waitFor();
  await page.getByRole('button', { name: 'example/order-service' }).click();
  await page.getByRole('button', { name: 'Without a List: I start work in Unfold' }).click();
  await page.getByLabel('Name', { exact: true }).fill('order service (EXAMPLE)');
  await page.getByLabel('Team', { exact: true }).selectOption('research');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByText('There is already a project called order service (EXAMPLE).').waitFor();
  await page.getByLabel('Name', { exact: true }).fill('Payments');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.waitForURL(/#projects\/cp-[0-9a-f]{12}$/);
  await page.getByRole('heading', { name: 'Payments', level: 1 }).waitFor();
  await page.getByRole('heading', { name: 'Start the first work' }).waitFor();
  await screenshot('project-made');

  const sheet = page.locator('dialog.sheet-dialog[open]');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await sheet.getByLabel('What should every agent know?').fill('- Retries never charge twice.\n\n<img src=x onerror=alert(1)>');
  await sheet.getByLabel('Budget for one attempt').fill('nothing');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await sheet.getByText('Your unsaved text is back').waitFor();
  assert.match(await sheet.getByLabel('What should every agent know?').inputValue(), /Retries never charge twice/);
  await sheet.getByRole('button', { name: 'Save' }).click();
  await sheet.getByText('Write an amount, such as 5.00, or leave it empty.').waitFor();
  await sheet.getByLabel('Budget for one attempt').fill('2,50');
  await screenshot('project-form');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await page.getByText('Saved Payments.').first().waitFor();
  await page.getByText('Retries never charge twice.').first().waitFor();
  assert.equal(await page.locator('#main img').count(), 0, 'text in a brief becomes markup');

  await page.getByLabel('Add files').setInputFiles([{ name: 'terms.md', mimeType: 'text/markdown', buffer: Buffer.from('# Terms') }, { name: 'empty.md', mimeType: 'text/markdown', buffer: Buffer.from('') }]);
  await page.getByRole('link', { name: 'terms.md' }).waitFor();
  await page.getByText('empty.md: The file is empty.').waitFor();

  await page.locator('#main, main').getByRole('button', { name: 'Start work', exact: true }).first().click();
  await sheet.getByText('What Payments says, after your text').waitFor();
  assert.equal(await sheet.getByLabel('Project').evaluate(element => element.selectedOptions[0].textContent), 'Payments');
  assert.equal(await sheet.getByLabel('Team').inputValue(), 'research', 'the project does not set its Team');
  await sheet.getByLabel('What should be done?').fill('Refund a cancelled order once.');
  await sheet.getByText('From Payments: terms.md').waitFor();
  await sheet.getByText(/2[.,]50 for one attempt, as Payments sets it\./).waitFor();
  await sheet.getByText('What Payments adds, word for word').click();
  await sheet.getByText('## Project: Payments').waitFor();
  await screenshot('start-work-from-project');
  await sheet.getByLabel('Project').selectOption({ label: 'No project' });
  await sheet.getByText('What Payments says, after your text').waitFor({ state: 'detached' });
  await sheet.getByLabel('Project').selectOption({ label: 'Payments' });

  const requests = [];
  await page.route('**/api/ploeg/work-items', async route => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, json: { workItem: { id: '101', team: 'research', state: 'queued', shiftId: null, budgetUsd: 2.5, poolUsd: null, created: true, replayed: false }, projectFiles: { stored: [], failed: [{ name: 'terms.md', message: 'Ploeg is full.' }] } } });
  });
  await sheet.getByRole('button', { name: 'Start work' }).click();
  await page.waitForURL(/#work\/101$/);
  await page.getByText('terms.md was not added: Ploeg is full. Add it again under Context.').first().waitFor();
  assert.equal(requests.length, 1);
  assert.match(requests[0].project, /^cp-[0-9a-f]{12}$/);
  assert.match(requests[0].projectRevision, /^[0-9a-f]{16}$/);
  assert.deepEqual([requests[0].team, requests[0].target, requests[0].brief], ['research', 'order-service', 'Refund a cancelled order once.']);
  await page.unroute('**/api/ploeg/work-items');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/#projects`);
  await page.getByRole('link', { name: /Payments/ }).click();
  await page.getByRole('link', { name: 'terms.md' }).waitFor();
  assert.ok(await noSidewaysScroll(), 'the project page widens at 390px');
  await screenshot('project-phone');
  await page.getByRole('button', { name: 'Edit' }).click();
  await sheet.getByLabel('Goal').fill('Nobody pays twice');
  assert.ok(await noSidewaysScroll(), 'the project form widens at 390px');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await page.getByText('Saved Payments.').first().waitFor();
  await page.getByText('Nobody pays twice').first().waitFor();
  await page.getByRole('button', { name: 'Remove terms.md' }).click();
  await page.getByRole('button', { name: 'Remove file' }).click();
  await page.getByText('No files yet.').waitFor();
  await page.getByRole('button', { name: 'Remove project' }).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Remove project' }).click();
  await page.waitForURL(/#projects$/);
  await page.getByRole('link', { name: /Payments/ }).waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 1440, height: 1040 });
}
