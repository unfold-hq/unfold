/** Where every release, with its commits, is listed. */
export const releasesUrl = 'https://github.com/unfold-hq/unfold/releases';

const versionPattern = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

function identifiers(text) {
  return text.split('.').map(part => /^\d+$/.test(part) ? Number(part) : part);
}

/**
 * Orders two semantic versions: negative when `a` is older, positive when newer, 0 when equal. A release candidate
 * comes before its release, and `rc.10` after `rc.9`. A version that is not semantic sorts before every other.
 */
export function compareVersions(a, b) {
  const left = versionPattern.exec(String(a ?? ''));
  const right = versionPattern.exec(String(b ?? ''));
  if (!left || !right) return (left ? 1 : 0) - (right ? 1 : 0);
  for (const index of [1, 2, 3]) { const difference = Number(left[index]) - Number(right[index]); if (difference) return difference; }
  if (!left[4] || !right[4]) return (left[4] ? -1 : 0) - (right[4] ? -1 : 0);
  const [x, y] = [identifiers(left[4]), identifiers(right[4])];
  for (let index = 0; index < Math.max(x.length, y.length); index++) {
    if (x[index] === undefined) return -1;
    if (y[index] === undefined) return 1;
    if (x[index] === y[index]) continue;
    if (typeof x[index] === 'number' && typeof y[index] === 'number') return x[index] - y[index];
    if (typeof x[index] === 'number') return -1;
    if (typeof y[index] === 'number') return 1;
    return x[index] < y[index] ? -1 : 1;
  }
  return 0;
}

/** The releases with notes that are newer than `seen` and not newer than the running version. None when `seen` is unknown. */
export function unseenReleases(changelog, seen) {
  if (!changelog || !seen) return [];
  return changelog.releases.filter(release => release.changes.length && compareVersions(release.version, seen) > 0 && compareVersions(release.version, changelog.version) <= 0);
}

/** Whether the unread releases hold a highlight, the only kind of note that opens What's new by itself. */
export function opensByItself(changelog, seen) {
  return unseenReleases(changelog, seen).some(release => release.changes.some(change => change.highlight));
}
