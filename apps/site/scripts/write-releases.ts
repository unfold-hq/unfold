import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { resolveReleases } from '../../unfold/scripts/changelog.ts';
import { readFragments } from '../../unfold/src/changelog.ts';
import { DOCKER_IMAGE } from '../src/config/site.ts';
import { firstPublished, recentReleases } from '../src/lib/releases.ts';

const PUBLICATION_ATTEMPTS = 20;

const required = process.argv.includes('--required');
const output = new URL('../src/data/generated/releases.json', import.meta.url);
const fragments = readFragments(fileURLToPath(new URL('../../unfold/changes', import.meta.url)));
const released = resolveReleases().releases;
const releases = recentReleases(released, fragments);
const [newest] = releases;

const stop = (reason: string): never => {
  process.stderr.write(`${reason}\n`);
  process.exit(1);
};

/** Whether anybody can pull this version's image, asked from the registry without an account. */
async function registry(image: string): Promise<(version: string) => Promise<boolean>> {
  const [host = '', ...path] = image.split('/');
  const repository = path.join('/');
  const grant = await fetch(`https://${host}/token?scope=repository:${repository}:pull`);
  if (!grant.ok) return stop(`${host} answered ${grant.status} when asked to read ${repository}.`);
  const { token } = (await grant.json()) as { token: string };
  return async (version) => {
    const manifest = await fetch(`https://${host}/v2/${repository}/manifests/${version}`, {
      method: 'HEAD',
      headers: {
        authorization: `Bearer ${token}`,
        accept:
          'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json',
      },
    });
    if (manifest.ok) return true;
    if (manifest.status === 404) return false;
    return stop(`${host} answered ${manifest.status} for ${repository}:${version}.`);
  };
}

if (!newest && required)
  stop(
    'No Unfold release tag is reachable from this commit, so the site cannot name the version it shows. Fetch the tags (git fetch --tags --unshallow) and build again.',
  );

const versions = released.map(({ version }) => version);
const image = required
  ? await firstPublished(versions.slice(0, PUBLICATION_ATTEMPTS), await registry(DOCKER_IMAGE))
  : versions[0];
if (!image && required)
  stop(`None of the last ${PUBLICATION_ATTEMPTS} releases has an image at ${DOCKER_IMAGE}.`);

await mkdir(new URL('.', output), { recursive: true });
await writeFile(output, `${JSON.stringify({ releases, image: image ?? null }, null, 2)}\n`);
process.stdout.write(
  newest
    ? `releases: Unfold ${newest.version} is the newest of ${releases.length} releases with something new; the command names ${image}.\n`
    : 'releases: no Unfold release tag here; the site shows no version and no news.\n',
);
