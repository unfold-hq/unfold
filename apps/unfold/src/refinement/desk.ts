import { askedByAnswer, coreId, corePoints, gaps, inAmount, standingClashes, unplaced, withoutCircles } from '../../public/core/refine-scope.js';
import { createHash, randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { cleanText } from '../ask/service.ts';
import type { EndedReading } from '../notify/refinement-notices.ts';
import { TaskError } from '../task-providers/shared.ts';
import { defaultTenant, validTenancyId } from '../tenancy.ts';
import type { User } from '../types.ts';
import { likelyOrigin, materialLimits, unpackMaterial, type ReadyFile } from './files.ts';
import { languageOf } from './language.ts';
import { ModelError, type ModelUse, type StructuredModel } from './model.ts';
import { questionsText, refinementLanguages } from './prompts.ts';
import { blankStory, pointsOfPart, Refiner, alreadyAsks, together, withPutBack, withSentence, type AnswerFound, type Combed, type Progress, type RefinerSettings, type StoryBody, type Unfilled, type WorkedWish } from './refiner.ts';
import { sheetOf, unsettled } from './sheet.ts';
import type { RefinementStore } from './store.ts';
import { sizeOf, tookBefore, type TimedKind } from './times.ts';
import { storyClarities, storyKinds, storySizes, storyWorths, type Board, type Clash, type Epic, type Essence, type Evidence, type Fact, type Material, type MaterialOrigin, type MaterialSource, type Question, type Reader, type Refinement, type RefinementFailure, type RefinementRun, type RefinementSummary, type RefinementWork, type SetAside, type Story, type StoryBefore, type StoryCheck, type StorySheet, type TimedReader, type Wish } from './types.ts';

/** Who reaches and edits which Tenant's Refinements, and what a Client Project says that every question to the model starts with. `projectText` gives that text for work that goes on after a restart, when nobody asks. */
export type RefinementReach = { reachedTenants(user: User): string[]; mayEdit(user: User, tenant: string): boolean; project(user: User, id: string): { tenant: string; name: string; text: string }; projectText(id: string): string };
/** A model that reads material here, under the name people choose it by. `knowledge` says that it may read what comes from the knowledge source. */
export type ReadingModel = Reader & Omit<RefinerSettings, 'name'> & { knowledge?: boolean; model: Pick<StructuredModel, 'ask' | 'model'> };
/** One thing taken from the knowledge source, as the text the model reads. */
export type KnownText = { path: string; text: string; source: MaterialSource };
type Run = { by: string; project: string; restarts?: number };
export type RefinementDeskOptions = { store: RefinementStore; reach: RefinementReach; readers?: ReadingModel[]; secrets?: readonly string[]; now?: () => string };

const nameLimit = 120;
const briefLimit = 8000;
const remarkLimit = 2000;
const mostRestarts = 3;
const mostWishes = 60;
const invalid = (message: string): never => { throw new TaskError(400, 'refinement_invalid', message); };
const conflict = (code: string, message: string): never => { throw new TaskError(409, code, message); };

function line(value: unknown, label: string, most: number): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') return invalid(`${label} must be text.`);
  const text = value.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim();
  return text.length > most ? invalid(`${label} must be at most ${most.toLocaleString('en-US')} characters.`) : text;
}
function lines(value: unknown, label: string, most: number): string[] {
  if (!Array.isArray(value)) return invalid(`${label} must be a list.`);
  if (value.length > most) return invalid(`${label} holds at most ${most} entries.`);
  return value.map(entry => line(entry, label, 600)).filter(Boolean);
}
const oneOf = <T extends string>(value: unknown, choices: readonly T[], label: string): T => choices.includes(value as T) ? value as T : invalid(`${label} must be one of ${choices.join(', ')}.`);
const nextId = (prefix: string, taken: { id: string }[]) => `${prefix}-${taken.reduce((most, { id }) => Math.max(most, Number(id.slice(prefix.length + 1)) || 0), 0) + 1}`;
const storyIds = ({ stories, wishes = [] }: Pick<Refinement, 'stories' | 'wishes'>): { id: string }[] => [...stories, ...wishes.flatMap(wish => wish.stories)];
const epicIds = ({ epics, wishes = [] }: Pick<Refinement, 'epics' | 'wishes'>): { id: string }[] => [...epics, ...wishes.flatMap(({ epic }) => epic ? [epic] : [])];
const settledQuestion = (question: Question) => question.state !== 'open';
const allOf = (...lists: string[][]): string[] => [...new Set(lists.flat())];
/** The answer the work goes by: the one a person gave, and otherwise the proposal. */
const goesBy = ({ state, answer, proposal }: Pick<Question, 'state' | 'answer' | 'proposal'>) => state === 'answered' ? answer : proposal;
/** The question as it was before anybody looked whether a Story is missing for its answer. */
const unchecked = ({ checkedBy: _, finding: _finding, ...question }: Question): Question => question;

const fields: { [Key in keyof StoryBody]?: (value: unknown, story: Story, refinement: Refinement) => StoryBody[Key] } = {
  title: value => line(value, 'Title', 200) || invalid('Give the Story a title.'),
  role: value => line(value, 'Role', 120), want: value => line(value, 'What they want', 600), soThat: value => line(value, 'Why', 600),
  kind: value => oneOf(value, storyKinds, 'Kind'), worth: value => oneOf(value, storyWorths, 'Worth'), clarity: value => oneOf(value, storyClarities, 'Clarity'), size: value => oneOf(value, storySizes, 'Size'),
  acceptance: value => lines(value, 'Checks', 40), outOfScope: value => lines(value, 'Not included', 12), systems: value => lines(value, 'Systems', 10),
  value: (value, story) => ({ outcome: line((value as { outcome?: unknown } | null)?.outcome, 'Value', 600), basis: oneOf((value as { basis?: unknown } | null)?.basis ?? story.value.basis, ['client', 'assumed'] as const, 'Basis') }),
  covers: (value, _, refinement) => { const ids = new Set([...refinement.essence?.screens ?? [], ...refinement.essence?.hidden ?? [], ...refinement.essence?.steps ?? [], ...refinement.essence?.setAside ?? [], ...corePoints(refinement.essence)].map(entry => entry.id)); return lines(value, 'What it covers', 60).filter(id => ids.has(id)); },
  assumes: (value, _, refinement) => lines(value, 'Questions', 20).filter(id => refinement.questions.some(question => question.id === id)),
  dependsOn: (value, story, refinement) => lines(value, 'Stories that come first', 20).filter(id => id !== story.id && refinement.stories.some(other => other.id === id)),
};

/** What a Story says, to put back later. */
const textOf = ({ title, role, want, soThat, value, kind, worth, clarity, size, acceptance, outOfScope, systems, covers, evidence, assumes, dependsOn, check }: Story): StoryBefore => ({ title, role, want, soThat, value, kind, worth, clarity, size, acceptance, outOfScope, systems, covers, evidence, assumes, dependsOn, ...(check ? { check } : {}) });
const withoutPrevious = ({ previous: _, ...story }: Story): Story => story;
/** Whether a Story still does the work that another one does too, after a change that should have taken it out. */
const stillDoes = ({ kind, stories }: Clash, { id, want, acceptance }: Story) => kind === 'same_work' && stories.some(said => said.id === id && [want, ...acceptance].includes(said.words));
const answersChanged = (story: Story) => `The answers to ${story.assumes.join(', ')} changed since this was written. Bring the Story in line with the answers as they are now.`;

/**
 * The text a model wrote for a Story, or for the parts it split it into, with what the Story held and no text names. Parts do the work of the Story together, so such a point or answer stays with the first, and a part that names no point shares those of the Story.
 * A remark on a Story that stays whole can take something out: there the list in its text counts, unless that is empty. A Story that was brought up to date with its answers goes by all of them still. A text without places of its own keeps those of the Story.
 */
function withWhatItHeld(story: Story, bodies: StoryBody[]): StoryBody[] {
  const split = bodies.length > 1;
  const kept = (of: 'covers' | 'assumes', all: boolean) => {
    const [first] = bodies, named = new Set(bodies.flatMap(body => body[of]));
    return all || !first[of].length ? [...first[of], ...story[of].filter(id => !named.has(id))] : first[of];
  };
  const points = (covers: string[]) => split ? pointsOfPart(covers, story.covers) : covers;
  return bodies.map((body, place) => ({ ...body, covers: points(place ? body.covers : kept('covers', split)), ...(place ? {} : { assumes: kept('assumes', split || story.outdated) }), evidence: body.evidence.length ? body.evidence : story.evidence }));
}

/** What has to work first, with other words for the lines that `value` names. A line that gets no words is taken out. */
function reworded(essence: Essence, value: unknown): string[] {
  if (value === undefined) return essence.core;
  if (!Array.isArray(value)) return invalid('What has to work first must be a list.');
  const said = new Map(value.map((entry: { id?: unknown; what?: unknown } | null) => [entry?.id, typeof entry?.what === 'string' ? line(entry.what, 'What has to work first', 600) : invalid('Say what each line becomes.')]));
  const known = new Set<unknown>(corePoints(essence).map(({ id }) => id));
  if ([...said.keys()].some(id => !known.has(id))) throw new TaskError(404, 'refinement_entry_not_found', 'This is gone from the list.');
  return essence.core.map((what, place) => said.get(coreId(place)) ?? what);
}

/** Whether what a model wrote for a Story says what `before` said. The places in the material it rests on do not count. */
const sameAsBefore = (before: StoryBefore, { evidence: _, ...body }: StoryBody) => Object.entries(body).every(([part, value]) => isDeepStrictEqual(value, before[part as keyof StoryBody]));
/** The pairs that were settled since a Story said this. A Story that changed before there could be more of them has one. */
const settledSince = ({ clash, clashes = clash ? [clash] : [] }: StoryBefore): Clash[] => clashes;
/** The first thing that went wrong in work on several Stories, once the rest is done. */
function throwFirst(results: PromiseSettledResult<unknown>[]): void {
  const failed = results.flatMap(result => result.status === 'rejected' ? [result.reason] : []);
  if (failed.length) throw failed.find(error => error instanceof ModelError) ?? failed[0];
}

