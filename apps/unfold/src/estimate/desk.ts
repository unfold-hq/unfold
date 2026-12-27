import type { RefinementDesk } from '../refinement/desk.ts';
import type { Refinement, StorySheet } from '../refinement/types.ts';
import { TaskError } from '../task-providers/shared.ts';
import type { User } from '../types.ts';
import { measure, readCalibration, readFinishedWork, readPace, readProof, type Calibration, type Proof } from './calibration.ts';
import { changedSince, contractTerms, readContractAddress, type ContractChange, type ContractMade, type ContractPlace, type ContractTerms } from './contract.ts';
import { estimate, type Estimate, type GivenHours, type OfferAs, type Terms } from './estimate.ts';
import { offer, paybackMonths, type Offer } from './offer.ts';
import type { EstimateStore } from './store.ts';

/** How the hours of a Tenant's estimates did on its own finished work: from history, and from hours a person gave. */
export type MeasuredProof = { byHistory: Proof; byPerson: Proof };
/** How a Tenant estimates: what its finished work says, and what it decided about money. */
export type EstimateRules = Pick<Terms, 'rateCents' | 'roundToCents' | 'fixed' | 'excludes' | 'pace' | 'once' | 'monthly' | 'sprintWeeks' | 'from'> & { calibration: Calibration; proof: MeasuredProof | null; contract?: ContractPlace | null; changedBy: string; changedAt: string };
/** What people decided about the amount of one Refinement. `yearlyWorthCents` is what the client said it is worth to them per year, never a guess. */
export type EstimateChoices = Pick<Terms, 'given' | 'dropped' | 'budgetCents' | 'hoursPerWeek' | 'startOn' | 'deadlineOn' | 'offerAs' | 'laterPrices'> & { rateCents: number | null; excludes: string[] | null; yearlyWorthCents: number | null; changedBy: string; changedAt: string };
/** What Unfold keeps about the amount of one Refinement: what people decided, and the contract somebody opened with it. */
export type KeptEstimate = EstimateChoices & { contract?: ContractMade };
/** Where contracts are made, what a contract would say now, and what the last one that was opened said. */
export type ContractView = { place: ContractPlace | null; terms: ContractTerms | null; made: (ContractMade & { changed: ContractChange[] }) | null };
/** What someone of the agency sees: the amount, everything under it and the client's side of it. */
export type AgencyView = { ready: true; mayEdit: true; estimate: Estimate; offer: Offer; payback: { soonest: number; latest: number } | null; choices: EstimateChoices; rateCents: number; proof: MeasuredProof | null; contract: ContractView };
/** What someone who may only look sees: the client's side, with nothing that shows how the amount was built. */
export type ViewerView = { ready: true; mayEdit: false; offer: Offer; payback: { soonest: number; latest: number } | null };
/** Why there is no amount yet. */
export type NotReady = { ready: false; mayEdit: boolean; missing: 'rules' | 'stories'; waiting: number };
/** Who may change the Refinements of a Tenant, which Tenants a person reaches, and who sets how a Tenant estimates. */
export type EstimateReach = { reachedTenants(user: User): string[]; mayEdit(user: User, tenant: string): boolean };
export type EstimateDeskOptions = { store: EstimateStore; refinements: Pick<RefinementDesk, 'sheetToEstimate' | 'shown'>; reach: EstimateReach; now?: () => string };

const mostHours = 2000;
const mostCents = 100_000_000_00;
const invalid = (message: string): never => { throw new TaskError(400, 'estimate_invalid', message); };
const noChoices: EstimateChoices = { given: {}, dropped: [], budgetCents: null, rateCents: null, excludes: null, yearlyWorthCents: null, hoursPerWeek: null, startOn: null, deadlineOn: null, offerAs: null, laterPrices: false, changedBy: '', changedAt: '' };

