import type { DesktopRelease } from '../lib/desktop-release.ts';

/** The newest public version of Unfold Desktop; nothing as long as there is none. */
export const DESKTOP_RELEASE =
  Object.values(
    import.meta.glob<DesktopRelease | null>('./generated/desktop-release.json', {
      eager: true,
      import: 'default',
    }),
  )[0] ?? undefined;
