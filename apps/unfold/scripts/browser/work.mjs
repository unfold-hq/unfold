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
  const row = page.getByRole('list', { name: 'The steps of this Work Item' });
  const blocks = row.locator('[data-action="work-agent"]');
  await blocks.first().waitFor();
  const last = await blocks.last().getAttribute('data-id');
  const open = page.locator('#work-agent');
  assert.equal(await open.getAttribute('data-run'), last, 'the last agent is open when nobody works');
  const first = await blocks.first().getAttribute('data-id');
  assert.notEqual(first, last);
  await blocks.first().click();
  await page.waitForFunction(id => document.querySelector('#work-agent')?.dataset.run === id, first);
  assert.equal(await page.evaluate(() => document.activeElement?.id), `work-step-${first}`, 'the focus stays on the block');
  assert.match(await open.innerText(), /OpenHands[^]*Test first[^]*Issue tracker[^]*LiteLLM[^]*local-medium/);
  await open.getByText('Everything it was given').click();
  await open.getByText('From House style').waitFor();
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
 * Work: lanes, the review decision and its phone action bar, master-detail at desktop width with the reason groups,
 * keys, what each agent was given, the demo cancel dialog, re-opening a Work Item, the remembered Team changed from the keyboard, Load more
 * surviving a refresh, and the focus after a live cancel.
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
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await navigate(page, 'Work');
    const lanes = page.getByRole('group', { name: 'Lane' });
    await lanes.getByRole('button', { name: /^Ready for review/ }).click();
    assert.equal(await page.evaluate(() => location.hash), '#work?lane=awaiting_review');
    await page.getByText('PR #5 · No agent verdict', { exact: true }).waitFor();
    const listReads = overviewReads.length;
    await page.locator('[data-work-row][data-id="105"]').click();
    await page.getByRole('heading', { name: 'Ready for your review', exact: true }).waitFor();
    await page.waitForFunction(() => document.activeElement?.id === 'ploeg-item-title');
    assert.equal(await page.locator('#ploeg-item-title').textContent(), 'Round half-cent totals consistently');
    const sticky = page.locator('.work-sticky-actions');
    assert.equal(await sticky.getByRole('link', { name: /Open pull request #5/ }).getAttribute('href'), 'https://forge.example.invalid/example/order-service/pulls/5');
    await page.waitForFunction(() => { const bar = document.querySelector('.work-sticky-actions'); return bar && getComputedStyle(bar).visibility === 'visible'; });
    const statusAction = page.locator('#work-status .work-status-actions .button.primary');
    await statusAction.waitFor();
    assert.equal(await page.locator('#work-decision .button.primary').count(), 0, 'the review box leaves the primary action to the status panel');
    assert.equal(await page.locator('unfold-card').count(), 0, 'the Work Item page shows no card');
    await statusAction.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.work-sticky-actions')).visibility === 'hidden');
    assert.equal(await page.locator('#work-status .work-status-actions').getByRole('link', { name: /Open pull request #5/ }).isVisible(), true, 'phones show the primary action once: in the status panel while it is on screen');
    assert.equal(await page.locator('#work-status-headline').textContent(), 'Ready for your review · No verdict PR #5 after 2 Rounds', 'the status headline states what happened');
    assert.deepEqual(await page.locator('#work-status .work-status-label').allTextContents(), ['Agent work', 'Change', 'Flow'], 'the status panel groups every figure');
    assert.match(await page.locator('#work-decision .work-checklist-note').last().textContent(), /^\d+ not reported: /, 'the neutral checks fold into one muted line');
    assert.equal(await page.locator('#work-decision').getByText('No CI result').count(), 0, 'the review box does not contradict the CI state the status panel shows');
    assert.equal(await page.locator('#work-status .stat', { hasText: 'Checks' }).locator('.stat-value').textContent(), 'CI passed');
    assert.equal(await page.locator('#work-decision details#work-forge-105').evaluate(node => node.open), false, 'the forge outcomes are a closed disclosure');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'the Work Item page overflows horizontally at 390 px');
    assert.equal(await page.evaluate(() => document.getElementById('page-title').getBoundingClientRect().width <= 1), true, 'the page heading steps aside, for screen readers only, on a phone Work Item page');
    await screenshot('ploeg-review-mobile');
    assert.equal(await page.locator('.app-topbar .app-back').textContent(), 'Ready for review', 'the phone back link names the list it returns to');
    await page.locator('.app-topbar .app-back').click();
    await page.locator('[data-work-row][data-id="105"]').waitFor();
    assert.equal(overviewReads.length, listReads, 'opening and closing a Work Item does not reload the lists');
    await page.waitForFunction(() => document.activeElement?.dataset?.id === '105');
    await lanes.getByRole('button', { name: /^Needs you/ }).click();
    await page.locator('[data-work-row][data-id="101"]').waitFor();
    assert.equal(await page.locator('[data-work-row][data-id="109"]').getByText('Reviewer still wants changes', { exact: true }).count(), 1, 'a reason no other Work Item shares stays a chip on its row');
    assert.equal(await page.locator('.reason-band').count(), 0, 'Needs you groups only reasons that two or more Work Items share');
    assert.equal(await page.evaluate(() => { const bar = document.querySelector('.work-lanes'); return [...bar.children].every(segment => { const box = segment.getBoundingClientRect(); const frame = bar.getBoundingClientRect(); return box.left >= frame.left - 1 && box.right <= frame.right + 1; }); }), true, 'every lane is visible at 390 px');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'the Work list overflows horizontally at 390 px');

    await page.setViewportSize({ width: 1440, height: 1040 });
    await page.locator('[data-work-row][data-id="109"]').click();
    await page.getByRole('heading', { name: 'Why this needs you' }).waitFor();
    assert.equal(await page.locator('.work-list-pane').isVisible(), false, 'the Work Item takes the whole Work area on wide screens');
    assert.equal(await page.evaluate(() => document.getElementById('page-title').getBoundingClientRect().width <= 1), true, 'the page heading steps aside, for screen readers only, on a wide Work Item page too');
    assert.equal(await page.locator('[data-work-row][data-id="109"]').getAttribute('aria-current'), 'true');
    assert.equal(await page.locator('.work-sticky-actions').isVisible(), false);
    assert.equal(await page.locator('#work-decision').getByRole('link', { name: /Open pull request #7/ }).isVisible(), true, 'the decision box carries the action to take');
    await page.locator('#work-decision [data-action="work-run"][data-id="44"]').first().click();
    assert.equal(await page.locator('#work-run-44').evaluate(element => element.open), true, 'the evidence link opens its Run');
    assert.equal(await page.getByRole('button', { name: 'Cancel Work Item' }).count(), 1, 'a stopped Work Item offers Cancel, because its task in the tracker may be gone');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => location.hash === '#work?lane=needs_human');
    await page.locator('#ploeg-item-title').waitFor({ state: 'detached' });
    const reads = detailReads.length;
    await page.locator('[data-work-row][data-id="109"]').click();
    await page.waitForFunction(() => document.activeElement?.id === 'ploeg-item-title');
    assert(detailReads.slice(reads).includes('/api/ploeg/work-items/109'), 'opening a Work Item again reads it again');
    await page.keyboard.press('j');
    await page.waitForFunction(() => location.hash.startsWith('#work/101'));
    await page.locator('#ploeg-item-title', { hasText: 'Review the rounding acceptance criteria' }).waitFor();
    await page.keyboard.press('k');
    await page.waitForFunction(() => location.hash.startsWith('#work/109'));
    await page.locator('#ploeg-item-title', { hasText: 'Reject negative quantities in the cart API' }).waitFor();
    await page.getByRole('button', { name: 'Close work item details' }).click();
    await page.locator('#ploeg-item-title').waitFor({ state: 'detached' });
    await page.locator('[data-work-row][data-id="109"]').focus();
    await page.keyboard.press('j');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.id), '101', 'j moves to the next row');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement?.id === 'ploeg-item-title');
    assert.equal(await page.locator('#ploeg-item-title').textContent(), 'Review the rounding acceptance criteria');
    await page.getByRole('button', { name: 'Close work item details' }).click();
    await page.locator('#ploeg-item-title').waitFor({ state: 'detached' });
    await page.goto(`http://127.0.0.1:${app.server.address().port}/#work/102?lane=leased`);
    await page.getByRole('button', { name: 'Cancel Work Item' }).click();
    const dialog = page.getByRole('dialog', { name: 'Cancel this Work Item?' });
    await dialog.waitFor();
    assert.equal(await dialog.getByText('Withdraws the Work Item and closes its open attempt.', { exact: true }).isVisible(), true, 'the dialog leads with the main consequence');
    assert.equal(await dialog.getByText('Not available in the demo').isVisible(), true);
    assert.equal(await dialog.getByRole('button', { name: 'Cancel Work Item' }).isDisabled(), true, 'the demo cannot cancel anything');
    await dialog.getByRole('button', { name: 'Keep it' }).click();
    await dialog.waitFor({ state: 'hidden' });
    await openSection(page, 'work-rounds');
    await page.locator('#work-run-51 > summary').click();
    const transcript = page.locator('#work-run-transcript-51');
    assert.equal(await transcript.evaluate(element => element.open), true, 'what the agent did is open while the Run runs');
    await transcript.getByText('No agent in the demo').waitFor();
    assert.equal(await transcript.getByText('The demo runs no agents, so it has no transcript to show.').isVisible(), true, 'the demo invents no transcript');
    assert.ok(await page.evaluate(() => document.querySelector('#work-run-transcript-51').compareDocumentPosition(document.querySelector('#work-run-logs-51')) & Node.DOCUMENT_POSITION_FOLLOWING), 'above the Pod logs');
    assert.equal(await page.locator('#work-activity').evaluate(element => element.open), false, 'the audit log stays one row until someone opens it');
    await page.goto(`http://127.0.0.1:${app.server.address().port}/#work/115?lane=closed`);
    await page.waitForFunction(() => document.activeElement?.id === 'ploeg-item-title');
    assert.equal(await page.locator('.work-list-pane').isVisible(), false, 'a deep link opens the Work Item without the list');
    await page.getByRole('button', { name: 'Close work item details' }).click();
    await page.locator('#ploeg-item-title').waitFor({ state: 'detached' });
    await page.goto(`http://127.0.0.1:${app.server.address().port}/#work/109`);
    await page.waitForFunction(() => document.activeElement?.id === 'ploeg-item-title');
    await page.waitForFunction(() => location.hash === '#work/109?lane=needs_human');
    assert.equal(await page.locator('[data-work-row][data-id="109"]').getAttribute('aria-current'), 'true', 'a link without a lane opens in the lane the Work Item is in');
    assert.match(await page.title(), /DEMO-9 Reject negative quantities in the cart API · Work · Unfold$/, 'the tab names the open Work Item');
    const status = page.locator('#work-status');
    await status.waitFor();
    assert(await page.evaluate(() => { const panel = document.getElementById('work-status'); const rounds = document.getElementById('work-rounds'); return panel && rounds && (panel.compareDocumentPosition(rounds) & Node.DOCUMENT_POSITION_FOLLOWING); }), 'the status panel sits above Rounds, which stay');
    assert(await page.evaluate(() => { const panel = document.getElementById('work-status'); const title = document.getElementById('ploeg-item-title'); const box = document.getElementById('work-decision'); return panel && title && box && (title.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING) && (panel.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING); }), 'the status panel heads the detail, above the decision box');
    assert.equal(await page.locator('#work-status-headline').textContent(), 'Needs you · Reviewer still wants changes', 'the status headline states what happened');
    const statusBox = await status.boundingBox();
    const detailBox = await page.locator('.work-detail').boundingBox();
    assert(Math.abs(statusBox.width - detailBox.width) < 4, 'the status panel spans the content width');
    assert.match(await status.locator('.work-known').innerText(), /Demo · no model calls/, 'the demo invents no spend');
    await status.getByText('All figures').click();
    assert.match(await status.locator('.stat', { hasText: 'Spend' }).innerText(), /Demo/, 'the figures open under the steps');
    assert.equal(await page.locator('unfold-card').count(), 0, 'the Work Item page shows no card');
    const tryAgain = page.locator('#work-decision [data-action="work-retry"]');
    assert.equal(await tryAgain.count(), 1, 'a stopped Work Item offers Try again in What you can do');
    await page.locator('#work-decision').getByText(/Then press Try again\. Assigning the task to the Team again in Vikunja also starts it again\./).waitFor();
    await tryAgain.focus();
    await page.keyboard.press('Enter');
    const retryDialog = page.locator('dialog[open] form[data-form="work-retry"]');
    await retryDialog.waitFor();
    await retryDialog.getByText(/as a new attempt of the same Work Item\. Its history stays\. This is the demo: nothing restarts and nothing is spent\./).waitFor();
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
    assert.equal(await page.locator('#work-status-headline').textContent(), 'Needs you · Reviewer still wants changes', 'the demo restarted nothing, so the Work Item still waits');
    await page.getByRole('button', { name: 'Close work item details' }).click();
    await page.locator('#ploeg-item-title').waitFor({ state: 'detached' });
    assert(sessionReads.length <= 1, `Work reads the sessions at most once, read ${sessionReads.length} times`);

    await page.goto(`http://127.0.0.1:${app.server.address().port}/#work/109?lane=needs_human`);
    await page.locator('#ploeg-item-title', { hasText: 'Reject negative quantities in the cart API' }).waitFor();
    assert.equal(await page.locator('#work-rounds').evaluate(element => element.open), true, 'a section a person opened is open on the next Work Item');
    await page.reload();
    await page.locator('#work-rounds[open]').waitFor();
    await page.locator('#work-rounds > summary').click();
    await page.waitForFunction(() => !document.getElementById('work-rounds').open);

    await opensWhatEachAgentWasGiven({ page, origin: `http://127.0.0.1:${app.server.address().port}`, assert, screenshot });

    await page.goto(`http://127.0.0.1:${app.server.address().port}/#work/112`);
    await page.waitForFunction(() => document.activeElement?.id === 'ploeg-item-title');
    const cautioned = page.locator('.work-status-actions [data-action="work-retry"]');
    assert.equal(await cautioned.getAttribute('class'), 'button secondary', 'Try again is the quieter button when a new attempt is likely to fail the same way');
    assert.equal(await page.locator('#app .button.primary[data-action="work-retry"]').count(), 0, 'and nowhere the primary one');
    await cautioned.focus();
    await page.keyboard.press('Enter');
    await retryDialog.waitFor();
    await retryDialog.getByText('Not the Work Item’s fault. Trying again is likely to fail the same way until the cluster is healthy, so check Status first.').waitFor();
    await page.keyboard.press('Escape');
    await retryDialog.waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.action), 'work-retry', 'Escape returns focus to Try again');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.locator('.work-sticky-actions [data-action="work-retry"]').getAttribute('class'), 'button secondary', 'the phone bar carries the same quieter button');
    await cautioned.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.work-sticky-actions')).visibility === 'hidden');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.work-sticky-actions')).visibility === 'visible');
    await page.setViewportSize({ width: 1440, height: 1040 });
    await page.getByRole('button', { name: 'Close work item details' }).click();
    await page.locator('#ploeg-item-title').waitFor({ state: 'detached' });

    await page.goto(`http://127.0.0.1:${app.server.address().port}/#card/109`);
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
      await page.goto(`http://127.0.0.1:${app.server.address().port}/#card/${id}`);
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
    await page.goto(`http://127.0.0.1:${app.server.address().port}/#work?lane=all`);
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
    await page.waitForFunction(() => document.querySelector('#ploeg-team')?.value === 'delivery' && !document.querySelector('.work-list-loading'));
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'ploeg-team', 'changing the Team from the keyboard keeps focus on the select');
    await page.keyboard.press('ArrowUp');
    await page.waitForFunction(() => document.querySelector('#ploeg-team')?.value === '' && !document.querySelector('.work-list-loading'));
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'ploeg-team');
    await page.getByRole('button', { name: 'Refresh', exact: true }).focus();
    const before = overviewReads.length;
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('.work-refresh[aria-busy="true"]'));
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
    await page.waitForFunction(() => !document.querySelector('.work-refresh[aria-busy="true"]'));
    assert.equal(await page.locator('[data-work-row][data-id="999"]').count(), 1, 'a refresh keeps the Work Items that Load more added');
    assert.equal(await page.getByRole('button', { name: 'Load more' }).count(), 0, 'and remembers that the second page was the last');
    await page.unroute('**/api/ploeg?*');
    await page.unroute('**/api/ploeg/work-items?*');

    await page.route('**/api/bootstrap', async route => { const response = await route.fetch(); const data = await response.json(); data.mode = 'live'; await route.fulfill({ response, json: data }); });
    await page.route('**/api/ploeg/work-items/102', async route => { const response = await route.fetch(); const data = await response.json(); data.demo = false; await route.fulfill({ response, json: data }); });
    await page.route('**/api/ploeg/work-items/102/cancel', route => route.fulfill({ json: { workItemId: '102', team: 'delivery', state: 'withdrawn', demo: false, withdrawn: true, shiftId: '20', cancelledRuns: 0, stoppedRuns: 1, keysBlocked: false, message: '' } }));
    await page.goto(`http://127.0.0.1:${app.server.address().port}/#work/102?lane=leased`);
    await page.reload();
    await page.waitForFunction(() => document.activeElement?.id === 'ploeg-item-title');
    await page.getByRole('button', { name: 'Cancel Work Item' }).click();
    const live = page.getByRole('dialog', { name: 'Cancel this Work Item?' });
    await live.getByRole('button', { name: 'Cancel Work Item' }).click();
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
