import { safeUrl } from './dom.js';

const numbered = /\/(pull|pulls|merge_requests)\/(\d+)(?:\/|$)/;

function whereItIs(url, kind) {
  if (!url) return 'on the forge';
  return { merge_requests: 'in GitLab', pull: 'on GitHub' }[kind] ?? `on ${url.host}`;
}

/**
 * The same for another change of the same repository, of which only the number is known.
 * @param {unknown} address The address of a change beside it.
 * @param {number|string} number
 * @returns {ReturnType<typeof changeRequest>}
 */
export const siblingRequest = (address, number) => changeRequest(String(address ?? '').replace(numbered, `/$1/${Number(number)}`), number);

/**
 * What a person calls the change an agent proposes, and where they find it, read from its address: merge request !7 in
 * GitLab, pull request #7 on GitHub, or pull request #7 on the host of any other forge.
 * @param {unknown} address The link Ploeg reported, or nothing.
 * @param {number|string|null} [number] Its number, where the address names none.
 * @returns {{ noun: string, name: string, title: string, short: string, at: string }} `noun` without its number, `name` with it, `title` the same as the start of a sentence, `short` for a chip, and `at` where it is, as words in a sentence.
 */
export function changeRequest(address, number = null) {
  const safe = safeUrl(address);
  const url = safe ? new URL(safe) : null;
  const found = url ? numbered.exec(url.pathname) : null;
  const kind = found?.[1] ?? '';
  const known = found?.[2] ?? (number ? String(number) : '');
  const merges = kind === 'merge_requests';
  const noun = merges ? 'merge request' : 'pull request';
  const sign = known ? ` ${merges ? '!' : '#'}${known}` : '';
  const name = `${noun}${sign}`;
  return { noun, name, short: `${merges ? 'MR' : 'PR'}${sign}`, title: `${name[0].toUpperCase()}${name.slice(1)}`, at: whereItIs(url, kind) };
}
