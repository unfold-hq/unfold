import type { Release } from '../lib/releases.ts';

interface Generated {
  releases: Release[];
  image: string | null;
}

const generated = Object.values(
  import.meta.glob<Generated>('./generated/releases.json', { eager: true, import: 'default' }),
)[0];

/** The recent Unfold releases, newest first; empty in a build without the release tags. */
export const RELEASES: readonly Release[] = generated?.releases ?? [];

/** The Unfold release this build of the site shows. */
export const CURRENT = RELEASES[0];

/** The newest version whose container image can be pulled; a release build asks the registry. */
export const IMAGE_VERSION = generated?.image ?? undefined;
