import type { en } from '../i18n/en.ts';

type WindowId = keyof typeof en.scenes.windows.list;

interface Window {
  id: WindowId;
  /** Whether the reader does this work with agents of their own, or gave it away. */
  side: 'you' | 'agents';
  waits?: true;
}

/** The six made-up windows on the desktop page, in the order in which the app lists them. */
export const WINDOWS: readonly Window[] = [
  { id: 'refund', side: 'you', waits: true },
  { id: 'checkout', side: 'you' },
  { id: 'invoices', side: 'you' },
  { id: 'rounding', side: 'agents', waits: true },
  { id: 'export', side: 'agents', waits: true },
  { id: 'delivery', side: 'agents' },
];

export const SIDES = ['you', 'agents'] as const;