function runOf(refinement: Refinement): RefinementRun {
  const { id, reader = '', model, readAt, use, work, failure, essence, questions, epics, stories, unread } = refinement;
  const inScope = stories.filter(story => story.state !== 'left_out');
  return {
    id, reader: reader || model, model, readAt, use, working: Boolean(work), failed: Boolean(failure), unread: unread.length,
    screens: essence?.screens.map(({ name }) => name) ?? [], hidden: essence?.hidden.map(({ what }) => what) ?? [], setAside: essence?.setAside.filter(({ keep }) => !keep).map(({ what }) => what) ?? [],
    questions: questions.map(({ ask, weight }) => ({ ask, heavy: weight === 'high' })), epics: epics.map(epic => ({ title: epic.title, stories: inScope.filter(story => story.epicId === epic.id).map(({ title }) => title) })),
    checks: inScope.reduce((sum, story) => sum + story.acceptance.length, 0), approved: inScope.filter(({ state }) => state === 'approved').length, missing: gaps(refinement).map(({ what }) => what),
  };
}

/** A zip that brings mostly files already here is a newer version and replaces them. Of any other zip, a file whose path is taken goes in a folder of its own, so that two projects do not overwrite each other. */
const hourMs = 3_600_000;
const trailLength = 6;
const trailOf = ({ latest, trail = [] }: RefinementWork, next?: string) => next === undefined || !latest || latest === next ? trail : [...trail.filter(entry => entry !== latest && entry !== next), latest].slice(-trailLength);
/** Why a piece of model work stopped: with the Story or the wish it was about, and how much of a reading is kept. */
const failureOf = ({ kind, done, storyId }: RefinementWork, code: string, message: string, at: string): RefinementFailure => ({ kind, code, message, at, ...(storyId ? { storyId } : {}), ...(kind === 'read' && done ? { kept: done } : {}) });

function stoppedText(by: 'restart' | 'person', { kind, done, of }: RefinementWork): string {
  const why = by === 'restart' ? 'Unfold restarted while the model was working.' : 'You stopped this.';
  if (kind !== 'read') return `${why} What was written is kept; go on when you are ready.`;
  return done ? `${why} The model had read ${done} of ${of} parts. They are kept, so going on starts with the rest.` : `${why} Nothing was read yet.`;
}

/** Puts what nobody would build on the Story it belongs to, or adds a Story for it in its Epic, one for all that gets the same title. A Story that an answer asks for goes by that answer. A Story somebody approved meanwhile stays as it is. */
function withUnfilled(refinement: Refinement, unfilled: Unfilled[]): Story[] {
  const all = [...refinement.stories];
  for (const { what, usedBy, check, covers = [], ...place } of unfilled) {
    const fill = { what, usedBy }, more = (story: Story): Story => ({ ...story, covers: allOf(story.covers, covers), acceptance: [...story.acceptance, check], fills: [...story.fills ?? [], fill], assumes: askedByAnswer(fill) ? allOf(story.assumes, [usedBy]) : story.assumes });
    const at = all.findIndex('storyId' in place ? story => story.id === place.storyId : story => !story.written && story.state === 'proposed' && story.epicId === place.epicId && story.title === place.title);
    if (at >= 0) { if (all[at].state === 'proposed') all[at] = { ...more(all[at]), version: all[at].version + (all[at].written ? 1 : 0) }; continue; }
    if ('storyId' in place) continue;
    const last = all.findLastIndex(story => story.epicId === place.epicId);
    all.splice(last < 0 ? all.length : last + 1, 0, more({ ...blankStory(nextId('st', [...all, ...storyIds(refinement)]), place.epicId), title: place.title, kind: place.kind, worth: all.find(story => story.id === usedBy)?.worth ?? 'should' }));
  }
  return all;
}

/** Puts right in the Stories what the check found. A sentence somebody changed meanwhile stays, and so does a Story somebody decided on. */
const withChecks = ({ stories, language }: Refinement, checks: ReadonlyMap<string, StoryCheck>): Story[] => stories.map(story => {
  const check = story.state === 'proposed' ? checks.get(story.id) : undefined;
  if (!check) return story;
  let right = story;
  const changed = check.changed.filter(({ was, now }) => { const before = right; right = withSentence(before, was, now, language); return right !== before; });
  return { ...right, check: { ...check, changed }, version: story.version + (changed.length ? 1 : 0) };
});

const notCombed = 'Nobody compared the buttons and steps in this file with the Stories, because the model gave no usable answer. Look at it yourself.';
/** Keeps the steps the written Stories missed, and names the files nobody could compare with them. */
function withCombed(refinement: Refinement, { steps, unfilled, unseen }: Combed): Refinement {
  const { essence, unread } = refinement;
  return { ...refinement, combed: unseen.length ? 'part' : 'all', essence: essence && { ...essence, steps }, unread: [...unread, ...unseen.map(path => ({ path, why: notCombed }))], stories: withUnfilled(refinement, unfilled) };
}
/** The Refinement as it was before the prototype was compared with its Stories. A step a person left out stays out by its name, because the steps are found and numbered anew. */
function uncombed({ essence, unread, ...refinement }: Refinement): Refinement {
  const { steps: _, ...before } = essence ?? { steps: [] };
  return { ...refinement, combed: undefined, unread: unread.filter(({ why }) => why !== notCombed), essence: essence && { ...before as Essence, setAside: essence.setAside.map(({ point, ...entry }) => point && !point.startsWith('p-') ? { ...entry, point } : entry) } };
}

/** Puts the parts of each Story that was too large in its place. A Story somebody changed or decided on meanwhile stays whole. */
function withParts(refinement: Refinement, split: { story: Story; bodies: StoryBody[] }[]): Story[] {
  const all = [...refinement.stories], taken = storyIds(refinement);
  for (const { story, bodies: [first, ...others] } of split) {
    const at = all.findIndex(({ id, version, state }) => id === story.id && version === story.version && state === 'proposed');
    if (at < 0) continue;
    const added = others.map((body): Story => { const id = nextId('st', taken); taken.push({ id }); return { ...blankStory(id, story.epicId), ...body, written: true }; });
    all.splice(at, 1, { ...all[at], ...first, version: story.version + 1 }, ...added);
  }
  return withoutCircles(all);
}

/** Lets the Stories go by the answers they turn out to build, and keeps what `by` says about an answer that none builds. An answer that somebody changed or looked at meanwhile stays as it is. */
function withFound(refinement: Refinement, asked: Refinement, found: ReadonlyMap<string, AnswerFound>, by: string): Refinement {
  const loose = new Set<string>(unplaced(refinement).filter((question: Question) => { const was = asked.questions.find(({ id }) => id === question.id); return was && goesBy(was) === goesBy(question); }).map((question: Question) => question.id));
  const standing = [...found].filter(([id]) => loose.has(id)), about = new Map(standing);
  const builds = (story: Story) => standing.flatMap(([id, { storyIds }]) => storyIds.includes(story.id) && story.state !== 'left_out' ? [id] : []);
  return {
    ...refinement,
    stories: refinement.stories.map(story => { const more = builds(story); return more.length ? { ...story, assumes: allOf(story.assumes, more) } : story; }),
    questions: refinement.questions.map(question => { const one = about.get(question.id); return !one ? question : one.storyIds.length ? unchecked(question) : { ...question, finding: one.because, ...(one.nothing ? { checkedBy: by } : {}) }; }),
  };
}

/** Adds the work that answers ask for and no Story builds. An answer that a Story goes by meanwhile gets nothing more. What was set aside and is work after all is put back, because the client must not read it under what is not included. */
function withAsked(refinement: Refinement, unfilled: Unfilled[]): Refinement {
  const open = new Set<string>(unplaced(refinement).map((question: Question) => question.id)), asked = unfilled.filter(({ usedBy }) => open.has(usedBy));
  const stories = withUnfilled(refinement, asked), added = new Set(stories.flatMap(({ fills = [] }) => fills.map(({ usedBy }) => usedBy)));
  const covered = new Set(stories.flatMap(story => story.covers)), putBack = new Map(asked.flatMap(({ usedBy, covers = [] }) => covers.filter(id => covered.has(id)).map((id): [string, string] => [id, usedBy])));
  return { ...refinement, stories, questions: refinement.questions.map(question => added.has(question.id) ? unchecked(question) : question), essence: refinement.essence && withPutBack(refinement, putBack) };
}

/** Lets each proposed Story wait on the ones that make what it uses, on top of what it waits on already. Only work on the environment waits on the environment, because the rest is built with a stand-in for it. */
function withOrder(stories: Story[], first: ReadonlyMap<string, string[]>): Story[] {
  const environment = new Set(stories.filter(({ kind }) => kind === 'infrastructure').map(({ id }) => id));
  const waitsOn = ({ id, kind, dependsOn }: Story) => [...new Set([...dependsOn, ...first.get(id) ?? []])].filter(other => kind === 'infrastructure' || !environment.has(other));
  return withoutCircles(stories.map(story => story.state === 'proposed' ? { ...story, dependsOn: waitsOn(story) } : story));
}

function besideOthers(files: ReadyFile[], name: string, materials: Refinement['materials']): ReadyFile[] {
  const taken = new Set(materials.map(material => material.path));
  const same = files.filter(file => taken.has(file.path)).length;
  if (!/\.zip$/i.test(name) || same * 2 > files.length) return files;
  const folder = name.replace(/^.*[/\\]/, '').replace(/\.zip$/i, '');
  return files.map(file => taken.has(file.path) ? { ...file, path: `${folder}/${file.path}` } : file);
}


const withoutTickets = ({ board }: Refinement): Pick<Partial<Refinement>, 'board'> => board ? { board: { ...board, tickets: [], former: [...board.former ?? [], ...board.tickets.filter(ticket => ticket.id)] } } : {};

const unworked = { question: '', options: [], answer: '', epic: null, stories: [], took: [], changes: [], already: [], state: 'open' } satisfies Partial<Wish>;
/** The wishes without what was worked out for them, for when the work is divided afresh. One about a point that is now in the division itself goes. */
function wishesUnworked({ wishes, essence }: Refinement, { read = false } = {}): Pick<Partial<Refinement>, 'wishes'> {
  if (!wishes) return {};
  const kept = (wish: Wish) => !read && essence?.setAside.some(entry => entry.id === wish.asideId && entry.keep);
  return { wishes: wishes.filter(wish => !kept(wish)).map(wish => ({ ...wish, ...unworked, asideId: read ? '' : wish.asideId })) };
}

