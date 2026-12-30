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
export const DEMO_GUIDE_URL = `${SOURCE_URL}/blob/development/docs/get-started/evaluate.md`;
export const CAPABILITY_MATRIX_URL = `${SOURCE_URL}/blob/development/docs/reference/capability-matrix.md`;
export const LICENSE_URL = `${SOURCE_URL}/blob/development/LICENSE`;
export const DOCS_URL = 'https://docs.unfoldhq.dev/';
export const SELF_HOST_GUIDE_URL = `${SOURCE_URL}/blob/development/docs/how-to/self-host-the-whole-stack.md`;
export const UNFOLD_AT_A_GLANCE_URL = `${SOURCE_URL}/blob/development/apps/unfold/docs/product/at-a-glance.md`;
export const UNFOLD_FEATURES_URL = `${SOURCE_URL}/blob/development/apps/unfold/docs/features.md`;
export const INTEGRATION_RULES_URL = `${SOURCE_URL}/blob/development/docs/adr/adr-0050-unfold-integrates-through-open-standards-and-registries-and-never-locks-a-customer-in.md`;
export const PORTS_DECISION_URL = `${SOURCE_URL}/blob/development/apps/unfold/docs/adrs/0063-unfold-reaches-ploeg-and-trackers-through-ports-with-interchangeable-adapters.md`;
export const PLOEG_SOURCE_URL = 'https://github.com/ploeg-hq/ploeg';
const PLOEG_DOCS = `${PLOEG_SOURCE_URL}/blob/development/docs`;
export const PLOEG_AT_A_GLANCE_URL = `${PLOEG_DOCS}/at-a-glance.md`;
export const PLOEG_SUPPORT_MATRIX_URL = `${PLOEG_DOCS}/reference/support-matrix.md`;
export const PLOEG_QUICKSTART_URL = `${PLOEG_DOCS}/quickstart.md`;
export const PLOEG_VERIFY_RELEASE_URL = `${PLOEG_DOCS}/ops/verify-a-release.md`;
export const LICENSE_ID = 'Apache-2.0';

export const PRIVACY_VERSION = '2026-11-16';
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
