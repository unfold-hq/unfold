import { unsettled } from '../refinement/sheet.ts';
import type { Question, SheetStory, StoryKind, StorySheet } from '../refinement/types.ts';
import { calibrationNeeds, rangeHolds, usualHours, type Calibration, type Comparable, type Pace } from './calibration.ts';
import { earlierDates, type EarlierDate } from './dates.ts';
import { risksOf, type Risk } from './risks.ts';

/** A low, expected and high figure. Of ten comparable projects, about eight are meant to end between low and high. */
export type Range = { low: number; expected: number; high: number };
/** Hours a person gave a Story, for the version of its text they read. */
export type GivenHours = { hours: number; version: number; by: string };
/** What the agency decides about money and what a person decided about the Stories. Nothing here has a default figure. */
export type Terms = {
  rateCents: number; roundToCents: number; fixed: { name: string; hours: number }[];
  budgetCents: number | null; given: Record<string, GivenHours>; dropped: string[]; excludes: string[];
  pace: Pace | null; hoursPerWeek: number | null; startOn: string | null; deadlineOn: string | null; offerAs: OfferAs | null; laterPrices: boolean;
  once: Post[]; monthly: Post[]; sprintWeeks: number | null; from: string;
};
/** An amount the agency always asks beside the work, once or every month, such as hosting. */
export type Post = { name: string; cents: number };
/** Whether the client gets one amount that carries the risk, or the range. */
export type OfferAs = 'amount' | 'range';
/** Why a Story has its hours. `amountCents` includes the surcharges, so Stories add up to their Epic. `outdated` means a person gave hours for an earlier text, so they no longer count. */
export type StoryEstimate = {
  storyId: string; epicId: string; version: number; hours: Range; amountCents: number; basis: 'person' | 'history'; givenBy: string; outdated: boolean;
  pieces: number; comparables: Comparable[]; criteria: { count: number; hours: number; apart: boolean } | null;
};
/** What the amount does when an Epic goes, and the Stories elsewhere that cannot be built without it. */
export type EpicChoice = { epicId: string; title: string; outcome: string; amountCents: number; share: number; neededBy: string[] };
/** A Story that waits for an answer: inside the expected amount, with extra room for the answer in the amount to agree to. */
export type OpenStory = { storyId: string; title: string; amountCents: number; questions: string[] };
/** What lowers the amount to agree to: the open questions to answer first, each counted after the ones before it, with the weeks that saves, and the Stories whose hours a developer had best confirm first. `answeredCents` is the amount to agree to once those questions are answered. */
export type Narrowing = { questions: { questionId: string; ask: string; storyIds: string[]; byCents: number; byWeeks: number }[]; answeredCents: number | null; confirm: { storyIds: string[]; byCents: number } | null };
/** On how many of the agency's finished projects an amount would have been enough. Null while it knows none. */
export type Past = { within: number; of: number } | null;

/**
 * One amount the agency can agree to: about eight in ten comparable projects cost less. `parts` says what it is made of: the
 * expected amount of all the work, the room for answers that are still open (each waiting Story at its own high hours, because one answer moves them together), what goes when a developer confirms the hours, and what stays uncertain
 * even then. `past` counts the agency's own finished projects that would have stayed inside the same margin, without the extra for open questions.
 */
export type SafeAmount = { amountCents: number; hours: number; parts: { expected: number; open: number; unconfirmed: number; rest: number }; past: Past };
/**
 * How long it takes in whole weeks, for a period about eight in ten comparable projects stay inside. `paceBy` says whether a
 * person gave the building hours a week or earlier projects did. `roomWeeks` is the promise minus what is expected: as long as
 * an Epic is still tried another way, such as with agents, a developer takes it over at the latest after week `takeOverBy`.
 */
