import { unsettled } from '../refinement/sheet.ts';
import type { SheetStory, StoryKind, StorySheet } from '../refinement/types.ts';
import { rangeHolds, usualHours, type Calibration, type Comparable } from './calibration.ts';

/** A low, expected and high figure. Of ten comparable projects, about eight are meant to end between low and high. */
export type Range = { low: number; expected: number; high: number };
/** Hours a person gave a Story, for the version of its text they read. */
export type GivenHours = { hours: number; version: number; by: string };
/** What the agency decides about money and what a person decided about the Stories. Nothing here has a default figure. */
export type Terms = {
  rateCents: number; roundToCents: number; fixed: { name: string; hours: number }[];
  budgetCents: number | null; given: Record<string, GivenHours>; dropped: string[]; excludes: string[];
};
/** Why a Story has its hours. `outdated` means a person gave hours for an earlier text, so they no longer count. */
export type StoryEstimate = {
  storyId: string; epicId: string; version: number; hours: Range; basis: 'person' | 'history'; givenBy: string; outdated: boolean;
  pieces: number; comparables: Comparable[]; criteria: { count: number; hours: number; apart: boolean } | null;
};
/** What the amount does when an Epic goes, and the Stories elsewhere that cannot be built without it. */
export type EpicChoice = { epicId: string; title: string; outcome: string; amountCents: number; share: number; neededBy: string[] };
/** A Story that waits for an answer: outside the expected amount, inside the high one. */
export type OpenStory = { storyId: string; title: string; amountCents: number; questions: string[] };
/** What makes the range narrower: the open questions to answer first, each counted after the ones before it, and the Stories whose hours a developer had best confirm first, with how much closer low and high come. */
export type Narrowing = { questions: { ask: string; storyIds: string[]; byCents: number }[]; confirm: { storyIds: string[]; byCents: number } | null };
/** Something a person should look at before the amount goes to the client. */
export type Attention =
  | { code: 'stories_waiting'; count: number }
  | { code: 'hours_not_confirmed'; count: number; of: number }
  | { code: 'hours_outdated'; storyIds: string[] }
  | { code: 'criteria_disagree'; storyIds: string[] }
  | { code: 'every_story_open'; count: number }
  | { code: 'over_budget'; byCents: number }
  | { code: 'outside_system'; storyIds: string[] }
  | { code: 'needs_dropped_story'; storyIds: string[] };
/** An amount for a Story sheet, with everything it stands on. `core` is the smallest version that still works: the Stories the goal cannot do without and what they need, when that is less than everything. This is the agency's own view; `offer` makes the client's. */
export type Estimate = {
  refinementId: string; measuredAt: string; stories: StoryEstimate[]; build: Range;
  surcharges: { name: string; hours: number }[]; hours: Range; amountCents: Range;
  narrows: Narrowing; epics: EpicChoice[]; core: { storyIds: string[]; amountCents: Range } | null; open: OpenStory[]; assumed: { ask: string; answer: string }[]; excludes: string[]; attention: Attention[];
};
/** What the client sees: one range, or null while no Story is settled, what it buys, what it assumes and what it leaves out. No hours, rate or Story figures. */
export type Offer = {
  name: string; client: string; amountCents: { low: number; high: number } | null;
  parts: { title: string; outcome: string }[]; assumes: { ask: string; answer: string }[]; open: string[]; excludes: string[];
};

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const around = (expected: number, deviation: number): Range => {
  const factor = Math.exp(rangeHolds.deviations * deviation);
  return { low: expected / factor, expected, high: expected * factor };
};
const comparablesShown = 3, apartFactor = 2.5, questionsShown = 3, confirmsShown = 5;
const ordinaryKinds: readonly StoryKind[] = ['crud', 'logic', 'dashboard', 'engine'];
const alwaysNeeded: readonly StoryKind[] = ['foundation', 'infrastructure'];
const waits = (story: SheetStory) => story.tentative && !alwaysNeeded.includes(story.kind);

function closest(story: SheetStory, hours: number, calibration: Calibration): Comparable[] {
  const words = new Set(story.title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 3));
  const alike = (one: Comparable) => one.title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => words.has(word)).length;
  return calibration.comparables.filter(one => one.kind === story.kind)
    .sort((left, right) => alike(right) - alike(left) || Math.abs(Math.log(left.spent / hours)) - Math.abs(Math.log(right.spent / hours)))
    .slice(0, comparablesShown);
}

