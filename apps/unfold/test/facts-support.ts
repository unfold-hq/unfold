import { readFileSync } from 'node:fs';

type Json = Record<string, any>;

/** A fresh copy of the facts document Ploeg sends for one merged Work Item, with `extra` over its top level. */
export function deliveryFacts(extra: Json = {}): Json {
  return { ...JSON.parse(readFileSync(new URL('./fixtures/delivery-facts.json', import.meta.url), 'utf8')) as Json, ...extra };
}
