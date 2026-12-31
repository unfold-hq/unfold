import { pointsToDeliver } from '../../public/core/refine-scope.js';
import { pieceChars } from './refiner.ts';
import type { MaterialOrigin, Refinement, TookBefore } from './types.ts';

/** The model work a person waits minutes for. */
export type TimedKind = 'read' | 'write';
/** How much there is to do: what the prototype holds and what was said about it, which take a model very different times. */
export type WorkSize = { shown: number; said: number };
/** How long one whole reading or writing took, and over how much. */
export type WorkTime = WorkSize & { seconds: number };

const lastTimes = 3;

/** What there is to read from one origin, in characters. A picture or a PDF counts as one piece of text, because it is one question to the model. */
const toRead = ({ materials }: Refinement, origin: MaterialOrigin): number => materials.filter(material => material.origin === origin).reduce((sum, { kind, bytes }) => sum + (kind === 'text' ? bytes : Math.min(bytes, pieceChars)), 0);

const measures: Record<TimedKind, { of: (refinement: Refinement) => WorkSize; little: number }> = {
  read: { of: refinement => ({ shown: toRead(refinement, 'prototype'), said: toRead(refinement, 'context') }), little: 2 * pieceChars },
  write: { of: ({ essence }) => ({ shown: pointsToDeliver(essence).length, said: 0 }), little: 5 },
};

/** How much a Refinement gives to read, or to write Stories about. */
export const sizeOf = (kind: TimedKind, refinement: Refinement): WorkSize => measures[kind].of(refinement);

/** How long the last times took that had about as much to do, out of `times` with the newest first: neither twice as much nor half as much. Below a few pieces or points a difference says nothing. */
export function tookBefore(kind: TimedKind, refinement: Refinement, times: WorkTime[]): TookBefore | undefined {
  const { of, little } = measures[kind], size = of(refinement);
  if (!size.shown && !size.said) return undefined;
  const near = (one: number, other: number) => Math.max(one, other, little) <= 2 * Math.max(Math.min(one, other), little);
  const seconds = times.filter(({ shown, said }) => near(shown, size.shown) && near(said, size.said)).slice(0, lastTimes).map(time => time.seconds);
  return seconds.length ? { least: Math.min(...seconds), most: Math.max(...seconds), times: seconds.length } : undefined;
}
