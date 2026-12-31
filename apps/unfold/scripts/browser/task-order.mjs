import { projectSettings } from './navigate.mjs';
import { openSection } from './sections.mjs';

const own = { provider: 'clickup', oauth: true, approval: false, linked: true };
const task = (id, title, words, more = {}) => ({ id, title, url: `https://app.clickup.com/t/${id}`, started: false, words, ...more });
const form = {
  id: 'form', part: 'The order form', because: 'The discount code brings the new field layout that the VAT number needs.', advice: 'after',
  tasks: [task('86aaa1', 'Enter a discount code with an order', 'a field for the code under the delivery address', { started: true }), task('86aaa2', 'Order with a VAT number', 'a business fills in its VAT number on the order form'), task('86aaa3', 'Say which day it is delivered', 'the form shows the delivery day before you pay')],
  waits: [{ task: '86aaa2', after: '86aaa1', set: false }, { task: '86aaa3', after: '86aaa2', set: false }],
};
const mail = {
  id: 'mail', part: 'The confirmation mail', because: 'Both ask for the order lines in the same mail.', advice: 'together',
  tasks: [task('86bbb1', 'Order lines in the confirmation mail', 'Order lines in the confirmation mail'), task('86bbb2', 'Customers miss what they ordered', 'the mail does not say what I ordered')],
  waits: [{ task: '86bbb2', after: '86bbb1', set: false }],
};

/** The order of tasks in a project, against a stand-in: linking an account first, a List being compared, what it finds, and one click that sets it, at 1440 and 390 pixels. */
export async function run({ app, page, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const noSidewaysScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const part = page.locator('#project-order');
  const list = { id: 'shop-list', name: 'Shop', tracker: 'ClickUp', own: { ...own, linked: false } };
  const order = { lists: [list], mayEdit: true, reader: { name: 'Office model', goesTo: 'It runs on a computer in the office.' }, checks: [] };
  const sent = [];
  const at = new Date(Date.now() - 60_000).toISOString();
  const check = { list: 'shop-list', state: 'reading', at, read: 0, more: false, groups: [], problem: '' };
  const route = /\/api\/client-projects\/cp-[0-9a-f]{12}\/order(\/waits)?$/;

  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto(`${origin}/#projects`);
  await page.locator('main').getByRole('link', { name: /Order service \(example\)/ }).click();
  await projectSettings(page);
  await page.locator('#project-gives').waitFor();
  assert.equal(await part.count(), 0, 'nothing shows where nothing can be compared');

  await page.route(route, async call => {
    const request = call.request();
    if (request.method() === 'GET') { if (sent.length === 1) order.checks = [{ ...check, state: 'done', read: 38, groups: [form, mail] }]; return call.fulfill({ json: order }); }
    sent.push(request.postDataJSON());
    if (request.url().endsWith('/waits')) { for (const wait of form.waits) wait.set = true; order.checks = [{ ...check, state: 'done', read: 38, groups: [form, mail] }]; }
    else order.checks = [check];
    return call.fulfill({ status: request.url().endsWith('/waits') ? 200 : 202, json: order });
  });
  await page.reload();
  await openSection(page, 'project-order');
  await part.getByRole('button', { name: 'Link ClickUp' }).waitFor();
  list.own = own;
  await page.reload();
  await openSection(page, 'project-order');
  await part.getByText('It runs on a computer in the office.').waitFor();
  await part.getByRole('button', { name: 'Check Shop' }).click();
  await part.getByRole('status').getByText('Comparing the open tasks of Shop', { exact: true }).waitFor();
  await screenshot('task-order-reading');
  await part.getByRole('heading', { name: 'The order form' }).waitFor();
  await part.getByText('Starts after “Enter a discount code with an order”').waitFor();
  await part.getByText('Better one task.').waitFor();
  await part.getByText('38 open tasks compared').waitFor();
  assert.ok(await noSidewaysScroll(), 'the project page scrolls sideways');
  await page.getByText('Opening your workbench').waitFor({ state: 'hidden' });
  await screenshot('task-order');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await noSidewaysScroll(), 'the project page widens at 390px');
  await screenshot('task-order-phone');
  await part.getByRole('button', { name: 'Put them in this order in ClickUp' }).first().click();
  await part.getByText('In this order in ClickUp', { exact: true }).waitFor();
  await part.getByText('Waits on “Order with a VAT number” in ClickUp').waitFor();
  await screenshot('task-order-set-phone');
  assert.deepEqual(sent, [{ list: 'shop-list' }, { list: 'shop-list', group: 'form' }]);
  await page.unroute(route);
}
