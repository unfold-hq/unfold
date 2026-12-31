import { test, expect } from '@playwright/test';

test.use({ actionTimeout: 5000, contextOptions: { reducedMotion: 'reduce' } });
test.setTimeout(90_000);

const text = 'The gateway restarts at 15:00.';
const severity = (page) => page.getByLabel('Severity', { exact: true });
const note = (page) => page.getByLabel('Note', { exact: true });

async function open(page, address) {
  await page.goto(address);
  await expect(page.locator('.boot')).toHaveCount(0);
}

async function openTheNote(page) {
  await page.locator('#status-note-form summary').click();
  await expect(note(page)).toBeVisible();
}

async function write(page) {
  await severity(page).selectOption('outage');
  await note(page).fill(text);
}

test('A note you are writing on Status outlives a refresh', async ({ page }) => {
  await open(page, '/#status');
  await test.step('An administrator opens the note form', () => openTheNote(page));
  await test.step('They choose Outage and write the note', () => write(page));
  await test.step('Status refreshes by itself after 30 seconds', async () => {
    await page.waitForResponse('**/api/status', { timeout: 40_000 });
    await page.waitForTimeout(300);
  });
  await test.step('The text is still there', () => expect(note(page)).toHaveValue(text, { timeout: 2000 }));
  await test.step('The severity is still Outage', () => expect(severity(page)).toHaveValue('outage', { timeout: 2000 }));
});

test('The form is empty once the note is posted', async ({ page }) => {
  await open(page, '/#status');
  await test.step('Write a note', async () => {
    await openTheNote(page);
    await write(page);
  });
  await test.step('Press Post note', async () => {
    await page.getByRole('button', { name: 'Post note' }).click();
    await page.getByText('The note is on the Status page for everyone.', { exact: true }).waitFor();
  });
  await test.step('The form is empty again', async () => {
    await expect(note(page)).toHaveValue('', { timeout: 2000 });
    await expect(severity(page)).toHaveValue('info', { timeout: 2000 });
  });
});