/** Gives the Stories of a wish the ids they keep, and a new Epic its own. */
function numbered(refinement: Refinement, wish: Wish, { stories, epic, ...said }: WorkedWish): Wish {
  const place: Epic = 'id' in epic ? refinement.epics.find(entry => entry.id === epic.id)! : { id: nextId('e', epicIds(refinement)), ...epic };
  const ids = new Map<string, string>(), taken = storyIds(refinement);
  for (const { id } of stories) { const own = nextId('st', taken); taken.push({ id: own }); ids.set(id, own); }
  const own = (id: string) => ids.get(id) ?? id;
  return { ...wish, ...said, epic: stories.length ? place : null, stories: withoutCircles(stories.map(({ id, body }) => ({ ...blankStory(own(id), place.id), ...body, dependsOn: body.dependsOn.map(own), written: true, changedBy: wish.by }))) };
}

/** Adds the questions Stories cannot do without. The same question of two Stories is asked once, and each goes by its proposal. */
function withQuestions(refinement: Refinement, asked: ReadonlyMap<string, Omit<Question, 'id'>>): Refinement {
  const questions = [...refinement.questions];
  const places = new Map<string, Question>();
  for (const [storyId, question] of asked) {
    const known = questions.find(other => alreadyAsks(other, question));
    const place = known ?? { id: nextId('q', questions), ...question };
    if (!known) questions.push(place);
    places.set(storyId, place);
  }
  const stories = refinement.stories.map((story): Story => { const question = places.get(story.id); return question ? { ...story, assumes: [...new Set([...story.assumes, question.id])], outdated: story.outdated || question.state === 'answered', clarity: story.clarity === 'unclear' ? 'partly' : story.clarity } : story; });
  return { ...refinement, questions, stories };
}

const withCheck = (story: Story, check: string): Story => story.acceptance.includes(check) ? story : { ...withoutPrevious(story), acceptance: [...story.acceptance, check], version: story.version + 1 };
const withoutCheck = (story: Story, check: string): Story => story.acceptance.includes(check) ? { ...withoutPrevious(story), acceptance: story.acceptance.filter(entry => entry !== check), version: story.version + 1 } : story;
const changedBy = (stories: Story[], changes: Wish['changes'], change: (story: Story, check: string) => Story): Story[] => stories.map(story => changes.filter(entry => entry.storyId === story.id).reduce((next, { check }) => change(next, check), story));
/** The essence without what the answer to a question put back in the first version, or any answer. */
const withoutPutBack = (essence: Refinement['essence'], questionId = ''): Refinement['essence'] => essence && { ...essence, setAside: essence.setAside.map((entry): SetAside => { const { keptBy, ...rest } = entry; return keptBy && (!questionId || keptBy === questionId) ? { ...rest, keep: false } : entry; }) };
/** A screen, hidden work or a step that is in no Story, as something a person leaves out of the first version. */
function leftOutPoint(refinement: Refinement, id: string, by: string): SetAside | undefined {
  const { essence } = refinement, found = [...essence?.screens ?? [], ...essence?.hidden ?? [], ...essence?.steps ?? []].find(entry => entry.id === id), gap = gaps(refinement).find(entry => entry.id === id);
  return essence && found && gap ? { id: nextId('x', essence.setAside), point: id, what: gap.what, why: '', evidence: found.evidence, keep: false, chosenBy: by } : undefined;
}
const asideKept = ({ essence }: Refinement, id: string, keep: boolean): Refinement['essence'] => essence && { ...essence, setAside: essence.setAside.map(entry => entry.id === id ? { ...entry, keep } : entry) };

/** Keeps the text a person approved while a Story is written again. */
function approvedBefore(story: Story): Pick<Story, 'lastApproved'> {
  const { title, kind, size, acceptance } = story;
  return story.state === 'approved' ? { lastApproved: { title, kind, size, acceptance } } : {};
}
const undecided = ({ lastApproved: _, heldBy: __, leftOutBy: ___, previous: ____, ...story }: Story): Story => ({ ...story, outdated: story.outdated && story.written });

/** The Refinement with every place found in these files as `change` makes it, wherever it stands. */
function withEvidence(refinement: Refinement, paths: ReadonlySet<string>, change: (place: Evidence) => Evidence): Refinement {
  return JSON.parse(JSON.stringify(refinement), (key, value) => key === 'evidence' && Array.isArray(value) ? value.map((place: Evidence) => paths.has(place.path) ? change(place) : place) : value) as Refinement;
}
/** What the context said without the points that only these files made. */
const factsBeside = (facts: Fact[], paths: ReadonlySet<string>): Fact[] => facts.filter(({ evidence }) => !evidence.length || evidence.some(({ path }) => !paths.has(path)));

/**
 * Refining a prototype: material goes in, a model reads it and asks what is missing, a person answers, the model writes
 * Epics and Stories, and a person changes, approves or leaves out each one. What a person decided is never overwritten
 * by the model without them asking. Model work runs on after the request. After a restart `resume` goes on with what was
 * being read or written, visibly and a limited number of times; what a person stopped stays stopped.
 */
export class RefinementDesk {
  private readonly store: RefinementStore;
  private readonly reach: RefinementReach;
  private readonly models: readonly ReadingModel[];
  private readonly secrets: readonly string[];
  private readonly now: () => string;
  private closing = false;
  private lapsing: NodeJS.Timeout | undefined;
  private readonly running = new Map<string, { stop: AbortController; done: Promise<void> }>();

  constructor({ store, reach, readers = [], secrets = [], now = () => new Date().toISOString() }: RefinementDeskOptions) {
    this.store = store; this.reach = reach; this.models = readers; this.secrets = secrets; this.now = now;
  }

  /** Starts taking away what is past its end date, and goes on with the reading and writing that a restart cut off. Work that was cut off too often, or that cannot go on, ends with a message instead. */
  resume(): void {
    this.lapse();
    this.lapsing = setInterval(() => this.lapse(), hourMs).unref();
    for (const left of this.store.working()) {
      const work = left.work!;
      const restarts = (work.restarts ?? 0) + 1;
      const idle = this.lapsed({ ...left, work: null });
      try {
        if (restarts > mostRestarts || work.kind === 'revise' || work.kind === 'wish') throw new Error('stays stopped');
        const run: Run = { by: left.updatedBy, project: left.projectId ? this.reach.projectText(left.projectId) : '', restarts };
        if (work.kind === 'read') this.reading(this.readerOf(idle), idle, run); else this.writing(this.readerOf(idle), idle, run, !left.stories.length);
      } catch {
        const at = this.now();
        this.store.save({ ...idle, failure: failureOf(work, 'interrupted', stoppedText('restart', work), at) });
        this.store.ended(left.id, work.kind, at);
      }
    }
  }

  /** Whether a model is set, so material can be read here. */
  get reads(): boolean { return this.models.length > 0; }

  /** The models a person can choose from. With more than one, nobody is chosen for them. */
  get readers(): Reader[] { return this.models.map(({ name, goesTo }) => ({ name, goesTo })); }

  private chosen(name: string): ReadingModel {
    return this.models.find(reader => reader.name === name) ?? invalid('Choose a model from the list.');
  }

  private readerOf(refinement: Refinement): ReadingModel {
    if (!this.models.length) conflict('refiner_off', 'No model is set for reading prototypes. An administrator adds one under refiner in the settings of Unfold.');
    if (!refinement.reader) return this.models[0];
    return this.models.find(reader => reader.name === refinement.reader) ?? this.models.find(reader => reader.model.model === refinement.model) ?? conflict('refiner_gone', `${refinement.reader} is no longer set here. Read the material again with another model.`);
  }

  private found(user: User, id: string): Refinement {
    const refinement = this.store.get(id);
    if (!refinement || !this.reach.reachedTenants(user).includes(refinement.tenant)) throw new TaskError(404, 'refinement_not_found', 'There is no such refinement, or it is outside what your account may see.');
    return this.lapsed(refinement);
  }

  /** Takes away the text from the knowledge source of which the end date passed, with the quotes from it and the points only it made. While the model works it waits. */
  private lapsed(refinement: Refinement): Refinement {
    const now = this.now(), { id } = refinement;
    const gone = refinement.work ? [] : refinement.materials.filter(({ source }) => source && !source.ended && source.until <= now);
    if (!gone.length) return refinement;
    const paths = new Set(gone.map(({ path }) => path));
    for (const path of paths) this.store.removeFile(id, path);
    this.store.dropPieces(id);
    const next = withEvidence({ ...refinement, facts: factsBeside(refinement.facts, paths) }, paths, ({ path }) => ({ path, quote: '' }));
    const ended = { ...next, materials: next.materials.map(material => material.source && paths.has(material.path) ? { ...material, bytes: 0, source: { ...material.source, ended: true as const } } : material) };
    this.store.save(ended);
    return ended;
  }

  /** Takes away all text from the knowledge source that is past its end date, also in what nobody opens. */
  lapse(): void { for (const refinement of this.store.overdue(this.now())) this.lapsed(refinement); }

  /** Takes a file from the knowledge source out for good: what pointed at it names only the source from then on. */
  private forgotten(refinement: Refinement, gone: Material[]): Refinement {
    const names = new Map(gone.flatMap(({ path, source }) => source ? [[path, source.name] as const] : []));
    if (!names.size) return refinement;
    const paths = new Set(names.keys());
    this.store.dropPieces(refinement.id);
    return withEvidence({ ...refinement, facts: factsBeside(refinement.facts, paths) }, paths, ({ path }) => ({ path: names.get(path)!, quote: '' }));
  }

  private editable(user: User, id: string, { idle = false } = {}): Refinement {
    const refinement = this.found(user, id);
    if (!this.reach.mayEdit(user, refinement.tenant)) throw new TaskError(403, 'forbidden', 'Viewers cannot change this.');
    if (idle && refinement.work) conflict('refinement_working', 'The model is still working on this. Wait until it is done, or stop it.');
    return refinement;
  }