function cents(value: unknown, label: string): number {
  return Number.isSafeInteger(value) && value as number > 0 && value as number <= mostCents ? value as number : invalid(`${label} must be a whole number of cents above 0.`);
}
const centsOrNone = (value: unknown, label: string) => value === null ? null : cents(value, label);
function hoursOf(value: unknown, label: string): number {
  return typeof value === 'number' && value > 0 && value <= mostHours ? value : invalid(`${label} must be above 0 and at most ${mostHours.toLocaleString('en-US')} hours.`);
}
function dayOrNone(value: unknown, label: string): string | null {
  if (value === null) return null;
  const day = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : Number.NaN;
  return !Number.isNaN(day) && new Date(day).toISOString().startsWith(value as string) ? value as string : invalid(`${label} must be a date such as 2027-05-01.`);
}
function offeredAs(value: unknown): OfferAs | null {
  return value === null || value === 'amount' || value === 'range' ? value : invalid('Offer one amount or a range.');
}
function texts(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.length > 40 || value.some(entry => typeof entry !== 'string' || entry.length > 300)) return invalid(`${label} must be a list of at most 40 short texts.`);
  return value.map(entry => (entry as string).trim()).filter(Boolean);
}
function fixedHours(value: unknown): Terms['fixed'] {
  if (!Array.isArray(value) || value.length > 20) return invalid('Fixed hours must be a list of at most 20 entries.');
  return value.map(entry => {
    const { name, hours } = (entry ?? {}) as { name?: unknown; hours?: unknown };
    if (typeof name !== 'string' || !name.trim() || name.length > 120) return invalid('Give each entry of the fixed hours a name.');
    return { name: name.trim(), hours: hoursOf(hours, name.trim()) };
  });
}
function posts(value: unknown): Terms['monthly'] {
  if (!Array.isArray(value) || value.length > 20) return invalid('Amounts beside the work must be a list of at most 20 entries.');
  return value.map(entry => {
    const { name, cents: asked } = (entry ?? {}) as { name?: unknown; cents?: unknown };
    if (typeof name !== 'string' || !name.trim() || name.length > 120) return invalid('Give each amount beside the work a name.');
    return { name: name.trim(), cents: cents(asked, name.trim()) };
  });
}
function sprintLength(value: unknown): number | null {
  return value === null || (Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 8) ? value as number | null : invalid('A sprint takes 1 to 8 whole weeks.');
}
function ownName(value: unknown): string {
  return typeof value === 'string' && value.length <= 120 ? value.trim() : invalid('What the agency calls itself must be a text of at most 120 characters.');
}
function contractPlace(value: unknown): ContractPlace | null {
  if (value === null) return null;
  const { name, address } = (value ?? {}) as { name?: unknown; address?: unknown };
  if (typeof name !== 'string' || !name.trim() || name.length > 60) return invalid('Give the place where contracts are made a name of at most 60 characters.');
  return { name: name.trim(), address: readable(() => readContractAddress(address)) };
}
function readable<T>(read: () => T): T {
  try { return read(); } catch (error) { return invalid(`${(error as Error).message}.`); }
}

/**
 * The amount of a Refinement: the approved Stories, how the Tenant estimates and what people decided, put together on every
 * request, so it always follows the Stories. It asks no model.
 */
export class EstimateDesk {
  private readonly store: EstimateStore;
  private readonly refinements: Pick<RefinementDesk, 'sheetToEstimate' | 'shown'>;
  private readonly reach: EstimateReach;
  private readonly now: () => string;

  constructor({ store, refinements, reach, now = () => new Date().toISOString() }: EstimateDeskOptions) {
    this.store = store; this.refinements = refinements; this.reach = reach; this.now = now;
  }

  private kept(id: string): KeptEstimate { return { ...noChoices, ...this.store.choices(id) }; }

  private view(sheet: StorySheet, rules: EstimateRules | undefined, { contract, ...choices }: KeptEstimate, mayEdit: boolean): AgencyView | ViewerView | NotReady {
    if (!sheet.stories.length) return { ready: false, mayEdit, missing: 'stories', waiting: sheet.waiting };
    if (!rules) return { ready: false, mayEdit, missing: 'rules', waiting: sheet.waiting };
    const rateCents = choices.rateCents ?? rules.rateCents;
    const terms: Terms = { rateCents, roundToCents: rules.roundToCents, fixed: rules.fixed, once: rules.once ?? [], monthly: rules.monthly ?? [], sprintWeeks: rules.sprintWeeks ?? null, from: rules.from ?? '', excludes: choices.excludes ?? rules.excludes, given: choices.given, dropped: choices.dropped, budgetCents: choices.budgetCents, pace: rules.pace ?? null, hoursPerWeek: choices.hoursPerWeek, startOn: choices.startOn, deadlineOn: choices.deadlineOn, offerAs: choices.offerAs, laterPrices: choices.laterPrices };
    const made = estimate(sheet, rules.calibration, terms, rules.proof?.byHistory.ratios), shown = offer(sheet, made, terms), payback = paybackMonths(shown, choices.yearlyWorthCents) ?? null, now = contractTerms(shown);
    return mayEdit ? { ready: true, mayEdit, estimate: made, offer: shown, payback, choices, rateCents, proof: rules.proof, contract: { place: rules.contract ?? null, terms: now, made: contract ? { ...contract, changed: changedSince(contract, now) } : null } } : { ready: true, mayEdit, offer: shown, payback };
  }

