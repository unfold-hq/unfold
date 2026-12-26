import { storyKinds, storySizes, type StoryKind, type StorySize } from '../refinement/types.ts';

/** One finished piece of work an agency measures itself on: what a person expected and what it took, in hours. */
export type FinishedWork = { title: string; kind: StoryKind; size: StorySize | null; group: string; startedAt: string; finishedAt?: string | null; estimated: number; spent: number };
/** A finished piece of work shown next to a Story, so a person can see why its hours are what they are. */
export type Comparable = { title: string; kind: StoryKind; estimated: number; spent: number };
/** How far off one way of estimating was. `shared` is the error a whole project has in common, `perStory` the error each Story adds; both are standard deviations of the logarithm of spent over expected hours. */
export type Spread = { shared: number; perStory: number };
/** Work around building, such as project management and testing with the client, as a share of the building hours. */
export type Surcharge = { name: string; share: number; spread: number };
/** What an agency's own finished work says about its next estimate. A Story takes the hours of its kind, `times` what its size does to them. An agency keeps this private; Unfold ships no figures. */
export type Calibration = {
  measuredAt: string; pieces: number;
  kinds: Record<StoryKind, { hours: number; pieces: number }>;
  sizes: Record<StorySize, { times: number; pieces: number }>;
  byHistory: Spread; byPerson: Spread & { ratio: number };
  perCriterion: { hours: number; pieces: number } | null;
  surcharges: Surcharge[]; comparables: Comparable[];
};
/** How the way of estimating did on finished work it had not seen: of `tries` groups of Stories, how many ended inside the range, the middle error, and per group what it took over what was expected. */
export type Proof = { tries: number; inside: number; middleError: number; ratios?: number[] };
/** How many building hours a week earlier projects got, with the spread between them as a standard deviation of the logarithm. */
export type Pace = { hoursPerWeek: number; spread: number; projects: number };

/** The share of comparable projects a range is meant to hold, and how many standard deviations that is. */
export const rangeHolds = { share: 0.8, deviations: 1.2816 } as const;
/** How much finished work a measurement needs before it says anything. The hours of a kind lean on all work as if there were `kindWeight` average pieces more, so a kind with a few pieces already counts and none jumps on one more. */
export const calibrationNeeds = { pieces: 60, perKind: 15, kindWeight: 5, others: 40, batches: [10, 20, 40], pacePieces: 10, paceProjects: 3 } as const;

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const mean = (values: readonly number[]) => sum(values) / values.length;
const middle = (values: readonly number[]) => {
  const sorted = [...values].sort((left, right) => left - right);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2;
};
const ratioOf = (work: readonly FinishedWork[]) => sum(work.map(piece => piece.spent)) / sum(work.map(piece => piece.estimated));

/** The share of the total that sits in single large pieces: 1 for one piece, 1/n for n equal ones. */
export const concentration = (hours: readonly number[]) => sum(hours.map(value => value ** 2)) / sum(hours) ** 2;

function kindHours(work: readonly FinishedWork[]): Calibration['kinds'] {
  const overall = mean(work.map(piece => piece.spent));
  return Object.fromEntries(storyKinds.map(kind => {
    const own = work.filter(piece => piece.kind === kind);
    return [kind, { hours: (sum(own.map(piece => piece.spent)) + calibrationNeeds.kindWeight * overall) / (own.length + calibrationNeeds.kindWeight), pieces: own.length }];
  })) as Calibration['kinds'];
}

function sizeTimes(work: readonly FinishedWork[], kinds: Calibration['kinds']): Calibration['sizes'] {
  const sized = work.filter(piece => piece.size !== null);
  return Object.fromEntries(storySizes.map(size => {
    const own = sized.filter(piece => piece.size === size);
    const times = own.length >= calibrationNeeds.perKind ? sum(own.map(piece => piece.spent)) / sum(own.map(piece => kinds[piece.kind].hours)) : 1;
    return [size, { times, pieces: own.length }];
  })) as Calibration['sizes'];
}

/** The hours finished work gives a Story of this kind and size. */
export const usualHours = (calibration: Pick<Calibration, 'kinds' | 'sizes'>, kind: StoryKind, size: StorySize) => calibration.kinds[kind].hours * calibration.sizes[size].times;

type Try = { error: number; concentration: number; size: number };

function tries(work: readonly FinishedWork[], expect: (others: readonly FinishedWork[]) => (piece: FinishedWork) => number): Try[] {
  const found: Try[] = [];
  for (const group of new Set(work.map(piece => piece.group))) {
    const others = work.filter(piece => piece.group !== group);
    if (others.length < calibrationNeeds.others) continue;
    const hoursOf = expect(others);
    const own = work.filter(piece => piece.group === group).sort((left, right) => left.startedAt.localeCompare(right.startedAt));
    for (const size of calibrationNeeds.batches) for (let at = 0; at + size <= own.length; at += size) {
      const batch = own.slice(at, at + size);
      const hours = batch.map(hoursOf);
      found.push({ error: Math.log(sum(batch.map(piece => piece.spent)) / sum(hours)), concentration: concentration(hours), size });
    }
  }
  return found;
}

