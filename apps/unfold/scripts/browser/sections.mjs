/** Opens the folded section `id` of a Work Item page, unless the person of this browser left it open before. */
export async function openSection(page, id) {
  const section = page.locator(`#${id}`);
  await section.waitFor();
  if (!await section.evaluate(element => element.open)) await section.locator(':scope > summary').click();
}