function storyEstimate(story: SheetStory, calibration: Calibration, terms: Terms): StoryEstimate {
  const given = Object.hasOwn(terms.given, story.id) ? terms.given[story.id] : undefined;
  const counts = given?.version === story.version;
  const expected = counts ? given!.hours * calibration.byPerson.ratio : usualHours(calibration, story.kind, story.size);
  const spread = counts ? calibration.byPerson : calibration.byHistory;
  const checked = calibration.perCriterion && story.acceptance.length ? story.acceptance.length * calibration.perCriterion.hours : 0;
  return {
    storyId: story.id, epicId: story.epicId, version: story.version, hours: around(expected, Math.hypot(spread.shared, spread.perStory)),
    basis: counts ? 'person' : 'history', givenBy: counts ? given!.by : '', outdated: Boolean(given) && !counts,
    pieces: counts ? calibration.pieces : calibration.kinds[story.kind].pieces, comparables: closest(story, expected, calibration),
    criteria: checked ? { count: story.acceptance.length, hours: checked, apart: Math.abs(Math.log(checked / expected)) > Math.log(apartFactor) } : null,
  };
}

function buildRange(stories: readonly StoryEstimate[], calibration: Calibration): { range: Range; deviation: number } {
  const expected = stories.map(story => story.hours.expected), total = sum(expected);
  if (!total) return { range: { low: 0, expected: 0, high: 0 }, deviation: 0 };
  const spreads = stories.map(story => story.basis === 'person' ? calibration.byPerson : calibration.byHistory);
  const shared = sum(expected.map((hours, at) => hours * spreads[at]!.shared)) / total;
  const single = Math.sqrt(sum(expected.map((hours, at) => (hours * spreads[at]!.perStory) ** 2))) / total;
  const deviation = Math.hypot(shared, single);
  return { range: around(total, deviation), deviation };
}

function projectHours(stories: readonly StoryEstimate[], calibration: Calibration, terms: Terms): { build: Range; hours: Range; deviation: number } {
  const { range: build, deviation: building } = buildRange(stories, calibration);
  const share = sum(calibration.surcharges.map(one => one.share));
  const deviation = build.expected ? Math.hypot(building, ...calibration.surcharges.map(one => one.spread * one.share / (1 + share))) : 0;
  const fixed = build.expected ? sum(terms.fixed.map(one => one.hours)) : 0, moving = around(build.expected * (1 + share), deviation);
  return { build, hours: { low: moving.low + fixed, expected: moving.expected + fixed, high: moving.high + fixed }, deviation };
}

function narrowing(sheet: StorySheet, waiting: readonly SheetStory[], settled: readonly StoryEstimate[], byId: ReadonlyMap<string, StoryEstimate>, widthOf: (settled: readonly StoryEstimate[], open: readonly StoryEstimate[]) => number): Narrowing {
  const open = waiting.map(story => byId.get(story.id)!), now = widthOf(settled, open);
  const heavy = sheet.questions.filter(question => question.weight === 'high' && unsettled(question));
  const held = new Map(waiting.filter(story => story.clarity !== 'unclear').map(story => [story.id, heavy.filter(question => story.assumes.includes(question.id)).map(question => question.id)]));
  const freedBy = (answered: ReadonlySet<string>) => new Set([...held].filter(([, ids]) => ids.length && ids.every(id => answered.has(id))).map(([id]) => id));
  const widthAfter = (freed: ReadonlySet<string>) => widthOf([...settled, ...open.filter(one => freed.has(one.storyId))], open.filter(one => !freed.has(one.storyId)));
  const questions: Narrowing['questions'] = [], answered = new Set<string>();
  while (questions.length < questionsShown) {
    const before = freedBy(answered), width = widthAfter(before);
    const [best] = heavy.filter(question => !answered.has(question.id)).map(question => { const freed = freedBy(new Set([...answered, question.id])); return { id: question.id, ask: question.ask, storyIds: [...freed].filter(id => !before.has(id)), byCents: width - widthAfter(freed) }; }).sort((left, right) => right.byCents - left.byCents);
    if (!best || best.byCents <= 0) break;
    answered.add(best.id);
    questions.push({ ask: best.ask, storyIds: best.storyIds, byCents: best.byCents });
  }
  const confirmed = (ids: ReadonlySet<string>) => now - widthOf(settled.map(one => ids.has(one.storyId) ? { ...one, basis: 'person' as const } : one), open);
  const first = settled.filter(one => one.basis === 'history').map(one => ({ id: one.storyId, byCents: confirmed(new Set([one.storyId])) }))
    .filter(one => one.byCents > 0).sort((left, right) => right.byCents - left.byCents).slice(0, confirmsShown).map(one => one.id);
  return { questions, confirm: first.length ? { storyIds: first, byCents: confirmed(new Set(first)) } : null };
}

