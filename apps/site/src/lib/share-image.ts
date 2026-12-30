import type { Locale } from '../i18n/config.ts';

export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 } as const;

export function shareImagePath(locale: Locale): string {
  return `/media/share-${locale}.png`;
}

export interface ShareImageSource {
  title: string;
  text: string;
  brandCss: string;
  geometry: string;
  script: string;
}

export async function shareImageDigest(source: ShareImageSource): Promise<string> {
  const bytes = new TextEncoder().encode(
    JSON.stringify([source.title, source.text, source.brandCss, source.geometry, source.script]),
  );
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