export type Timeline = {
  weeks: number; expectedWeeks: number; roomWeeks: number; hoursPerWeek: number; paceBy: 'person' | 'history';
  phases: { epicId: string; from: number; to: number; takeOverBy: number }[]; startOn: string | null; endsOn: string | null; expectedOn: string | null;
  deadline: { on: string; startBy: string; met: boolean | null; hoursPerWeek: number | null; fits: string[] } | null;
};
/** A Story to find out more about before agreeing: nobody knows yet what it has to do, or the agency finished little work of its kind. */
export type FindOut = { kind: 'unclear' | 'unproven'; storyId: string; amountCents: number };
/** Whether the amount can be agreed to now, after a few answers, not for the client's budget or not before their deadline, or only after finding out more. */
export type Readiness = { say: 'agree' | 'settle_first' | 'above_budget' | 'after_deadline' | 'find_out_first'; openShare: number; unprovenShare: number; findOut: FindOut[] };
/** How much of the work is of a kind the agency finished often. `seldom` names the rest, the largest first and the groundwork every project has last. */
export type Done = { often: number; of: number; seldom: string[] };
/** Something a person should look at before the amount goes to the client. */
export type Attention =
  | { code: 'stories_waiting'; count: number }
  | { code: 'in_no_story'; points: StorySheet['missing'] }
  | { code: 'answer_in_no_story'; questionIds: string[] }
  | { code: 'proposals_open'; questionIds: string[] }
  | { code: 'answer_changed'; storyIds: string[] }
  | { code: 'approve_again'; storyIds: string[] }
  | { code: 'hours_not_confirmed'; count: number; of: number }
  | { code: 'hours_outdated'; storyIds: string[] }
  | { code: 'criteria_disagree'; storyIds: string[] }
  | { code: 'every_story_open'; count: number }
  | { code: 'mostly_groundwork'; count: number; of: number }
  | { code: 'over_budget'; byCents: number }
  | { code: 'after_deadline'; endsOn: string; deadlineOn: string }
  | { code: 'earlier_date'; endsOn: string; named: EarlierDate[] }
  | { code: 'cut_finer'; checksCents: number }
  | { code: 'outside_system'; storyIds: string[] }
  | { code: 'needs_dropped_story'; storyIds: string[] };
/** What a wish of the client adds when it is taken in: the amount to agree to then, what that is more, and the time. `uncertain` says a Story of it waits for an answer or is not known well enough. */
export type WishPrice = { id: string; amountCents: number; byCents: number; byWeeks: number | null; endsOn: string | null; uncertain: boolean };
/** What to leave for later so that the amount to agree to stays within a budget: the least important Stories that nothing kept waits on. Without `fits` it is everything that can wait, and `amountCents` is still above the budget. */
export type Fit = { fits: boolean; storyIds: string[]; amountCents: number; weeks: number | null };
/** An amount for a Story sheet, with everything it stands on. `core` is the smallest version that still works, with its own amount to agree to: the Stories the goal cannot do without and what they need, when that is less than everything. This is the agency's own view; `offer` makes the client's. */
export type Estimate = {
  refinementId: string; measuredAt: string; stories: StoryEstimate[]; build: Range;
  surcharges: { name: string; hours: number }[]; hours: Range; amountCents: Range;
  safe: SafeAmount | null; done: Done; timeline: Timeline | null; readiness: Readiness; budget: { amountCents: number; holds: number; past: Past; fit: Fit | null } | null;
  wishes: WishPrice[]; narrows: Narrowing; risks: Risk[]; epics: EpicChoice[]; core: { storyIds: string[]; amountCents: number } | null; open: OpenStory[]; assumed: { ask: string; answer: string }[]; excludes: string[]; attention: Attention[];
};
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const around = (expected: number, deviation: number): Range => {
  const factor = Math.exp(rangeHolds.deviations * deviation);
  return { low: expected / factor, expected, high: expected * factor };
};
const comparablesShown = 3, apartFactor = 2.5, cutFinerFactor = 1.4, questionsShown = 5, confirmsShown = 5, findOutShown = 4;
/** An amount to agree to holds for the same share of projects as a range, but only has to hold on one side. */
const safeDeviations = 0.8416;
/** Above these shares of the work, an amount rests on too little to agree to. */
const tooUncertain = { open: 0.25, unproven: 0.35 } as const;
const dayMs = 86_400_000;
const ordinaryKinds: readonly StoryKind[] = ['crud', 'logic', 'dashboard', 'engine'];
const alwaysNeeded: readonly StoryKind[] = ['foundation', 'infrastructure'];
const goesByWhatWasApproved = (story: SheetStory) => story.state === 'approved' && !story.outdated;
/** The questions whose answer matters to what is kept. A question that only Stories name that were left out does not. */
export function questionsFor({ questions, stories, leftOut }: StorySheet, kept: readonly SheetStory[]): Question[] {
  const namedBy = (some: readonly Pick<SheetStory, 'assumes'>[]) => new Set(some.flatMap(story => story.assumes));
  const matters = namedBy(kept), gone = namedBy([...stories, ...leftOut]);
  return questions.filter(({ id }) => matters.has(id) || !gone.has(id));
}
const groundworkAtMost = { stories: 4, share: 1 / 3 };
const groundworkIn = (kept: readonly SheetStory[]) => kept.filter(story => alwaysNeeded.includes(story.kind)).length;
/** Whether so many Stories are called groundwork that the kinds cannot be right. A model that calls everything groundwork would hide every open question. */
const kindsInDoubt = (kept: readonly SheetStory[]) => groundworkIn(kept) > groundworkAtMost.stories && groundworkIn(kept) > kept.length * groundworkAtMost.share;
const waitsAmong = (kept: readonly SheetStory[]) => { const doubted = kindsInDoubt(kept); return (story: SheetStory) => story.tentative && (doubted || !alwaysNeeded.includes(story.kind)); };

