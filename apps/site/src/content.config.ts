import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

import { FEATURES, type FeatureId } from './data/features.ts';

const featureIds = FEATURES.map(({ id }) => id) as [FeatureId, ...FeatureId[]];

const articles = defineCollection({
  loader: glob({ base: './src/content/articles', pattern: '{en,nl}/*.md' }),
  schema: z.strictObject({
    title: z.string().min(1),
    description: z.string().min(1).max(200),
    published: z.coerce.date(),
    updated: z.coerce.date().optional(),
    moment: z.enum(featureIds).optional(),
    counted: z
      .strictObject({
        hit: z.int().min(0),
        of: z.int().positive(),
        caption: z.string().min(1),
      })
      .optional(),
  }),
});

export const collections = { articles };
