async function closeWhatEarlierFlowsReported() {
  const { reports } = await (await fetch('/api/reports/inbox')).json();
  for (const { id } of reports.filter(report => report.waiting)) await fetch(`/api/reports/${id}/answers`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Unfold-Request': '1' }, body: JSON.stringify({ outcome: 'done' }) });
}

/** The Reports page on the demo's own server, with only the start of the work itself answered at the network because the demo admits none: a report of another person waits on Now and in the sidebar, is read with its screenshot, answered, turned into work, closed and opened again, a person's own finished work asks whether it is there now, and the link of a message opens the report it is about. */
export async function run({ page, app, assert, screenshot }) {
  const base = `http://127.0.0.1:${app.server.address().port}`;
  await page.goto(`${base}/#now`);
  await page.evaluate(closeWhatEarlierFlowsReported);
  await page.reload();
  await page.waitForSelector('main a[href^="#work/"]');
  const item = await page.evaluate(() => /#work\/(\d+)/.exec(document.querySelector('main a[href^="#work/"]').getAttribute('href'))[1]);
  assert.equal(await page.locator('.now-reports').count(), 0, 'Now says nothing about reports while nobody waits');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200; canvas.height = 760;
    const draw = canvas.getContext('2d');
    draw.fillStyle = '#fff'; draw.fillRect(0, 0, 1200, 760);
    draw.strokeStyle = '#e5484d'; draw.lineWidth = 6; draw.strokeRect(700, 90, 300, 90);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const iris = { id: 'browser-iris', name: 'Iris', role: 'viewer' };
  if (!app.store.getUser(iris.id)) app.store.addUser({ ...iris, passwordHash: 'unused' });
  const said = extra => ({ title: 'Missing on Now: a search box', kind: 'idea', happened: 'A search box above this list.', expected: '', context: { route: '#now', marks: ['section “Waiting on you”'] }, files: [{ name: 'screenshot.png', type: 'image/png', content: Buffer.from(png, 'base64') }], ...extra });
  const { id } = await app.reports.submit(iris, said());

  await page.reload();
  const card = page.getByRole('region', { name: /Reports that wait for an answer/ });
  await card.waitFor();
  const nav = page.locator('.app-sidebar a[href="#reports"]');
  assert.match(await nav.textContent(), /Reports.*1/s, 'the sidebar counts who waits');
  await screenshot('report-desk-now');
  await card.getByRole('link', { name: /a search box/ }).click();
  await page.waitForFunction(() => document.getElementById('page-title')?.textContent === 'Missing on Now: a search box');
  const picture = page.locator('#report-words .picture img');
  await picture.waitFor();
  await page.waitForFunction(() => document.querySelector('#report-words .picture img')?.naturalWidth === 1200);
  await page.getByText('Seen by Demo operator', { exact: false }).waitFor();
  assert.match(await page.locator('#report-standing').textContent(), /Iris waits for an answer.*Missing on Now, reported.*by Iris/s);
  assert.match(await page.locator('#report-words').textContent(), /A search box above this list\..*section “Waiting on you”/s);
  await screenshot('report-desk-report');

  await page.getByRole('button', { name: 'Will not happen' }).click();
  await page.getByText('Say why it will not happen. The reporter reads it.').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'desk-answer', 'a refusal without a reason puts the cursor where the reason goes');
  await page.locator('#desk-answer').fill('Good idea. An agent makes it.');
  await page.getByRole('button', { name: 'Send answer' }).click();
  await page.locator('.message', { hasText: 'Good idea. An agent makes it.' }).waitFor();
  assert.equal(await page.locator('#desk-answer').inputValue(), '', 'a sent answer leaves an empty box');

  await page.getByRole('button', { name: 'Start work on this' }).click();
  const start = page.getByRole('dialog', { name: 'Start work' });
  await start.waitFor();
  const brief = await start.locator('#start-work-brief').inputValue();
  assert.match(brief, /^A search box above this list\.\n\nSaid since:\n- Demo operator: Good idea\. An agent makes it\.\n\nWhere:\n- Page: #now\n- Marked: section “Waiting on you”\n- marked-up-screenshot\.png shows it/);
  await start.getByText('marked-up-screenshot.png', { exact: true }).waitFor();
  await start.getByLabel('Repository').selectOption({ index: 1 });
  const files = [];
  await page.route('**/api/ploeg/work-items', route => route.fulfill({ status: 201, json: { workItem: { id: item, team: 'delivery', state: 'queued', shiftId: null, budgetUsd: 5, poolUsd: null, created: true, replayed: false } } }));
  await page.route(`**/api/ploeg/work-items/${item}/context?name=*`, route => { files.push(new URL(route.request().url()).searchParams.get('name')); return route.fulfill({ status: 201, json: { created: true, context: { name: 'marked-up-screenshot.png', addedAt: '2020-01-01T00:00:00Z' } } }); });
  await start.getByRole('button', { name: 'Start work', exact: true }).click();
  await start.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => /^#work\/\d+/.test(location.hash));
  const [{ work }] = app.reports.inbox({ id: 'demo-operator', name: 'Demo operator', role: 'admin' }).filter(report => report.id === id);
  assert.deepEqual([work.id, work.startedBy, files], [item, 'Demo operator', ['marked-up-screenshot.png']], 'the report knows the work it became, and the agents get the picture');
  await page.unroute('**/api/ploeg/work-items');
  await page.unroute(`**/api/ploeg/work-items/${item}/context?name=*`);
  await page.evaluate(next => { location.hash = `reports/${next}`; }, id);
  await page.getByText(`started Work Item ${work.id} from this.`).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Start work on this' }).count(), 0, 'work that is still going is not started twice');
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByText('Closed as done', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Open again' }).click();
  await page.locator('#desk-answer').waitFor();
  await page.evaluate(() => { location.hash = 'reports'; });
  await page.getByText('Nobody waits for an answer.').waitFor();
  assert.equal(await nav.locator('.app-count').filter({ visible: true }).count(), 0, 'the sidebar counts nobody any more');

  const own = await app.reports.submit({ id: 'demo-operator', name: 'Demo operator', role: 'admin' }, said({ title: 'Missing on Runs: a filter', happened: 'A filter for my own Runs.' }));
  const at = new Date().toISOString();
  app.store.saveReportDesk(own.id, { ...app.store.reportDesk(own.id), work: { id: work.id, state: 'done', startedAt: at, changedAt: new Date(Date.now() + 1000).toISOString(), startedBy: 'demo-operator', fix: { number: '12', url: 'https://forge.example/acme/app/pulls/12', merged: true } } });
  await page.reload();
  await page.locator('.app-topbar [data-report-signal]:not([hidden])').waitFor();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Search pages, commands and Work Items' }).fill('your reports');
  await page.getByRole('option', { name: /Your reports/ }).first().click();
  const mine = page.getByRole('dialog', { name: 'Your reports' });
  const row = mine.locator('.row-fold', { hasText: 'Missing on Runs: a filter' });
  await row.getByText('Merged. Is it there now?').waitFor();
  await page.waitForFunction(() => document.querySelector('#report-dialog .picture img')?.naturalWidth === 1200);
  await screenshot('report-desk-is-it-there');
  await page.evaluate(() => { location.hash = 'runs'; });
  await page.waitForFunction(() => document.getElementById('page-title')?.textContent !== 'Now');
  await row.getByRole('link', { name: 'Open the page' }).click();
  await mine.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.getElementById('page-title')?.textContent === 'Now');
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Search pages, commands and Work Items' }).fill('your reports');
  await page.getByRole('option', { name: /Your reports/ }).first().click();
  await row.getByLabel('Is it not there yet?').fill('It filters on the Team, not on me.');
  await page.waitForTimeout(1100);
  await row.getByRole('button', { name: 'Send' }).click();
  await row.getByText('Waits for an answer').waitFor();
  await row.getByRole('button', { name: 'No longer needed' }).click();
  await row.getByText('Done', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await page.evaluate(next => { location.hash = `your-reports/${next}`; }, own.id);
  await mine.locator('details[open]', { hasText: 'Missing on Runs: a filter' }).waitFor();
  assert.deepEqual(await page.evaluate(() => [location.hash, document.activeElement?.parentElement.id]), ['#now', `report-follow-${own.id}`], 'the link of a message opens that report on top of Now');
  assert.equal(await page.locator('[data-action^="report-tell"]').count(), 0, 'the demo sends nothing, so it offers no message');
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { location.hash = 'reports'; });
  await page.locator('#main .row-list').first().waitFor();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the list fits a phone');
  await screenshot('report-desk-phone');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${base}/#now`);
  await page.reload();
  await page.waitForFunction(() => document.getElementById('page-title'));
}
