const example = 'rf-0000000de300';

/** A stand-in for a model at work on the demo's example prototype, for which the demo calls no model. What it does now is in `work`; the rest of each answer is the demo's own. */
async function standIn(page) {
  const held = { work: null, followed: true, seen: 0 };
  const detail = new RegExp(`/api/refinements/${example}$`);
  const seen = `**/api/refinements/${example}/seen`;
  const notices = '**/api/me/notifications';
  await page.route(detail, async route => {
    const response = await route.fetch(), answer = await response.json();
    await route.fulfill({ response, json: { ...answer, followed: held.followed, refinement: { ...answer.refinement, work: held.work } } });
  });
  await page.route(seen, async route => { held.seen++; held.followed = false; await route.fulfill({ json: { seen: example } }); });
  await page.route(notices, route => route.fulfill({ json: { enabled: true, demo: false, triggers: [], channels: [{ id: 'ntfy', label: 'ntfy', available: true }], preferences: { channels: ['ntfy'], triggers: [], handedOff: true, quietHours: null }, recent: [] } }));
  return { held, remove: async () => { await page.unroute(detail); await page.unroute(seen); await page.unroute(notices); } };
}

/** Refine while a model reads: what it finds comes in without drawing the page again, so a button keeps its place, the keyboard and a press; the page says how the person hears that it is done, and opens the questions when it is, at 1440 and 390 pixels. There a person changes the summary and is back on the button they pressed. */
export async function run({ app, page, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const noSidewaysScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const { held, remove } = await standIn(page);
  const note = page.locator('#refine-work');
  const reading = { kind: 'read', storyId: '', startedAt: new Date().toISOString(), done: 0, of: 0 };
  held.work = { ...reading, step: 'prototype', latest: 'Visits of today', trail: [] };

  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto(`${origin}/#refine/${example}/material`);
  await note.getByText('Reading the prototype').waitFor();
  await note.getByText('You need not wait here: you get a message when it is done.').waitFor();
  const stop = note.getByRole('button', { name: 'Stop' });
  await stop.focus();
  const pressed = await stop.elementHandle();
  const drawn = await page.locator('#refine').elementHandle();

  held.work = { ...reading, step: 'pages', latest: 'A message to the technician', trail: ['Visits of today', 'Hours of a day'] };
  await note.getByText('Checking that no page is missed').waitFor();
  assert.deepEqual(await note.getByRole('list').getByRole('listitem').allTextContents(), ['A message to the technician', 'Hours of a day', 'Visits of today']);
  assert.ok(await pressed.evaluate(button => button.isConnected && document.activeElement === button), 'the button a person is about to press is drawn again when the model finds something');
  assert.ok(await drawn.evaluate(node => node.isConnected), 'the whole page is drawn again when the model finds something');
  await screenshot('refine-reading');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await noSidewaysScroll(), 'the page widens at 390px while a model reads');
  await screenshot('refine-reading-phone');
  assert.equal(held.seen, 0, 'the end counts as seen while the model still reads');

  held.work = null;
  await page.waitForURL(new RegExp(`#refine/${example}/questions$`));
  await page.getByRole('heading', { name: 'Visit planner (example)' }).waitFor();
  await page.waitForFunction(() => !document.querySelector('#refine-work > *'));
  assert.equal(held.seen, 1, 'the person saw the end, so Unfold need not tell them');
  assert.ok(await noSidewaysScroll(), 'the questions widen at 390px');
  await remove();

  const opener = page.getByRole('button', { name: 'Edit the summary' }), form = page.locator('[data-form="refine-summary"]');
  await opener.focus();
  await page.keyboard.press('Enter');
  await form.getByLabel('What it is for').fill('A planner runs the whole day from one list.');
  assert.ok(await noSidewaysScroll(), 'the form for the summary widens at 390px');
  await screenshot('refine-summary-phone');
  await form.getByRole('button', { name: 'Save' }).click();
  await page.locator('#refine-essence').getByText('A planner runs the whole day from one list.').waitFor();
  await page.waitForFunction(() => !document.querySelector('dialog[open]') && document.activeElement?.dataset.action === 'refine-summary');
}
