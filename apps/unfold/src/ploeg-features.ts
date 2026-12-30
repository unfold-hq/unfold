import { readFileSync } from 'node:fs';

/** A call to Ploeg's operator API, and with `sends` only when its body carries what that object shows. */
type PloegFeatureUse = { call: string; sends?: Record<string, unknown> };
/** What Unfold can do only with a Ploeg of release `since` or later. `scripts/ploeg-range.mjs` checks the list against released Ploegs (system ADR-0074). */
export type PloegFeature = { id: string; name: string; since: string; uses: PloegFeatureUse[] };

export const ploegFeatures = (JSON.parse(readFileSync(new URL('./ploeg-features.json', import.meta.url), 'utf8')) as { features: PloegFeature[] }).features;

const releasePattern = /^v?(\d+)\.(\d+)\.(\d+)(?:-rc\.(\d+))?$/;

/** Whether `version` is a Ploeg release, which a development build is not. */
export const isPloegRelease = (version: string): boolean => releasePattern.test(version);

function order(version: string): number[] {
  const [, major, minor, patch, candidate] = releasePattern.exec(version) ?? [];
  return [Number(major), Number(minor), Number(patch), candidate === undefined ? Infinity : Number(candidate)];
}

/** Compares two Ploeg releases such as `0.2.0` and `0.2.0-rc.108`: negative when `left` is older. A release is newer than its candidates. */
export function compareReleases(left: string, right: string): number {
  const [a, b] = [order(left), order(right)];
  const index = a.findIndex((part, at) => part !== b[at]);
  return index < 0 ? 0 : a[index]! < b[index]! ? -1 : 1;
}

/** What a Ploeg of `release` cannot do for Unfold yet. */
export const featuresAfter = (release: string): PloegFeature[] => ploegFeatures.filter(feature => compareReleases(release, feature.since) < 0);

const isCall = (call: string, method: string, path: string): boolean => {
  const [named, template] = call.split(' ') as [string, string];
  const [parts, asked] = [template.split('/'), path.split('?')[0]!.split('/')];
  return named === method && parts.length === asked.length && parts.every((part, index) => part.startsWith('{') || part === asked[index]);
};

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function carries(body: unknown, shape: unknown): boolean {
  if (Array.isArray(shape)) return Array.isArray(body) && body.some(entry => carries(entry, shape[0]));
  if (isRecord(shape)) return isRecord(body) && Object.entries(shape).every(([key, value]) => body[key] !== undefined && carries(body[key], value));
  return true;
}

/** The feature a request body uses that a Ploeg of `release` would refuse as an unknown field, or undefined when it may be sent. */
export function featureTooNew(release: string, method: string, path: string, body: unknown): PloegFeature | undefined {
  return featuresAfter(release).find(feature => feature.uses.some(use => use.sends && isCall(use.call, method, path) && carries(body, use.sends)));
}