function closest(story: SheetStory, hours: number, calibration: Calibration): Comparable[] {
  const words = new Set(story.title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 3));
  const alike = (one: Comparable) => one.title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => words.has(word)).length;
  return calibration.comparables.filter(one => one.kind === story.kind)
    .sort((left, right) => alike(right) - alike(left) || Math.abs(Math.log(left.spent / hours)) - Math.abs(Math.log(right.spent / hours)))
    .slice(0, comparablesShown);
}

const withSurcharges = (calibration: Calibration) => 1 + sum(calibration.surcharges.map(one => one.share));

function storyEstimate(story: SheetStory, calibration: Calibration, terms: Terms): StoryEstimate {
  const given = Object.hasOwn(terms.given, story.id) ? terms.given[story.id] : undefined;
  const counts = given?.version === story.version;
  const expected = counts ? given!.hours * calibration.byPerson.ratio : usualHours(calibration, story.kind, story.size);
  const spread = counts ? calibration.byPerson : calibration.byHistory;
  const checked = calibration.perCriterion && story.acceptance.length ? story.acceptance.length * calibration.perCriterion.hours : 0;
  return {
    storyId: story.id, epicId: story.epicId, version: story.version, hours: around(expected, Math.hypot(spread.shared, spread.perStory)), amountCents: Math.round(expected * withSurcharges(calibration) * terms.rateCents),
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

/** The share of cases below `deviations` standard deviations of a normal distribution. */
function shareBelow(deviations: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(deviations));
  const tail = Math.exp(-(deviations ** 2) / 2) / Math.sqrt(2 * Math.PI) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return deviations > 0 ? 1 - tail : tail;
}

const daysLater = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * dayMs).toISOString().slice(0, 10);

type Weighed = { settled: readonly StoryEstimate[]; open: readonly StoryEstimate[]; calibration: Calibration; terms: Terms };
const spreadOf = (story: StoryEstimate, calibration: Calibration) => { const { shared, perStory } = story.basis === 'person' ? calibration.byPerson : calibration.byHistory; return Math.hypot(shared, perStory); };
const safely = (deviation: number) => Math.exp(safeDeviations * deviation);

function safeHours({ settled, open, calibration, terms }: Weighed): { all: number; settled: number } {
  const { build, deviation } = projectHours(settled, calibration, terms), fixed = settled.length ? sum(terms.fixed.map(one => one.hours)) : 0, share = withSurcharges(calibration);
  const sure = build.expected * share * safely(deviation) + fixed;
  return { settled: sure, all: sure + sum(open.map(one => one.hours.expected * share * safely(spreadOf(one, calibration)))) };
}

/** The weeks a period to agree to takes, and the building hours it holds without the uncertainty about the pace. */
function safeWeeks({ settled, open, calibration, terms }: Weighed): { weeks: number; hours: number; hoursPerWeek: number } | null {
  const own = terms.hoursPerWeek, hoursPerWeek = own ?? terms.pace?.hoursPerWeek;
  if (!hoursPerWeek || !settled.length && !open.length) return null;
  const { range, deviation } = buildRange(settled, calibration);
  const within = (pace: number) => range.expected * safely(Math.hypot(deviation, pace)) + sum(open.map(one => one.hours.expected * safely(Math.hypot(spreadOf(one, calibration), pace))));
  return { weeks: Math.ceil(within(own === null ? terms.pace!.spread : 0) / hoursPerWeek), hours: within(0), hoursPerWeek };
}