  shown(user: User, id: string): AgencyView | ViewerView | NotReady {
    const sheet = this.refinements.sheetToEstimate(user, id), { refinement, mayEdit } = this.refinements.shown(user, id);
    return this.view(sheet, this.store.rules(refinement.tenant), this.kept(id), mayEdit);
  }

  /** The usual hours per approved Story, in halves, for people who may see hours. Empty without an estimate. */
  usualHours(user: User, id: string): Record<string, number> {
    const view = this.shown(user, id);
    return view.ready && view.mayEdit ? Object.fromEntries(view.estimate.stories.map(({ storyId, hours }) => [storyId, Math.max(0.5, Math.round(hours.expected * 2) / 2)])) : {};
  }

  private editable(user: User, id: string): Refinement {
    const { refinement, mayEdit } = this.refinements.shown(user, id);
    if (!mayEdit) throw new TaskError(403, 'forbidden', 'Viewers cannot change this.');
    return refinement;
  }

  /** Records what a person decided. Only what is sent changes; hours for a Story hold for the text it has now, and null takes them back. */
  decide(user: User, id: string, input: Record<string, unknown>): AgencyView | ViewerView | NotReady {
    const refinement = this.editable(user, id), before = this.kept(id), known = new Map(refinement.stories.map(story => [story.id, story]));
    const next: KeptEstimate = { ...before, given: { ...before.given } };
    if (input.given !== undefined) {
      if (!input.given || typeof input.given !== 'object' || Array.isArray(input.given)) return invalid('Hours must be given per Story.');
      for (const [storyId, hours] of Object.entries(input.given)) {
        const story = known.get(storyId) ?? invalid('Choose Stories from the list.');
        if (hours === null) delete next.given[storyId];
        else next.given[storyId] = { hours: hoursOf(hours, story.title), version: story.version, by: user.name } satisfies GivenHours;
      }
    }
    if (input.dropped !== undefined) {
      if (!Array.isArray(input.dropped) || input.dropped.some(storyId => !known.has(storyId))) return invalid('Choose Stories from the list.');
      next.dropped = [...new Set(input.dropped as string[])];
    }
    if (input.budgetCents !== undefined) next.budgetCents = centsOrNone(input.budgetCents, 'The budget');
    if (input.rateCents !== undefined) next.rateCents = centsOrNone(input.rateCents, 'The hourly rate');
    if (input.yearlyWorthCents !== undefined) next.yearlyWorthCents = centsOrNone(input.yearlyWorthCents, 'What it is worth per year');
    if (input.hoursPerWeek !== undefined) next.hoursPerWeek = input.hoursPerWeek === null ? null : hoursOf(input.hoursPerWeek, 'The building hours a week');
    if (input.startOn !== undefined) next.startOn = dayOrNone(input.startOn, 'The start');
    if (input.deadlineOn !== undefined) next.deadlineOn = dayOrNone(input.deadlineOn, 'The deadline');
    if (input.offerAs !== undefined) next.offerAs = offeredAs(input.offerAs);
    if (input.laterPrices !== undefined) next.laterPrices = typeof input.laterPrices === 'boolean' ? input.laterPrices : invalid('Show the prices of what comes later or not.');
    if (input.excludes !== undefined) next.excludes = input.excludes === null ? null : texts(input.excludes, 'What is not included');
    this.store.saveChoices(id, { ...next, changedBy: user.name, changedAt: this.now() });
    return this.shown(user, id);
  }

