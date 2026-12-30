import { guidesFor } from '../../public/core/guides.js';

const demoOperator = { demo: true, acts: true, starts: true, hasTasks: true, readsReports: true, tracker: '', handOver: 'button' };

/** Help: the panel beside a page with that page's own questions, a search in English and Dutch, a question without an answer that becomes a report, an answer that presses the button on the page, the person's own tasks to start with, the step that is left while no agent did anything yet, the page with every question, every step of every walk finding what it points at in the demo and keeping it clear of the panel, the walk surviving a reload and closing with Escape, the practice round caught and not caught, on a phone too, and the one offer to somebody whose first page is a Work Item. */
export async function run({ page, app, assert, screenshot }) {
  const url = hash => `http://127.0.0.1:${app.server.address().port}/#${hash}`;
  const help = page.locator('#help');
  const helpButton = page.locator('[data-help-button]').first();
  const walk = page.locator('#guide');
  const target = page.locator('[data-guide-target]');
  const next = walk.locator('#guide-next');
  const goTo = hash => page.evaluate(address => { location.hash = address; }, hash);
  const focused = () => page.evaluate(() => document.activeElement?.id);
  const fits = async where => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${where} is wider than the screen`);
  const startWalk = async id => {
    await goTo(`guides/${id}`);
    await page.locator(`#how-${id}[open]`).getByRole('button', { name: /^Show me where to / }).click();
    await walk.waitFor();
  };
  const pointing = () => page.evaluate(() => {
    const rings = [...document.querySelectorAll('[data-guide-target]')].map(element => element.getBoundingClientRect());
    const box = document.getElementById('guide').getBoundingClientRect();
    if (rings.length !== 1) return `points at ${rings.length} things`;
    const [ring] = rings;
    const middle = { x: ring.left + ring.width / 2, y: ring.top + Math.min(ring.height, innerHeight / 3) / 2 };
    if (ring.top >= innerHeight || ring.bottom <= 0) return 'leaves what it points at off the screen';
    if (middle.x > box.left && middle.x < box.right && middle.y > box.top && middle.y < box.bottom) return 'covers what it points at with the panel';
    return '';
  });
  const pointsClearly = async where => {
    const deadline = Date.now() + 8000;
    let wrong = await pointing();
    while (wrong && Date.now() < deadline) { await page.waitForTimeout(50); wrong = await pointing(); }
    assert.equal(wrong, '', `${where} ${wrong}`);
  };

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(url('now'));
  await page.locator('.boot-curtain').waitFor({ state: 'detached' });
  await page.locator('.now-group').first().waitFor();
  await helpButton.click();
  await help.getByRole('heading', { name: 'Help', exact: true }).waitFor();
  assert.equal(await focused(), 'help-search', 'somebody who opens Help can type at once');
  assert.equal(await helpButton.getAttribute('aria-expanded'), 'true');
  await help.locator('#help-answer[open]').getByRole('link', { name: /^Answer: / }).first().waitFor();
  assert.equal(await help.locator('.row-fold > details').count(), 3, 'three questions, not a manual');
  await screenshot('help-now');

  const search = help.locator('#help-search');
  await search.fill('hoe stop ik');
  await help.locator('#help-stop[open]').waitFor();
  await search.fill('approve');
  await help.locator('#help-review[open]').waitFor();
  await search.fill('chocolate cake');
  await help.getByText('There is no answer for “chocolate cake” yet.', { exact: true }).waitFor();
  await help.getByRole('button', { name: 'Ask for it', exact: true }).click();
  const report = page.getByRole('dialog');
  await report.waitFor();
  assert(await report.locator('input, textarea').evaluateAll(fields => fields.some(field => field.value.includes('chocolate cake'))), 'the question goes along with the report');
  await page.keyboard.press('Escape');
  await report.waitFor({ state: 'hidden' });

  await helpButton.click();
  await help.waitFor();
  await page.keyboard.press('Escape');
  await help.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-help-button')), true, 'closing Help gives the focus back');

  await goTo('work/111');
  await page.locator('#work-decision').waitFor();
  await helpButton.click();
  await help.getByText('About this Work Item', { exact: true }).waitFor();
  await help.locator('#help-answer[open]').getByText(/^The agent asks: “/).waitFor();
  await screenshot('help-work-item');
  await help.locator('#help-answer').getByRole('button', { name: 'Answer', exact: true }).click();
  await help.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'work-answer-inline', 'Answer leads to the field below the question');

  await goTo('tasks');
  await page.locator('.tasks-list-card').waitFor();
  await helpButton.click();
  const giveAway = help.locator('#help-give-task[open]');
  await giveAway.getByText('Good ones to start with:', { exact: true }).waitFor();
  const [suited] = await giveAway.getByRole('link', { name: /^Open: / }).all();
  await screenshot('help-first-tasks');
  await suited.click();
  await help.waitFor({ state: 'hidden' });
  assert.match(await page.evaluate(() => location.hash), /^#tasks\?source=.+&task=.+/, 'a suggested task opens on the Tasks page');

  const project = { id: 'cp-000000000001', name: 'Bakery', isDefault: false, targets: ['shop'], team: 'web', updatedAt: '2026-12-25T00:00:00Z' };
  const answers = {
    '/api/prepared-starts': { starts: [] },
    '/api/ploeg/now': { demo: false, teams: ['web'], waiting: [], active: [], refused: [], running: [], recent: [], truncatedStates: [], errors: {}, fetchedAt: new Date().toISOString() },
    '/api/client-projects': { tenants: [{ tenant: 'default', visible: false, mayEdit: true, projects: [project] }] },
    [`/api/client-projects/${project.id}`]: { project, mayEdit: true, started: 0 },
    [`/api/client-projects/${project.id}/links`]: { manage: true, unread: false, team: null, lists: [], repositories: [{ key: 'shop', name: 'acme/shop', state: 'review', reason: '', pullRequestUrl: 'https://forge.example.invalid/acme/shop/pulls/1' }] },
  };
  const isAnswered = address => Object.hasOwn(answers, address.pathname);
  await page.route(isAnswered, route => route.fulfill({ json: answers[new URL(route.request().url()).pathname] }));
  await goTo('now');
  await page.reload();
  await page.locator('.boot-curtain').waitFor({ state: 'detached' });
  const begin = page.locator('.now-begin');
  await begin.getByText('Next step for Bakery', { exact: true }).waitFor();
  await begin.getByRole('link', { name: 'Open the project', exact: true }).waitFor();
  assert.equal(await page.locator('.now-stats, .now-card').count(), 0, 'the first day shows empty lists beside the one step to take');
  await screenshot('now-first-day');
  await helpButton.click();
  await help.locator('#help-connect[open]').getByRole('link', { name: 'Open the project: Review and merge the guide', exact: true }).waitFor();
  await screenshot('help-first-step');
  await page.unroute(isAnswered);
  await page.keyboard.press('Escape');
  await page.reload();

  await goTo('guides');
  await page.getByRole('heading', { level: 1, name: 'Help', exact: true }).waitFor();
  const guides = guidesFor(demoOperator).flatMap(group => group.guides);
  const entries = page.locator('#guides-body .row-fold > details');
  assert.equal(await entries.count(), guides.length, 'the page shows every question a demo operator can have');
  assert.equal(await page.locator('#guides-body .row-fold > details[open]').count(), 0);
  await screenshot('guides');
  await page.locator('#guides-search').fill('kosten');
  await page.waitForFunction(() => document.querySelectorAll('#guides-body .row-fold > details').length === 1);
  await page.locator('#guides-body #how-costs').waitFor();

  for (const guide of guides) {
    await startWalk(guide.id);
    for (const index of guide.steps.keys()) {
      const where = `${guide.id}, step ${index + 1}`;
      await pointsClearly(where);
      if (guide.steps.length > 1) assert.equal(await walk.locator('#guide-count').textContent(), `Step ${index + 1} of ${guide.steps.length}`);
      if (guide.id === 'answer') await screenshot(`guides-answer-${index + 1}`);
      assert.equal(await next.textContent(), index === guide.steps.length - 1 ? 'Done' : 'Next');
      await next.click();
    }
    await walk.waitFor({ state: 'hidden' });
    assert.equal(await target.count(), 0, `${guide.id} takes its ring with it`);
  }

  await startWalk('review');
  await target.waitFor();
  assert.equal(await focused(), 'guide', 'the panel takes the focus, so a screen reader reads it');
  await target.locator('a[href^="#work/"]').first().click();
  await walk.getByText('Step 2 of 3', { exact: true }).waitFor();
  await page.locator('#work-status[data-guide-target]').waitFor();
  await page.reload();
  await walk.getByText('Step 2 of 3', { exact: true }).waitFor();
  await page.locator('#work-status[data-guide-target]').waitFor();
  await goTo('runs');
  await walk.getByText('You see this when you open a Work Item.', { exact: true }).waitFor();
  await page.reload();
  await walk.getByText('Step 2 of 3', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => location.hash), '#runs', 'a reload leaves the person on the page they opened');
  await walk.getByRole('button', { name: 'Back', exact: true }).click();
  await page.locator('.now-group[data-group="review"][data-guide-target]').waitFor();
  await walk.getByRole('button', { name: 'Next', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.locator('#work-status[data-guide-target]').waitFor();
  await page.waitForFunction(() => document.activeElement?.id === 'guide-next', undefined, { timeout: 4000 });
  await page.keyboard.press('Escape');
  await walk.waitFor({ state: 'hidden' });
  assert.equal(await focused(), 'main', 'closing gives the focus back to the page');
  await page.reload();
  await page.locator('#work-status').waitFor();
  assert(await walk.isHidden(), 'a closed walk stays closed');

  const practice = async ({ answer, sendBack, name }) => {
    const button = label => page.getByRole('button', { name: label, exact: true });
    await button('Hand to an agent').click();
    await button(answer).click();
    await button('Merge').waitFor();
    await page.getByText('3 of 3 tests pass', { exact: true }).waitFor();
    await fits(`the result of ${name}`);
    if (sendBack) {
      await button('Send back').click();
      await button('The discount is wrong').click();
      await page.getByText(/^The discount is right/).waitFor();
      await button('Leave free shipping as it was').click();
      await page.getByText('4 of 4 tests pass', { exact: true }).waitFor();
    }
    await button('Merge').click();
    await page.getByRole('heading', { name: sendBack ? 'You caught it' : 'Merged, with one surprise', exact: true }).waitFor();
    await fits(`the end of ${name}`);
  };
  await goTo('practice');
  await practice({ answer: 'No, only full-price products', sendBack: true, name: 'a round that catches it' });
  await screenshot('practice-caught');
  await page.getByRole('button', { name: 'Practice again', exact: true }).click();
  await practice({ answer: 'Yes, every product', sendBack: false, name: 'a round that misses it' });
  await page.getByRole('button', { name: 'Look at the change again', exact: true }).click();
  await page.getByRole('button', { name: 'Send back', exact: true }).waitFor();

  const arriveFirstTime = async hash => {
    await page.evaluate(address => {
      const saved = JSON.parse(localStorage.getItem('unfold.prefs') || '{}');
      delete saved.lastVisit;
      delete saved.practised;
      localStorage.setItem('unfold.prefs', JSON.stringify(saved));
      localStorage.removeItem('unfold.help');
      sessionStorage.clear();
      history.replaceState(null, '', `#${address}`);
    }, hash);
    await page.reload();
  };
  const offer = page.locator('#help-offer');

  await page.setViewportSize({ width: 390, height: 844 });
  await goTo('guides');
  await page.getByRole('heading', { level: 1, name: 'Help', exact: true }).waitFor();
  await fits('the Help page on a phone');
  await arriveFirstTime('work/111');
  await offer.getByRole('button', { name: 'Show me', exact: true }).waitFor();
  await screenshot('help-offer-390');
  await offer.getByRole('button', { name: 'Show me', exact: true }).click();
  await help.locator('#help-answer[open]').waitFor();
  await fits('Help on a phone');
  assert.equal(await focused(), 'help', 'on a phone the keyboard stays away until somebody wants to type');
  await screenshot('help-390');
  await help.getByRole('link', { name: 'Practice', exact: true }).click();
  await help.waitFor({ state: 'hidden' });
  await practice({ answer: 'No, only full-price products', sendBack: true, name: 'practice on a phone' });
  await goTo('work/111');
  await page.reload();
  await page.locator('#work-decision').waitFor();
  assert(await offer.isHidden(), 'the offer comes once');

  await page.setViewportSize({ width: 1440, height: 1040 });
  await goTo('guides');
  await arriveFirstTime('now');
  await page.getByRole('link', { name: 'Try it', exact: true }).click();
  await page.getByRole('heading', { level: 1, name: 'Practice', exact: true }).waitFor();
  assert(await offer.isHidden(), 'one welcome is enough');
}