const pastWithin = (past: readonly number[], margin: number): Past => past.length ? { within: past.filter(ratio => ratio <= margin).length, of: past.length } : null;

function safeAmount(weighed: Weighed, past: readonly number[]): SafeAmount | null {
  const { settled, open, calibration, terms } = weighed;
  if (!settled.length) return null;
  const cents = (hours: number) => Math.round(hours * terms.rateCents), hours = safeHours(weighed);
  const fixed = sum(terms.fixed.map(one => one.hours)), confirmed = safeHours({ ...weighed, settled: settled.map(one => ({ ...one, basis: 'person' as const })) }).settled;
  const step = stepFor(cents(hours.all), terms.roundToCents), amountCents = Math.ceil(cents(hours.all) / step) * step;
  const margin = safely(projectHours([...settled, ...open], calibration, terms).deviation);
  const waitingCents = cents(sum(open.map(one => one.hours.expected)) * withSurcharges(calibration));
  const parts = { expected: cents(sum(settled.map(one => one.hours.expected)) * withSurcharges(calibration) + fixed) + waitingCents, open: cents(hours.all) - cents(hours.settled) - waitingCents, unconfirmed: Math.max(0, cents(hours.settled) - cents(confirmed)) };
  return { amountCents, hours: hours.all, parts: { ...parts, rest: amountCents - parts.expected - parts.open - parts.unconfirmed }, past: pastWithin(past, margin) };
}

function narrowing(asked: readonly Question[], waiting: readonly SheetStory[], weighed: Weighed): Narrowing {
  const cents = (hours: number) => Math.round(hours * weighed.terms.rateCents);
  const heavy = asked.filter(question => question.weight === 'high' && unsettled(question));
  const held = new Map(waiting.filter(story => story.clarity !== 'unclear').map(story => [story.id, heavy.filter(question => story.assumes.includes(question.id)).map(question => question.id)]));
  const freedBy = (answered: ReadonlySet<string>) => new Set([...held].filter(([, ids]) => ids.length && ids.every(id => answered.has(id))).map(([id]) => id));
  const after = (freed: ReadonlySet<string>) => {
    const then: Weighed = { ...weighed, settled: [...weighed.settled, ...weighed.open.filter(one => freed.has(one.storyId))], open: weighed.open.filter(one => !freed.has(one.storyId)) };
    return { cents: cents(safeHours(then).all), weeks: safeWeeks(then)?.weeks ?? 0 };
  };
  const questions: Narrowing['questions'] = [], answered = new Set<string>();
  while (questions.length < questionsShown) {
    const before = freedBy(answered), now = after(before);
    const [best] = heavy.filter(question => !answered.has(question.id)).map(question => {
      const freed = freedBy(new Set([...answered, question.id])), then = after(freed);
      return { id: question.id, entry: { questionId: question.id, ask: question.ask, storyIds: [...freed].filter(id => !before.has(id)), byCents: now.cents - then.cents, byWeeks: now.weeks - then.weeks } };
    }).filter(one => one.entry.storyIds.length).sort((left, right) => right.entry.byCents - left.entry.byCents);
    if (!best) break;
    answered.add(best.id);
    questions.push(best.entry);
  }
  const confirmed = (ids: ReadonlySet<string>) => cents(safeHours(weighed).all) - cents(safeHours({ ...weighed, settled: weighed.settled.map(one => ids.has(one.storyId) ? { ...one, basis: 'person' as const } : one) }).all);
  const first = weighed.settled.filter(one => one.basis === 'history').map(one => ({ id: one.storyId, byCents: confirmed(new Set([one.storyId])) }))
    .filter(one => one.byCents > 0).sort((left, right) => right.byCents - left.byCents).slice(0, confirmsShown).map(one => one.id);
  const rest = heavy.filter(question => !answered.has(question.id)).map(question => ({ questionId: question.id, ask: question.ask, storyIds: [], byCents: 0, byWeeks: 0 }));
  const shown = [...questions, ...rest].slice(0, questionsShown), freed = freedBy(new Set(shown.map(({ questionId }) => questionId)));
  const then = shown.length ? safeAmount({ ...weighed, settled: [...weighed.settled, ...weighed.open.filter(one => freed.has(one.storyId))], open: weighed.open.filter(one => !freed.has(one.storyId)) }, []) : null;
  return { questions: shown, answeredCents: then?.amountCents ?? null, confirm: first.length ? { storyIds: first, byCents: confirmed(new Set(first)) } : null };
}

