import { navigate } from './navigate.mjs';
import { openSection } from './sections.mjs';

const pageTwo = {
  id: '999', team: 'delivery', state: 'needs_human', title: 'Loaded from the second page', provider: 'demo', externalId: 'DEMO-99', url: '', description: '', descriptionMarkdown: '',
  revision: 'p2', priority: 1, attempts: 1, infraFailures: 0, nextEligibleAt: null, lease: null,
  target: { forge: 'demo', owner: 'example', repo: 'order-service', baseBranch: 'main' },
  createdAt: '2026-09-30T08:00:00Z', updatedAt: '2026-09-30T08:30:00Z',
  latestShift: { id: '99', workItemId: '999', team: 'delivery', branch: 'agent/demo-99', round: 2, budgetUsd: 3, spentUsd: 0, reservedUsd: 0, openedAt: '2026-09-30T08:01:00Z', closedAt: '2026-09-30T08:30:00Z', closeReason: 'fix_round_cap_reached' },
};

const isWorkItem109 = url => url.pathname === '/api/ploeg/work-items/109';
const reported = {
  harness: 'acp', harnessProfile: 'openhands', harnessVersion: '1.36.0', configuredModel: 'local-medium', keyAlias: 'run-key',
  equipment: { skills: [{ name: 'test-first', source: 'registry', from: 'house-style' }], tools: [{ name: 'issue-tracker', source: 'registry' }], plugins: [], instructions: ['AGENTS.md'], omitted: 0 },
};

async function opensWhatEachAgentWasGiven({ page, origin, assert, screenshot }) {
  await page.route(isWorkItem109, async route => {
    const response = await route.fetch();
    const detail = await response.json();
    await route.fulfill({ response, json: { ...detail, demo: false, runs: detail.runs.map(run => ({ ...run, ...reported })) } });
  });
  await page.goto('about:blank');
  await page.goto(`${origin}/#work/109?lane=needs_human`);
  const blocks = page.locator('#work-item [data-action="work-agent"]');
  await blocks.first().waitFor();
  const first = await blocks.first().getAttribute('data-id');
  assert.equal(await blocks.last().getAttribute('aria-expanded'), 'true', 'the last agent is open when nobody works');
  assert.equal(await blocks.first().getAttribute('aria-expanded'), 'false');
  await blocks.first().click();
  const open = page.locator('#work-agent');
  await page.waitForFunction(id => document.getElementById(`work-step-${id}`)?.getAttribute('aria-expanded') === 'true', first);
  assert.equal(await page.locator('#work-item [data-action="work-agent"][aria-expanded="true"]').count(), 1, 'one agent stands open at a time');
  assert.equal(await page.evaluate(() => document.activeElement?.id), `work-step-${first}`, 'the focus stays on the block');
  assert.match(await open.innerText(), /OpenHands[^]*Test first[^]*Issue tracker[^]*local-medium/);
  await page.locator('.boot-curtain').waitFor({ state: 'detached' });
  await screenshot('work-agents');
  await open.getByRole('button', { name: 'See what it did' }).click();
  await page.waitForFunction(id => document.getElementById(`work-run-${id}`)?.open === true, first);
  await blocks.first().focus();
  await page.keyboard.press('Enter');
  await open.waitFor({ state: 'detached' });
  assert.equal(await blocks.first().getAttribute('aria-expanded'), 'false', 'the same block closes it again');
  await page.unroute(isWorkItem109);
  await page.goto('about:blank');
}

/**
 * Work: lanes, the review with its one next step on a phone, a Work Item that takes the page, its parts in order, keys,
 * what each agent was given, the demo cancel dialog, re-opening a Work Item, the remembered Team changed from the
 * keyboard, Load more surviving a refresh, and the focus after a live cancel.
 */