function spreadOf(found: readonly Try[]): Spread {
  const x = mean(found.map(one => one.concentration)), y = mean(found.map(one => one.error ** 2));
  const across = sum(found.map(one => (one.concentration - x) ** 2));
  const slope = across ? sum(found.map(one => (one.concentration - x) * (one.error ** 2 - y))) / across : 0;
  const perStory = Math.max(0, slope);
  return { shared: Math.sqrt(Math.max(0, y - perStory * x)), perStory: Math.sqrt(perStory) };
}

function proofOf(found: readonly Try[], spread: Spread): Proof {
  const largest = found.filter(one => one.size === Math.max(...found.map(each => each.size)));
  const inside = largest.filter(one => Math.abs(one.error) <= rangeHolds.deviations * Math.hypot(spread.shared, spread.perStory * Math.sqrt(one.concentration)));
  return { tries: largest.length, inside: inside.length, middleError: middle(largest.map(one => Math.abs(1 - Math.exp(-one.error)))), ratios: largest.map(one => Math.exp(one.error)) };
}

/** The building hours a week earlier projects got, from the first to the last piece they finished. Null when too few projects say when their work finished. */
export function measurePace(work: readonly FinishedWork[]): Pace | null {
  const paces = [...new Set(work.map(piece => piece.group))].flatMap(group => {
    const days = work.filter(piece => piece.group === group && piece.spent > 0).flatMap(piece => { const day = Date.parse(piece.finishedAt ?? ''); return Number.isNaN(day) ? [] : [{ day, spent: piece.spent }]; });
    const weeks = (Math.max(...days.map(one => one.day)) - Math.min(...days.map(one => one.day))) / (7 * 86_400_000);
    return days.length >= calibrationNeeds.pacePieces && weeks >= 1 ? [sum(days.map(one => one.spent)) / weeks] : [];
  });
  if (paces.length < calibrationNeeds.paceProjects) return null;
  const hoursPerWeek = middle(paces);
  return { hoursPerWeek, spread: Math.sqrt(mean(paces.map(pace => Math.log(pace / hoursPerWeek) ** 2))), projects: paces.length };
}

/**
 * Measures an agency's finished work. Every group, such as a client, is estimated only from the work of
 * other groups, so the proof says how a project the agency did not know yet would have gone.
 */
export function measure(work: readonly FinishedWork[], measuredAt: string, comparables: readonly Comparable[] = []): { calibration: Calibration; proof: { byHistory: Proof; byPerson: Proof }; pace: Pace | null } {
  const usable = work.filter(piece => piece.estimated > 0 && piece.spent > 0);
  if (usable.length < calibrationNeeds.pieces) throw new Error(`Measuring needs at least ${calibrationNeeds.pieces} finished pieces of work with estimated and spent hours, and there are ${usable.length}`);
  const byHistoryTries = tries(usable, others => {
    const kinds = kindHours(others), known = { kinds, sizes: sizeTimes(others, kinds) };
    return piece => usualHours(known, piece.kind, piece.size ?? 'normal');
  });
  const byPersonTries = tries(usable, others => { const ratio = ratioOf(others); return piece => piece.estimated * ratio; });
  if (!byHistoryTries.length) throw new Error('Measuring needs at least two groups of finished work, such as two clients');
  const kinds = kindHours(usable), byHistory = spreadOf(byHistoryTries), byPerson = spreadOf(byPersonTries);
  return {
    calibration: { measuredAt, pieces: usable.length, kinds, sizes: sizeTimes(usable, kinds), byHistory, byPerson: { ...byPerson, ratio: ratioOf(usable) }, perCriterion: null, surcharges: [], comparables: [...comparables] },
    proof: { byHistory: proofOf(byHistoryTries, byHistory), byPerson: proofOf(byPersonTries, byPerson) },
    pace: measurePace(work),
  };
}

const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
function number(value: unknown, name: string, positive = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || (positive && value === 0)) throw new Error(`${name} must be a number ${positive ? 'above' : 'of at least'} 0`);
  return value;
}
function text(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${name} must be text`);
  return value;
}
function block(value: unknown, name: string): Record<string, unknown> {
  if (!record(value)) throw new Error(`${name} must be an object`);
  return value;
}
function list(value: unknown, name: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${name} must be a list`);
  return value;
}
function storyKind(value: unknown, name: string): StoryKind {
  if (!storyKinds.includes(value as StoryKind)) throw new Error(`${name} must be one of ${storyKinds.join(', ')}`);
  return value as StoryKind;
}
const spread = (value: Record<string, unknown>, name: string): Spread => ({ shared: number(value.shared, `${name}.shared`), perStory: number(value.perStory, `${name}.perStory`) });

