/** Report a problem on a small screen: the picture first and whole, drawn on by finger, then the words. A picture shared from another app through the service worker, the same without one, and a tall picture at desktop width. */
export async function run({ page, app, assert, screenshot }) {
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const dialog = page.getByRole('dialog', { name: 'Report a problem' });
  const sent = page.getByRole('dialog', { name: /^Thanks/ });
  const canvas = dialog.locator('[data-mark-frame] canvas');
  const size = page.viewportSize();
  const whole = () => page.evaluate(() => {
    const stage = document.querySelector('#report-dialog [data-mark-frame]').getBoundingClientRect();
    const view = document.querySelector('#report-dialog canvas');
    const shown = view.getBoundingClientRect();
    return { inside: shown.top >= stage.top && shown.bottom <= stage.bottom && shown.left >= stage.left && shown.right <= stage.right, height: Math.round(shown.height), ratio: Math.abs(shown.width / shown.height - view.width / view.height) < 0.02 };
  });
  const start = async () => {
    await page.goto(`${base}/#now`);
    await page.waitForFunction(() => document.getElementById('page-title'));
    await page.waitForLoadState('networkidle');
  };

  const touch = await page.context().newCDPSession(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await start();
  await page.locator('.app-topbar').getByRole('button', { name: 'Report a problem' }).click();
  await dialog.waitFor();
  await canvas.waitFor({ timeout: 15000 });
  const large = await whole();
  assert(large.inside && large.ratio, 'the whole screenshot is on the phone at once');
  assert(large.height > 844 / 2, `the screenshot is large enough to draw on: ${large.height}px of 844`);
  assert(await page.locator('#report-happened').isHidden(), 'the words come after the picture');
  assert(await dialog.getByRole('button', { name: 'File report' }).isHidden(), 'nothing is filed before the words');
  const box = await canvas.boundingBox();
  const finger = turn => [{ x: box.x + box.width * (0.5 + 0.3 * Math.cos(turn)), y: box.y + box.height * (0.8 + 0.06 * Math.sin(turn)) }];
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: finger(0) });
  for (let turn = 0.3; turn <= Math.PI * 2; turn += 0.3) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: finger(turn) });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await dialog.getByText('Marked. Add more, or choose Next.').waitFor();
  const marked = (await whole()).height;
  await screenshot('report-phone-mark');
  await dialog.getByRole('button', { name: 'Next' }).click();
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'report-happened', 'the cursor is in the text after Next');
  assert((await whole()).inside, 'the marked picture stays in view, whole, above the words');
  await dialog.getByText('1 mark.', { exact: false }).waitFor();
  await screenshot('report-phone-say');
  await dialog.getByRole('button', { name: 'Draw on it' }).click();
  await page.waitForFunction(height => Math.round(document.querySelector('#report-dialog canvas').getBoundingClientRect().height) === height, marked);
  await dialog.getByRole('button', { name: 'Undo' }).click();
  await dialog.getByRole('button', { name: 'Next' }).click();
  await page.locator('#report-happened').fill('The first of many reports.');
  const many = Array.from({ length: 5 }, (_, at) => ({ id: `6f0c1c1e-0000-4000-8000-00000000000${at}`, title: 'Approve does nothing on the delivery gate', status: 'kept', createdAt: new Date().toISOString(), stage: 'kept', words: 'Waits for an administrator', unread: false, others: 0, joined: false, here: true, closed: false, screenshot: false, comments: [{ author: 'Iris', text: 'It happens on every gate, also after I sign in again.', at: new Date().toISOString(), mine: true }] }));
  await page.route('**/api/reports', route => route.request().method() === 'GET' ? route.fulfill({ json: { reports: many, updates: 0 } }) : route.fulfill({ status: 201, json: { id: '6f0c1c1e-0000-4000-8000-000000000009', status: 'kept', message: 'The administrators of this Unfold see it.' } }));
  await dialog.getByRole('button', { name: 'File report' }).click();
  await sent.locator('#report-recent').waitFor();
  const seen = await page.evaluate(() => {
    const at = selector => document.querySelector(`#report-dialog ${selector}`).getBoundingClientRect();
    return { top: at('.dialog-header').top >= 0, bottom: at('.dialog-footer').bottom <= innerHeight };
  });
  assert.deepEqual(seen, { top: true, bottom: true }, 'the thanks and the way out are both on the phone, also with many earlier reports');
  await page.unroute('**/api/reports');
  await sent.getByRole('button', { name: 'Done' }).click();
  await sent.waitFor({ state: 'hidden' });
  await page.locator('.app-topbar').getByRole('button', { name: 'Report a problem' }).click();
  await canvas.waitFor({ timeout: 15000 });
  await dialog.getByRole('button', { name: 'Next' }).click();
  await page.locator('#report-happened').fill('A draft about something else.');
  await page.setViewportSize({ width: 820, height: 1180 });
  assert((await whole()).inside, 'the picture is whole on a tablet');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });

  const manifest = await page.evaluate(() => fetch('/site.webmanifest').then(answer => answer.json()));
  const share = (words, pictures) => page.evaluate(async ({ target, words, pictures }) => {
    const form = Object.assign(document.createElement('form'), { method: target.method, enctype: target.enctype, action: new URL(target.action, new URL('/site.webmanifest', location.origin)).href });
    for (const [name, value] of Object.entries(words)) form.append(Object.assign(document.createElement('input'), { name: target.params[name], value }));
    const phone = Object.assign(document.createElement('canvas'), { width: 1080, height: 2400 });
    const photographs = new ImageData(phone.width, phone.height);
    for (let at = 0; at < photographs.data.length; at += 65536) crypto.getRandomValues(photographs.data.subarray(at, at + 65536));
    for (let at = 3; at < photographs.data.length; at += 4) photographs.data[at] = 255;
    phone.getContext('2d').putImageData(photographs, 0, 0);
    const png = await new Promise(done => phone.toBlob(done, 'image/png'));
    const files = new DataTransfer();
    for (let count = 0; count < pictures; count++) files.items.add(new File([png], `shot-${count}.png`, { type: 'image/png' }));
    const field = Object.assign(document.createElement('input'), { type: 'file', multiple: true, name: target.params.files[0].name });
    field.files = files.files;
    form.append(field);
    document.body.append(form);
    form.submit();
  }, { target: manifest.share_target, words, pictures });

  await share({}, 1);
  await dialog.getByText('No picture came along. Choose one with Other picture, or go on without one.').waitFor();
  assert.equal(new URL(page.url()).hash, '#now', 'what was shared opens on top of Now');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByText('Your unsent report is back.').waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });

  await page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise(done => navigator.serviceWorker.addEventListener('controllerchange', done, { once: true })); });
  await share({ title: 'Order 1042', url: 'https://shop.example.org/orders/1042' }, 2);
  await dialog.getByRole('img', { name: 'Your picture, with your marks' }).waitFor();
  assert.deepEqual(await canvas.evaluate(view => [view.width, view.height]), [1080, 2400]);
  assert((await whole()).inside, 'a phone screenshot is whole on a phone');
  await dialog.getByText('This is the first of the 2 pictures you shared.', { exact: false }).waitFor();
  await screenshot('report-phone-shared');
  await dialog.getByRole('button', { name: 'Next' }).click();
  assert.equal(await page.locator('#report-happened').inputValue(), 'Order 1042\nhttps://shop.example.org/orders/1042', 'the shared words win from an older draft');
  assert(await dialog.getByText('Your unsent report is back.').isHidden());
  assert.deepEqual(await dialog.locator('input[name="attach"]').evaluateAll(boxes => boxes.map(box => box.value)), ['screenshot'], 'what the browser logged in Unfold says nothing about another app');
  await dialog.getByText('Also Unfold version, browser and window size.', { exact: false }).waitFor();
  assert.equal(await page.evaluate(() => caches.has('unfold-shared')), false, 'the shared picture does not stay on the phone');

  await page.setViewportSize({ width: 1280, height: 800 });
  assert((await whole()).inside, 'a tall picture is whole at desktop width');
  await screenshot('report-tall-picture');
  await dialog.getByRole('button', { name: 'File report' }).click();
  await sent.getByRole('status').filter({ hasText: 'This is the demo, so nothing leaves this computer.' }).waitFor();
  const { context } = JSON.parse(app.store.db.prepare('SELECT body FROM reports ORDER BY created_at DESC LIMIT 1').get().body);
  const kept = await page.evaluate(async () => { const { reports } = await fetch('/api/reports').then(answer => answer.json()); return fetch(`/api/reports/${reports[0].id}`).then(answer => answer.json()); });
  assert(kept.report.screenshot.length <= 5_000_000, `a phone full of photographs still reaches an AI client: ${kept.report.screenshot.length} characters`);
  assert.deepEqual(Object.keys(context).sort(), ['browser', 'locale', 'viewport'], 'the page they happened to be on is not sent with a picture of another app');
  await sent.getByRole('button', { name: 'Done' }).click();
  await sent.waitFor({ state: 'hidden' });
  await page.evaluate(async () => { for (const worker of await navigator.serviceWorker.getRegistrations()) await worker.unregister(); });
  await page.setViewportSize(size);
}
