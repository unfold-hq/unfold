/** Following handed-off work: Now, with a stubbed `GET /api/handoffs`, puts a question on such work in the waiting list and says from which app the person handed it off, says what Ploeg has not picked up yet, leaves out what is done and keeps agent text as text, then the deep link a notification opens, `#work/101`, with a question stubbed into the demo detail, answered in place by keyboard at 390px without widening the page. A question with options is chosen by keyboard and undone, at both widths, and the technical part stays folded. Nothing is submitted, so the demo records and spends nothing. */
export async function run({ app, page, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const hoursAgo = hours => new Date(Date.now() - hours * 3_600_000).toISOString();
  const handoffs = {
    demo: true, fetchedAt: '2026-10-30T12:00:00Z',
    handoffs: [
      { id: 2, at: hoursAgo(3), channel: 'mcp:ChatGPT', team: 'core', origin: { kind: 'task', sourceId: 'board', sourceName: 'Board', taskId: 'DEMO-1' }, note: '', workItem: { id: '101', team: 'core', state: 'needs_human', title: 'Review the rounding <b>acceptance</b> criteria', url: '', createdAt: '2026-10-30T09:01:00Z', updatedAt: '2026-10-30T10:00:00Z', provider: 'vikunja', externalId: 'DEMO-1', attempts: 1, infraFailures: 0, target: null, closeReason: 'question_for_person', latestShift: null, spentUsd: null, pullRequestUrl: '' } },
      { id: 1, at: hoursAgo(4), channel: 'VS Code (GitHub Copilot Chat with a rather long client name)', team: 'core', origin: { kind: 'task', sourceId: 'board', sourceName: 'Board', taskId: 'DEMO-2' }, note: 'Ploeg has not listed a Work Item for this hand-off yet.', workItem: null },
      { id: 3, at: hoursAgo(5), channel: 'mcp:Claude 1.0', team: 'core', origin: { kind: 'started', project: { id: 'cp-00000000000a', name: 'Checkout' } }, note: '', workItem: { id: '103', team: 'core', state: 'done', title: 'Close at four on Saturday', url: '', createdAt: '2026-10-30T07:00:00Z', updatedAt: '2026-10-30T07:30:00Z', provider: 'unfold', externalId: '103', attempts: 1, infraFailures: 0, target: null, closeReason: null, latestShift: null, spentUsd: 0.4, pullRequestUrl: '' } },
    ],
  };
  await page.route('**/api/handoffs*', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(handoffs) }));
  await page.route('**/api/ploeg/now*', async route => {
    const response = await route.fetch();
    const body = await response.json();
    const asked = { ...handoffs.handoffs[0].workItem, question: { text: 'Round half up or half to even?', role: 'builder', typed: true } };
    await route.fulfill({ response, json: { ...body, waiting: [asked, ...body.waiting.filter(entry => entry.id !== '101')], running: body.running.filter(run => run.workItemId !== '101'), active: body.active.filter(entry => entry.id !== '101') } });
  });
  let offered = {};
  await page.route(/\/api\/ploeg\/work-items\/101(\?.*)?$/, async route => {
    const response = await route.fetch();
    const detail = await response.json();
    detail.questions = [{ id: 'q-rounding', runId: '1', role: 'builder', round: 1, to: 'person', text: 'Round half up or half to even?', waitingForPerson: true, ...offered }];
    await route.fulfill({ response, json: detail });
  });
  try {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1040 });
      await page.goto(`${origin}/#now`);
      await page.reload();
      const asks = page.locator('#now-row-w-101-row');
      await asks.waitFor();
      assert.match(await asks.textContent(), /Round half up or half to even\?/);
      assert.equal(await asks.locator('b').count(), 0, 'agent text was rendered as markup');
      assert.match(await asks.locator('.row-title').textContent(), /<b>acceptance<\/b>/);
      await asks.locator('[data-action="now-open-row"]').click();
      await asks.getByText('You handed off this from ChatGPT.').waitFor();
      const notPickedUp = page.locator('#now-work .row-item').filter({ hasText: 'Task DEMO-2' });
      assert.match(await notPickedUp.textContent(), /Ploeg has not listed a Work Item for this hand-off yet\./);
      assert.equal(await page.getByText('Close at four on Saturday').count(), 0, 'finished work that was handed off still stands on Now');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `Now widens the page at ${width}px`);
      await screenshot(`handed-off-${width}`);
    }
    await page.locator('#now-row-w-101-row').getByRole('link', { name: /^Answer/ }).click();
    await page.waitForURL(/#work\/101(\?|$)/);
    const asked = page.locator('#work-question');
    await asked.waitFor();
    assert.match(await asked.textContent(), /Round half up or half to even\?/);
    const field = asked.locator('#work-answer-inline');
    assert.equal(await field.evaluate(element => element === document.activeElement), true, 'the answer field does not take focus');
    await field.fill('Half to even.');
    const box = await field.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 390, 'the answer field does not fit 390px');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'the Work Item page widens the page at 390px');
    await screenshot('handed-off-answer-390');
    await choices({ page, assert, screenshot, origin, ask: options => { offered = options; } });
  } finally {
    await page.unroute('**/api/handoffs*');
    await page.unroute('**/api/ploeg/now*');
    await page.unroute(/\/api\/ploeg\/work-items\/101(\?.*)?$/);
    await page.setViewportSize({ width: 1440, height: 1040 });
  }
}

async function choices({ page, assert, screenshot, origin, ask }) {
  ask({ background: 'RoundingPolicy::apply() in src/rounding.ts', options: [
    { answer: 'Half to even', consequence: 'Totals of long invoices stay right to the cent. A single line can differ from what people work out by hand.', advised: true },
    { answer: 'Half up', consequence: 'Every line reads as people expect. Long invoices can be a cent off.' },
  ] });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1040 });
    await page.goto(`${origin}/#work/101`);
    await page.reload();
    const asked = page.locator('#work-question');
    const advised = asked.getByRole('button', { name: 'Choose this, answer 1' });
    await advised.waitFor();
    assert.equal(await asked.getByText('RoundingPolicy').isVisible(), false, 'the technical part is not folded');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `the choices widen the page at ${width}px`);
    await asked.scrollIntoViewIfNeeded();
    await screenshot(`question-choices-${width}`);
    await advised.focus();
    await page.keyboard.press('Enter');
    const undo = asked.getByRole('button', { name: 'Undo' });
    await undo.waitFor();
    assert.match(await asked.textContent(), /Your answer goes out in 10 seconds\. Then the agents go on\.Half to even/);
    assert.equal(await undo.evaluate(element => element === document.activeElement), true, 'Undo does not take focus');
    await screenshot(`question-chosen-${width}`);
    await page.keyboard.press('Enter');
    await advised.waitFor();
    assert.equal(await advised.evaluate(element => element === document.activeElement), true, 'focus does not return to the choices');
  }
}
