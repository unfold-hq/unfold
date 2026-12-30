export const LOCAL_SITE_URL = 'http://localhost:4321';

export function resolveSiteUrl(configured: string | undefined): string {
  const value = configured?.trim();
  if (!value) return LOCAL_SITE_URL;
  const url = new URL(value);
  if (url.origin !== value)
    throw new Error(`UNFOLD_SITE_URL must be an origin without a path or trailing slash: ${value}`);
  return url.origin;
}

export const SITE_URL = resolveSiteUrl(process.env['UNFOLD_SITE_URL']);

const PLATFORM_HOST_SUFFIXES = ['.workers.dev', '.pages.dev'];
const LOCAL_HOSTS = ['localhost', '127.0.0.1'];
const NON_PUBLIC_HOST_PREFIXES = ['staging.'];

export function isIndexable(siteUrl: string): boolean {
  const { hostname } = new URL(siteUrl);
  if (LOCAL_HOSTS.includes(hostname)) return false;
  if (NON_PUBLIC_HOST_PREFIXES.some((prefix) => hostname.startsWith(prefix))) return false;
  return !PLATFORM_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix));
}

export const SITE_INDEXABLE = isIndexable(SITE_URL);
export const SITE_NAME = 'Unfold';

export const SOURCE_URL = 'https://github.com/unfold-hq/unfold';
export const RELEASES_URL = `${SOURCE_URL}/releases`;
export const LICENSE_URL = `${SOURCE_URL}/blob/development/LICENSE`;
/** What Unfold Desktop's newest public version is and where its installers are; each release replaces it. */
export const DESKTOP_RELEASE_URL = 'https://unfoldhq.dev/desktop/download/release.json';
export const DOCS_URL = 'https://docs.unfoldhq.dev/';
export const SELF_HOST_GUIDE_URL = `${SOURCE_URL}/blob/development/docs/get-started/self-host.md`;
export const DOCKER_IMAGE = 'ghcr.io/unfold-hq/unfold';
export const LOCAL_DEMO_URL = 'http://127.0.0.1:4080';
export const LICENSE_ID = 'Apache-2.0';

export const PRIVACY_VERSION = '2026-12-31';
export const SIGNUP_RETENTION_MONTHS = 24;
export const CONTROLLER = {
  name: 'WebGrip',
  person: 'Ryan Grippeling',
  city: 'Enschede',
  kvk: '75281120',
  email: 'privacy@unfoldhq.dev',
} as const;
export const DEMO_REPLAY_PATH = '/demo/';
export const DEMO_PRACTICE_PATH = `${DEMO_REPLAY_PATH}#practice`;