  private saved(refinement: Refinement, by?: string): Refinement {
    const next = { ...refinement, updatedAt: this.now(), ...(by ? { updatedBy: by } : {}) };
    this.store.save(next);
    return next;
  }

  private update(id: string, change: (refinement: Refinement) => Refinement): void {
    const refinement = this.store.get(id);
    if (refinement) this.store.save({ ...change(refinement), updatedAt: this.now() });
  }

  private summary(user: User, refinement: Refinement): RefinementSummary {
    const { id, name, client, projectId, stage, example, updatedAt, updatedBy, work, failure, questions, stories } = refinement;
    const inScope = stories.filter(story => story.state !== 'left_out');
    return { id, name, client, projectId, stage, example, updatedAt, updatedBy, reader: refinement.reader ?? '', working: Boolean(work), failed: Boolean(failure), openQuestions: questions.filter(question => question.state === 'open').length, stories: inScope.length, approved: inScope.filter(story => story.state === 'approved').length, mayEdit: this.reach.mayEdit(user, refinement.tenant) };
  }

  list(user: User): RefinementSummary[] { return this.store.list(this.reach.reachedTenants(user)).map(refinement => this.summary(user, refinement)); }

  /** A Refinement as a person sees it. `followed` says that they started the last reading or writing and have not said that they saw how it ended. */
  shown(user: User, id: string): { refinement: Refinement; mayEdit: boolean; reads: boolean; readers: TimedReader[]; runs: RefinementRun[]; followed: boolean } {
    const refinement = this.found(user, id);
    const family = this.store.sameMaterial(refinement.sameAs || id).filter(({ tenant }) => tenant === refinement.tenant);
    return { refinement, mayEdit: this.reach.mayEdit(user, refinement.tenant), reads: this.reads, readers: this.timed(refinement), runs: family.length > 1 ? family.map(runOf) : [], followed: this.store.follows(id, user.id) };
  }

  /** Records that a person sees how the reading or writing they started ended. */
  seen(user: User, id: string): void {
    this.found(user, id);
    this.store.saw(id, user.id);
  }

  /** What a person had read or written here that ended and they have not seen. */
  unseen(user: User): EndedReading[] {
    const tenants = this.reach.reachedTenants(user);
    return this.store.unseen(user.id).filter(({ refinement }) => tenants.includes(refinement.tenant)).map(({ refinement: { id, name, failure, questions, stories, epics }, kind, at }) => ({
      id, name, kind, at, stopped: Boolean(failure), questions: questions.filter(({ state }) => state === 'open').length, stories: stories.filter(({ state }) => state !== 'left_out').length, epics: epics.length,
    }));
  }

  private followed(user: User, started: Refinement, kind: TimedKind): Refinement {
    this.store.follow(started.id, user.id, kind);
    return started;
  }

  /** The readers, each with how long it took before in this Tenant over about as much as this Refinement holds. */
  private timed(refinement: Refinement): TimedReader[] {
    return this.models.map(({ name, goesTo, model }) => {
      const [read, write] = (['read', 'write'] as const).map(kind => tookBefore(kind, refinement, this.store.times(refinement.tenant, model.model, kind)));
      return { name, goesTo, ...(read || write ? { took: { ...(read ? { read } : {}), ...(write ? { write } : {}) } } : {}) };
    });
  }

  /** What an estimate reads. */
  sheet(user: User, id: string): StorySheet { return sheetOf(this.found(user, id)); }

  /** The sheet with also the Stories that were approved and written again since, so that an amount does not drop because they wait for approval. */
  sheetToEstimate(user: User, id: string): StorySheet { return sheetOf(this.found(user, id), inAmount); }

  private details(user: User, tenant: string, input: Record<string, unknown>): Partial<Refinement> {
    const changes: Partial<Refinement> = {};
    if (input.name !== undefined) changes.name = line(input.name, 'Name', nameLimit).replace(/\s+/g, ' ') || invalid('Give it a name.');
    if (input.client !== undefined) changes.client = line(input.client, 'Client', nameLimit);
    if (input.brief !== undefined) changes.brief = line(input.brief, 'What it is about', briefLimit);
    if (input.language !== undefined) changes.language = oneOf(input.language, refinementLanguages, 'Language');
    if (input.projectId !== undefined) {
      const projectId = line(input.projectId, 'Project', 40);
      if (projectId && this.reach.project(user, projectId).tenant !== tenant) invalid('Choose a project from the list.');
      changes.projectId = projectId;
    }
    return changes;
  }

  create(user: User, input: Record<string, unknown>): Refinement {
    const projectId = line(input.projectId, 'Project', 40);
    const tenant = projectId ? this.reach.project(user, projectId).tenant : input.tenant ? String(input.tenant) : this.reach.reachedTenants(user).includes(defaultTenant) ? defaultTenant : this.reach.reachedTenants(user)[0] ?? defaultTenant;
    if (!validTenancyId(tenant) || !this.reach.reachedTenants(user).includes(tenant)) invalid('Choose a Tenant from the list.');
    if (!this.reach.mayEdit(user, tenant)) throw new TaskError(403, 'forbidden', 'Viewers cannot refine a prototype.');
    const at = this.now();
    const refinement: Refinement = {
      id: `rf-${randomBytes(6).toString('hex')}`, tenant, projectId, name: '', client: '', language: 'en', brief: '', stage: 'material', work: null, failure: null, materials: [], skipped: [], unread: [], facts: [], essence: null, questions: [], epics: [], stories: [],
      readAt: '', model: '', use: { calls: 0, inputTokens: 0, outputTokens: 0 }, example: false, createdAt: at, createdBy: user.name, updatedAt: at, updatedBy: user.name, ...this.details(user, tenant, { ...input, name: input.name ?? '' }),
    };
    this.store.save(refinement);
    return refinement;
  }

  change(user: User, id: string, input: Record<string, unknown>): Refinement {
    const refinement = this.editable(user, id, { idle: true });
    const details = this.details(user, refinement.tenant, input);
    return this.saved({ ...refinement, ...details, ...(details.language && details.language !== refinement.language ? { languageFrom: 'person' as const } : {}) }, user.name);
  }

  async remove(user: User, id: string): Promise<void> {
    this.editable(user, id);
    await this.halt(id);
    this.store.remove(id);
  }

  /** Puts a dropped file in the material: a zip as its files, a Word document, workbook, mail or slides as text. */
  async addFile(user: User, id: string, name: string, origin: unknown, read: () => Promise<Buffer>): Promise<Refinement> {
    this.editable(user, id, { idle: true });
    const from: MaterialOrigin = oneOf(origin || likelyOrigin(name), ['prototype', 'context'] as const, 'Origin');
    const { files: unpacked, skipped } = unpackMaterial(name, from, await read());
    const refinement = this.editable(user, id, { idle: true });
    return this.keepFiles(user, refinement, besideOthers(unpacked, name, refinement.materials), skipped);
  }

  /** Keeps what somebody took from the knowledge source as files of the context. The same thing taken again replaces the older text. */
  addKnown(user: User, id: string, found: KnownText[]): Refinement {
    const refinement = this.editable(user, id, { idle: true });
    const again = new Set(found.map(({ source }) => source.id));
    const older = refinement.materials.filter(({ source }) => source && again.has(source.id));
    const others = refinement.materials.filter(material => !older.includes(material));
    const taken = new Set(others.map(({ path }) => path));
    const files = found.map(({ path, text, source }) => {
      const free = [path, ...Array.from({ length: found.length + others.length }, (_, index) => path.replace(/(\.[a-z]+)$/, ` ${index + 2}$1`))].find(entry => !taken.has(entry))!;
      taken.add(free);
      return { path: free, origin: 'context' as const, kind: 'text' as const, mediaType: 'text/markdown', content: Buffer.from(text), source };
    });
    for (const { path } of older) this.store.removeFile(id, path);
    const used = new Set(files.map(({ path }) => path));
    return this.keepFiles(user, { ...this.forgotten(refinement, older.filter(({ path }) => !used.has(path))), materials: others }, files);
  }

  private keepFiles(user: User, refinement: Refinement, files: (ReadyFile & Pick<Material, 'source'>)[], skipped: Refinement['skipped'] = []): Refinement {
    const { id } = refinement;
    const materials = new Map(refinement.materials.map(material => [material.path, material]));
    const refused = [...skipped];
    let total = refinement.materials.reduce((sum, material) => sum + material.bytes, 0);
    const at = this.now();
    const kept: ReadyFile[] = [];
    for (const file of files) {
      const before = materials.get(file.path);
      if (!before && materials.size >= materialLimits.files) { refused.push({ path: file.path, why: `Unfold keeps at most ${materialLimits.files.toLocaleString('en-US')} files.` }); continue; }
      if (total - (before?.bytes ?? 0) + file.content.length > materialLimits.total) { refused.push({ path: file.path, why: 'No room left: the files are at most 48 MiB together.' }); continue; }
      total += file.content.length - (before?.bytes ?? 0);
      materials.set(file.path, { path: file.path, origin: file.origin, kind: file.kind, mediaType: file.mediaType, bytes: file.content.length, sha256: createHash('sha256').update(file.content).digest('hex'), addedBy: user.name, addedAt: at, ...(file.source ? { source: file.source } : {}) });
      kept.push(file);
    }
    for (const file of kept) this.store.putFile(id, file.path, file.content);
    const again = new Set([...refused.map(entry => entry.path), ...kept.map(file => file.path)]);
    return this.saved({ ...refinement, ...this.spoken(refinement, [...materials.values()]), materials: [...materials.values()], skipped: [...refinement.skipped.filter(entry => !again.has(entry.path)), ...refused].slice(-500) }, user.name);
  }

  private spoken({ id, languageFrom, readAt }: Refinement, materials: Material[]): Pick<Partial<Refinement>, 'language' | 'languageFrom'> {
    if (languageFrom === 'person' || readAt) return {};
    const language = languageOf(materials.filter(({ kind }) => kind === 'text').map(({ path, origin }) => ({ path, origin, text: () => this.store.content(id, path)?.toString('utf8') ?? '' })));
    return language ? { language, languageFrom: 'material' } : {};
  }

