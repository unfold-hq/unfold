/** Presses ! once the focus has left the dialog that just closed: until then the key counts as typing in it. */
async function pressReportKey(page) {
  await page.waitForFunction(() => !document.activeElement?.closest('dialog:not([open])'));
  await page.keyboard.press('!');
}

/** Report a problem: open it from the top bar, the palette and !, see private text blurred, point at a control, draw round it with the marker, mark it up, keep a draft, file with Ctrl Enter in the demo, mark up a picture of another app, hand a marked-up screenshot to Start work, photograph a scrolled page where it is scrolled to, with and without reduced motion, and compare the screenshot with the screen pixel by pixel. */
export async function run({ page, app, assert, screenshot }) {
  const base = `http://127.0.0.1:${app.server.address().port}`;
  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto(`${base}/#now`);
  await page.waitForFunction(() => document.getElementById('page-title'));
  await page.evaluate(() => localStorage.removeItem('unfold.report.draft'));
  await page.waitForSelector('main a[href^="#work/"]');
  const item = await page.evaluate(() => /#work\/(\d+)/.exec(document.querySelector('a[href^="#work/"]')?.getAttribute('href') ?? '')?.[1]);
  assert(item, 'the demo Now page links a Work Item');
  await page.evaluate(next => { location.hash = next; }, `work/${item}`);
  await page.waitForSelector('#work-proof [data-private]');
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.querySelector('#work-proof [data-private]').scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(200);

  const scrolledTo = await page.evaluate(() => scrollY);
  const dialog = page.getByRole('dialog', { name: 'Report a problem' });
  const sent = page.getByRole('dialog', { name: /^Thanks/ });
  const flag = await page.locator('.app-topbar').getByRole('button', { name: 'Report a problem' }).boundingBox();
  await page.mouse.click(flag.x + flag.width / 2, flag.y + flag.height / 2);
  await dialog.waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'report-happened', 'the cursor starts in What went wrong');
  const canvas = dialog.locator('[data-mark-frame] canvas');
  await canvas.waitFor({ timeout: 15000 });
  await screenshot('report-dialog');
  assert.equal(await page.evaluate(() => scrollY), scrolledTo, 'opening the dialog does not scroll the page it photographs');
  const { secret, open } = await page.evaluate(() => {
    const view = document.querySelector('#report-dialog canvas');
    const scale = view.width / document.documentElement.clientWidth;
    const visible = element => { const box = element.getBoundingClientRect(); return box.bottom > 0 && box.top < innerHeight && box.width > 40 && box.height > 12 ? box : null; };
    const density = (box, inset = 0) => {
      const height = Math.min(box.height - inset, 16);
      const data = view.getContext('2d').getImageData(Math.round((box.left + inset) * scale), Math.round((Math.max(0, box.top) + inset) * scale), Math.round(Math.min(box.width - 2 * inset, 240) * scale), Math.round(height * scale));
      let edges = 0;
      for (let row = 0; row < data.height; row++) for (let column = 1; column < data.width; column++) { const at = (row * data.width + column) * 4; edges += Math.abs(data.data[at] - data.data[at - 4]); }
      return edges / (data.width * data.height);
    };
    const privateBox = visible(document.querySelector('#work-proof [data-private]'));
    const openBox = [...document.querySelectorAll('main p')].filter(element => !element.closest('[data-private]') && element.textContent.trim().length > 40).map(visible).find(Boolean);
    return { secret: privateBox ? density(privateBox, 22) : null, open: openBox ? density(openBox) : null };
  });
  assert(secret !== null && open !== null, 'a private and an ordinary text block are on screen');
  assert(open > 1, `ordinary text is sharp in the screenshot (${open.toFixed(2)})`);
  assert(secret < open / 2, `private text is blurred in the screenshot: edge density ${secret.toFixed(2)} against ${open.toFixed(2)} for ordinary text`);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });

  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Search pages, commands and Work Items' }).fill('report a problem');
  await page.getByRole('option', { name: /Report a problem/ }).first().click();
  await dialog.waitFor();
  await canvas.waitFor({ timeout: 15000 });
  assert.equal(await page.locator('#palette[open]').count(), 0, 'the palette closed before the screenshot');

  const box = await canvas.boundingBox();
  const drag = async (from, to) => { await page.mouse.move(box.x + from[0], box.y + from[1]); await page.mouse.down(); await page.mouse.move(box.x + to[0], box.y + to[1], { steps: 4 }); await page.mouse.up(); };
  const undo = dialog.getByRole('button', { name: 'Undo' });
  assert(await undo.isDisabled(), 'nothing to undo yet');
  assert.equal(await dialog.getByRole('button', { name: 'Marker' }).getAttribute('aria-pressed'), 'true', 'Marker is the tool a report starts with');
  const flagOnShot = await page.evaluate(() => {
    const view = document.querySelector('#report-dialog canvas').getBoundingClientRect();
    const ratio = view.width / document.documentElement.clientWidth;
    const flag = document.querySelector('.app-topbar .app-report').getBoundingClientRect();
    return { x: view.left + (flag.left + flag.width / 2) * ratio, y: view.top + (flag.top + flag.height / 2) * ratio };
  });
  await page.mouse.move(flagOnShot.x, flagOnShot.y);
  await page.mouse.click(flagOnShot.x, flagOnShot.y);
  await dialog.getByText('Marked: button “Report a problem”').waitFor();
  await screenshot('report-pointed');
  await undo.click();
  await dialog.getByText('Marked: ', { exact: false }).waitFor({ state: 'hidden' });
  const reach = await page.evaluate(() => {
    const flag = document.querySelector('.app-topbar .app-report').getBoundingClientRect();
    const ratio = document.querySelector('#report-dialog canvas').getBoundingClientRect().width / document.documentElement.clientWidth;
    return { w: (flag.width / 2 + 6) * ratio, h: (flag.height / 2 + 4) * ratio };
  });
  await page.mouse.move(flagOnShot.x + reach.w, flagOnShot.y);
  await page.mouse.down();
  for (let turn = 0; turn <= Math.PI * 2; turn += Math.PI / 12) await page.mouse.move(flagOnShot.x + reach.w * Math.cos(turn), flagOnShot.y + reach.h * Math.sin(turn));
  await page.mouse.up();
  await dialog.getByText('Marked: button “Report a problem”').waitFor();
  await dialog.getByText('1 mark.', { exact: false }).waitFor();
  await screenshot('report-marker');
  await undo.click();
  const pair = await page.evaluate(() => {
    const view = document.querySelector('#report-dialog canvas').getBoundingClientRect();
    const ratio = view.width / document.documentElement.clientWidth;
    const [help, flag] = ['.app-topbar [data-action="help-open"]', '.app-topbar .app-report'].map(place => document.querySelector(place).getBoundingClientRect());
    const at = (x, y) => [view.left + x * ratio, view.top + y * ratio];
    return [at(help.left - 5, help.top - 5), at(flag.right + 5, flag.bottom + 5)];
  });
  await page.mouse.move(...pair[0]);
  await page.mouse.down();
  for (const corner of [[pair[1][0], pair[0][1]], pair[1], [pair[0][0], pair[1][1]], pair[0]]) await page.mouse.move(...corner, { steps: 6 });
  await page.mouse.up();
  await dialog.getByText(/Marked: button “[^”]+” and button “Report a problem”/).waitFor();
  await undo.click();
  const [nothing, width] = await page.evaluate(() => {
    const view = document.querySelector('#report-dialog canvas').getBoundingClientRect();
    const ratio = view.width / document.documentElement.clientWidth;
    const [last, settings] = ['sessions', 'settings'].map(place => document.querySelector(`.app-sidebar a[href^="#${place}"]`).getBoundingClientRect());
    return [{ x: view.left + (last.left + last.width / 4) * ratio, y: view.top + (last.bottom + settings.top) / 2 * ratio }, last.width / 2 * ratio];
  });
  await page.mouse.move(nothing.x, nothing.y);
  await page.mouse.down();
  await page.mouse.move(nothing.x + width / 2, nothing.y + 20, { steps: 5 });
  await page.mouse.move(nothing.x + width, nothing.y, { steps: 5 });
  await page.mouse.up();
  await dialog.getByText(/Marked: inside navigation “Primary navigation”, between list item “Sessions(?: \d+)?” and list item “Settings”/).waitFor();
  await undo.click();
  await page.mouse.click(flagOnShot.x, flagOnShot.y);
  await dialog.getByRole('button', { name: 'Highlight' }).click();
  await drag([40, 40], [160, 110]);
  await page.keyboard.press('a');
  assert.equal(await dialog.getByRole('button', { name: 'Arrow' }).getAttribute('aria-pressed'), 'true', 'A picks the arrow while the focus is not in a text field');
  await drag([260, 160], [180, 100]);
  await dialog.getByRole('button', { name: 'Label' }).click();
  await page.mouse.click(box.x + 60, box.y + 140);
  await page.keyboard.type('Wrong count');
  await page.keyboard.press('Enter');
  assert(!await undo.isDisabled(), 'a mark can be undone');
  await dialog.getByText('4 marks.', { exact: false }).waitFor();
  await undo.click();
  await dialog.getByText('3 marks.', { exact: false }).waitFor();
  const numbered = (await dialog.locator('[data-report-pointed]').innerText()).split('\n').filter(line => /^\d\. /.test(line));
  assert.deepEqual(numbered.map(line => line.slice(0, 3)), ['1. ', '2. ', '3. '], 'each mark that points at something has a number');
  assert.equal(numbered[0], '1. button “Report a problem”');
  assert.match(numbered[1], /^2\. list item “Now \d+” and link “Projects”$/, 'a name is made of what is on screen, without the words for a screen reader');
  await dialog.getByRole('button', { name: 'Write a line for each number' }).click();
  assert.equal(await page.locator('#report-happened').inputValue(), '1. \n2. \n3. ');
  await page.keyboard.type('This flag is hard to find.');
  assert.equal(await page.locator('#report-happened').inputValue(), '1. This flag is hard to find.\n2. \n3. ', 'the person goes on behind the first number');
  await screenshot('report-numbered');
  await page.locator('#report-happened').fill('1. \n2. \n3. ');

  await dialog.getByRole('button', { name: 'File report' }).click();
  await page.locator('#report-happened[aria-invalid="true"]').waitFor();
  await page.locator('#report-happened').fill('The waiting count did not match the rows. It said 9.');
  const pageTitle = await page.evaluate(() => `Work Item ${/^#work\/(\d+)/.exec(location.hash)[1]}`);
  assert.equal(await dialog.getByLabel('Title').inputValue(), `${pageTitle}: The waiting count did not match the rows.`, 'the title is written from the words');
  await dialog.getByRole('button', { name: 'Add what you expected instead' }).click();
  await page.locator('#report-expected').fill('The count matches the rows.');
  await dialog.getByRole('group', { name: 'How much is it in your way?' }).getByRole('button', { name: 'Slows me down' }).click();
  await screenshot('report-marked');

  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await pressReportKey(page);
  await dialog.waitFor();
  await dialog.getByText('Your unsent report is back.').waitFor();
  assert.equal(await page.locator('#report-happened').inputValue(), 'The waiting count did not match the rows. It said 9.', 'closing by accident keeps the text');
  assert.equal(await page.locator('#report-expected').inputValue(), 'The count matches the rows.');
  await canvas.waitFor({ timeout: 15000 });

  const posted = page.waitForRequest(request => request.url().endsWith('/api/reports') && request.method() === 'POST');
  await page.locator('#report-happened').press('Control+Enter');
  const request = await posted;
  assert.match(request.headers()['content-type'], /^multipart\/form-data; boundary=/);
  assert.equal(request.headers()['x-unfold-request'], '1');
  await sent.getByRole('status').filter({ hasText: 'This is the demo, so nothing leaves this computer.' }).waitFor();
  await screenshot('report-filed');
  await sent.getByRole('button', { name: 'Done' }).click();
  await sent.waitFor({ state: 'hidden' });
  await page.evaluate(() => localStorage.setItem('unfold.report.draft', JSON.stringify({ by: 'somebody-else', kind: 'broken', happened: 'What another person typed', expected: '', title: '', at: Date.now() })));
  await pressReportKey(page);
  await dialog.waitFor();
  assert.equal(await page.locator('#report-happened').inputValue(), '', 'the unsent report of another person in the same browser stays theirs');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  const stored = app.store.db.prepare('SELECT status, title, body FROM reports ORDER BY created_at DESC LIMIT 1').get();
  assert.equal(stored.status, 'kept');
  assert.equal(stored.title, `${pageTitle}: The waiting count did not match the rows.`);
  const body = JSON.parse(stored.body);
  assert.deepEqual({ kind: body.kind, impact: body.impact, expected: body.expected }, { kind: 'broken', impact: 'slows', expected: 'The count matches the rows.' }, 'the kind, impact and expectation came back with the draft');
  assert.equal(body.context.marks, undefined, 'the reopened report starts without the earlier marks');
  const files = app.store.db.prepare('SELECT name FROM report_files WHERE report_id=(SELECT id FROM reports ORDER BY created_at DESC LIMIT 1)').all().map(row => row.name);
  assert(files.includes('screenshot.png'), 'the screenshot was attached');

  await pressReportKey(page);
  await dialog.waitFor();
  assert.equal(await page.locator('#report-happened').inputValue(), '', 'a filed report leaves no draft behind');
  await dialog.getByRole('button', { name: 'Missing' }).click();
  assert(await dialog.locator('[data-report-impact]').isHidden(), 'something missing has no impact');
  await canvas.waitFor({ timeout: 15000 });
  const picture = Buffer.from(await page.evaluate(() => {
    const drawn = document.createElement('canvas');
    drawn.width = 640;
    drawn.height = 360;
    drawn.getContext('2d').fillRect(0, 0, 640, 360);
    return drawn.toDataURL('image/png').split(',')[1];
  }), 'base64');
  await page.locator('#report-picture').setInputFiles({ name: 'other-app.png', mimeType: 'image/png', buffer: picture });
  await dialog.getByRole('img', { name: 'Your picture, with your marks' }).waitFor();
  await dialog.getByText('Your own picture. Unfold hides nothing in it, so blur what is private.').waitFor();
  assert.deepEqual(await canvas.evaluate(view => [view.width, view.height]), [640, 360]);
  assert.deepEqual(await dialog.locator('input[name="attach"]:checked').evaluateAll(boxes => boxes.map(box => box.value)), ['screenshot'], 'what the browser logged in Unfold says nothing about another app');
  await dialog.getByLabel('What do you expect here?').fill('A button that continues this work in my own Claude Code.');
  assert.equal(await dialog.getByLabel('Title').inputValue(), 'A button that continues this work in my own Claude Code', 'the title of a picture of another app names a page of Unfold');
  await page.evaluate(png => {
    const bytes = Uint8Array.from(atob(png), character => character.charCodeAt(0));
    const paste = text => { const clipboardData = new DataTransfer(); clipboardData.items.add(new File([bytes], 'pasted.png', { type: 'image/png' })); if (text) clipboardData.setData('text/plain', text); return new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }); };
    const field = document.getElementById('report-happened');
    globalThis.pastes = { withText: field.dispatchEvent(paste('9')), picture: field.dispatchEvent(paste('')) };
  }, picture.toString('base64'));
  assert.deepEqual(await page.evaluate(() => globalThis.pastes), { withText: true, picture: false }, 'text that carries a picture stays text, and a picture alone is marked up');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });

  await pressReportKey(page);
  await dialog.waitFor();
  await canvas.waitFor({ timeout: 15000 });
  assert.equal(await dialog.getByRole('button', { name: 'Missing' }).getAttribute('aria-pressed'), 'true');
  await dialog.getByRole('button', { name: 'Start work on this' }).click();
  const sheet = page.locator('dialog.sheet-dialog[open]');
  await sheet.waitFor();
  assert.equal(await dialog.isVisible(), false, 'the report stays open behind Start work');
  assert.match(await sheet.getByLabel('What should be done?').inputValue(), new RegExp(`^A button that continues this work in my own Claude Code\\.\\n\\nWhere:\\n- Page: ${pageTitle} \\(#work/${item}\\)\\n[\\s\\S]*marked-up-screenshot\\.png shows it`));
  assert.equal(await sheet.getByLabel('Title').inputValue(), `Missing on ${pageTitle}: A button that continues this work in my own Claude Code.`);
  await sheet.getByText('marked-up-screenshot.png', { exact: true }).waitFor();
  const where = sheet.getByLabel('Repository');
  await where.waitFor();
  assert.equal(await where.inputValue(), '', 'a page of Unfold went to a repository nobody chose');
  await sheet.getByText('You marked a page of Unfold itself. Choose the repository that holds its code.').waitFor();
  await sheet.getByRole('img', { name: 'marked-up-screenshot.png' }).waitFor();
  await sheet.getByRole('button', { name: 'Start work', exact: true }).click();
  await sheet.getByText('Choose a repository first.').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'start-work-target', 'the button leads to what is still missing');
  await screenshot('report-start-work');
  await sheet.getByLabel('What should be done?').fill('');
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'hidden' });
  await pressReportKey(page);
  await dialog.waitFor();
  assert.equal(await page.locator('#report-happened').inputValue(), '', 'a report handed to Start work leaves no draft behind');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });

  await page.evaluate(() => { location.hash = 'now'; });
  await page.waitForSelector('#now-head-title');
  await page.waitForLoadState('networkidle');
  await page.waitForSelector('.boot-curtain', { state: 'detached' });
  const difference = screen => page.evaluate(async png => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const left = document.getElementById('main').getBoundingClientRect().left;
    const top = document.querySelector('.app-topbar').getBoundingClientRect().bottom;
    const shrink = source => {
      const scale = source.width / document.documentElement.clientWidth;
      const small = document.createElement('canvas');
      small.width = 64;
      small.height = 64;
      const context = small.getContext('2d');
      context.drawImage(source, left * scale, top * scale, source.width - left * scale, source.height - top * scale, 0, 0, 64, 64);
      return context.getImageData(0, 0, 64, 64).data;
    };
    const [shot, seen] = [shrink(document.querySelector('#report-dialog canvas')), shrink(image)];
    let total = 0;
    for (let at = 0; at < shot.length; at += 4) total += Math.abs(shot[at] + shot[at + 1] + shot[at + 2] - seen[at] - seen[at + 1] - seen[at + 2]);
    return total / shot.length;
  }, screen.toString('base64'));
  for (const reducedMotion of ['no-preference', 'reduce']) {
    await page.emulateMedia({ reducedMotion });
    await page.evaluate(() => scrollTo(0, 0));
    const unscrolled = await page.screenshot();
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForFunction(() => scrollY > 0);
    const scrolled = await page.screenshot();
    const reportFlag = await page.locator('.app-topbar').getByRole('button', { name: 'Report a problem' }).boundingBox();
    await page.mouse.click(reportFlag.x + reportFlag.width / 2, reportFlag.y + reportFlag.height / 2);
    await canvas.waitFor({ timeout: 15000 });
    const [toScrolled, toUnscrolled] = [await difference(scrolled), await difference(unscrolled)];
    assert(toScrolled < toUnscrolled, `with ${reducedMotion} motion the screenshot shows the Now page where it is scrolled to (${toScrolled.toFixed(1)}), not its top (${toUnscrolled.toFixed(1)})`);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
  }
  await page.emulateMedia({ reducedMotion: null });

  for (const [route, title, bottom] of [['runs', 'Runs', false], ['insights', 'Insights', true]]) {
    await page.evaluate(next => { location.hash = next; }, route);
    await page.getByRole('heading', { name: title, level: 1 }).waitFor();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(500);
    await page.evaluate(end => scrollTo(0, end ? document.documentElement.scrollHeight : 0), bottom);
    await page.mouse.move(0, 0);
    await page.waitForTimeout(200);
    const seen = (await page.screenshot()).toString('base64');
    await pressReportKey(page);
    await canvas.waitFor({ timeout: 15000 });
    await screenshot(`report-copy-of-${route}`);
    const share = await page.evaluate(async png => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const shot = document.querySelector('#report-dialog canvas');
      const pixels = source => {
        const drawn = document.createElement('canvas');
        drawn.width = image.width;
        drawn.height = image.height;
        drawn.getContext('2d').drawImage(source, 0, 0, image.width, image.height);
        return drawn.getContext('2d').getImageData(0, 0, image.width, image.height).data;
      };
      const [copy, page] = [pixels(shot), pixels(image)];
      const leftOut = [...document.querySelectorAll('[data-private], [data-report-skip]')].map(element => element.getBoundingClientRect()).filter(box => box.width);
      let different = 0;
      for (let at = 0; at < page.length; at += 4) {
        if (Math.abs(copy[at] - page[at]) + Math.abs(copy[at + 1] - page[at + 1]) + Math.abs(copy[at + 2] - page[at + 2]) <= 90) continue;
        const [x, y] = [at / 4 % image.width, Math.floor(at / 4 / image.width)];
        if (!leftOut.some(box => x > box.left - 40 && x < box.right + 40 && y > box.top - 40 && y < box.bottom + 40)) different++;
      }
      return 100 * different / (page.length / 4);
    }, seen);
    assert(share < 0.4, `the screenshot of ${title} is what is on screen, down to where lines wrap: ${share.toFixed(2)} % of it differs`);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
  }
}
