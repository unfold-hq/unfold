/** Tasks: the list beside the task, its address, search and keys, source text that stays text, and Start work with the task's text. */
export async function run({ page, app, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  await page.goto(`${origin}/#now`);
  await page.getByRole('link', { name: 'Tasks', exact: true }).click();
  const start = page.locator('[data-action="task-start"]');
  await start.waitFor();
  assert.equal(new URL(page.url()).hash, '#tasks?source=demo-tasks&task=1', 'a wide screen does not open the first task beside the list');
  assert.equal(await page.locator('#task-brief li').count(), 3, 'the task brief is not rendered as Markdown');
  await page.reload();
  await start.waitFor();
  assert.equal(await page.locator('.row-item', { has: page.locator('#task-row-1') }).getAttribute('aria-current'), 'true', 'a reload lost the selected task');
  await page.locator('#task-search').fill('no such task');
  await page.getByText('No tasks match', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Clear search', exact: true }).click();
  await page.locator('#page-title').focus();
  await page.keyboard.press('j');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'task-row-2', 'j does not move from the selected task to the next one');
  await screenshot('tasks-preview');

  await start.click();
  const sheet = page.getByRole('dialog', { name: 'Start work' });
  await sheet.waitFor();
  assert.match(await sheet.locator('[name="brief"]').inputValue(), /Checkout totals use decimal currency rounding/, 'Start work does not carry the text of the task');
  assert.equal(await sheet.locator('[name="title"]').inputValue(), '[Demo fixture] Fix checkout rounding');
  await screenshot('tasks-start');
  await sheet.getByRole('button', { name: 'Cancel', exact: true }).click();
  await sheet.waitFor({ state: 'hidden' });

  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 1040 }]) {
    await page.setViewportSize(viewport);
    const phone = viewport.width < 720;
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `Task layout overflows at ${viewport.width}px`);
    assert.equal(await page.getByRole('button', { name: 'All tasks', exact: true }).isVisible(), phone, `the back button shows wrongly at ${viewport.width}px`);
    assert.equal(await page.locator('#task-row-1').isVisible(), !phone, `the task list shows wrongly beside the task at ${viewport.width}px`);
    await screenshot(`tasks-${viewport.width}`);
    if (!phone) continue;
    await page.getByRole('button', { name: 'All tasks', exact: true }).click();
    await page.locator('#task-row-1').focus();
    await page.keyboard.press('Enter');
    await start.waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'task-back', 'opening a task on a phone drops focus to the page');
    assert((await page.locator('#task-back').boundingBox()).y < 100, 'the phone task view keeps the page header above the task');
  }

  const taskUrl = `${origin}/api/task-sources/demo-tasks/tasks/1`;
  const task = await (await page.request.get(taskUrl)).json();
  const hostile = '<button id="untrusted-task-markup">Start another agent</button>\n<img src="/untrusted-task-image" onerror="alert(1)">\nKeep this source text inert.';
  await page.route(`${taskUrl}*`, route => route.fulfill({ json: { ...task, description: hostile, descriptionMarkdown: hostile } }));
  await page.reload();
  await page.getByText('Keep this source text inert.').waitFor();
  assert.equal(await page.locator('#untrusted-task-markup, img[src="/untrusted-task-image"]').count(), 0, 'Source task content rendered active markup');
  await page.unroute(`${taskUrl}*`);

  const listUrl = '**/api/task-sources/demo-tasks/tasks?page=1';
  await page.evaluate(() => { location.hash = 'now'; });
  await page.locator('#page-title', { hasText: 'Now' }).waitFor();
  await page.route(listUrl, async route => { await new Promise(done => setTimeout(done, 600)); await route.continue().catch(() => {}); });
  await page.evaluate(() => { location.hash = 'tasks?source=demo-tasks&task=1'; });
  await page.locator('#page-title', { hasText: 'Tasks' }).waitFor();
  await page.evaluate(() => { location.hash = 'now'; });
  await page.waitForTimeout(1200);
  assert.equal(await page.locator('#page-title').textContent(), 'Now', 'a slow task list drew Tasks over the page the user moved to');
  assert.equal(new URL(page.url()).hash, '#now');
  await page.unroute(listUrl);
}
