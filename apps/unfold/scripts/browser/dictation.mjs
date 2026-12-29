const heard = 'The button has to be blue, and put the amount in the mail as well.';

/** Speaking under Send back and Correct it, with Chromium's made-up microphone and a stand-in for the model, at 1440 and 390 pixels: the words land in the field, nothing can be sent before that, and a refusal, silence and closing the dialog each end well. */
export async function run({ app, page, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const dialog = page.locator('#confirm-dialog[open]');
  const speak = dialog.getByRole('button', { name: 'Speak', exact: true });
  const stop = dialog.getByRole('button', { name: 'Stop', exact: true });
  const noSidewaysScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('dialog[open]')].every(open => open.scrollWidth <= open.clientWidth));
  const recordings = [];
  let answer = { json: { text: heard } };
  await page.context().grantPermissions(['microphone'], { origin });
  await page.route('**/api/bootstrap', async call => {
    const response = await call.fetch();
    return call.fulfill({ response, json: { ...await response.json(), dictation: { maxSeconds: 300, goesTo: 'Our own server, nothing leaves the building.' } } });
  });
  await page.route('**/api/dictation', call => { recordings.push({ type: call.request().headers()['content-type'], bytes: call.request().postDataBuffer()?.length ?? 0 }); return call.fulfill(answer); });
  const recorded = async () => { await speak.click(); await stop.waitFor(); await dialog.getByText('Listening.').waitFor(); await page.waitForTimeout(600); };

  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto(`${origin}/#work/105`);
  await page.reload();
  await page.locator('[data-action="work-send-back"]:visible').first().click();
  const field = dialog.getByLabel('What is not right yet?');
  const send = dialog.getByRole('button', { name: 'Send back', exact: true });
  await dialog.getByText('Your voice goes to: Our own server, nothing leaves the building.').waitFor();
  await field.fill('Two things:');
  await screenshot('dictation');

  await recorded();
  assert.equal(await send.isDisabled(), true, 'nothing can be sent while a recording runs');
  await screenshot('dictation-listening');
  await stop.click();
  await dialog.getByText('Read it before you send it.').waitFor();
  assert.equal(await field.inputValue(), `Two things:\n${heard}`);
  assert.equal(await field.evaluate(area => area === document.activeElement && area.selectionStart === area.value.length), true, 'the cursor stands behind the words');
  assert.equal(await send.isDisabled(), false);
  assert.match(recordings[0].type, /^audio\/(webm|ogg|mp4)/);
  assert.ok(recordings[0].bytes > 500, `the recording holds sound, not ${recordings[0].bytes} bytes`);

  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await noSidewaysScroll(), 'the dialog widens at 390px');
  await screenshot('dictation-phone');

  answer = { status: 409, json: { error: { code: 'dictation_silent', message: 'Unfold heard no words. Try once more, or type it.' } } };
  await recorded();
  await stop.click();
  await dialog.getByText('Unfold heard no words.').waitFor();
  assert.equal(await field.inputValue(), `Two things:\n${heard}`, 'the text stays when the model hears nothing');

  await recorded();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForTimeout(300);
  assert.equal(recordings.length, 2, 'closing the dialog throws the recording away');

  await page.context().clearPermissions();
  await page.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')); });
  await page.locator('[data-action="work-send-back"]:visible').first().click();
  await speak.click();
  await dialog.getByText('Your browser does not let Unfold use the microphone.').waitFor();
  assert.equal(await speak.isEnabled(), true);
  await page.keyboard.press('Escape');
  await page.unroute('**/api/bootstrap');
  await page.unroute('**/api/dictation');
  await page.setViewportSize({ width: 1440, height: 1040 });
}
