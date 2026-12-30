import type { FeatureId } from './features.ts';
import taken from './stills.json' with { type: 'json' };

/** Every page but the one that lets you pick a task and shows its course instead. */
export type StillId = Exclude<FeatureId, 'hand-off'>;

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