function check(calibration: Calibration, terms: Terms): void {
  if (!Number.isSafeInteger(terms.rateCents) || terms.rateCents <= 0) throw new Error('An amount needs an hourly rate above 0');
  if (!Number.isSafeInteger(terms.roundToCents) || terms.roundToCents <= 0) throw new Error('An amount needs a step above 0 to round to');
  for (const [id, one] of Object.entries(terms.given)) if (!(one.hours > 0) || !Number.isFinite(one.hours)) throw new Error(`The hours for ${id} must be above 0`);
  for (const one of terms.fixed) if (!(one.hours >= 0) || !Number.isFinite(one.hours)) throw new Error(`The hours for ${one.name} must be at least 0`);
  if (!calibration.pieces) throw new Error('An estimate needs finished work to stand on');
}

function coreStories(settled: readonly SheetStory[]): Set<string> {
  const byId = new Map(settled.map(story => [story.id, story])), core = new Set<string>();
  const need = (id: string) => { const story = byId.get(id); if (story && !core.has(id)) { core.add(id); story.dependsOn.forEach(need); } };
  for (const story of settled) if (story.worth === 'must') need(story.id);
  return core;
}

/**
 * Turns approved Stories into hours and an amount. It calls no model and reads no clock, so the same Stories always give the
 * same amount. A budget never moves the hours; it is only compared afterwards. The groundwork, such as setting up, hosting
 * and signing in, is always needed, so it counts also while it is unclear.
 */
