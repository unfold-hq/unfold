import type { FeatureId } from './features.ts';
import type { StillId } from './stills.ts';

interface AudienceFacts {
  /** The last part of the address, `/for/<id>`. */
  id: string;
  /** The picture of Unfold that answers this reader. */
  still: StillId;
  also: readonly [FeatureId, FeatureId, FeatureId];
}

/** Whom Unfold is for, with whoever we focus on first at the top; the copy lives in the dictionaries under `audiences.pages`. */
export const AUDIENCES = [
  {
    id: 'agency-owners',
    still: 'budget',
    also: ['results', 'refine', 'what-needs-you'],
  },
  {
    id: 'software-developers',
    still: 'in-your-editor',
    also: ['save-your-limit', 'steer', 'hand-off'],
  },
  {
    id: 'product-owners',
    still: 'refine',
    also: ['hand-off', 'what-needs-you', 'review'],
  },
  {
    id: 'decision-makers',
    still: 'results',
    also: ['budget', 'your-own-servers', 'switch-models'],
  },
  {
    id: 'sales',
    still: 'record',
    also: ['your-own-servers', 'refine', 'review'],
  },
] as const satisfies readonly AudienceFacts[];

export type Audience = (typeof AUDIENCES)[number];
export type AudienceId = Audience['id'];

export const audienceOf = (id: AudienceId): Audience => {
  const found = AUDIENCES.find((audience) => audience.id === id);
  if (!found) throw new Error(`There is no page for "${id}".`);
  return found;
};
