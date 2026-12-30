let known = [];

/**
 * Sets who administers this Unfold, from the bootstrap's `administrators` list. Until it is set, and for whoever gets
 * no names, the screens say "an administrator".
 * @param {string[]} names
 */
export function setAdministrators(names) {
  known = (Array.isArray(names) ? names : []).filter(name => typeof name === 'string' && name.trim());
}

/**
 * Whom to ask for what only an administrator does, by name where Unfold knows one: "Ada", "Ada or Ben", or "Ada, Ben or
 * another administrator". Plain text: escape it.
 */
export function administrator() {
  const [first, second, ...others] = known;
  if (!first) return 'an administrator';
  if (!second) return first;
  return others.length ? `${first}, ${second} or another administrator` : `${first} or ${second}`;
}

/** The same at the start of a sentence. */
export const anAdministrator = () => known.length ? administrator() : 'An administrator';