/** Reads a calibration an agency saved, and refuses one that misses a figure instead of filling it in. */
export function readCalibration(raw: unknown): Calibration {
  const value = block(raw, 'calibration'), kinds = block(value.kinds, 'kinds'), sizes = block(value.sizes, 'sizes'), person = block(value.byPerson, 'byPerson');
  const criterion = value.perCriterion === null ? null : block(value.perCriterion, 'perCriterion');
  return {
    measuredAt: text(value.measuredAt, 'measuredAt'), pieces: number(value.pieces, 'pieces'),
    kinds: Object.fromEntries(storyKinds.map(kind => {
      const one = block(kinds[kind], `kinds.${kind}`);
      return [kind, { hours: number(one.hours, `kinds.${kind}.hours`, true), pieces: number(one.pieces, `kinds.${kind}.pieces`) }];
    })) as Calibration['kinds'],
    sizes: Object.fromEntries(storySizes.map(size => {
      const one = block(sizes[size], `sizes.${size}`);
      return [size, { times: number(one.times, `sizes.${size}.times`, true), pieces: number(one.pieces, `sizes.${size}.pieces`) }];
    })) as Calibration['sizes'],
    byHistory: spread(block(value.byHistory, 'byHistory'), 'byHistory'),
    byPerson: { ...spread(person, 'byPerson'), ratio: number(person.ratio, 'byPerson.ratio', true) },
    perCriterion: criterion && { hours: number(criterion.hours, 'perCriterion.hours', true), pieces: number(criterion.pieces, 'perCriterion.pieces') },
    surcharges: list(value.surcharges, 'surcharges').map((raw, at) => {
      const one = block(raw, `surcharges[${at}]`);
      return { name: text(one.name, `surcharges[${at}].name`), share: number(one.share, `surcharges[${at}].share`), spread: number(one.spread, `surcharges[${at}].spread`) };
    }),
    comparables: list(value.comparables, 'comparables').map((raw, at) => {
      const one = block(raw, `comparables[${at}]`), name = `comparables[${at}]`;
      return { title: text(one.title, `${name}.title`), kind: storyKind(one.kind, `${name}.kind`), estimated: number(one.estimated, `${name}.estimated`), spent: number(one.spent, `${name}.spent`, true) };
    }),
  };
}

/** Reads finished work somebody sent, and names the first piece that is not usable. */
export function readFinishedWork(raw: unknown): FinishedWork[] {
  return list(raw, 'work').map((entry, at) => {
    const name = `work[${at}]`, one = block(entry, name);
    if (one.size !== undefined && one.size !== null && !storySizes.includes(one.size as StorySize)) throw new Error(`${name}.size must be one of ${storySizes.join(', ')}`);
    return { title: text(one.title, `${name}.title`), kind: storyKind(one.kind, `${name}.kind`), size: (one.size ?? null) as StorySize | null, group: text(one.group, `${name}.group`), startedAt: text(one.startedAt, `${name}.startedAt`), finishedAt: one.finishedAt === undefined || one.finishedAt === null ? null : text(one.finishedAt, `${name}.finishedAt`), estimated: number(one.estimated, `${name}.estimated`), spent: number(one.spent, `${name}.spent`) };
  });
}

/** Reads how a way of estimating did, for a calibration that was measured elsewhere. */
export function readProof(raw: unknown): { byHistory: Proof; byPerson: Proof } {
  const value = block(raw, 'proof');
  const one = (name: 'byHistory' | 'byPerson'): Proof => {
    const found = block(value[name], `proof.${name}`), tries = number(found.tries, `proof.${name}.tries`, true), inside = number(found.inside, `proof.${name}.inside`);
    if (inside > tries) throw new Error(`proof.${name}.inside must be at most the number of tries`);
    const ratios = found.ratios === undefined ? undefined : list(found.ratios, `proof.${name}.ratios`).map((ratio, at) => number(ratio, `proof.${name}.ratios[${at}]`, true));
    if (ratios && ratios.length !== tries) throw new Error(`proof.${name}.ratios must hold one figure for each try`);
    return { tries, inside, middleError: number(found.middleError, `proof.${name}.middleError`), ...(ratios && { ratios }) };
  };
  return { byHistory: one('byHistory'), byPerson: one('byPerson') };
}

/** Reads the pace of earlier projects, for one that was measured elsewhere. */
export function readPace(raw: unknown): Pace {
  const value = block(raw, 'pace');
  return { hoursPerWeek: number(value.hoursPerWeek, 'pace.hoursPerWeek', true), spread: number(value.spread, 'pace.spread'), projects: number(value.projects, 'pace.projects', true) };
}