export function estimate(sheet: StorySheet, calibration: Calibration, terms: Terms): Estimate {
  check(calibration, terms);
  const dropped = new Set(terms.dropped), kept = sheet.stories.filter(story => !dropped.has(story.id));
  const byId = new Map(kept.map(story => [story.id, storyEstimate(story, calibration, terms)]));
  const settled = kept.filter(story => !waits(story)), estimates = settled.map(story => byId.get(story.id)!);
  const project = projectHours(estimates, calibration, terms), whole = projectHours(kept.map(story => byId.get(story.id)!), calibration, terms);
  const cents = (hours: number) => Math.round(hours * terms.rateCents);
  const share = 1 + sum(calibration.surcharges.map(one => one.share));
  const waiting = kept.filter(waits);
  const widthOf = (counted: readonly StoryEstimate[], open: readonly StoryEstimate[]) => {
    const range = projectHours(counted, calibration, terms).hours, high = open.length ? projectHours([...counted, ...open], calibration, terms).hours.high : 0;
    return cents(Math.max(range.high, high)) - cents(range.low);
  };
  const hours: Range = { ...project.hours, high: Math.max(project.hours.high, waiting.length ? whole.hours.high : 0) };
  const amountCents: Range = { low: cents(hours.low), expected: cents(hours.expected), high: cents(hours.high) };
  const epics = sheet.epics.flatMap(epic => {
    const own = settled.filter(story => story.epicId === epic.id);
    if (!own.length) return [];
    const ids = new Set(own.map(story => story.id)), without = projectHours(estimates.filter(one => !ids.has(one.storyId)), calibration, terms);
    const amount = amountCents.expected - cents(without.hours.expected);
    return [{ epicId: epic.id, title: epic.title, outcome: epic.outcome, amountCents: amount, share: amountCents.expected ? amount / amountCents.expected : 0, neededBy: settled.filter(story => !ids.has(story.id) && story.dependsOn.some(id => ids.has(id))).map(story => story.id) }];
  });
  const coreIds = coreStories(settled), least = projectHours(estimates.filter(one => coreIds.has(one.storyId)), calibration, terms).hours;
  const core = coreIds.size && coreIds.size < settled.length ? { storyIds: [...coreIds], amountCents: { low: cents(least.low), expected: cents(least.expected), high: cents(least.high) } } : null;
  const attention: Attention[] = [];
  if (sheet.waiting) attention.push({ code: 'stories_waiting', count: sheet.waiting });
  if (waiting.length && !settled.length) attention.push({ code: 'every_story_open', count: waiting.length });
  const unconfirmed = estimates.filter(one => one.basis === 'history'), outdated = [...byId.values()].filter(one => one.outdated), apart = estimates.filter(one => one.criteria?.apart);
  if (unconfirmed.length) attention.push({ code: 'hours_not_confirmed', count: unconfirmed.length, of: estimates.length });
  if (outdated.length) attention.push({ code: 'hours_outdated', storyIds: outdated.map(one => one.storyId) });
  if (apart.length) attention.push({ code: 'criteria_disagree', storyIds: apart.map(one => one.storyId) });
  const ordinary = settled.filter(story => story.systems.length && ordinaryKinds.includes(story.kind) && byId.get(story.id)!.basis === 'history');
  if (ordinary.length) attention.push({ code: 'outside_system', storyIds: ordinary.map(story => story.id) });
  const orphans = kept.filter(story => story.dependsOn.some(id => dropped.has(id)));
  if (orphans.length) attention.push({ code: 'needs_dropped_story', storyIds: orphans.map(story => story.id) });
  if (terms.budgetCents !== null && amountCents.expected > terms.budgetCents) attention.push({ code: 'over_budget', byCents: amountCents.expected - terms.budgetCents });
  const used = new Set(kept.flatMap(story => story.assumes));
  return {
    refinementId: sheet.refinement.id, measuredAt: calibration.measuredAt, stories: [...byId.values()], build: project.build,
    surcharges: [...calibration.surcharges.map(one => ({ name: one.name, hours: project.build.expected * one.share })), ...terms.fixed.map(one => ({ name: one.name, hours: one.hours }))],
    hours, amountCents, narrows: narrowing(sheet, waiting, estimates, byId, widthOf), epics, core,
    open: waiting.map(story => ({ storyId: story.id, title: story.title, amountCents: cents(byId.get(story.id)!.hours.expected * share), questions: story.openQuestions })),
    assumed: sheet.questions.filter(question => question.state === 'assumed' && used.has(question.id)).map(question => ({ ask: question.ask, answer: question.answer || question.proposal })),
    excludes: terms.excludes, attention,
  };
}

function stepFor(low: number, step: number): number {
  return low > 0 && step > low / 5 && step >= 1000 ? stepFor(low, Math.round(step / 10)) : step;
}

/** The client's side of an estimate, rounded outwards to the agency's step, or to a tenth of it as often as rounding would otherwise stretch a small amount. It carries nothing that shows how the amount was built. */
export function offer(sheet: StorySheet, made: Estimate, terms: Terms): Offer {
  const dropped = new Set(terms.dropped), { low, expected, high } = made.amountCents, step = stepFor(low, terms.roundToCents);
  return {
    name: sheet.refinement.name, client: sheet.refinement.client,
    amountCents: expected > 0 ? { low: Math.floor(low / step) * step, high: Math.ceil(high / step) * step } : null,
    parts: made.epics.map(epic => ({ title: epic.title, outcome: epic.outcome })),
    assumes: made.assumed, open: [...new Set(sheet.stories.filter(story => story.tentative && !dropped.has(story.id)).flatMap(story => story.openQuestions))], excludes: made.excludes,
  };
}

/** Months until the client has earned the amount back, from what the client said it is worth per year. Undefined without the client's own figure. */
export function paybackMonths(made: Pick<Offer, 'amountCents'>, yearlyWorthCents: number | null): { soonest: number; latest: number } | undefined {
  if (!made.amountCents || yearlyWorthCents === null || !(yearlyWorthCents > 0)) return undefined;
  const months = (cents: number) => Math.ceil(cents / yearlyWorthCents * 12);
  return { soonest: months(made.amountCents.low), latest: months(made.amountCents.high) };
}
