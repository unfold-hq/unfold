import { openInAppName } from '../public/core/open-in.js';

type Cockpit = { opens?: RegExp };

/** The apps people run their own agents in that a session can name, each with the addresses that open a session there. */
const cockpits = {
  't3-code': { opens: /^https:\/\/app\.t3\.codes\/threads\/[A-Za-z0-9_%-]{1,200}\/[A-Za-z0-9_%-]{1,200}$/ },
  orca: {},
} as const satisfies Record<string, Cockpit>;

export type CockpitApp = keyof typeof cockpits;
/** The cockpit a Linked Session runs in: its app and, when the app has one, the address that opens the session there. */
export type SessionCockpit = { app: CockpitApp; url: string };
/** A {@link SessionCockpit} with the name people know the app by. */
export type PresentedCockpit = SessionCockpit & { name: string };

/** Reads the cockpit a hook reported. An app Unfold does not know is no cockpit, and an address of another site is dropped. */
export function reportedCockpit(value: unknown): SessionCockpit | null {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  if (typeof raw.app !== 'string' || !Object.hasOwn(cockpits, raw.app)) return null;
  const app = raw.app as CockpitApp;
  const { opens }: Cockpit = cockpits[app];
  return { app, url: typeof raw.url === 'string' && opens?.test(raw.url) ? raw.url : '' };
}

/** The cockpit as `mine` tells: only the session's owner can open it, so nobody else gets its address. */
export function presentedCockpit(cockpit: SessionCockpit, mine: boolean): PresentedCockpit {
  return { app: cockpit.app, name: openInAppName(cockpit.app), url: mine ? cockpit.url : '' };
}
