import { test, expect } from '@playwright/test';

const resumes = { doneWhen: 'An import that stops halfway goes on where it was', proof: '`resumes after a stop`', result: 'not_tried', test: 'passed' };
const once = { doneWhen: 'A second import does nothing twice', proof: '`imports once`', result: 'not_tried', test: 'failed', note: 'expected 1 order, got 2' };
const slow = { doneWhen: 'A slow supplier does not end the import', proof: '`waits for a slow supplier`', result: 'not_tried', test: 'not_run' };
const seen = { doneWhen: 'The total rounds half a cent up', result: 'shown' };

const reviewing = async (page, criteria) => {
  const proof = { state: 'made', commit: 'b7c1f0d29a44', criteria };
  await page.route('**/api/ploeg/work-items/105/change-proof', (route) => route.fulfill({ json: { current: true, proof } }));
};
const rowOf = (page, criterion) => page.locator('#work-shown .row-item, [data-insight="work.change-proof"] .row-item').filter({ hasText: criterion.doneWhen });

const open = async (page) => {
  await page.goto('/#work/105?lane=awaiting_review');
  await expect(page.getByText(/A browser went|seen working|No browser went/).first()).toBeVisible();
  await rowOf(page, resumes).or(rowOf(page, seen)).first().scrollIntoViewIfNeeded();
};

test('A criterion without a page says what its test did', async ({ page }) => {
  await reviewing(page, [resumes, once, slow]);
  await test.step('Open work that has no page to film', () => open(page));
  await test.step('The first point says: Its test passed', () => expect(rowOf(page, resumes)).toContainText('Its test passed', { timeout: 2000 }));
  await test.step('The second point says: Its test failed', () => expect(rowOf(page, once)).toContainText('Its test failed', { timeout: 2000 }));
  await test.step('The third point says: Its test did not run', () => expect(rowOf(page, slow)).toContainText('Its test did not run', { timeout: 2000 }));
});

test('A failed test goes back to the agents by name', async ({ page }) => {
  await reviewing(page, [resumes, once]);
  await test.step('Open work with a test that failed', () => open(page));
  await test.step('Press Send back and name it', () => page.getByRole('button', { name: 'Send back and name it' }).click({ timeout: 2000 }));
  await test.step('The message to the agents names the failed test', () =>
    expect(page.getByRole('dialog').getByRole('textbox').first()).toHaveValue(/imports once/, { timeout: 2000 }));
});

test('A change with a film still reads as it did', async ({ page }) => {
  await reviewing(page, [seen]);
  await test.step('Open work that a browser went through', () => open(page));
  await test.step('Every point was seen working in a browser', () =>
    expect(page.getByText('Every point was seen working in a browser.')).toBeVisible({ timeout: 2000 }));
});
