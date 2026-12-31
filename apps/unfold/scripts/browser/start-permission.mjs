import { projectSettings } from './navigate.mjs';
import { openSection } from './sections.mjs';
import { startPermissionText } from '../../public/core/start-permission.js';

const offer = { project: 'Order service (example)', team: 'delivery', repositories: ['example/order-service'], budgetUsd: 5 };

/** A stand-in for the start permission routes, which the demo has no AI client for. It keeps what the person allowed and refuses a text that is not the one Unfold writes. */
async function standIn(page) {
  const held = { ready: false, permissions: [{ id: 'sp-00000000000b', person: 'Kim', mine: false, mayEnd: false, team: 'delivery', repositories: offer.repositories, perDay: 2, budgetUsd: 1, until: '2027-01-10', startedToday: 2, givenAt: '', statement: '' }] };
  const sent = [];
  const detail = /\/api\/client-projects\/cp-[0-9a-f]{12}$/;
  const permissions = /\/api\/client-projects\/cp-[0-9a-f]{12}\/start-permissions/;
  const notices = '**/api/me/notifications';
  await page.route(notices, route => route.fulfill({ json: { enabled: true, demo: false, triggers: [], channels: [{ id: 'ntfy', label: 'ntfy', available: true }], preferences: { channels: [], triggers: [], quietHours: null }, recent: [] } }));
  await page.route(detail, async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), permissions: held.permissions } });
  });
  await page.route(permissions, async route => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: held.ready ? { offer, message: '', permissions: held.permissions } : { offer: null, message: 'Choose a Team for this project first: that is who gets the work.', permissions: held.permissions } });
    const others = held.permissions.filter(permission => !permission.mine);
    if (request.method() === 'DELETE') { sent.push('DELETE'); held.permissions = others; return route.fulfill({ json: { permissions: others } }); }
    const body = request.postDataJSON();
    sent.push(body);
    if (body.statement !== startPermissionText({ ...offer, ...body })) return route.fulfill({ status: 409, json: { error: { code: 'start_permission_changed', message: 'The project changed while you were reading.' } } });
    held.permissions = [{ id: 'sp-00000000000a', person: 'Robin', mine: true, mayEnd: true, team: offer.team, repositories: offer.repositories, perDay: body.perDay, budgetUsd: body.budgetUsd, until: body.until, startedToday: 0, givenAt: '', statement: body.statement }, ...others];
    return route.fulfill({ status: 201, json: { permissions: held.permissions } });
  });
  return { held, sent, remove: async () => { await page.unroute(detail); await page.unroute(permissions); await page.unroute(notices); } };
}

/** Letting AI clients start work in a project: what the project needs first, three limits that are checked, the exact text a person agrees to, whether they hear about the work, changing it and stopping it, at 1440 and 390 pixels. */
export async function run({ app, page, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const noSidewaysScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('dialog[open]')].every(dialog => dialog.scrollWidth <= dialog.clientWidth));
  const { held, sent, remove } = await standIn(page);
  const sheet = page.locator('dialog.sheet-dialog[open]');
  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto(`${origin}/#projects`);
  await page.locator('main').getByRole('link', { name: /Order service \(example\)/ }).click();
  await projectSettings(page);
  await openSection(page, 'project-permissions');
  const card = page.locator('#project-permissions');
  await card.getByText(/asks you to confirm each job it starts here\./).waitFor();
  await card.getByRole('list', { name: 'Colleagues' }).getByText('Kim', { exact: true }).waitFor();
  await card.getByText(/^at most 2 jobs a day, each at most \D*1[.,]00 for one attempt/).waitFor();
  assert.equal(await card.getByRole('button', { name: /Stop/ }).count(), 0, 'a colleague may stop what is not theirs');

  await card.getByRole('button', { name: 'Start without asking' }).click();
  await sheet.getByText('Choose a Team for this project first: that is who gets the work.').waitFor();
  assert.equal(await sheet.getByRole('button', { name: 'Allow this' }).count(), 0);
  await sheet.locator('.dialog-footer').getByRole('button', { name: 'Close' }).click();

  held.ready = true;
  await card.getByRole('button', { name: 'Start without asking' }).click();
  await sheet.getByText(/They start at most 3 jobs a day, each for at most \$5\.00 for one attempt: \$15\.00 a day/).waitFor();
  await sheet.getByLabel('Jobs a day').fill('0');
  await sheet.getByText('Fill in the three limits to read what you allow.').waitFor();
  await sheet.getByRole('button', { name: 'Allow this' }).click();
  await sheet.getByText('Write a whole number from 1 to 20.').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'permission-per-day');
  assert.equal(sent.length, 0);
  await sheet.getByLabel('Jobs a day').fill('2');
  await sheet.getByText('Write a whole number from 1 to 20.').waitFor({ state: 'hidden' });
  await sheet.getByLabel('At most for one attempt').fill('1,50');
  await sheet.getByText(/They start at most 2 jobs a day, each for at most \$1\.50 for one attempt: \$3\.00 a day/).waitFor();
  assert.ok(await noSidewaysScroll(), 'the sheet scrolls sideways');
  await screenshot('start-permission-form');
  await sheet.getByRole('button', { name: 'Allow this' }).click();
  await card.getByText(/^Yours start work here without asking: at most 2 jobs a day, each at most \D*1[.,]50 for one attempt/).waitFor();
  await card.getByText('0 of 2 started today.').waitFor();
  assert.equal(await card.getByRole('link', { name: 'Turn on notifications' }).getAttribute('href'), '#settings/notifications');
  assert.deepEqual([sent[0].perDay, sent[0].budgetUsd], [2, 1.5]);
  await screenshot('start-permission');

  await page.setViewportSize({ width: 390, height: 844 });
  await card.getByRole('button', { name: 'Change' }).click();
  await sheet.getByLabel('Jobs a day').waitFor();
  assert.deepEqual([await sheet.getByLabel('Jobs a day').inputValue(), await sheet.getByLabel('Last day').inputValue()], ['2', sent[0].until]);
  assert.ok(await noSidewaysScroll(), 'the sheet scrolls sideways at 390px');
  await screenshot('start-permission-form-phone');
  await page.keyboard.press('Escape');
  assert.ok(await noSidewaysScroll(), 'the project page widens at 390px');
  await screenshot('start-permission-phone');

  await card.getByRole('button', { name: 'Stop your AI clients from starting work here without asking' }).click();
  const question = page.locator('dialog[open]');
  await question.getByText(/Work that already started keeps running\./).waitFor();
  await question.getByRole('button', { name: 'Stop', exact: true }).click();
  await card.getByRole('button', { name: 'Start without asking' }).waitFor();
  assert.equal(sent.at(-1), 'DELETE');
  await remove();
}
