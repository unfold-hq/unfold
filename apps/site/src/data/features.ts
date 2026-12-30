import { DEMO_REPLAY_PATH, SOURCE_URL } from '../config/site.ts';

interface FeatureFacts {
  id: string;
  /** When its moment happens on the day that the index tells. */
  at: `${number}:${number}`;
  /** The demo page that shows it, without the hash sign. */
  demo?: string;
  /** The document that explains it, from the root of the repository. */
  guide?: string;
  also: readonly [string, string];
}

/** The pages about what Unfold does, in the order of the day that the index tells; the copy lives in the dictionaries under `features.pages`. */
export const FEATURES = [
  {
    id: 'budget',
    at: '08:45',
    demo: 'work/110',
    also: ['results', 'steer'],
  },
  {
    id: 'refine',
    at: '09:30',
    demo: 'refine/rf-0000000de300',
    also: ['hand-off', 'results'],
  },
  {
    id: 'hand-off',
    at: '10:15',
    demo: 'work/114',
    also: ['what-needs-you', 'refine'],
  },
  {
    id: 'results',
    at: '10:45',
    demo: 'agents/results',
    also: ['switch-models', 'budget'],
  },
  {
    id: 'what-needs-you',
    at: '11:30',
    demo: 'now',
    also: ['steer', 'in-your-editor'],
  },
  {
    id: 'in-your-editor',
    at: '13:10',
    guide: 'apps/unfold/extensions/vscode/README.md',
    also: ['what-needs-you', 'hand-off'],
  },
  {
    id: 'save-your-limit',
    at: '14:00',
    demo: 'agents/team',
    also: ['hand-off', 'switch-models'],
  },
  {
    id: 'steer',
    at: '14:40',
    demo: 'work/102',
    also: ['budget', 'what-needs-you'],
  },
  {
    id: 'review',
    at: '15:30',
    demo: 'work/105',
    also: ['record', 'steer'],
  },
  {
    id: 'your-own-servers',
    at: '16:15',
    guide: 'docs/concepts/how-agent-code-is-contained.md',
    also: ['record', 'budget'],
  },
  {
    id: 'record',
    at: '17:00',
    demo: 'activity',
    also: ['your-own-servers', 'review'],
  },
  {
    id: 'switch-models',
    at: '21:30',
    demo: 'agents/results',
    also: ['results', 'save-your-limit'],
  },
] as const satisfies readonly FeatureFacts[];

export type Feature = (typeof FEATURES)[number];
export type FeatureId = Feature['id'];

/** The moment at which the limit of the reader's subscription is gone. */
export const LIMIT_GONE: FeatureId = 'save-your-limit';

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
