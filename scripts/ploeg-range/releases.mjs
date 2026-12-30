import { compareReleases } from '../../apps/unfold/src/ploeg-features.ts';

export { compareReleases };

const release = /^v?(\d+)\.(\d+)\.(\d+)(?:-rc\.(\d+))?$/;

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