  /** Text somebody pasted or typed, kept as a file of the context. */
  addText(user: User, id: string, input: Record<string, unknown>): Promise<Refinement> {
    const text = line(input.text, 'The text', materialLimits.text) || invalid('Paste some text first.');
    const name = line(input.name, 'Name', 100).replace(/[/\\]/g, ' ').trim() || 'Notes';
    const { materials } = this.editable(user, id, { idle: true });
    const free = [name, ...Array.from({ length: 200 }, (_, index) => `${name} ${index + 2}`)].map(entry => /\.(txt|md)$/i.test(entry) ? entry : `${entry}.txt`).find(entry => !materials.some(material => material.path === entry)) ?? `${name}.txt`;
    return this.addFile(user, id, free, 'context', async () => Buffer.from(text));
  }

  /** The text of one file, or its picture, to look at what a Story points to. */
  file(user: User, id: string, path: string): { path: string; kind: string; mediaType: string; content: Buffer } {
    const refinement = this.found(user, id);
    const material = refinement.materials.find(entry => entry.path === path);
    if (material?.source?.ended) throw new TaskError(410, 'refinement_file_ended', `The text was removed on its end date. Take it along from ${material.source.name} again to read it here.`);
    const content = material && this.store.content(id, path);
    if (!material || !content) throw new TaskError(404, 'refinement_file_not_found', 'This file is not in the material.');
    return { path, kind: material.kind, mediaType: material.mediaType, content };
  }

  removeFile(user: User, id: string, path: string): Refinement {
    const refinement = this.editable(user, id, { idle: true });
    const gone = refinement.materials.filter(material => material.path === path);
    if (!gone.length) throw new TaskError(404, 'refinement_file_not_found', 'This file is not in the material.');
    this.store.removeFile(id, path);
    return this.saved({ ...this.forgotten(refinement, gone), materials: refinement.materials.filter(material => material.path !== path) }, user.name);
  }

  private cleared(reader: ReadingModel, { materials }: Pick<Refinement, 'materials'>): void {
    const source = reader.knowledge ? undefined : materials.find(material => material.source)?.source;
    if (source) conflict('refiner_not_cleared', `${reader.name} may not read what comes from ${source.name}. Choose another model, or take those files out.`);
  }

  /** Has the model do a piece of work after the request. `timed` says that this is all of it, from nothing, so that the time it takes tells how long the next one will. */
  private start(reader: ReadingModel, refinement: Refinement, by: string, job: Pick<RefinementWork, 'kind' | 'of' | 'step'> & { storyId?: string; typed?: string; timed?: TimedKind }, run: (refiner: Refiner, progress: Progress, signal: AbortSignal, current: Refinement) => Promise<void>, restarts = 0): Refinement {
    const { id } = refinement, { typed = '', timed, ...work } = job;
    this.cleared(reader, refinement);
    const started = this.saved({ ...refinement, failure: null, reader: reader.name, model: reader.model.model, work: { startedAt: this.now(), done: 0, latest: '', storyId: '', ...(restarts ? { restarts } : {}), ...work } }, by);
    const stop = new AbortController();
    const used = (use: ModelUse) => this.update(id, current => ({ ...current, use: { ...current.use, calls: current.use.calls + 1, inputTokens: current.use.inputTokens + use.inputTokens, outputTokens: current.use.outputTokens + use.outputTokens } }));
    let told = 0;
    const progress: Progress = state => {
      if (Object.keys(state).length === 1 && state.latest && Date.now() - told < 700) return;
      told = Date.now();
      this.update(id, current => current.work ? { ...current, work: { ...current.work, ...state, trail: trailOf(current.work, state.latest) } } : current);
    };
    const refiner = new Refiner(reader.model, reader, used, { get: key => this.store.piece(id, key), keep: (key, answer) => { if (this.store.get(id)) this.store.keepPiece(id, key, answer); } }, waiting => this.update(id, current => current.work ? { ...current, work: { ...current.work, waiting } } : current), refinement.language, () => this.clientWords(refinement, typed));
    const done = run(refiner, progress, stop.signal, started).then(() => null, error => error).then(error => {
      this.running.delete(id);
      const stopped = stop.signal.aborted;
      if (error && !stopped && !(error instanceof ModelError)) console.error(JSON.stringify({ level: 'error', event: 'refinement.failed', refinement: id, message: String(error?.message ?? error).slice(0, 300) }));
      const cutOff = stopped && this.closing, at = this.now(), seconds = Math.max(0, Math.round((Date.parse(at) - Date.parse(started.work!.startedAt)) / 1000));
      this.update(id, current => {
        const last = current.work ?? started.work!;
        return {
          ...current, work: cutOff ? current.work : null, use: { ...current.use, seconds: (current.use.seconds ?? 0) + seconds },
          failure: cutOff ? null : stopped ? failureOf(last, 'stopped', stoppedText('person', last), this.now()) : error ? failureOf(last, error instanceof ModelError ? error.code : 'internal_error', error instanceof ModelError ? cleanText(error.message, 400, this.secrets) : 'Unfold could not finish this. Try again; if it keeps failing, report a problem.', this.now()) : null,
        };
      });
      if (cutOff) return;
      if (stopped) this.store.unfollow(id, work.kind); else this.store.ended(id, work.kind, at);
      if (timed && !error && !stopped) this.store.keepTime(id, { kind: timed, model: started.model, at, seconds, ...sizeOf(timed, started) });
    }).catch(error => console.error(JSON.stringify({ level: 'error', event: 'refinement.unsaved', refinement: id, message: String(error?.message ?? error).slice(0, 300) })));
    this.running.set(id, { stop, done });
    return started;
  }

  private projectWords(projectId: string): string { try { return projectId ? this.reach.projectText(projectId) : ''; } catch { return ''; } }

  /** Everything here that people wrote and no model: the files, what the team typed, and what was read from a file that is no text. */
  private clientWords(refinement: Refinement, typed: string): string[] {
    const { projectId, name, client, brief, questions, wishes = [], materials, facts } = refinement;
    const texts = new Set(materials.filter(({ kind }) => kind === 'text').map(({ path }) => path));
    return [
      name, client, brief, typed, this.projectWords(projectId), ...questions.map(({ answer }) => answer), ...wishes.flatMap(({ ask, answer }) => [ask, answer]),
      ...facts.filter(({ evidence }) => evidence.some(({ path }) => !texts.has(path))).map(({ says }) => says),
      ...this.store.files(refinement).filter(({ kind }) => kind === 'text').map(({ content }) => content.toString('utf8')),
    ];
  }

  /** Waits until the model work of a Refinement ended. */
  async settled(id: string): Promise<void> { await this.running.get(id)?.done; }

  private async halt(id: string): Promise<void> { const running = this.running.get(id); running?.stop.abort(); await running?.done; }

  async stop(user: User, id: string): Promise<Refinement> {
    this.editable(user, id);
    await this.halt(id);
    return this.found(user, id);
  }

  /** Stops all model work when Unfold goes down, and leaves it marked as working for `resume` at the next start. */
  close(): void { this.closing = true; clearInterval(this.lapsing); for (const { stop } of this.running.values()) stop.abort(); }

  private projectText(user: User, refinement: Refinement): string {
    if (!refinement.projectId) return '';
    try { return this.reach.project(user, refinement.projectId).text; } catch { return ''; }
  }

  /** Has another model read the same material, in a Refinement of its own, so that both outcomes stand next to each other. */
  again(user: User, id: string, input: Record<string, unknown>): Refinement {
    const refinement = this.editable(user, id);
    const reader = this.chosen(line(input.reader, 'Model', nameLimit));
    if (!refinement.materials.some(({ source }) => !source?.ended)) conflict('refinement_empty', 'Drop the prototype in first.');
    this.cleared(reader, refinement);
    const { projectId, name, client, brief, language, languageFrom, materials, skipped } = refinement;
    const copy = { ...this.create(user, { tenant: refinement.tenant, projectId, name, client, brief, language }), materials, skipped, ...(languageFrom ? { languageFrom } : {}), sameAs: refinement.sameAs || id };
    this.store.save(copy);
    this.store.copyFiles(id, copy.id);
    return this.read(user, copy.id, { reader: reader.name });
  }

  /** Has the model read all material: what it is for, what no screen shows, what can wait and what is not known. `reader` chooses the model, until it has read. */
  read(user: User, id: string, input: Record<string, unknown> = {}): Refinement {
    const refinement = this.editable(user, id, { idle: true });
    if (input.reader === undefined && !refinement.reader && this.models.length > 1) invalid('Choose which model reads it. The material goes there.');
    const reader = input.reader === undefined ? this.readerOf(refinement) : this.chosen(line(input.reader, 'Model', nameLimit));
    if (!refinement.materials.some(({ source }) => !source?.ended)) conflict('refinement_empty', 'Drop the prototype in first.');
    if (refinement.stories.some(story => story.state === 'approved')) conflict('refinement_approved', 'Some Stories are approved already. Take their approval off before everything is read again.');
    return this.followed(user, this.reading(reader, refinement, { by: user.name, project: this.projectText(user, refinement) }), 'read');
  }

  private reading(reader: ReadingModel, refinement: Refinement, { by, project, restarts }: Run): Refinement {
    const { id } = refinement;
    const answered = refinement.questions.filter(question => question.state === 'answered');
    const brief = [refinement.brief, answered.length ? `Answered by the team before; do not ask these again.\n${questionsText(answered)}` : ''].filter(Boolean).join('\n\n');
    return this.start(reader, refinement, by, { kind: 'read', of: 1, step: 'context', ...(restarts || this.store.hasPieces(id) ? {} : { timed: 'read' }) }, async (refiner, progress, signal, current) => {
      const { facts, essence, questions, heard, unread } = await refiner.read({ ...current, brief }, this.store.files(current), project, progress, signal);
      const kept = answered.map((question, index) => ({ ...unchecked(question), id: `q-${questions.length + index + 1}`, evidence: question.evidence }));
      this.update(id, now => ({ ...now, stage: 'questions', facts, essence, heard, questions: [...questions, ...kept], unread, epics: [], stories: [], ...withoutTickets(now), ...wishesUnworked(now, { read: true }), readAt: this.now() }));
      this.store.dropPieces(id);
    }, restarts);
  }

