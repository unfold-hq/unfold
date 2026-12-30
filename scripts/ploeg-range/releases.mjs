const release = /^v?(\d+)\.(\d+)\.(\d+)(?:-rc\.(\d+))?$/;

function order(version) {
  const [, major, minor, patch, candidate] = release.exec(version);
  return [Number(major), Number(minor), Number(patch), candidate === undefined ? Infinity : Number(candidate)];
}

export function compareReleases(left, right) {
  const [a, b] = [order(left), order(right)];
  const index = a.findIndex((part, at) => part !== b[at]);
  return index < 0 ? 0 : a[index] < b[index] ? -1 : 1;
}

export function releaseAt(goMod) {
  const version = /^\s*(?:require\s+)?github\.com\/ploeg-hq\/ploeg\s+v(\S+)/m.exec(goMod)?.[1];
  if (!version || !release.test(version)) throw new Error('go.mod requires no release of github.com/ploeg-hq/ploeg');
  return version;
}

export function publishedReleases(goListVersions) {
  return goListVersions.split(/\s+/).filter(version => release.test(version)).map(version => version.replace(/^v/, '')).sort(compareReleases);
}

/** The oldest and the pinned Ploeg, and with a list of published releases also the newest, and both sides of every release that brought a feature. */
export function releasesToCheck({ oldest, pinned, features, published }) {
  const inRange = published.filter(version => compareReleases(version, oldest) >= 0);
  const boundaries = features.flatMap(({ since }) => [inRange.findLast(version => compareReleases(version, since) < 0), inRange.find(version => compareReleases(version, since) >= 0)]);
  return [...new Set([oldest, pinned, ...boundaries, inRange.at(-1)].filter(Boolean))].sort(compareReleases);
}
