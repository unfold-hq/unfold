/**
 * Splits one half of a writer's account at its "For developers" heading: `plain` is written for a product owner and a
 * client, `developers` holds the technical detail. An account without the heading is all `plain`.
 */
export function accountParts(text) {
  const value = String(text ?? '');
  const heading = /^ {0,3}#{1,6}[ \t]*for developers[ \t]*:?[ \t]*#*[ \t]*$/im.exec(value);
  if (!heading) return { plain: value.trim(), developers: '' };
  return { plain: value.slice(0, heading.index).trim(), developers: value.slice(heading.index + heading[0].length).trim() };
}