  /** Records what a person says to a question, on what it is settled, or that no Story is missing for its answer (`checked`). Stories that rest on it are marked when the answer the work goes by changes. */
  answer(user: User, id: string, questionId: string, input: Record<string, unknown>): Refinement {
    const refinement = this.editable(user, id);
    const question = refinement.questions.find(entry => entry.id === questionId) ?? (() => { throw new TaskError(404, 'refinement_question_not_found', 'This question is gone.'); })();
    if (input.checked === true) {
      if (unsettled(question)) conflict('refinement_question_open', 'Answer this question first.');
      return this.saved({ ...refinement, questions: refinement.questions.map(entry => entry === question ? { ...unchecked(question), checkedBy: user.name } : entry) }, user.name);
    }
    const state = oneOf(input.state, ['open', 'answered', 'assumed', 'for_client'] as const, 'State');
    const answer = state === 'answered' ? line(input.answer, 'The answer', 2000) || invalid('Write the answer first.') : '';
    const given = { state, answer, answeredBy: state === 'open' ? '' : user.name }, other = goesBy({ ...question, ...given }) !== goesBy(question);
    const next: Question = { ...other ? unchecked(question) : question, ...given };
    const putBack = new Set(refinement.essence?.setAside.filter(entry => entry.keptBy === questionId).map(entry => entry.id));
    const restsOnIt = (story: Story) => story.heldBy === questionId || story.written && (story.assumes.includes(questionId) || story.covers.some(cover => putBack.has(cover)));
    const marked = (stories: Story[]) => stories.map(story => restsOnIt(story) ? { ...story, outdated: true } : story);
    const rests = other ? { essence: withoutPutBack(refinement.essence, questionId), stories: marked(refinement.stories), ...(refinement.wishes ? { wishes: refinement.wishes.map(wish => ({ ...wish, stories: marked(wish.stories) })) } : {}) } : {};
    return this.saved({ ...refinement, questions: refinement.questions.map(entry => entry.id === questionId ? next : entry), ...rests }, user.name);
  }

  /** Settles every open question on the proposed answer, or only the ones of the `weight` given. */
  assumeRest(user: User, id: string, input: Record<string, unknown> = {}): Refinement {
    const refinement = this.editable(user, id);
    const weight = input.weight === undefined ? '' : oneOf(input.weight, ['high', 'normal'] as const, 'Weight');
    return this.saved({ ...refinement, questions: refinement.questions.map(question => settledQuestion(question) || (weight && question.weight !== weight) ? question : { ...question, state: 'assumed', answeredBy: user.name }) }, user.name);
  }

  /** Puts something that was set aside back into the first version, or leaves it out. That also goes for a screen or hidden work that is in no Story, by its own id. */
  keep(user: User, id: string, entryId: string, input: Record<string, unknown>): Refinement {
    const refinement = this.editable(user, id), keep = input.keep === true;
    const { essence } = refinement, known = essence?.setAside.find(entry => entry.id === entryId || entry.point === entryId), first = known || keep ? undefined : leftOutPoint(refinement, entryId, user.name);
    if (!essence || !known && !first) throw new TaskError(404, 'refinement_entry_not_found', 'This is gone from the list.');
    const chosen = ({ keptBy: _, ...entry }: SetAside): SetAside => ({ ...entry, keep, chosenBy: user.name });
    return this.saved({ ...refinement, essence: { ...essence, setAside: first ? [...essence.setAside, first] : essence.setAside.map(entry => entry === known ? chosen(entry) : entry) } }, user.name);
  }

  /** Takes a pair of Stories that a person finds fine as they are off the list of what does not go together. */
  leaveClash(user: User, id: string, clashId: string): Refinement {
    const refinement = this.editable(user, id);
    if (!refinement.clashes?.some(clash => clash.id === clashId)) throw new TaskError(404, 'refinement_entry_not_found', 'This is gone from the list.');
    return this.saved({ ...refinement, clashes: refinement.clashes.filter(clash => clash.id !== clashId) }, user.name);
  }

  /** Has the model divide the work and write every Story, or go on with the Stories that are not written yet. `again` throws the unapproved division away first. */
  write(user: User, id: string, input: Record<string, unknown> = {}): Refinement {
    const refinement = this.editable(user, id, { idle: true });
    if (!refinement.essence) conflict('refinement_unread', 'Have the material read first.');
    if (input.again === true && refinement.stories.some(story => story.state === 'approved')) conflict('refinement_approved', 'Some Stories are approved already. Take their approval off before the work is divided again.');
    const fresh = input.again === true || !refinement.stories.length;
    if (!fresh && refinement.joined && refinement.compared !== false && refinement.stories.every(story => story.written || story.state === 'left_out')) conflict('refinement_written', 'Every Story is written.');
    return this.followed(user, this.writing(this.readerOf(refinement), refinement, { by: user.name, project: this.projectText(user, refinement) }, fresh), 'write');
  }

  private writing(reader: ReadingModel, refinement: Refinement, { by, project, restarts }: Run, fresh: boolean): Refinement {
    const { id } = refinement;
    const unwritten = () => this.store.get(id)!.stories.filter(story => !story.written && story.state !== 'left_out');
    const epicsToWrite = () => new Set(unwritten().map(story => story.epicId)).size;
    const step = fresh ? 'divide' : epicsToWrite() ? 'write' : refinement.joined ? refinement.combed ? 'size' : 'comb' : reader.checker ? 'check' : 'join';
    const begins = fresh ? uncombed(refinement) : refinement;
    return this.start(reader, { ...begins, stage: 'stories', ...(fresh ? { essence: withoutPutBack(begins.essence), epics: [], stories: [], joined: false, compared: false, clashes: undefined, questions: refinement.questions.map(unchecked), ...withoutTickets(refinement), ...wishesUnworked(refinement) } : {}) }, by, { kind: 'write', of: Math.max(1, fresh ? 1 : epicsToWrite()), step, ...(fresh && !restarts ? { timed: 'write' } : {}) }, async (refiner, progress, signal, current) => {
      const files = this.store.files(current);
      if (fresh) {
        const { epics, stories, files: plan, putBack } = await refiner.divide(current, files, project, progress, signal);
        this.store.savePlan(id, plan);
        this.update(id, now => ({ ...now, essence: withPutBack(now, putBack), epics, stories, traced: true }));
      }
      const writeAll = async () => {
        if (!unwritten().length) return;
        let done = 0;
        progress({ step: 'write', done, of: epicsToWrite(), latest: '' });
        const failed = await refiner.write(this.store.get(id)!, files, project, this.store.plan(id), (_epic, bodies, asked) => {
          this.update(id, now => withQuestions({ ...now, stories: withoutCircles(now.stories.map(story => { const body = bodies.get(story.id); return body && !story.written ? { ...story, ...body, assumes: allOf(story.assumes, body.assumes), written: true } : story; })) }, asked));
          progress({ done: done += 1 });
        }, progress, signal);
        if (failed.length) throw failed.find(error => error instanceof ModelError) ?? failed[0];
        const left = unwritten().length;
        if (left) throw new ModelError('incomplete', left === 1 ? 'One Story is not written yet. Go on to have the model write it, or write it yourself.' : `${left} Stories are not written yet. Go on to have the model write them, or write them yourself.`);
      };
      await writeAll();
      if (!this.store.get(id)!.joined) {
        progress({ step: reader.checker ? 'check' : 'join', done: 0, of: 1, latest: '' });
        const written = this.store.get(id)!;
        let unfilled: Unfilled[] = [];
        const join = async () => { unfilled = await refiner.join(written, progress, signal); };
        const check = async () => { const checks = await refiner.check(written, files, signal); this.update(id, now => ({ ...now, stories: withChecks(now, checks) })); };
        for (const result of await together([join, check], 2, step => step())) if (result.status === 'rejected') throw result.reason;
        this.update(id, now => ({ ...now, joined: true, compared: false, stories: withUnfilled(now, unfilled) }));
        await writeAll();
      }
      if (this.store.get(id)!.compared !== false) return;
      progress({ step: 'answers', done: 0, of: 1, latest: '' });
      const before = this.store.get(id)!, found = await refiner.answering(before, progress, signal);
      this.update(id, now => withFound(now, before, found, reader.name));
      const looked = this.store.get(id)!, lacking = unplaced(looked).filter(({ finding }: Question) => finding);
      if (lacking.length) {
        const { found: afterAll, unfilled } = await refiner.adding(looked, lacking, progress, signal);
        this.update(id, now => withAsked(withFound(now, looked, afterAll, reader.name), unfilled));
        await writeAll();
      }
      if (!this.store.get(id)!.combed) {
        progress({ step: 'comb', done: 0, of: 1, latest: '' });
        const combed = await refiner.combed(this.store.get(id)!, files, progress, signal);
        this.update(id, now => withCombed(now, combed));
        await writeAll();
      }
      progress({ step: 'size', done: 0, of: 1, latest: '' });
      const split = await refiner.sized(this.store.get(id)!, progress, signal);
      if (split.length) this.update(id, now => ({ ...now, stories: withParts(now, split) }));
      progress({ step: 'order', done: 0, of: 1, latest: '' });
      const whole = this.store.get(id)!;
      const order = async () => {
        const first = await refiner.ordered(whole, progress, signal);
        this.update(id, now => ({ ...now, stories: withOrder(now.stories, first) }));
        progress({ step: 'compare', done: 0, of: 1, latest: '' });
      };
      const compare = async () => { const clashes = await refiner.clashing(whole, progress, signal); this.update(id, now => clashes === undefined ? now : { ...now, clashes }); };
      for (const result of await together([order, compare], 2, step => step())) if (result.status === 'rejected') throw result.reason;
      this.update(id, now => ({ ...now, compared: true }));
    }, restarts);
  }

  private storyOf(refinement: Refinement, storyId: string): Story { return refinement.stories.find(story => story.id === storyId) ?? (() => { throw new TaskError(404, 'refinement_story_not_found', 'This Story is gone.'); })(); }

  private epicOf(refinement: Refinement, epicId: unknown): Epic { return refinement.epics.find(epic => epic.id === epicId) ?? invalid('Choose an Epic from the list.'); }