function timeline(stories: readonly SheetStory[], epics: StorySheet['epics'], weighed: Weighed): Timeline | null {
  const safe = safeWeeks(weighed);
  if (!safe) return null;
  const { terms } = weighed, { weeks, hoursPerWeek } = safe, all = [...weighed.settled, ...weighed.open], whole = sum(all.map(one => one.hours.expected));
  const expected = whole / hoursPerWeek, expectedWeeks = Math.min(weeks, Math.ceil(expected)), roomWeeks = weeks - expectedWeeks;
  const hoursOf = new Map(all.map(one => [one.storyId, one.hours.expected])), spans = new Map<string, { from: number; to: number; takeOverBy: number }>();
  let done = 0;
  for (const story of stories) {
    const from = Math.min(weeks, Math.floor(done / whole * weeks + 1e-9) + 1), takeOverBy = Math.floor(done / whole * expected + 1e-9) + roomWeeks;
    done += hoursOf.get(story.id)!;
    const span = spans.get(story.epicId) ?? { from, takeOverBy };
    spans.set(story.epicId, { ...span, to: Math.min(weeks, Math.max(from, Math.ceil(done / whole * weeks - 1e-9))) });
  }
  const { startOn, deadlineOn } = terms, after = (count: number) => startOn && daysLater(startOn, count * 7), endsOn = after(weeks);
  const left = startOn && deadlineOn ? Math.floor((Date.parse(deadlineOn) - Date.parse(startOn)) / (7 * dayMs)) : 0;
  const phases = epics.flatMap(epic => { const span = spans.get(epic.id); return span ? [{ epicId: epic.id, ...span }] : []; }).sort((one, other) => one.from - other.from || one.to - other.to);
  return {
    weeks, expectedWeeks, roomWeeks, hoursPerWeek, paceBy: terms.hoursPerWeek === null ? 'history' : 'person', phases, startOn, endsOn, expectedOn: after(expectedWeeks),
    deadline: deadlineOn ? { on: deadlineOn, startBy: daysLater(deadlineOn, weeks * -7), met: endsOn ? endsOn <= deadlineOn : null, hoursPerWeek: left > 0 ? Math.ceil(safe.hours / left) : null, fits: startOn ? phases.filter(phase => phase.to <= left).map(phase => phase.epicId) : [] } : null,
  };
}

function doneBefore(kept: readonly SheetStory[], byId: ReadonlyMap<string, StoryEstimate>): Done {
  const seldom = kept.filter(story => byId.get(story.id)!.pieces < calibrationNeeds.perKind).sort((left, right) => Number(alwaysNeeded.includes(left.kind)) - Number(alwaysNeeded.includes(right.kind)) || byId.get(right.id)!.hours.expected - byId.get(left.id)!.hours.expected);
  return { often: kept.length - seldom.length, of: kept.length, seldom: seldom.map(story => story.id) };
}

function readinessOf(sheet: StorySheet, kept: readonly SheetStory[], byId: ReadonlyMap<string, StoryEstimate>, { aboveBudget, tooLate, unanswered }: { aboveBudget: boolean; tooLate: boolean; unanswered: boolean }): Readiness {
  const hoursOf = (stories: readonly SheetStory[]) => sum(stories.map(story => byId.get(story.id)!.hours.expected)), whole = hoursOf(kept);
  const waiting = kept.filter(waitsAmong(kept)), unclear = waiting.filter(story => story.clarity === 'unclear');
  const unproven = kept.filter(story => { const own = byId.get(story.id)!; return !alwaysNeeded.includes(story.kind) && own.basis === 'history' && own.pieces < calibrationNeeds.perKind; });
  const openShare = whole ? hoursOf(waiting) / whole : 0, unprovenShare = whole ? hoursOf(unproven) / whole : 0;
  const entries = (kind: FindOut['kind'], stories: readonly SheetStory[]) => stories.map((story): FindOut => ({ kind, storyId: story.id, amountCents: byId.get(story.id)!.amountCents })).sort((left, right) => right.amountCents - left.amountCents);
  const findOut = [...entries('unclear', unclear), ...entries('unproven', unproven.filter(story => !unclear.includes(story) && story.size === 'large'))].slice(0, findOutShown);
  const outdated = kept.some(story => byId.get(story.id)!.outdated || !goesByWhatWasApproved(story));
  const say = !whole || kindsInDoubt(kept) || waiting.length === kept.length || openShare > tooUncertain.open || unprovenShare > tooUncertain.unproven ? 'find_out_first' : aboveBudget ? 'above_budget' : tooLate ? 'after_deadline' : waiting.length || sheet.waiting || sheet.missing.length || unanswered || outdated ? 'settle_first' : 'agree';
  return { say, openShare, unprovenShare, findOut };
}

