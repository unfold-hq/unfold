/** Feature flags: Settings › Labs lists the live view off by default, turning it on draws a demo Work Item's live view under the CSP in place of the stage strip, a hop opens its Run, the flight stands up as a vertical log at phone width without widening the page, Default restores the stage strip, and an administrator's 100 % rollout authored in the editor turns it on without a Labs choice until the rollout is removed. The one-page Work Item opens with its task, a long task unfolds without losing the focus, and a landed Work Item keeps its flight, its course and its problems. The clear Work Item page opens with what waits for you, a step opens its Run in the log, the log filters and it fits a phone. */
export async function run({ app, page, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto(`${origin}/#settings/labs`);
  await page.getByRole('heading', { level: 1, name: 'Labs', exact: true }).waitFor();
  const choice = page.getByRole('group', { name: 'Live Work Item view: your choice' });
  assert.equal(await choice.getByRole('button', { name: 'Default' }).getAttribute('aria-pressed'), 'true');
  await page.getByRole('heading', { name: 'All feature flags', exact: true }).waitFor();
  assert.ok(await page.getByText('work.live-view', { exact: true }).first().isVisible(), 'the administrator table does not list the flag');
  await choice.getByRole('button', { name: 'On', exact: true }).click();
  await page.getByText(/On for you · Your choice: on/).waitFor();
  await screenshot('labs');

  await page.goto(`${origin}/#work/102?lane=leased`);
  const flight = page.locator('.work-live figure.lv-fp');
  await flight.waitFor();
  assert.equal(await page.locator('.step-row').count(), 0, 'the row of steps still shows with the flag on');
  assert.equal(await page.locator('.work-live .lv-folds [aria-current="step"]').count(), 1, 'the fold strip has no single current stage');
  const hop = flight.locator('button.lv-fp-hit[data-action="work-run"]').first();
  const runId = await hop.getAttribute('data-id');
  await hop.click();
  await page.waitForFunction(id => document.getElementById(`work-run-${id}`)?.open === true, runId);
  await screenshot('live-view');

  await page.setViewportSize({ width: 390, height: 844 });
  await flight.waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the live view widens the page at 390px');
  assert.equal(await flight.locator('.lv-fp-track').evaluate(element => getComputedStyle(element).flexDirection), 'column', 'the flight should stand up as a vertical log on a phone');
  await screenshot('live-view-phone');

  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto(`${origin}/#settings/labs`);
  const liveRow = page.locator('.labs-row', { has: page.getByRole('group', { name: 'Live Work Item view: your choice' }) });
  await liveRow.getByRole('button', { name: 'Default' }).click();
  await liveRow.getByText(/Off for you · The default/).waitFor();
  await page.goto(`${origin}/#work/102?lane=leased`);
  await page.locator('.step-row').waitFor();
  assert.equal(await page.locator('.work-live').count(), 0, 'the live view still shows after choosing Default');

  await page.goto(`${origin}/#settings/labs`);
  const card = page.locator('.flag-card', { has: page.getByText('work.live-view', { exact: true }) });
  await card.getByText('Author a rollout', { exact: true }).click();
  const rule = card.locator('fieldset.flag-rule').first();
  await rule.getByLabel('Who').selectOption('everyone');
  await rule.getByText('Percentage split', { exact: true }).click();
  await rule.getByLabel('on %').fill('100');
  await rule.getByLabel('off %').fill('0');
  await card.getByLabel('Reason').first().fill('Everyone, from the browser flow');
  await card.getByRole('button', { name: 'Save rollout' }).click();
  await page.getByText(/The rollout of work.live-view is saved/).waitFor();
  await card.getByText(/^Everyone: split 100 % on/).waitFor();
  await screenshot('rollout');
  await page.goto(`${origin}/#work/102?lane=leased`);
  await page.locator('.work-live figure.lv-fp').waitFor();
  await page.goto(`${origin}/#settings/labs`);
  await page.locator('.flag-card', { has: page.getByText('work.live-view', { exact: true }) }).getByRole('button', { name: 'Remove rollout' }).click();
  const removal = page.getByRole('dialog', { name: 'Remove the rollout of work.live-view?' });
  assert.equal(await removal.getByRole('button', { name: 'Keep the rollout' }).evaluate(element => element === document.activeElement), true, 'the safe choice does not have the focus');
  await removal.getByRole('button', { name: 'Remove rollout' }).click();
  await page.locator('#toast').getByText(/work.live-view follows its Git rules again/).waitFor();

  await onePageShowsTheTaskAndKeepsTheFlight({ origin, page, assert, screenshot });
  await clearPageAnswersWhatWaitsAndWhetherItIsGood({ origin, page, assert, screenshot });
}

async function clearPageAnswersWhatWaitsAndWhetherItIsGood({ origin, page, assert, screenshot }) {
  await page.goto(`${origin}/#settings/labs`);
  const row = page.locator('.labs-row', { has: page.getByRole('group', { name: 'Clear Work Item page: your choice' }) });
  await row.getByRole('button', { name: 'On', exact: true }).click();
  await row.getByText(/Your choice: on/).waitFor();
  await page.goto(`${origin}/#work/105?lane=awaiting_review`);
  const standing = page.getByRole('region', { name: 'Where it stands' });
  await standing.getByText('Ready for your review', { exact: true }).waitFor();
  await standing.getByRole('link', { name: /Open pull request #5/ }).waitFor();
  assert.equal(await page.locator('.lv-fp').count(), 0, 'the flight is still on the clear page');
  await page.getByRole('list', { name: 'What speaks for and against it' }).getByText('All passed').waitFor();
  await screenshot('clear-page');

  const step = page.locator('.wp-latest .wp-step-box[data-action="work-run"]').first();
  const runId = await step.getAttribute('data-id');
  await step.click();
  await page.waitForFunction(id => document.getElementById(`work-run-${id}`)?.open === true, runId);
  const errors = page.getByRole('radio', { name: 'Errors only' });
  await errors.check({ force: true });
  await page.waitForFunction(() => document.activeElement?.value === 'trouble' && document.activeElement.checked);
  await page.getByRole('radio', { name: 'Everything' }).check({ force: true });
  const more = page.locator('.wp-more');
  await more.locator('summary').click();
  await more.getByRole('button', { name: 'Check out the branch' }).waitFor();
  await page.getByRole('heading', { name: 'Log', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.wp-more')?.open === false);

  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the clear page is wider than a phone');
  assert.equal(await page.locator('.wp-latest .wp-steps').evaluate(element => getComputedStyle(element).flexDirection), 'column', 'the steps should stand under each other on a phone');
  await screenshot('clear-page-phone');
  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto(`${origin}/#settings/labs`);
  await row.getByRole('button', { name: 'Default' }).click();
  await row.getByText(/The default/).waitFor();
}

async function onePageShowsTheTaskAndKeepsTheFlight({ origin, page, assert, screenshot }) {
  const longTask = `${'The totals on the invoice differ from the cart by a cent. '.repeat(20)}\n\n## Acceptance\n- Cart and invoice show the same total`;
  const detail = '**/api/ploeg/work-items/105';
  await page.route(detail, async route => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: { ...body, item: { ...body.item, descriptionMarkdown: longTask } } });
  });
  await page.goto(`${origin}/#settings/labs`);
  const row = page.locator('.labs-row', { has: page.getByRole('group', { name: 'Unified Work Item page: your choice' }) });
  await row.getByRole('button', { name: 'On', exact: true }).click();
  await row.getByText(/Your choice: on/).waitFor();
  await page.goto(`${origin}/#work/105?lane=awaiting_review`);
  const task = page.getByRole('region', { name: 'The task' });
  await task.getByText('Cart and invoice show the same total').waitFor();
  const height = () => task.locator('.lv-task-body').evaluate(element => element.clientHeight);
  const folded = await height();
  await task.getByRole('button', { name: 'Show the whole task' }).click();
  await task.getByRole('button', { name: 'Show less' }).waitFor();
  assert.ok(await height() > folded, 'the whole task takes no more room than its first lines');
  assert.equal(await task.getByRole('button', { name: 'Show less' }).evaluate(element => element === document.activeElement), true, 'the focus leaves the button that opened the task');
  const course = page.getByRole('region', { name: 'Course' });
  await course.getByText('Mostly on course').waitFor();
  assert.ok(await course.locator('.lv-course-problem').count() > 0, 'a landed Work Item no longer says what pulled the agent off course');
  assert.ok(await page.locator('.lv-unified .lv-fp-dip').count() > 0, 'a landed flight lost its dips');
  await screenshot('one-page-landed');
  await page.unroute(detail);
  await typedNoteSurvivesALiveUpdate({ origin, page, assert, screenshot });
  await page.goto(`${origin}/#settings/labs`);
  await row.getByRole('button', { name: 'Default' }).click();
  await row.getByText(/The default/).waitFor();
}

async function typedNoteSurvivesALiveUpdate({ origin, page, assert, screenshot }) {
  await page.goto(`${origin}/#work/102?lane=leased`);
  const note = page.getByRole('textbox', { name: /The next Run starts with your note/ });
  await note.fill('Keep the old rounding for invoices.');
  await note.evaluate(element => { element.dataset.beforeUpdate = 'yes'; element.setSelectionRange(5, 8); });
  await page.evaluate(() => document.querySelector('[data-action="ploeg-refresh"]').click());
  await page.waitForFunction(() => !document.querySelector('[data-before-update]'));
  assert.equal(await note.inputValue(), 'Keep the old rounding for invoices.', 'an update of the page threw away what a person was typing');
  await screenshot('one-page-note');
  await page.getByRole('button', { name: 'Leave note', exact: true }).click();
  await page.locator('#toast').getByText(/demo/).waitFor();
  await page.waitForFunction(() => document.querySelector('form[data-form="work-note"] textarea')?.value === '');
}