export async function run({ page, app, assert, screenshot }) {
  const overviewReads = [];
  const sessionReads = [];
  const detailReads = [];
  const onRequest = request => {
    const path = new URL(request.url()).pathname;
    if (path === '/api/ploeg') overviewReads.push(request.url());
    if (path === '/api/sessions') sessionReads.push(request.url());
    if (path.startsWith('/api/ploeg/work-items/')) detailReads.push(path);
  };
  page.on('request', onRequest);
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const opener = id => page.locator(`[data-work-row][data-id="${id}"]`);
  const listed = id => page.locator('#work-list .row-item').filter({ has: page.locator(`[data-work-row][data-id="${id}"]`) });
  const itemOpen = async title => { await page.locator('#work-item').waitFor(); await page.waitForFunction(text => document.activeElement?.id === 'page-title' && document.activeElement.textContent.trim() === text, title); };
  const backToTheList = async () => { await page.locator('.app-topbar').getByRole('link', { name: 'Work', exact: true }).click(); await page.locator('#work-item').waitFor({ state: 'detached' }); };
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${origin}/#now`);
    await navigate(page, 'Work');
    const lanes = page.getByRole('group', { name: 'Lane' });
    await lanes.getByRole('button', { name: /^Ready for review/ }).click();
    assert.equal(await page.evaluate(() => location.hash), '#work?lane=awaiting_review');
    sessionReads.length = 0;
    await listed('105').getByText('PR #5 · no agent verdict', { exact: true }).waitFor();
    const listReads = overviewReads.length;
    await opener('105').click();
    await page.getByRole('heading', { name: 'Ready for your review', exact: true }).waitFor();
    await itemOpen('Round half-cent totals consistently');
    assert.equal(await page.locator('#work-standing .button.primary').count(), 1, 'the top of the page holds the one next step');
    assert.equal(await page.locator('#app .button.primary').count(), 1, 'more than one primary button');
    assert.equal(await page.locator('#work-standing').getByRole('link', { name: /Open pull request #5/ }).getAttribute('href'), 'https://forge.example.invalid/example/order-service/pulls/5');
    assert.ok((await page.locator('#work-standing .button.primary').boundingBox()).y < 600, 'the next step is not on the phone’s first screen');
    await page.locator('#work-proof').getByText('All passed').waitFor();
    assert.equal(await fits(), true, 'the Work Item page overflows horizontally at 390 px');
    await screenshot('ploeg-review-mobile');
    const seldom = page.locator('#work-standing details.menu');
    await seldom.locator('summary').click();
    await page.waitForFunction(() => { const { left, right } = document.querySelector('#work-standing .menu-items').getBoundingClientRect(); return left >= 0 && right <= innerWidth; });
    await page.keyboard.press('Escape');
    assert.equal(await seldom.getAttribute('open'), null, 'Escape does not close the menu');
    assert.equal(await page.locator('.app-topbar .app-back').textContent(), 'Ready for review', 'the phone back link names the list it returns to');
    await page.locator('.app-topbar .app-back').click();
    await opener('105').waitFor();
    assert.equal(overviewReads.length, listReads, 'opening and closing a Work Item does not reload the lists');
    await page.waitForFunction(() => document.activeElement?.dataset?.id === '105');
    await lanes.getByRole('button', { name: /^Needs you/ }).click();
    await listed('109').getByText('Reviewer still wants changes', { exact: true }).waitFor();
    assert.equal(await fits(), true, 'the Work list overflows horizontally at 390 px');

    await page.setViewportSize({ width: 1440, height: 1040 });
    await opener('109').click();
    await page.getByRole('heading', { name: 'Stopped: reviewer still wants changes' }).waitFor();
    assert.equal(await page.locator('#work-list-pane').isVisible(), false, 'the Work Item takes the whole Work area');
    assert.equal(await page.locator('#work-standing').getByRole('link', { name: /Open pull request #7/ }).isVisible(), true, 'the top of the page carries the action to take');
    await page.locator('#work-decision [data-action="work-run"][data-id="44"]').first().click();
    assert.equal(await page.locator('#work-run-44').evaluate(element => element.open), true, 'the evidence link opens its Run');
    await page.locator('#work-standing').getByText('More', { exact: true }).click();
    assert.equal(await page.getByRole('button', { name: 'Cancel this work' }).isVisible(), true, 'a stopped Work Item offers Cancel, because its task in the tracker may be gone');
    await page.locator('#page-title').focus();
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => location.hash === '#work?lane=needs_human');
    await page.locator('#work-item').waitFor({ state: 'detached' });
    assert.equal(await listed('109').getAttribute('aria-current'), null, 'a list without an open Work Item marks a row');
    const reads = detailReads.length;
    await opener('109').click();
    await itemOpen('Reject negative quantities in the cart API');
    assert(detailReads.slice(reads).includes('/api/ploeg/work-items/109'), 'opening a Work Item again reads it again');
    await page.keyboard.press('j');
    await page.waitForFunction(() => location.hash.startsWith('#work/101'));
    await itemOpen('Review the rounding acceptance criteria');
    await page.keyboard.press('k');
    await page.waitForFunction(() => location.hash.startsWith('#work/109'));
    await itemOpen('Reject negative quantities in the cart API');
    await backToTheList();
    await opener('109').focus();
    await page.keyboard.press('j');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.id), '101', 'j moves to the next row');
    await page.keyboard.press('Enter');
    await itemOpen('Review the rounding acceptance criteria');
    await backToTheList();

    await page.goto(`${origin}/#work/102?lane=leased`);
    await page.locator('#work-standing').getByText('More', { exact: true }).click();
    await page.getByRole('button', { name: 'Cancel this work' }).click();
    const dialog = page.getByRole('dialog', { name: 'Cancel this work?' });
    await dialog.waitFor();
    assert.equal(await dialog.getByText('Withdraws the Work Item and closes its open attempt.', { exact: true }).isVisible(), true, 'the dialog leads with the main consequence');
    assert.equal(await dialog.getByText('Not available in the demo').isVisible(), true);
    assert.equal(await dialog.getByRole('button', { name: 'Cancel the work' }).isDisabled(), true, 'the demo cannot cancel anything');
    await dialog.getByRole('button', { name: 'Keep it' }).click();
    await dialog.waitFor({ state: 'hidden' });
    const running = page.locator('#work-run-51');
    assert.equal(await running.evaluate(element => element.open), true, 'what the agent does stands open while it works');
    await running.getByText('The demo runs no agents, so it has no transcript to show.').waitFor();
    assert.equal(await page.locator('#work-activity').evaluate(element => element.open), false, 'the audit log stays one row until someone opens it');

    await page.goto(`${origin}/#work/115?lane=closed`);
    await page.locator('#work-item').waitFor();
    assert.equal(await page.locator('#work-list-pane').isVisible(), false, 'a deep link opens the Work Item without the list');
    await backToTheList();
    await page.goto(`${origin}/#work/109`);
    await itemOpen('Reject negative quantities in the cart API');
    await page.waitForFunction(() => location.hash === '#work/109?lane=needs_human');
    assert.match(await page.title(), /DEMO-9 Reject negative quantities in the cart API · Work · Unfold$/, 'the tab names the open Work Item');
    const order = await page.locator('#work-item').evaluate(root => ['work-standing', 'work-step-41', 'work-decision', 'work-log', 'work-proof', 'work-talk', 'work-record'].map(id => [...root.querySelectorAll('*')].findIndex(node => node.id === id)));
    assert.deepEqual(order, order.toSorted((one, other) => one - other), 'the parts do not stand in the order a person needs them');
    assert(!order.includes(-1), 'a part of the page is missing');
    await openSection(page, 'work-figures');
    await page.locator('#work-figures').getByText(/no model/i).first().waitFor();
    assert.equal(await page.locator('unfold-card').count(), 0, 'the Work Item page shows no card');
    const tryAgain = page.locator('#work-decision [data-action="work-retry"]');
    assert.equal(await tryAgain.count(), 1, 'a stopped Work Item offers Try again in What you can do');
    await page.locator('#work-decision').getByText(/Then press Try again\. Assigning the task to the Team again in Vikunja also starts it again\./).waitFor();
    await tryAgain.focus();
    await page.keyboard.press('Enter');
    const retryDialog = page.locator('dialog[open] form[data-form="work-retry"]');
    await retryDialog.waitFor();
    await retryDialog.getByText(/as a new attempt of the same Work Item\. Its history stays\./).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'loop-retry-note', 'the dialog opens on its note field');
    await page.keyboard.press('Escape');
    await retryDialog.waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.action), 'work-retry', 'Escape returns focus to Try again');
    await page.keyboard.press('Enter');
    await retryDialog.waitFor();
    await retryDialog.locator('#loop-retry-note').fill('The file moved.');
    await retryDialog.getByRole('button', { name: 'Try again' }).click();
    await page.getByText('This is the demo: nothing restarted and nothing was spent.').first().waitFor();
    await retryDialog.waitFor({ state: 'detached' });
    await page.waitForFunction(() => document.activeElement?.dataset.action === 'work-retry');
    assert.equal(await page.locator('#work-standing-title').textContent(), 'Stopped: reviewer still wants changes', 'the demo restarted nothing, so the Work Item still waits');
    assert(sessionReads.length <= 1, `Work reads the sessions at most once, read ${sessionReads.length} times`);

    await page.reload();
    await page.locator('#work-figures[open]').waitFor();
    await page.locator('#work-figures > summary').click();
    await page.waitForFunction(() => !document.getElementById('work-figures').open);

    await opensWhatEachAgentWasGiven({ page, origin, assert, screenshot });

    await page.goto(`${origin}/#work/112`);
    const cautioned = page.locator('#work-standing [data-action="work-retry"]');
    await cautioned.waitFor();
    assert.match(await cautioned.getAttribute('class'), /\bsecondary\b/, 'Try again is the quieter button when a new attempt is likely to fail the same way');
    assert.equal(await page.locator('#app .button.primary[data-action="work-retry"]').count(), 0, 'and nowhere the primary one');
    await cautioned.focus();
    await page.keyboard.press('Enter');
    await retryDialog.waitFor();
    await retryDialog.getByText(/Trying again is likely to fail the same way until the cluster is healthy, so check Status first\./).waitFor();
    await page.keyboard.press('Escape');
    await retryDialog.waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.action), 'work-retry', 'Escape returns focus to Try again');
    await backToTheList();

    await page.goto(`${origin}/#card/109`);
    const card = page.locator('unfold-card.card-page-card');
    await card.locator('.gc:not([hidden])').waitFor();
    assert.equal(await card.locator('[data-slot="title"]').textContent(), 'Reject negative quantities in the cart API');
    assert.equal(await card.locator('[data-slot="state"]').textContent(), 'In review');
    assert.match(await card.locator('[data-slot="cost"]').getAttribute('aria-label'), /Demo · no model calls/, 'the demo card invents no spend');
    assert.equal(await card.locator('[data-slot="steward"] .sr-only').textContent(), 'Unsigned');
    const more = card.getByRole('button', { name: 'More info' });
    await more.click();
    await page.waitForFunction(() => document.querySelector('unfold-card.card-page-card')?.shadowRoot?.activeElement?.matches('[data-card-focus]'));
    assert.equal(await card.locator('.gc-front [data-card-action="flip"]').getAttribute('aria-expanded'), 'true');
    await card.getByRole('tab', { name: 'Economics' }).focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await card.getByRole('tab', { name: 'Agent' }).getAttribute('aria-selected'), 'true', 'arrow keys move between the tabs');
    assert.equal(await card.getByRole('tabpanel', { name: 'Agent' }).isVisible(), true);
    await card.getByRole('tab', { name: 'Life' }).click();
    assert.match(await card.getByRole('tabpanel', { name: 'Life' }).innerText(), /Days live\s+Not released/, 'an unmerged card is not released');
    assert.equal(await card.locator('.gc-front .day').count(), 0, 'an unreleased card has no day chip');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('unfold-card.card-page-card')?.getAttribute('face') === 'front');
    assert.equal(await page.evaluate(() => location.hash), '#card/109', 'Escape on the back turns the card over and keeps the card page open');
    await page.waitForFunction(() => document.querySelector('unfold-card.card-page-card')?.shadowRoot?.activeElement?.dataset?.cardAction === 'flip');

    const openCard = async (id, title) => {
      await page.goto(`${origin}/#card/${id}`);
      await page.waitForFunction(text => { const root = document.querySelector('unfold-card.card-page-card')?.shadowRoot; return root?.querySelector('.gc:not([hidden]) [data-slot="title"]')?.textContent === text; }, title);
      return page.locator('unfold-card.card-page-card');
    };
    const holo = await openCard('118', 'Validate postcodes on the shipping address form');
    assert.equal(await holo.locator('.gc-front .day b').textContent(), 'Day 41', 'a released card shows its day');
    assert.equal(await holo.locator('.gc-front .day .fin').textContent(), 'Holo', 'and its finish name');
    assert.equal(await holo.locator('.gc-front .card').getAttribute('data-finish'), 'holo');
    assert.equal(await holo.locator('.gc-front .fx').count(), 2, 'holo draws the lit hairline and the spotlight');
    await page.waitForFunction(() => document.querySelector('unfold-card.card-page-card')?.shadowRoot?.querySelector('.gc-front .card')?.hasAttribute('data-gc-animate'));
    const face = await holo.locator('.gc-front .card').boundingBox();
    await page.mouse.move(face.x + 30, face.y + 40);
    await page.mouse.move(face.x + 40, face.y + 60);
    await page.waitForFunction(() => { const node = document.querySelector('unfold-card.card-page-card')?.shadowRoot?.querySelector('.gc-front .card'); return Number(node?.style.getPropertyValue('--gc-po')) > 0.5 && Number(node.style.getPropertyValue('--gc-px')) < 0.5; });
    await page.mouse.move(face.x + face.width + 200, face.y);
    await screenshot('work-card-holo');
    await holo.getByRole('button', { name: 'More info' }).click();
    await holo.getByRole('tab', { name: 'Life' }).click();
    const life = await holo.getByRole('tabpanel', { name: 'Life' }).innerText();
    assert.match(life, /Days live\s+41 days/);
    assert.match(life, /Release source\s+First deploy to production/);
    assert.match(life, /Finish\s+Holo/);
    assert.match(life, /Next finish\s+Prism in 49 days/);
    assert.match(life, /Deployments · 3 environments\s+test\s+(?:\(opens in a new tab\)\s+)?first deployed [\d-]+ [\d:]+ · [0-9a-f]{7}\s+acceptance\s+(?:\(opens in a new tab\)\s+)?first deployed [\d-]+ [\d:]+ · [0-9a-f]{7}\s+production/i, 'deployments per environment in pipeline order with a short sha');
    assert.match(await holo.getByRole('tabpanel', { name: 'Life' }).getByRole('link', { name: /production/ }).getAttribute('href'), /^https:\/\/forge\.example\.invalid\/.+production$/, 'each deployment links to its pipeline');
    await page.keyboard.press('Escape');
    const merged = await openCard('114', 'Show the delivery window on the order summary');
    assert.equal(await merged.locator('.gc-front .day').getAttribute('data-source'), 'merge');
    assert.equal(await merged.locator('.gc-front .day b').textContent(), 'Day 1');
    assert.equal(await merged.locator('.gc-front .fx').count(), 0, 'a matte card draws no finish layer');
    await merged.getByRole('button', { name: 'More info' }).click();
    await merged.getByRole('tab', { name: 'Life' }).click();
    assert.match(await merged.getByRole('tabpanel', { name: 'Life' }).innerText(), /counted from merge · no deploy signal/, 'a release counted from the merge says so');
    await page.keyboard.press('Escape');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const infinity = await openCard('121', 'Return 404 instead of 500 for unknown order ids');
    assert.equal(await infinity.locator('.gc-front .day .fin').textContent(), 'Infinity');
    const box = await infinity.locator('.gc-front .card').boundingBox();
    await page.mouse.move(box.x + 20, box.y + 20);
    await page.mouse.move(box.x + 30, box.y + 30);
    assert.equal(await infinity.locator('.gc-front .card').evaluate(node => [node.style.getPropertyValue('--gc-po'), getComputedStyle(node).animationName]).then(([po, name]) => `${po || 'unset'} ${name}`), 'unset none', 'reduced motion keeps the still version');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto(`${origin}/#work?lane=all`);
    await page.locator('[data-work-row]').first().waitFor();

    await page.locator('#ploeg-team').selectOption('research');
    await page.locator('[data-work-row][data-id="110"]').waitFor();
    assert.equal(await page.locator('[data-work-row][data-id="109"]').count(), 0);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('unfold.prefs')).team), 'research', 'the Team choice is remembered');
    await page.locator('#ploeg-team').selectOption('');
    await page.locator('[data-work-row][data-id="109"]').waitFor();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('unfold.prefs')).team), null);
    await page.locator('#ploeg-team').focus();
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => document.querySelector('#ploeg-team')?.value === 'delivery' && document.querySelector('#work-list')?.getAttribute('aria-busy') === 'false');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'ploeg-team', 'changing the Team from the keyboard keeps focus on the select');
    await page.keyboard.press('ArrowUp');
    await page.waitForFunction(() => document.querySelector('#ploeg-team')?.value === '' && document.querySelector('#work-list')?.getAttribute('aria-busy') === 'false');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'ploeg-team');
    await page.getByRole('button', { name: 'Refresh', exact: true }).focus();
    const before = overviewReads.length;
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('[data-action="ploeg-refresh"][aria-busy="true"]'));
    assert(overviewReads.length > before, 'Refresh reads the lists again');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.action), 'ploeg-refresh', 'Refresh keeps the keyboard focus');

    await page.route('**/api/ploeg?*', async route => {
      const response = await route.fetch();
      const data = await response.json();
      if (new URL(route.request().url()).searchParams.get('team') === 'delivery' && data.lanes) data.lanes.needs_human.nextCursor = 'page-2';
      await route.fulfill({ response, json: data });
    });
    await page.route('**/api/ploeg/work-items?*', route => route.fulfill({ json: { items: [pageTwo], nextCursor: null } }));
    await lanes.getByRole('button', { name: /^Needs you/ }).click();
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await page.getByRole('button', { name: 'Load more' }).click();
    await page.locator('[data-work-row][data-id="999"]').waitFor();
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('[data-action="ploeg-refresh"][aria-busy="true"]'));
    assert.equal(await page.locator('[data-work-row][data-id="999"]').count(), 1, 'a refresh keeps the Work Items that Load more added');
    assert.equal(await page.getByRole('button', { name: 'Load more' }).count(), 0, 'and remembers that the second page was the last');
    await page.unroute('**/api/ploeg?*');
    await page.unroute('**/api/ploeg/work-items?*');

    await page.route('**/api/bootstrap', async route => { const response = await route.fetch(); const data = await response.json(); data.mode = 'live'; await route.fulfill({ response, json: data }); });
    await page.route('**/api/ploeg/work-items/102', async route => { const response = await route.fetch(); const data = await response.json(); data.demo = false; await route.fulfill({ response, json: data }); });
    await page.route('**/api/ploeg/work-items/102/cancel', route => route.fulfill({ json: { workItemId: '102', team: 'delivery', state: 'withdrawn', demo: false, withdrawn: true, shiftId: '20', cancelledRuns: 0, stoppedRuns: 1, keysBlocked: false, message: '' } }));
    await page.goto(`${origin}/#work/102?lane=leased`);
    await page.reload();
    await page.locator('#work-standing').getByText('More', { exact: true }).click();
    await page.getByRole('button', { name: 'Cancel this work' }).click();
    await page.getByRole('dialog', { name: 'Cancel this work?' }).getByRole('button', { name: 'Cancel the work' }).click();
    await page.waitForFunction(() => document.activeElement?.id === 'work-cancel-result');
    assert.equal(await page.locator('#work-cancel-result').getAttribute('role'), 'status');
    assert.equal(await page.locator('#work-cancel-result .callout').getAttribute('data-tone'), 'attention', 'model keys that are not yet blocked are not a green result');
    await page.unroute('**/api/bootstrap');
    await page.unroute('**/api/ploeg/work-items/102');
    await page.unroute('**/api/ploeg/work-items/102/cancel');
  } finally {
    page.off('request', onRequest);
  }
}