function check(calibration: Calibration, terms: Terms): void {
  if (!Number.isSafeInteger(terms.rateCents) || terms.rateCents <= 0) throw new Error('An amount needs an hourly rate above 0');
  if (!Number.isSafeInteger(terms.roundToCents) || terms.roundToCents <= 0) throw new Error('An amount needs a step above 0 to round to');
  for (const [id, one] of Object.entries(terms.given)) if (!(one.hours > 0) || !Number.isFinite(one.hours)) throw new Error(`The hours for ${id} must be above 0`);
  for (const one of terms.fixed) if (!(one.hours >= 0) || !Number.isFinite(one.hours)) throw new Error(`The hours for ${one.name} must be at least 0`);
  if (terms.hoursPerWeek !== null && !(terms.hoursPerWeek > 0)) throw new Error('The building hours a week must be above 0');
  if (!calibration.pieces) throw new Error('An estimate needs finished work to stand on');
}

const worthLeavingFirst: readonly SheetStory['worth'][] = ['could', 'should'];

/** Leaves out one Story at a time, the least important and then the largest first, and puts back what turns out to fit after all. */
function fitTo(budgetCents: number, kept: readonly SheetStory[], weighed: Weighed): Fit | null {
  const without = (left: ReadonlySet<string>): Weighed => ({ ...weighed, settled: weighed.settled.filter(one => !left.has(one.storyId)), open: weighed.open.filter(one => !left.has(one.storyId)) });
  const amountOf = (left: ReadonlySet<string>) => safeAmount(without(left), [])?.amountCents ?? 0;
  if (amountOf(new Set()) <= budgetCents) return null;
  const hours = new Map([...weighed.settled, ...weighed.open].map(one => [one.storyId, one.hours.expected])), left = new Set<string>();
  const needed = (story: SheetStory) => kept.some(other => !left.has(other.id) && other.id !== story.id && other.dependsOn.includes(story.id));
  const nextOut = () => worthLeavingFirst.flatMap(worth => kept.filter(story => story.worth === worth && !left.has(story.id) && !needed(story)).sort((one, other) => hours.get(other.id)! - hours.get(one.id)!))[0];
  for (let story = nextOut(); story && amountOf(left) > budgetCents; story = nextOut()) left.add(story.id);
  const amountCents = amountOf(left), fits = left.size < kept.length && amountCents > 0 && amountCents <= budgetCents;
  if (fits) for (const id of [...left].reverse()) {
    const back = new Set([...left].filter(other => other !== id));
    if (!kept.find(story => story.id === id)!.dependsOn.some(other => back.has(other)) && amountOf(back) <= budgetCents) left.delete(id);
  }
  return { fits, storyIds: kept.filter(story => left.has(story.id)).map(story => story.id), amountCents: amountOf(left), weeks: safeWeeks(without(left))?.weeks ?? null };
}

function coreStories(kept: readonly SheetStory[]): Set<string> {
  const byId = new Map(kept.map(story => [story.id, story])), core = new Set<string>();
  const need = (id: string) => { const story = byId.get(id); if (story && !core.has(id)) { core.add(id); story.dependsOn.forEach(need); } };
  for (const story of kept) if (story.worth === 'must') need(story.id);
  return core;
}

/** Prices every wish as if it alone were taken in, so that the amount moves by exactly what was said. */
function wishPrices(sheet: StorySheet, calibration: Calibration, terms: Terms, now: SafeAmount | null, time: Timeline | null): WishPrice[] {
  if (!now) return [];
  return sheet.wishes.map(({ id, epic, stories }) => {
    const epics = sheet.epics.some(one => one.id === epic.id) ? sheet.epics : [...sheet.epics, epic];
    const then = estimate({ ...sheet, epics, stories: [...sheet.stories, ...stories], wishes: [] }, calibration, { ...terms, budgetCents: null }), { amountCents } = then.safe!;
    return { id, amountCents, byCents: amountCents - now.amountCents, byWeeks: then.timeline && time ? then.timeline.weeks - time.weeks : null, endsOn: then.timeline?.endsOn ?? null, uncertain: stories.some(waitsAmong([...sheet.stories, ...stories])) };
  });
}

