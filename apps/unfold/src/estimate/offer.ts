import { corePoints } from '../../public/core/refine-scope.js';
import type { LeftOut, SheetStory, SheetWish, StorySheet } from '../refinement/types.ts';
import { peopleByPart } from '../refinement/people-by-part.ts';
import { unsettled } from '../refinement/sheet.ts';
import { questionsFor, stepFor, type Estimate, type Post, type Terms, type WishPrice } from './estimate.ts';
import { outsideSystems } from './risks.ts';

/** One result the client gets, when it is built, the screens they will recognise from the prototype, and the work it takes. `gives` holds the outcomes people approved, because what the prototype does on a screen may hold things that were set aside. `work` names what is made, for a contract, which must not promise those outcomes. */
export type OfferPart = { title: string; outcome: string; from: number | null; to: number | null; screens: { name: string; gives: string[] }[]; work: string[] };
/**
 * What the client reads, in the order a proposal has: what it is for, the amount and the time, what they get, what no screen
 * shows, what comes later and why, what is not included, what it assumes and what they still have to answer. `amountCents` is
 * one amount when `low` and `high` are equal, and null while no Story is settled. `core` is empty when a Story the goal cannot do
 * without was left out, because it would promise too much, and never holds what is in no Story. `unseen` leaves out a Story that only does what `core` tells, because it names no screen and often has one. `mostUnseen` says that work no screen shows is more than half of it.
 * `once` and `monthly` come beside the amount, and `systems` are the outside systems the client has to give access to. `later` names what `postponed` also gives the reasons for, and `named` says which part in the work the people have whom these texts still call by name: every text speaks of people by that part where it is sure of it. It carries no hours and no rate, and of a Story only what it is called.
 */
export type Offer = {
  name: string; client: string; from: string; purpose: string; core: string[]; amountCents: { low: number; high: number } | null; includes: string[];
  once: Post[]; monthly: Post[]; weeks: number | null; sprints: { count: number; weeks: number } | null; startOn: string | null; endsOn: string | null; parts: OfferPart[]; unseen: string[]; mostUnseen: boolean;
  later: string[]; postponed: { what: string; why: string; instead?: string; cents?: number; askedFor?: true }[]; excludes: string[]; assumes: { ask: string; answer: string }[]; open: string[]; systems: string[]; named?: { who: string; part: string }[];
};

/** The Epic that shows a screen: the one with most Stories for it, the earliest when it is a tie. */
function screensByEpic(sheet: StorySheet, kept: readonly SheetStory[]): Map<string, OfferPart['screens']> {
  const shown = new Map<string, OfferPart['screens']>();
  for (const { id, name } of sheet.essence?.screens ?? []) {
    const counted = sheet.epics.map(epic => ({ id: epic.id, stories: kept.filter(story => story.epicId === epic.id && story.covers.includes(id)).length }));
    const most = counted.reduce((best, one) => one.stories > best.stories ? one : best, { id: '', stories: 0 });
    if (most.stories) shown.set(most.id, [...shown.get(most.id) ?? [], { name, gives: [...new Set(kept.filter(story => story.epicId === most.id && story.covers.includes(id)).map(story => story.value.outcome).filter(Boolean))] }]);
  }
  return shown;
}

/** The work as its Stories name it, one line for each part of the product. It reads the Stories and not what the prototype was found to hide, because an answer can have moved some of that to later. */
function byPart(stories: readonly SheetStory[]): string[] {
  const parts = new Map<string, string[]>();
  for (const { title } of stories) {
    const [part = title, ...does] = title.split(': ');
    parts.set(part, [...parts.get(part) ?? [], ...(does.length ? [does.join(': ')] : [])]);
  }
  return [...parts].map(([part, does]) => does.length ? `${part}: ${does.join('; ')}` : part);
}

/** What somebody or an answer left out, by the name the client knows it by: a whole part, a whole screen, or else the piece of work. What had to be found out first says nothing to a client. */
function namesOf(sheet: StorySheet, kept: readonly SheetStory[], out: readonly LeftOut[]): Offer['postponed'] {
  const stays = new Set(kept.map(story => story.epicId)), covered = new Set(kept.flatMap(story => story.covers));
  const screens = new Map(sheet.essence?.screens.map(({ id, name }) => [id, name])), names = new Map<string, string>();
  const add = (what: string, why: string) => names.set(what, names.get(what) || why);
  for (const { epic, why } of out) if (!stays.has(epic.id)) add(epic.title, why);
  for (const { epic, title, kind, covers, why } of out) {
    if (!stays.has(epic.id) || kind === 'research') continue;
    const shown = covers.filter(id => screens.has(id)), gone = shown.filter(id => !covered.has(id));
    for (const id of gone) add(screens.get(id)!, why);
    if (!gone.length || gone.length < shown.length) add(title, why);
  }
  return [...names].map(([what, why]) => ({ what, why }));
}

/** What the client may miss: what was set aside, the wishes for later, and what was left out of the scope or of the amount. */
function comesLater(sheet: StorySheet, kept: readonly SheetStory[], out: readonly LeftOut[], prices: readonly WishPrice[]): Offer['postponed'] {
  const later = sheet.wishes.filter(wish => wish.state === 'later'), sure = new Map(prices.filter(price => !price.uncertain && price.byCents > 0).map(price => [price.id, price.byCents]));
  const costs = (wish: SheetWish | undefined) => wish && sure.has(wish.id) ? { cents: sure.get(wish.id)! } : {};
  return [
    ...(sheet.essence?.setAside ?? []).filter(one => !one.keep).map(({ id, what, why, instead }) => ({ what, why, ...(instead ? { instead } : {}), ...costs(later.find(wish => wish.asideId === id)) })),
    ...later.filter(wish => !sheet.essence?.setAside.some(one => one.id === wish.asideId)).map(wish => ({ what: wish.title, why: wish.why, askedFor: true as const, ...costs(wish) })),
    ...namesOf(sheet, kept, out),
  ];
}

