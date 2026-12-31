async function follow(menu, label) {
  const link = menu.getByRole('link', { name: label, exact: true });
  if (!await link.isVisible()) await menu.getByRole('button', { name: 'More' }).click();
  await link.click();
}

/** Opens a page from the primary navigation: the sidebar when it is visible, otherwise the drawer behind the menu button. What stands under More is opened first. */
export async function navigate(page, label) {
  const sidebar = page.locator('.app-sidebar').getByRole('navigation', { name: 'Primary navigation' });
  if (await sidebar.isVisible()) return await follow(sidebar, label);
  await page.locator('.app-topbar').getByRole('button', { name: 'Open navigation' }).click();
  const drawer = page.getByRole('dialog', { name: 'Navigation' });
  await follow(drawer.getByRole('navigation', { name: 'Primary navigation' }), label);
  await drawer.waitFor({ state: 'hidden' });
}

/** Opens a page of Settings from the menu beside it, or behind its one button where the menu is folded. */
export async function settingsPage(page, label) {
  const menu = page.getByRole('navigation', { name: 'Settings' });
  const folded = menu.getByRole('button');
  if (await folded.isVisible()) await folded.click();
  await menu.getByRole('link', { name: label, exact: true }).click();
}

/** Opens the settings of the project whose conversation is on the screen. */
export async function projectSettings(page) {
  await page.locator('.page-header').getByRole('link', { name: 'Settings', exact: true }).click();
  await page.waitForURL(/#projects\/cp-[0-9a-f]{12}\/settings$/);
}
