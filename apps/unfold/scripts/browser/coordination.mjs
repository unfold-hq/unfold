import { projectSettings } from './navigate.mjs';
import { openSection } from './sections.mjs';

const at = '2026-12-26T09:00:00Z';
const base = { to: '', toTitle: '', answer: '', quotes: [], reason: '', by: '', createdAt: at, settledAt: at };
const question = { ...base, id: '00000000-0000-0000-0000-00000000000a', kind: 'question', from: '101', fromTitle: 'Plan an exam', text: 'How are dates written in the export?', state: 'proposed', answer: 'As ISO 8601, for example 2027-01-11.', quotes: [{ source: 'The brief of Order service (example)', words: 'Dates are written as ISO 8601.' }], by: 'coordinator' };
const told = { ...base, id: '00000000-0000-0000-0000-00000000000b', kind: 'tell', from: '101', fromTitle: 'Plan an exam', to: '102', toTitle: 'Export the exam list', text: 'The table is called exam_slots.', state: 'sent' };

const said = { ...base, id: '00000000-0000-0000-0000-00000000000c', kind: 'said', from: '102', fromTitle: 'Export the exam list', toTitle: 'Exams', text: 'The export answers with one row per exam slot.', state: 'shared' };

/** Agents that work together in a project: switching it on, telling every agent something, an answer that is shown first, and stopping it, at 1440 and 390 pixels. */
export async function run({ app, page, assert, screenshot }) {
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const noSidewaysScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('dialog[open]')].every(dialog => dialog.scrollWidth <= dialog.clientWidth));
  const sheet = page.locator('dialog.sheet-dialog[open]');
  const part = page.locator('#project-together');
  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto(`${origin}/#projects`);
  await page.locator('main').getByRole('link', { name: /Order service \(example\)/ }).click();
  await projectSettings(page);
  await openSection(page, 'project-together');
  await part.getByRole('button', { name: 'Let agents work together' }).click();
  assert.equal(await sheet.getByLabel(/Show me the answer first/).isChecked(), true);
  assert.ok(await noSidewaysScroll(), 'the sheet scrolls sideways');
  await page.getByText('Opening your workbench').waitFor({ state: 'hidden' });
  await screenshot('coordination-form');
  await sheet.getByRole('button', { name: 'Switch on' }).click();
  await part.getByText(/^On until .* It shows you an answer before it is sent\./).waitFor();

  await part.getByRole('button', { name: 'Tell every agent' }).click();
  await sheet.getByRole('button', { name: 'Tell them' }).click();
  await sheet.getByText('Write what every agent has to know.').waitFor();
  await sheet.getByLabel('What did you decide?').fill('Texts on the screen are in Dutch.');
  await sheet.getByRole('button', { name: 'Tell them' }).click();
  await part.getByText('Texts on the screen are in Dutch.').waitFor();

  const sent = [];
  let messages = [question, told, said];
  const together = { on: { mode: 'propose', until: '2027-01-25', person: 'Robin' }, live: true, others: ['Grades (example)'], mayEdit: true, answers: true, demo: false, introduced: 2 };
  const route = /\/api\/client-projects\/cp-[0-9a-f]{12}\/coordination/;
  await page.route(route, async call => {
    const request = call.request();
    if (request.method() === 'POST') { sent.push(request.postDataJSON()); messages = [{ ...question, state: 'answering', by: 'Robin' }, told, said]; return call.fulfill({ json: { ...together, messages, hidden: 0 } }); }
    if (request.method() !== 'GET') return call.continue();
    return call.fulfill({ json: { ...together, messages, hidden: 1 } });
  });
  await page.reload();
  await part.getByText('Dates are written as ISO 8601.').waitFor();
  await part.getByText('1 message is about work of Teams you are not in.').waitFor();
  await page.getByText('Opening your workbench').waitFor({ state: 'hidden' });
  await part.getByText('They reach each other while they work.').waitFor();
  await part.getByText('tells every agent of the Epic Exams').waitFor();
  await screenshot('coordination');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await noSidewaysScroll(), 'the project page widens at 390px');
  await screenshot('coordination-phone');
  await part.getByRole('button', { name: 'Send the answer' }).click();
  await part.getByText('The answer is on its way.').waitFor();
  await part.getByRole('button', { name: 'Tell every agent' }).click();
  await sheet.getByLabel('What did you decide?').fill('Dates are written as ISO 8601.');
  assert.equal(await sheet.getByLabel(/Also tell the agents of Grades \(example\)/).isChecked(), false);
  await sheet.getByLabel(/Also tell the agents of Grades/).check();
  assert.ok(await noSidewaysScroll(), 'the sheet scrolls sideways at 390px');
  await screenshot('coordination-tell-phone');
  await sheet.getByRole('button', { name: 'Tell them' }).click();
  await sheet.waitFor({ state: 'hidden' });
  assert.deepEqual(sent, [{ send: true }, { text: 'Dates are written as ISO 8601.', client: true }]);
  await page.unroute(route);

  await part.getByRole('button', { name: 'Stop the coordinator of this project' }).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Stop', exact: true }).click();
  await part.getByRole('button', { name: 'Let agents work together' }).waitFor();
}
