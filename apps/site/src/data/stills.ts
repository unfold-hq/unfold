import type { FeatureId } from './features.ts';
import taken from './stills.json' with { type: 'json' };

/** Pages that prove themselves without a picture of Unfold: one lets you pick a task, the other draws the boundary. */
type WithoutStill = 'hand-off' | 'your-own-servers';

export type StillId = Exclude<FeatureId, WithoutStill>;

/** The stills that `scripts/stills.ts` takes in Unfold's demo; the editor's is a picture of a real VS Code. */
export type DemoStillId = Exclude<StillId, 'in-your-editor'>;

export type Theme = 'light' | 'dark';
export type StillSize = 'wide' | 'narrow';

export interface Size {
  width: number;
  height: number;
}

export interface Still {
  wide: Size;
  narrow?: Size;
}

export const STILLS: Readonly<Record<StillId, Still>> = taken.stills;

/** The editor has one picture for both themes, because VS Code itself is dark. */
export function themesOf(id: StillId): readonly Theme[] {
  return id === 'in-your-editor' ? ['dark'] : ['light', 'dark'];
}

export function stillFile(id: string, theme: Theme, size: StillSize): string {
  return `${id}-${theme}${size === 'narrow' ? '-narrow' : ''}.avif`;
}
