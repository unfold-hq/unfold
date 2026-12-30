/**
 * The id one start is sent as. Ploeg builds the branch and the commit reference from it, which people read in their
 * forge, so it opens with the words of the title: `keep-the-chosen-team-3fa9c2d1`.
 * @param {string} title
 * @param {string} unique A random UUID, or a digest of what is started where a repeat must be the same start.
 * @returns {string}
 */
export function startRequestId(title, unique) {
  const words = String(title).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  let slug = '';
  for (const word of words) {
    if (slug.length + word.length >= 48) break;
    slug = slug ? `${slug}-${word}` : word;
  }
  return `${slug || 'work'}-${unique.slice(0, 8)}`;
}
