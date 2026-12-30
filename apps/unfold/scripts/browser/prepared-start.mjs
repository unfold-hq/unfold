import { createMcpServer } from '../../src/mcp.ts';

/** Asks Unfold for a tool as an AI client that has no form to show, and answers with what that client gets. */
async function askWithoutForm(origin, name, args) {
  const server = createMcpServer({ url: origin });
  await server.handle({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'claude-ai', version: '1' } } });
  const answer = await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
  return answer.result.structuredContent;
}

/** Work an AI client could not confirm, ready for the person: the link opens it on a phone, it says who wrote it and that nothing started, it waits on Now, keeps what the person changed, is put away, and is sent with what it was prepared as. An answer to an agent's question comes the same way. */
export async function run({ app, page, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const noSidewaysScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('dialog[open]')].every(dialog => dialog.scrollWidth <= dialog.clientWidth));
  const sheet = page.locator('dialog.sheet-dialog[open]');
  const waiting = page.locator('main .row-item[id^="now-row-p-"]');
  const work = { project: 'Order service (example)', title: 'Retry failed webhooks', brief: 'A failed webhook is tried again.\n\nDone when:\n- a failed delivery is tried five times' };

  const first = await askWithoutForm(origin, 'unfold_start_work', work);
  assert.equal(first.done, false);
  assert.match(first.link, /#start\/ps-[0-9a-f]{12}$/);
  assert.equal((await askWithoutForm(origin, 'unfold_start_work', work)).link, first.link, 'the same words are prepared twice');
  await askWithoutForm(origin, 'unfold_start_work', { ...work, title: 'Name the retry in the log' });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(first.link);
  await sheet.getByText(/prepared this$/).waitFor();
  await sheet.getByText('Nothing has started and nothing is spent.').waitFor();
  assert.equal(await sheet.getByLabel('Title').inputValue(), work.title);
  assert.equal(await sheet.getByLabel('What should be done?').inputValue(), work.brief);
  assert.match(page.url(), /#now$/, 'the address keeps the start after it opened, so a reload opens it again');
  assert.ok(await noSidewaysScroll(), 'the sheet scrolls sideways at 390px');
  await screenshot('prepared-start-phone');
  await sheet.getByLabel('Title').fill('Retry failed webhooks five times');
  await page.keyboard.press('Escape');
  await waiting.nth(1).waitFor();
  assert.equal(await waiting.count(), 2, 'Now does not list both pieces of prepared work');
  assert.ok(await noSidewaysScroll(), 'Now widens at 390px');
  await screenshot('prepared-starts-on-now-phone');

  await page.setViewportSize({ width: 1440, height: 1040 });
  await waiting.getByText('Name the retry in the log').waitFor();
  await screenshot('prepared-starts-on-now');
  await waiting.filter({ hasText: 'Name the retry in the log' }).getByRole('link', { name: /^Review and start/ }).click();
  await sheet.getByRole('button', { name: 'Put it away' }).click();
  await waiting.nth(1).waitFor({ state: 'detached' });
  assert.equal(await sheet.count(), 0, 'the sheet stays open after the start was put away');
  assert.equal(await waiting.getByText('Name the retry in the log').count(), 0);

  const sent = [];
  await page.route('**/api/ploeg/work-items', async route => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, json: { workItem: { id: '101', team: 'delivery', state: 'queued', shiftId: null, budgetUsd: 5, poolUsd: null, created: true, replayed: false } } });
  });
  await waiting.getByRole('link', { name: /^Review and start/ }).click();
  assert.equal(await sheet.getByLabel('Title').inputValue(), 'Retry failed webhooks five times', 'closing the sheet loses what the person changed');
  await screenshot('prepared-start');
  await sheet.getByRole('button', { name: 'Start work' }).click();
  await page.waitForURL(/#work\/101(\?|$)/);
  assert.equal(sent.length, 1);
  assert.deepEqual([sent[0].title, sent[0].prepared], ['Retry failed webhooks five times', first.link.split('/').at(-1)]);
  await page.unroute('**/api/ploeg/work-items');

  await page.goto(`${origin}/#now`);
  await waiting.getByRole('link', { name: /^Review and start/ }).click();
  await sheet.getByRole('button', { name: 'Put it away' }).click();
  await waiting.waitFor({ state: 'detached' });

  const said = 'Round half away from zero (as in 2024)!';
  const answer = await askWithoutForm(origin, 'unfold_answer_question', { id: '111', text: said });
  assert.equal(answer.done, false);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(answer.link);
  const form = page.locator('dialog[open] form[data-form="work-answer"]');
  await form.getByText('This answer came with the link you opened').waitFor();
  assert.equal(await form.getByLabel('Your answer').first().inputValue(), said);
  assert.doesNotMatch(page.url(), /say=/, 'the address keeps the answer after the form opened');
  assert.ok(await noSidewaysScroll(), 'the answer form scrolls sideways at 390px');
  await screenshot('answer-from-a-link-phone');
}