/** The client's side of an estimate. It is one amount that carries the risk, unless a person chose the range or too much is still uncertain for one amount. A range runs from what is expected, open work included, to the amount that carries the risk: a client remembers the lowest figure, so it is never below what the agency expects itself. */
export function offer(sheet: StorySheet, made: Estimate, terms: Terms): Offer {
  const left = new Set(terms.dropped), kept = sheet.stories.filter(story => !left.has(story.id));
  const dropped = sheet.stories.filter(story => left.has(story.id)).map(story => ({ ...story, epic: sheet.epics.find(epic => epic.id === story.epicId)!, why: '' })), out: LeftOut[] = [...dropped, ...sheet.leftOut];
  const { expected } = made.amountCents, step = stepFor(expected, terms.roundToCents), built = kept.filter(story => story.kind !== 'research');
  const as = terms.offerAs ?? (made.readiness.say === 'find_out_first' ? 'range' : 'amount'), one = as === 'amount' && made.safe ? made.safe.amountCents : null;
  const spans = new Map(made.timeline?.phases.map(phase => [phase.epicId, phase])), screens = screensByEpic(sheet, kept);
  const screenIds = new Set(sheet.essence?.screens.map(screen => screen.id)), shows = (story: SheetStory) => story.covers.some(id => screenIds.has(id));
  const core = out.some(story => story.worth === 'must') ? [] : corePoints(sheet.essence).filter(point => !sheet.missing.some(({ id }) => id === point.id)), told = new Set(core.map(({ id }) => id));
  const outOfSight = (stories: readonly SheetStory[]) => screenIds.size ? stories.filter(story => !shows(story) && !(story.covers.length && story.covers.every(id => told.has(id)))) : [];
  const hours = new Map(made.stories.map(story => [story.storyId, story.hours.expected])), hoursOf = (stories: readonly SheetStory[]) => stories.reduce((total, story) => total + (hours.get(story.id) ?? 0), 0);
  const asksClient = questionsFor(sheet, kept).filter(question => question.state === 'for_client' || (question.weight === 'high' && unsettled(question))).map(question => question.ask);
  const asks = [...new Set([...kept.filter(story => story.tentative).flatMap(story => story.openQuestions), ...asksClient])], later = comesLater(sheet, kept, out, terms.laterPrices ? made.wishes : []), epics = sheet.epics.filter(epic => kept.some(story => story.epicId === epic.id));
  const { mend, reason, named } = peopleByPart({
    people: sheet.essence?.people ?? [], client: sheet.refinement.client, language: sheet.refinement.language,
    said: [...epics.flatMap(({ title, outcome }) => [title, outcome]), ...kept.flatMap(({ title, value }) => [title, value.outcome]), ...later.flatMap(({ what, why, instead = '' }) => [what, why, instead]), ...made.assumed.flatMap(({ ask, answer }) => [ask, answer]), ...asks],
  });
  const parts = epics.map(epic => ({ title: mend(epic.title), outcome: mend(epic.outcome), from: spans.get(epic.id)?.from ?? null, to: spans.get(epic.id)?.to ?? null, screens: (screens.get(epic.id) ?? []).map(({ name, gives }) => ({ name, gives: gives.map(mend) })), work: built.filter(story => story.epicId === epic.id).map(story => mend(story.title)) }));
  const postponed = later.map(one => ({ ...one, what: mend(one.what), why: reason(one.why), ...(one.instead ? { instead: mend(one.instead) } : {}) })), assumes = made.assumed.map(({ ask, answer }) => ({ ask: mend(ask), answer: mend(answer) })), open = asks.map(mend);
  const byName = named([...parts.flatMap(({ title, outcome, work }) => [title, outcome, ...work]), ...postponed.flatMap(({ what, instead = '' }) => [what, instead]), ...assumes.flatMap(({ ask, answer }) => [ask, answer]), ...open]);
  return {
    name: sheet.refinement.name, client: sheet.refinement.client, from: terms.from, purpose: sheet.essence?.purpose ?? '',
    core: core.map(({ what }) => what),
    amountCents: one ? { low: one, high: one } : expected > 0 && made.safe ? { low: Math.min(Math.ceil(expected / step) * step, made.safe.amountCents), high: made.safe.amountCents } : null,
    includes: made.surcharges.map(entry => entry.name),
    once: terms.once, monthly: terms.monthly, weeks: made.timeline?.weeks ?? null, sprints: made.timeline && terms.sprintWeeks ? { count: Math.ceil(made.timeline.weeks / terms.sprintWeeks), weeks: terms.sprintWeeks } : null, startOn: made.timeline?.startOn ?? null, endsOn: made.timeline?.endsOn ?? null,
    parts,
    unseen: byPart(outOfSight(built)).map(mend),
    mostUnseen: hoursOf(outOfSight(kept)) > hoursOf(kept) / 2,
    later: postponed.map(one => one.what), postponed, excludes: made.excludes, assumes,
    open, systems: outsideSystems(kept),
    ...(byName.length ? { named: byName } : {}),
  };
}

/** Months until the client has earned the amount back, from what the client said it is worth per year. Undefined without the client's own figure. */
export function paybackMonths(made: Pick<Offer, 'amountCents'>, yearlyWorthCents: number | null): { soonest: number; latest: number } | undefined {
  if (!made.amountCents || yearlyWorthCents === null || !(yearlyWorthCents > 0)) return undefined;
  const months = (cents: number) => Math.ceil(cents / yearlyWorthCents * 12);
  return { soonest: months(made.amountCents.low), latest: months(made.amountCents.high) };
}