  private written(refinement: Refinement, story: Story, input: Record<string, unknown>, by: string): Story {
    const changes = Object.fromEntries(Object.entries(fields).filter(([key]) => input[key] !== undefined).map(([key, read]) => [key, (read as (value: unknown, story: Story, refinement: Refinement) => unknown)(input[key], story, refinement)])) as Partial<Story>;
    const epicId = input.epicId === undefined ? story.epicId : this.epicOf(refinement, input.epicId).id;
    const next = { ...story, ...changes, epicId };
    if (JSON.stringify(next) === JSON.stringify(story)) return story;
    return { ...withoutPrevious(next), version: story.version + 1, written: true, outdated: false, changedBy: by, state: story.state === 'approved' ? 'proposed' : story.state, approvedBy: '', ...approvedBefore(story) };
  }

  /** Changes what a Story says. An approved Story has to be approved again. `version` is the one the person read, so nobody overwrites a colleague unseen. */
  changeStory(user: User, id: string, storyId: string, input: Record<string, unknown>): Refinement {
    const refinement = this.editable(user, id);
    const story = this.storyOf(refinement, storyId);
    if (input.version !== undefined && input.version !== story.version) conflict('refinement_story_changed', 'Somebody changed this Story while you were at it. Look at it again, then make your change.');
    const next = this.written(refinement, story, input, user.name);
    return this.saved({ ...refinement, stories: refinement.stories.map(entry => entry.id === storyId ? next : entry) }, user.name);
  }

  addStory(user: User, id: string, input: Record<string, unknown>): Refinement {
    const refinement = this.editable(user, id);
    if (refinement.stage !== 'stories') conflict('refinement_undivided', 'Have the work divided first.');
    const epic = this.epicOf(refinement, input.epicId);
    if (!line(input.title, 'Title', 200)) invalid('Give the Story a title.');
    const story = { ...this.written(refinement, { ...blankStory(nextId('st', storyIds(refinement)), epic.id), written: true }, input, user.name), version: 1 };
    const last = refinement.stories.findLastIndex(entry => entry.epicId === epic.id);
    return this.saved({ ...refinement, stories: refinement.stories.toSpliced(last < 0 ? refinement.stories.length : last + 1, 0, story) }, user.name);
  }

  /** Approves Stories, takes that back or leaves them out of the scope. A Story that is not written or whose question got another answer cannot be approved. */
  decide(user: User, id: string, input: Record<string, unknown>): Refinement {
    const refinement = this.editable(user, id);
    const state = oneOf(input.state, ['proposed', 'approved', 'left_out'] as const, 'State');
    const ids = new Set(lines(input.stories, 'Stories', 1000));
    if (!ids.size || [...ids].some(storyId => !refinement.stories.some(story => story.id === storyId))) invalid('Choose Stories from the list.');
    const unfit = refinement.stories.find(story => ids.has(story.id) && state === 'approved' && (!story.written || story.outdated || !story.acceptance.length));
    if (unfit) conflict('refinement_story_unfinished', unfit.outdated ? `“${unfit.title}” rests on an answer that changed. Bring it up to date first.` : `“${unfit.title}” has no checks yet. Write it out first.`);
    return this.saved({ ...refinement, stories: refinement.stories.map(story => ids.has(story.id) && story.state !== state ? { ...undecided(story), state, approvedBy: state === 'approved' ? user.name : '', ...(state === 'left_out' ? { leftOutBy: user.name } : {}) } : story) }, user.name);
  }

  /** Records which Work Item an approved Story became. */
  started(user: User, id: string, storyId: string, input: Record<string, unknown>): Refinement {
    const refinement = this.editable(user, id);
    const story = this.storyOf(refinement, storyId);
    if (story.state !== 'approved') conflict('refinement_story_unapproved', 'Approve this Story before work starts on it.');
    const workItemId = line(input.workItemId, 'The Work Item', 20);
    if (!/^[1-9]\d*$/.test(workItemId)) invalid('Name the Work Item by its number.');
    return this.saved({ ...refinement, stories: refinement.stories.map(entry => entry.id === storyId ? { ...entry, workItemId } : entry) }, user.name);
  }

  /** Records which board takes the Stories and what stands on it. Nobody's approval changes by it. */
  boarded(user: User, id: string, change: (board: Board | undefined) => Board | undefined): Refinement {
    const refinement = this.editable(user, id);
    return this.saved({ ...refinement, board: change(refinement.board) }, user.name);
  }

  /** Changes the words for what the product is and what has to work first. The offer to the client opens with them, and the model goes by them. */
  changeEssence(user: User, id: string, input: Record<string, unknown>): Refinement {
    const refinement = this.editable(user, id), { essence } = refinement;
    if (!essence) return conflict('refinement_unread', 'Have the material read first.');
    if (refinement.work?.kind === 'read') conflict('refinement_working', 'The model is reading everything again. Wait until it is done, or stop it.');
    const purpose = input.purpose === undefined ? essence.purpose : line(input.purpose, 'What it is for', 1500) || invalid('Say in a sentence or two what it is for.');
    return this.saved({ ...refinement, essence: { ...essence, purpose, core: reworded(essence, input.core) } }, user.name);
  }

  addEpic(user: User, id: string, input: Record<string, unknown>): Refinement {
    const refinement = this.editable(user, id);
    if (refinement.stage !== 'stories') conflict('refinement_undivided', 'Have the work divided first.');
    const epic: Epic = { id: nextId('e', epicIds(refinement)), title: line(input.title, 'Title', 160) || invalid('Give the Epic a title.'), outcome: line(input.outcome, 'Outcome', 600) };
    return this.saved({ ...refinement, epics: [...refinement.epics, epic] }, user.name);
  }

  changeEpic(user: User, id: string, epicId: string, input: Record<string, unknown>): Refinement {
    const refinement = this.editable(user, id);
    const epic = this.epicOf(refinement, epicId);
    const next: Epic = { ...epic, title: input.title === undefined ? epic.title : line(input.title, 'Title', 160) || invalid('Give the Epic a title.'), outcome: input.outcome === undefined ? epic.outcome : line(input.outcome, 'Outcome', 600) };
    return this.saved({ ...refinement, epics: refinement.epics.map(entry => entry.id === epicId ? next : entry) }, user.name);
  }

  /** Has the model rewrite a Story after a remark, or split it. Without a remark it brings a Story up to date with the answers. A change that was proposed for a pair of Stories never makes a third, and settles the pair unless both still do the same work. */
  revise(user: User, id: string, storyId: string, input: Record<string, unknown>): Refinement {
    const refinement = this.editable(user, id, { idle: true });
    const story = this.storyOf(refinement, storyId);
    const typed = line(input.remark, 'The remark', remarkLimit), settles = line(input.clash, 'The pair', 20);
    if (settles && !refinement.clashes?.some(clash => clash.id === settles)) throw new TaskError(404, 'refinement_entry_not_found', 'This is gone from the list.');
    const remark = typed || (story.outdated ? answersChanged(story) : !story.written ? 'This Story only has a title. Write it out.' : invalid('Say what should be different.'));
    const one = Boolean(settles) || (!typed && story.outdated), project = this.projectText(user, refinement);
    return this.start(this.readerOf(refinement), refinement, user.name, { kind: 'revise', of: 1, step: settles ? 'pair' : 'revise', storyId, typed: remark }, async (refiner, progress, signal, current) => {
      this.rewrite(id, story, await refiner.revise(current, story, remark, this.store.files(current), project, progress, signal, { one, pair: settles }), user.name, { settles, asked: Boolean(typed) });
    });
  }

  /** Has the model bring every Story up to date whose question got another answer, several at a time. */
  refresh(user: User, id: string): Refinement {
    const refinement = this.editable(user, id, { idle: true });
    const old = refinement.stories.filter(story => story.outdated && story.state !== 'left_out');
    if (!old.length) conflict('refinement_fresh', 'Every Story goes by the answers as they are now.');
    const project = this.projectText(user, refinement);
    return this.start(this.readerOf(refinement), refinement, user.name, { kind: 'revise', of: old.length, step: 'refresh' }, async (refiner, progress, signal, started) => {
      const files = this.store.files(started);
      const putBack = await refiner.askedAfterAll(started, signal);
      const current = { ...started, essence: withPutBack(started, putBack) };
      const aside = new Set(current.essence.setAside.filter(entry => !entry.keep).map(entry => entry.id));
      const gone = new Set(old.filter(story => story.state === 'proposed' && story.covers.length && story.covers.every(cover => aside.has(cover))).map(story => story.id));
      this.update(id, now => ({ ...now, essence: withPutBack(now, putBack), stories: now.stories.map(story => gone.has(story.id) && story.state === 'proposed' ? { ...undecided(story), state: 'left_out', outdated: false } : story) }));
      let done = gone.size;
      const results = await together(old.filter(story => !gone.has(story.id)), this.readerOf(refinement).parallel, async story => {
        signal.throwIfAborted();
        this.rewrite(id, story, await refiner.revise(current, story, answersChanged(story), files, project, progress, signal, { one: true }), user.name);
        progress({ done: done += 1 });
      });
      throwFirst(results);
    });
  }

  /** Has the model change a Story for every pair that does not go together and was not tried yet, as was proposed for it, several at a time. Two changes of one Story come one after the other. */
  changeClashes(user: User, id: string): Refinement {
    const refinement = this.editable(user, id, { idle: true });
    const pairs = standingClashes(refinement).filter(({ tried }) => !tried);
    if (!pairs.length) conflict('refinement_paired', 'No pair of Stories waits for a change.');
    const project = this.projectText(user, refinement), reader = this.readerOf(refinement);
    return this.start(reader, refinement, user.name, { kind: 'revise', of: pairs.length, step: 'pairs', typed: pairs.map(({ proposal }) => proposal).join('\n') }, async (refiner, progress, signal, started) => {
      const files = this.store.files(started);
      let done = 0;
      throwFirst(await together([...new Set(pairs.map(({ change }) => change))], reader.parallel, async storyId => {
        for (const { id: settles, proposal } of pairs.filter(({ change }) => change === storyId)) {
          signal.throwIfAborted();
          const current = this.store.get(id)!, story = this.storyOf(current, storyId);
          if (standingClashes(current).some(clash => clash.id === settles)) this.rewrite(id, story, await refiner.revise(current, story, proposal, files, project, progress, signal, { one: true, pair: settles }), user.name, { settles, asked: true });
          progress({ done: done += 1 });
        }
      }));
    });
  }