  /** Keeps with what amount, dates and work somebody opened a contract. `opened` is what they had in front of them, so a contract never counts as up to date with figures a colleague changed meanwhile. */
  openedContract(user: User, id: string, opened: Record<string, unknown>): AgencyView | ViewerView | NotReady {
    const { tenant } = this.editable(user, id), view = this.shown(user, id), place = this.store.rules(tenant)?.contract;
    if (!place) return invalid('Nobody set where contracts are made yet.');
    const terms = (view.ready && view.mayEdit ? view.contract.terms : null) ?? invalid('A contract names one amount, and there is none yet.');
    if ((Object.keys(terms) as (keyof ContractTerms)[]).some(key => terms[key] !== opened[key])) throw new TaskError(409, 'estimate_changed', 'The amount, the dates or the work changed after you opened this page. The contract you just opened still holds what they were, so open it again.');
    this.store.saveChoices(id, { ...this.kept(id), contract: { ...terms, place: place.name, by: user.name, at: this.now() } });
    return this.shown(user, id);
  }

  /** Forgets that a contract was opened, for when nothing came of it. */
  forgetContract(user: User, id: string): AgencyView | ViewerView | NotReady {
    this.editable(user, id);
    const { contract: _, ...choices } = this.kept(id);
    this.store.saveChoices(id, choices);
    return this.shown(user, id);
  }

  private ruled(user: User, tenant: string, { change = false } = {}): void {
    if (!this.reach.reachedTenants(user).includes(tenant)) throw new TaskError(404, 'estimate_rules_not_found', 'There is no such Tenant, or it is outside what your account may see.');
    if (!this.reach.mayEdit(user, tenant)) throw new TaskError(403, 'forbidden', 'Viewers cannot see how estimates are made.');
    if (change && user.role !== 'admin') throw new TaskError(403, 'forbidden', 'Only an administrator changes how estimates are made.');
  }

  rules(user: User, tenant: string): EstimateRules | null { this.ruled(user, tenant); return this.store.rules(tenant) ?? null; }

  /** Sets how a Tenant estimates. The hours come from `work`, its finished work, which is measured and not kept, or from a `calibration` measured elsewhere, with its `proof`. */
  setRules(user: User, tenant: string, input: Record<string, unknown>): EstimateRules {
    this.ruled(user, tenant, { change: true });
    const before = this.store.rules(tenant), at = this.now();
    const measured = input.work === undefined ? null : readable(() => measure(readFinishedWork(input.work), at.slice(0, 10)));
    const calibration = measured?.calibration ?? (input.calibration === undefined ? before?.calibration : readable(() => readCalibration(input.calibration)));
    if (!calibration) return invalid('Send finished work or a calibration first; an estimate has nothing to stand on without it.');
    const given = <T>(value: unknown, read: (value: unknown) => T, otherwise: T | undefined, label: string): T => value !== undefined ? read(value) : otherwise ?? invalid(`${label} is missing.`);
    const rules: EstimateRules = {
      calibration: measured ? { ...calibration, surcharges: before?.calibration.surcharges ?? [], perCriterion: before?.calibration.perCriterion ?? null, comparables: before?.calibration.comparables ?? [] } : calibration,
      proof: measured?.proof ?? (input.proof ? readable(() => readProof(input.proof)) : input.calibration === undefined ? before?.proof ?? null : null),
      pace: input.pace === undefined ? measured?.pace ?? before?.pace ?? null : input.pace === null ? null : readable(() => readPace(input.pace)),
      rateCents: given(input.rateCents, value => cents(value, 'The hourly rate'), before?.rateCents, 'The hourly rate'),
      roundToCents: given(input.roundToCents, value => cents(value, 'The step to round to'), before?.roundToCents, 'The step to round to'),
      fixed: given(input.fixed, fixedHours, before?.fixed ?? [], 'Fixed hours'),
      once: given(input.once, posts, before?.once ?? [], 'What comes once'),
      monthly: given(input.monthly, posts, before?.monthly ?? [], 'What comes every month'),
      sprintWeeks: input.sprintWeeks === undefined ? before?.sprintWeeks ?? null : sprintLength(input.sprintWeeks),
      from: given(input.from, ownName, before?.from ?? '', 'What the agency calls itself'),
      excludes: given(input.excludes, value => texts(value, 'What is not included'), before?.excludes ?? [], 'What is not included'),
      contract: input.contract === undefined ? before?.contract ?? null : contractPlace(input.contract),
      changedBy: user.name, changedAt: at,
    };
    this.store.saveRules(tenant, rules);
    return rules;
  }

  removeRules(user: User, tenant: string): void { this.ruled(user, tenant, { change: true }); this.store.removeRules(tenant); }
}