/**
 * Turns approved Stories into hours and an amount. It calls no model and reads no clock, so the same Stories always give the
 * same amount. A budget never moves the hours; it is only compared afterwards. The groundwork, such as setting up, hosting
 * and signing in, is always needed, so it counts also while it is unclear. `past` is what finished projects took over what
 * this way of estimating expected of them.
 */
export function estimate(sheet: StorySheet, calibration: Calibration, terms: Terms, past: readonly number[] = []): Estimate {
  check(calibration, terms);
  const dropped = new Set(terms.dropped), kept = sheet.stories.filter(story => !dropped.has(story.id));
  const byId = new Map(kept.map(story => [story.id, storyEstimate(story, calibration, terms)]));
  const waits = waitsAmong(kept), settled = kept.filter(story => !waits(story)), estimates = settled.map(story => byId.get(story.id)!);
  const project = projectHours(estimates, calibration, terms), whole = projectHours(kept.map(story => byId.get(story.id)!), calibration, terms);
  const cents = (hours: number) => Math.round(hours * terms.rateCents);
  const waiting = kept.filter(waits);
  const everything = (settledRange: Range, all: Range): Range => ({ low: settledRange.low, expected: all.expected, high: Math.max(settledRange.high, all.high) });
  const build = everything(project.build, whole.build), hours = everything(project.hours, whole.hours);
  const amountCents: Range = { low: cents(hours.low), expected: cents(hours.expected), high: cents(hours.high) };
  const epics = sheet.epics.flatMap(epic => {
    const own = kept.filter(story => story.epicId === epic.id);
    if (!own.length) return [];
    const ids = new Set(own.map(story => story.id)), without = projectHours([...byId.values()].filter(one => !ids.has(one.storyId)), calibration, terms);
    const amount = amountCents.expected - cents(without.hours.expected);
    return [{ epicId: epic.id, title: epic.title, outcome: epic.outcome, amountCents: amount, share: amountCents.expected ? amount / amountCents.expected : 0, neededBy: kept.filter(story => !ids.has(story.id) && story.dependsOn.some(id => ids.has(id))).map(story => story.id) }];
  });
  const attention: Attention[] = [];
  const behind = kept.filter(story => story.outdated), rewritten = kept.filter(story => story.state !== 'approved' && !story.outdated);
  if (behind.length) attention.push({ code: 'answer_changed', storyIds: behind.map(story => story.id) });
  if (rewritten.length) attention.push({ code: 'approve_again', storyIds: rewritten.map(story => story.id) });
  if (sheet.waiting) attention.push({ code: 'stories_waiting', count: sheet.waiting });
  if (sheet.missing.length) attention.push({ code: 'in_no_story', points: sheet.missing });
  const asked = questionsFor(sheet, kept), idsOf = (questions: readonly Question[]) => questions.map(question => question.id), noStory = asked.filter(question => sheet.unplaced.includes(question.id));
  const unplaced = noStory.filter(question => !unsettled(question)), proposals = asked.filter(question => question.state === 'open' && question.weight !== 'high');
  if (unplaced.length) attention.push({ code: 'answer_in_no_story', questionIds: idsOf(unplaced) });
  if (proposals.length) attention.push({ code: 'proposals_open', questionIds: idsOf(proposals) });
  if (kindsInDoubt(kept)) attention.push({ code: 'mostly_groundwork', count: groundworkIn(kept), of: kept.length });
  if (waiting.length && !settled.length) attention.push({ code: 'every_story_open', count: waiting.length });
  const unconfirmed = estimates.filter(one => one.basis === 'history'), outdated = [...byId.values()].filter(one => one.outdated), apart = estimates.filter(one => one.criteria?.apart);
  if (unconfirmed.length) attention.push({ code: 'hours_not_confirmed', count: unconfirmed.length, of: estimates.length });
  if (outdated.length) attention.push({ code: 'hours_outdated', storyIds: outdated.map(one => one.storyId) });
  if (apart.length) attention.push({ code: 'criteria_disagree', storyIds: apart.map(one => one.storyId) });
  const ordinary = settled.filter(story => story.systems.length && ordinaryKinds.includes(story.kind) && byId.get(story.id)!.basis === 'history');
  if (ordinary.length) attention.push({ code: 'outside_system', storyIds: ordinary.map(story => story.id) });
  const gone = new Set([...dropped, ...sheet.leftOut.map(story => story.id)]), orphans = kept.filter(story => story.dependsOn.some(id => gone.has(id)));
  if (orphans.length) attention.push({ code: 'needs_dropped_story', storyIds: orphans.map(story => story.id) });
  if (terms.budgetCents !== null && amountCents.expected > terms.budgetCents) attention.push({ code: 'over_budget', byCents: amountCents.expected - terms.budgetCents });
  const weighed: Weighed = { settled: estimates, open: waiting.map(story => byId.get(story.id)!), calibration, terms }, safe = safeAmount(weighed, past);
  const coreIds = coreStories(kept), least = safeAmount({ ...weighed, settled: weighed.settled.filter(one => coreIds.has(one.storyId)), open: weighed.open.filter(one => coreIds.has(one.storyId)) }, []);
  const core = least && coreIds.size < kept.length ? { storyIds: [...coreIds], amountCents: least.amountCents } : null;
  const checked = estimates.filter(one => one.basis === 'history' && one.criteria), byKind = sum(checked.map(one => one.hours.expected)), byChecks = sum(checked.map(one => one.criteria!.hours));
  if (byChecks && byKind / byChecks > cutFinerFactor) attention.push({ code: 'cut_finer', checksCents: cents(project.hours.expected) - cents((byKind - byChecks) * withSurcharges(calibration)) });
  const time = timeline(kept, sheet.epics, weighed);
  const named = time?.startOn && time.endsOn ? earlierDates(sheet, kept, { startOn: time.startOn, endsOn: time.endsOn }) : [];
  if (time?.endsOn && time.deadline?.met === false) attention.push({ code: 'after_deadline', endsOn: time.endsOn, deadlineOn: time.deadline.on });
  if (time?.endsOn && named.length) attention.push({ code: 'earlier_date', endsOn: time.endsOn, named });
  const fixed = sum(terms.fixed.map(one => one.hours)), roomFor = terms.budgetCents === null ? 0 : terms.budgetCents / terms.rateCents - fixed;
  const room = roomFor / (whole.hours.expected - fixed);
  const budget = terms.budgetCents === null || !settled.length ? null : { amountCents: terms.budgetCents, holds: roomFor > 0 ? shareBelow(Math.log(room) / whole.deviation) : 0, past: pastWithin(past, room), fit: fitTo(terms.budgetCents, kept, weighed) };
  const narrows = narrowing(asked, waiting, weighed), unanswered = unplaced.length > 0 || asked.some(question => question.state === 'open') || noStory.some(question => question.weight === 'high');
  return {
    refinementId: sheet.refinement.id, measuredAt: calibration.measuredAt, stories: [...byId.values()], build,
    surcharges: [...calibration.surcharges.map(one => ({ name: one.name, hours: build.expected * one.share })), ...terms.fixed.map(one => ({ name: one.name, hours: one.hours }))],
    hours, amountCents, safe, done: doneBefore(kept, byId), timeline: time, wishes: wishPrices(sheet, calibration, terms, safe, time), readiness: readinessOf(sheet, kept, byId, { aboveBudget: Boolean(safe && terms.budgetCents !== null && safe.amountCents > terms.budgetCents), tooLate: time?.deadline?.met === false, unanswered }), budget, narrows, risks: risksOf(sheet, kept, { byId, narrows, timeline: time, researchHours: calibration.kinds.research.hours }), epics, core,
    open: waiting.map(story => ({ storyId: story.id, title: story.title, amountCents: byId.get(story.id)!.amountCents, questions: story.openQuestions })),
    assumed: asked.filter(question => !unsettled(question)).map(question => ({ ask: question.ask, answer: question.answer || question.proposal })),
    excludes: terms.excludes, attention,
  };
}

/** The step an amount is rounded to: the agency's own, or a tenth of it as often as rounding would otherwise stretch a small amount. */
export function stepFor(low: number, step: number): number {
  return low > 0 && step > low / 5 && step >= 1000 ? stepFor(low, Math.round(step / 10)) : step;
}
