/** Opens the folded section `id` of a page, unless it stands open. */
export async function openSection(page, id) {
  const section = page.locator(`#${id}`);
  await section.waitFor();
  if (!await section.evaluate(element => element.open)) await section.locator(':scope > summary').click();
}
