import type { FeatureId } from './features.ts';
import taken from './stills.json' with { type: 'json' };

/** Pages that prove themselves without a picture of Unfold: one lets you pick a task, the other draws the boundary. */
type WithoutStill = 'hand-off' | 'your-own-servers';

export type StillId = Exclude<FeatureId, WithoutStill>;

/** The stills that `scripts/stills.ts` takes in Unfold's demo; the editor's is a picture of a real VS Code. */
export type DemoStillId = Exclude<StillId, 'in-your-editor'>;

export interface Size {
  width: number;
  height: number;
}

export interface Still {
  wide: Size;
  narrow?: Size;
}

export const STILLS: Readonly<Record<StillId, Still>> = taken.stills;
