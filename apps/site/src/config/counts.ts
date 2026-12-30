/** Where a page says what happened, on the site's own Worker. */
export const COUNT_PATH = '/api/count';

export const COUNT_RETENTION_MONTHS = 24;

/** What somebody can do on a page that is counted, besides opening it. */
export const STEPS = ['give', 'drawing', 'film', 'demo', 'download'] as const;

export type Step = (typeof STEPS)[number];

const SITES = {
  linkedin: /(^|\.)(linkedin\.com|lnkd\.in)$|^com\.linkedin\.android$/,
  gemini: /^gemini\.google\.com$/,
  google: /(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$|^com\.google\.android\.googlequicksearchbox$/,
  bing: /(^|\.)bing\.com$/,
  duckduckgo: /(^|\.)duckduckgo\.com$/,
  ecosia: /(^|\.)ecosia\.org$/,
  chatgpt: /^(chatgpt\.com|chat\.openai\.com)$/,
  claude: /(^|\.)claude\.ai$/,
  perplexity: /(^|\.)perplexity\.ai$/,
  copilot: /^copilot\.microsoft\.com$/,
  github: /(^|\.)github\.com$/,
  hackernews: /^news\.ycombinator\.com$/,
  reddit: /(^|\.)reddit\.com$/,
  x: /(^|\.)(x\.com|twitter\.com)$|^t\.co$/,
  bluesky: /^(bsky\.app|go\.bsky\.app)$/,
  youtube: /(^|\.)youtube\.com$/,
  docs: /^docs\.unfoldhq\.dev$/,
} as const;

/** Where an arrival can come from: a site on this list, `other` for any other site, or `direct` when the browser names none. */
export const SOURCES = [...(Object.keys(SITES) as (keyof typeof SITES)[]), 'other', 'direct'];

export type Source = keyof typeof SITES | 'other' | 'direct';

/** The name an arrival is counted under, or nothing when somebody came from another page of this site. */
export function sourceOf(referrer: string, ownHost: string): Source | undefined {
  if (!URL.canParse(referrer)) return 'direct';
  const { hostname } = new URL(referrer);
  if (hostname === ownHost) return undefined;
  for (const [name, pattern] of Object.entries(SITES))
    if (pattern.test(hostname)) return name as keyof typeof SITES;
  return 'other';
}