  /** Puts back what a Story said before the model changed it, with the approval of that text and the pairs of Stories which were settled since. */
  putBack(user: User, id: string, storyId: string): Refinement {
    const refinement = this.editable(user, id);
    const { previous, lastApproved, ...story } = this.storyOf(refinement, storyId);
    if (!previous) throw new TaskError(404, 'refinement_entry_not_found', 'There is nothing to put back.');
    const { clash: _, clashes: __, approvedBy, ...text } = previous, clashes = settledSince(previous);
    const before: Story = { ...story, ...text, ...(approvedBy ? { state: 'approved', approvedBy } : lastApproved === undefined ? {} : { lastApproved }), version: story.version + 1, changedBy: user.name };
    return this.saved({ ...refinement, stories: withoutCircles(refinement.stories.map(entry => entry.id === storyId ? before : entry)), ...(clashes.length ? { clashes: [...refinement.clashes ?? [], ...clashes] } : {}) }, user.name);
  }

  /**
   * Stores what the model wrote for a Story. `asked` says that a person wanted a change: what the Story said before the first one is kept then, unless it became more than one or went by old answers.
   * `settles` names the pair of Stories it was for. That pair says so when it still stands after this, and nothing is stored when somebody took it off the list meanwhile.
   */
  private rewrite(id: string, story: Story, bodies: StoryBody[], by: string, { settles = '', asked = false } = {}): void {
    const [body, ...others] = withWhatItHeld(story, bodies), kept = asked && story.written && !story.outdated && !others.length;
    const unchanged = asked && !others.length && sameAsBefore(story, body);
    if (unchanged && !settles) throw new ModelError('bad_reply', `The model left “${story.title}” as it was. Say in your own words what should be different, or change the story yourself.`);
    this.update(id, now => {
      const place = now.stories.findIndex(entry => entry.id === story.id), pair = now.clashes?.find(clash => clash.id === settles);
      if (settles && !pair) return now;
      if (place < 0 || now.stories[place].version !== story.version) throw new ModelError('story_changed', 'Somebody changed this Story while the model was at it, so its version was left out.');
      const { check: _, previous, ...before } = now.stories[place];
      const settled = pair && !unchanged && !stillDoes(pair, { ...before, ...body });
      const clashes = pair ? { clashes: now.clashes!.flatMap(clash => clash !== pair ? [clash] : settled ? [] : [{ ...clash, tried: true }]) } : {};
      if (unchanged) return { ...now, ...clashes };
      const first: StoryBefore = previous ?? { ...textOf(now.stories[place]), ...(story.state === 'approved' ? { approvedBy: story.approvedBy } : {}) };
      const pairs = [...settledSince(first), ...(settled ? [pair] : [])];
      const changed: Story = { ...before, ...body, ...(kept && !sameAsBefore(first, body) ? { previous: { ...first, ...(settled ? { clash: pairs[0], clashes: pairs } : {}) } } : {}), version: story.version + 1, written: true, outdated: false, state: story.state === 'left_out' ? 'left_out' : 'proposed', approvedBy: '', changedBy: by, ...approvedBefore(now.stories[place]) };
      const added: Story[] = [];
      for (const other of others) added.push({ ...blankStory(nextId('st', [...storyIds(now), ...added]), story.epicId), written: true, ...other, changedBy: by, ...(inAmount(story) ? { lastApproved: null } : {}) });
      return { ...now, stories: withoutCircles(now.stories.toSpliced(place, 1, changed, ...added)), ...clashes };
    });
  }

  private wishOf(refinement: Refinement, wishId: string): Wish { return refinement.wishes?.find(wish => wish.id === wishId) ?? (() => { throw new TaskError(404, 'refinement_wish_not_found', 'This wish is gone.'); })(); }

  private withWish(refinement: Refinement, next: Wish): Refinement { return { ...refinement, wishes: refinement.wishes!.map(wish => wish.id === next.id ? next : wish) }; }

  /** Takes in something the client wants on top of the scope, in words or as a point that was set aside, and has the model work out what it takes. */
  wish(user: User, id: string, input: Record<string, unknown>): Refinement {
    const refinement = this.editable(user, id, { idle: true });
    if (refinement.stage !== 'stories' || !refinement.stories.length) conflict('refinement_undivided', 'Have the work divided first.');
    const { wishes = [] } = refinement;
    if (wishes.length >= mostWishes) conflict('refinement_wishes_full', `Unfold keeps at most ${mostWishes} wishes. Remove one first.`);
    const asideId = line(input.asideId, 'The point', 20);
    const aside = refinement.essence?.setAside.find(entry => entry.id === asideId);
    if (asideId && !aside) throw new TaskError(404, 'refinement_entry_not_found', 'This is gone from the list.');
    if (aside?.keep) conflict('refinement_wish_kept', 'This is in the first version already.');
    if (asideId && wishes.some(wish => wish.asideId === asideId)) conflict('refinement_wish_known', 'This is among the wishes already.');
    const ask = aside ? aside.what : line(input.ask, 'The wish', remarkLimit) || invalid('Write what the client wants first.');
    const wish: Wish = { id: nextId('w', wishes), ask, asideId, title: '', ...unworked, by: user.name, at: this.now() };
    return this.workingOut(user, { ...refinement, wishes: [...wishes, wish] }, wish);
  }

  /** Has the model work a wish out again, with the answer to its question when it had one. */
  answerWish(user: User, id: string, wishId: string, input: Record<string, unknown>): Refinement {
    const refinement = this.editable(user, id, { idle: true });
    const wish = this.wishOf(refinement, wishId);
    if (wish.state === 'taken') conflict('refinement_wish_taken', 'This wish is in the scope already. Take it out first.');
    const answer = line(input.answer, 'The answer', remarkLimit);
    if (wish.question && !answer) invalid('Write the answer first.');
    const next = { ...wish, answer };
    return this.workingOut(user, this.withWish(refinement, next), next);
  }

  private workingOut(user: User, refinement: Refinement, wish: Wish): Refinement {
    const project = this.projectText(user, refinement);
    return this.start(this.readerOf(refinement), refinement, user.name, { kind: 'wish', of: 1, step: 'wish', storyId: wish.id }, async (refiner, progress, signal, current) => {
      const worked = await refiner.workOut(current, wish, this.store.files(current), project, progress, signal);
      this.update(refinement.id, now => this.withWish(now, numbered(this.withWish(now, { ...wish, stories: [], epic: null }), wish, worked)));
    });
  }

  private wishAtRest(user: User, id: string, wishId: string): { refinement: Refinement; wish: Wish } {
    const refinement = this.editable(user, id);
    const { work } = refinement;
    if (work && (work.kind !== 'wish' || work.storyId === wishId)) conflict('refinement_working', 'The model is still working on this. Wait until it is done, or stop it.');
    return { refinement, wish: this.wishOf(refinement, wishId) };
  }

  /** Takes a wish into the scope, where its Stories stand approved by whoever took it in, keeps it for later, or takes it out again. */
  decideWish(user: User, id: string, wishId: string, input: Record<string, unknown>): Refinement {
    const { refinement, wish } = this.wishAtRest(user, id, wishId);
    const state = oneOf(input.state, ['open', 'taken', 'later'] as const, 'State');
    if (state === wish.state) return refinement;
    const next = state === 'taken' ? this.takenIn(refinement, wish, user.name) : wish.state === 'taken' ? this.takenOut(refinement, wish) : refinement;
    return this.saved(this.withWish(next, { ...this.wishOf(next, wishId), state }), user.name);
  }

  private takenIn(refinement: Refinement, wish: Wish, by: string): Refinement {
    const { epic, stories, changes, asideId } = wish;
    if (!epic || !stories.length) return conflict('refinement_wish_unfinished', 'This wish is not worked out yet.');
    const epics = refinement.epics.some(entry => entry.id === epic.id) ? refinement.epics : [...refinement.epics, epic];
    const last = refinement.stories.findLastIndex(entry => entry.epicId === epic.id);
    const added = stories.map((story): Story => story.outdated ? { ...story, lastApproved: null } : { ...story, state: 'approved', approvedBy: by });
    const together = changedBy(refinement.stories, changes, withCheck).toSpliced(last < 0 ? refinement.stories.length : last + 1, 0, ...added);
    return this.withWish({ ...refinement, epics, stories: together, essence: asideKept(refinement, asideId, true) }, { ...wish, stories: [], took: stories.map(story => story.id) });
  }

  private takenOut(refinement: Refinement, wish: Wish): Refinement {
    const { epic, took, changes, asideId } = wish;
    const mine = refinement.stories.filter(story => took.includes(story.id));
    const begun = mine.find(story => story.workItemId || refinement.board?.tickets.some(ticket => ticket.storyId === story.id && ticket.id));
    if (begun) conflict('refinement_wish_started', `“${begun.title}” is on its way as a ticket or as work. Leave its Stories out one by one instead.`);
    const rest = changedBy(refinement.stories.filter(story => !took.includes(story.id)), changes, withoutCheck);
    const emptied = epic && !rest.some(story => story.epicId === epic.id);
    return this.withWish({ ...refinement, epics: emptied ? refinement.epics.filter(entry => entry.id !== epic.id) : refinement.epics, stories: rest, essence: asideKept(refinement, asideId, false) }, { ...wish, took: [], stories: mine.map(story => ({ ...undecided(story), state: 'proposed', approvedBy: '' })) });
  }

  /** Forgets a wish that is not in the scope. */
  removeWish(user: User, id: string, wishId: string): Refinement {
    const { refinement, wish } = this.wishAtRest(user, id, wishId);
    if (wish.state === 'taken') conflict('refinement_wish_taken', 'This wish is in the scope already. Take it out first.');
    return this.saved({ ...refinement, failure: refinement.failure?.storyId === wishId ? null : refinement.failure, wishes: refinement.wishes!.filter(entry => entry.id !== wishId) }, user.name);
  }
}
