import { DEMO_REPLAY_PATH, SOURCE_URL } from '../config/site.ts';

/** Who recognises a page first; the index shows the pages in these groups. */
export type FeatureGroup = 'building' | 'leading' | 'answering';

interface FeatureFacts {
  id: string;
  group: FeatureGroup;
  /** The demo page that shows it, without the hash sign. */
  demo?: string;
  /** The document that explains it, from the root of the repository. */
  guide?: string;
  also: readonly [string, string];
}

/** The pages about what Unfold does, in the order the index shows them; the copy lives in the dictionaries under `features.pages`. */
export const FEATURES = [
  {
    id: 'save-your-limit',
    group: 'building',
    demo: 'agents/team',
    also: ['hand-off', 'switch-models'],
  },
  {
    id: 'hand-off',
    group: 'building',
    demo: 'work/114',
    also: ['what-needs-you', 'budget'],
  },
  {
    id: 'what-needs-you',
    group: 'building',
    demo: 'now',
    also: ['steer', 'in-your-editor'],
  },
  {
    id: 'steer',
    group: 'building',
    demo: 'work/102',
    also: ['budget', 'what-needs-you'],
  },
  {
    id: 'review',
    group: 'building',
    demo: 'work/105',
    also: ['record', 'steer'],
  },
  {
    id: 'in-your-editor',
    group: 'building',
    guide: 'apps/unfold/extensions/vscode/README.md',
    also: ['what-needs-you', 'hand-off'],
  },
  {
    id: 'budget',
    group: 'leading',
    demo: 'work/110',
    also: ['results', 'steer'],
  },
  {
    id: 'results',
    group: 'leading',
    demo: 'agents/results',
    also: ['switch-models', 'budget'],
  },
  {
    id: 'switch-models',
    group: 'leading',
    demo: 'agents/results',
    also: ['results', 'save-your-limit'],
  },
  {
    id: 'refine',
    group: 'leading',
    demo: 'refine/rf-0000000de300',
    also: ['hand-off', 'results'],
  },
  {
    id: 'your-own-servers',
    group: 'answering',
    guide: 'docs/concepts/how-agent-code-is-contained.md',
    also: ['record', 'budget'],
  },
  {
    id: 'record',
    group: 'answering',
    demo: 'activity',
    also: ['your-own-servers', 'review'],
  },
] as const satisfies readonly FeatureFacts[];

export type Feature = (typeof FEATURES)[number];
export type FeatureId = Feature['id'];

export const FEATURE_GROUPS: readonly FeatureGroup[] = ['building', 'leading', 'answering'];

/** The four moments the home page shows under the sign-up form. */
export const RECOGNISED: readonly FeatureId[] = [
  'steer',
  'budget',
  'switch-models',
  'your-own-servers',
];

export const featureOf = (id: FeatureId): Feature => {
  const found = FEATURES.find((feature) => feature.id === id);
  if (!found) throw new Error(`There is no page about "${id}".`);
  return found;
};

/** Where somebody sees the feature for themselves: in the demo, or else in the guide. */
export const proofOf = (feature: FeatureFacts): { href: string; kind: 'demo' | 'guide' } =>
  feature.demo === undefined
    ? { href: `${SOURCE_URL}/blob/development/${feature.guide ?? ''}`, kind: 'guide' }
    : { href: `${DEMO_REPLAY_PATH}#${feature.demo}`, kind: 'demo' };
