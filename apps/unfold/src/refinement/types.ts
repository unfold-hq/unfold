/** What a piece of material is: text the model reads, a picture it looks at, or a PDF it opens itself. */
export type MaterialKind = 'text' | 'picture' | 'pdf';
/** Where material came from: the prototype itself, or what explains it, such as notes, a design or a conversation. */
export type MaterialOrigin = 'prototype' | 'context';
/** One file of a Refinement as people see it, without its content. */
export type Material = { path: string; origin: MaterialOrigin; kind: MaterialKind; mediaType: string; bytes: number; sha256: string; addedBy: string; addedAt: string; source?: MaterialSource };
/** Where a file from the knowledge source stands there. `url` is empty when the source gives no address, `partial` says that only the first part was taken. Its text goes after `until`; `ended` says that this happened. */
export type MaterialSource = { name: string; id: string; client: string; clientName: string; title: string; kind: string; url: string; at: string; until: string; partial?: true; ended?: true };
/** A file that was dropped but is not read, and why. */
export type SkippedMaterial = { path: string; why: string };
/** Where something was found: a file of the material, and the words in it when the model quoted them exactly. */
export type Evidence = { path: string; quote: string };
/** What the context says about one point: something decided, wished for, moved to later, or simply so. */
export type FactKind = 'decided' | 'wish' | 'later' | 'fact';
export type Fact = { id: string; says: string; kind: FactKind; evidence: Evidence[] };

/** A screen of the prototype, or another part a person can point at. */
export type EssenceScreen = { id: string; name: string; does: string; evidence: Evidence[] };
/** Something the prototype shows that the first version can do without, and why. `instead` says what the first version does do on this point, when what stays in it says so. A person may put it back, and `chosenBy` is who last chose. `keptBy` names the question whose answer asks for it after all, for as long as nobody chose. When a person left out a whole screen or a piece of hidden work, `point` names it. */
export type SetAside = { id: string; what: string; screen?: string; point?: string; why: string; instead?: string; evidence: Evidence[]; keep: boolean; keptBy?: string; chosenBy?: string };
/** Something the product needs that no screen shows, such as an integration, mail, rights or an import. */
export type HiddenWork = { id: string; what: string; why: string; evidence: Evidence[] };
/** Something a person can do in the prototype, or that it does or says then, which no written Story held. */
export type MissedStep = { id: string; what: string; evidence: Evidence[] };
/** The prototype reduced to what it is for. `core` holds the few things without which it is worth nothing, and `steps` what the written Stories turned out to miss. Of the people, `name` is their part in the work and `who` holds the names of those the material mentions with it. */
export type Essence = { purpose: string; people: { name: string; who?: string[]; needs: string }[]; core: string[]; screens: EssenceScreen[]; hidden: HiddenWork[]; setAside: SetAside[]; steps?: MissedStep[] };

/** How a question ended: still open, answered by a person, settled on the proposed answer, or left for the client. */
export type QuestionState = 'open' | 'answered' | 'assumed' | 'for_client';
/** One thing the material does not say. `proposal` is the answer the stories use until a person gives another. `checkedBy` is who found that no Story is missing for an answer that no Story goes by, and `finding` what the checker says about such an answer: why nothing has to be built for it, or what no Story builds. */
export type Question = { id: string; ask: string; why: string; proposal: string; options: string[]; weight: 'high' | 'normal'; evidence: Evidence[]; state: QuestionState; answer: string; answeredBy: string; checkedBy?: string; finding?: string };

/** The kinds of work a Story can be, in the terms an estimate is calibrated on. */
export const storyKinds = ['foundation', 'connection', 'sync', 'crud', 'logic', 'dashboard', 'external-write', 'infrastructure', 'research', 'engine'] as const;
export type StoryKind = typeof storyKinds[number];
/** How much the client's goal depends on a Story. */
export const storyWorths = ['must', 'should', 'could'] as const;
export type StoryWorth = typeof storyWorths[number];
/** How much of a Story is known well enough to build it. */
export const storyClarities = ['clear', 'partly', 'unclear'] as const;
export type StoryClarity = typeof storyClarities[number];
/** How large a Story is beside the other Stories of its Refinement. Never hours. */
export const storySizes = ['small', 'normal', 'large'] as const;
export type StorySize = typeof storySizes[number];
/** Where a Story is: proposed by the model or a person, approved by a person, or left out of the scope. */
export type StoryState = 'proposed' | 'approved' | 'left_out';
/** What a Story gives the client, and whether the client said so or the model assumed it. */
export type StoryValue = { outcome: string; basis: 'client' | 'assumed' };
/** A group of Stories that together give the client one result. */
export type Epic = { id: string; title: string; outcome: string };
/** What of an approved Story decides how much work it is, kept to show what changed since. */
export type ApprovedText = { title: string; kind: StoryKind; size: StorySize; acceptance: string[] };
/** What the checker made of a Story next to what the client said: each sentence it put right with the reason, or that the check did not work. */
export type StoryCheck = { failed: boolean; changed: { was: string; now: string; because: string }[] };

/**
 * One piece of work the client would recognise: a proposed Work Item. `version` rises with every change to what it says,
 * so an estimate can tell which text it was made for. `assumes` names the questions its text depends on, `covers` the
 * screens and the hidden work it delivers, `outdated` that one of those questions got another answer since, `fills` what it does because `usedBy`, a Story that counts on it, a question whose answer asks for it or a step of the prototype, found it in no other, and `workItemId` the Work Item it became.
 * `heldBy` names the question whose answer leaves a Story out of the first version, for as long as nobody decided otherwise, and `leftOutBy` the person who left it out.
 * `lastApproved` is the text a person approved before it was written again, or null for a Story that came out of splitting one, until somebody decides on it.
 * `previous` is what it said before the model changed it after one remark or more, until somebody decides on it or changes it by hand.
 */
export type Story = {
  id: string; epicId: string; title: string; role: string; want: string; soThat: string; value: StoryValue;
  kind: StoryKind; worth: StoryWorth; clarity: StoryClarity; size: StorySize; acceptance: string[]; outOfScope: string[]; systems: string[];
  covers: string[]; evidence: Evidence[]; assumes: string[]; dependsOn: string[];
  fills?: { what: string; usedBy: string }[];
  lastApproved?: ApprovedText | null;
  heldBy?: string;
  leftOutBy?: string;
  check?: StoryCheck;
  previous?: StoryBefore;
  state: StoryState; version: number; outdated: boolean; written: boolean; changedBy: string; approvedBy: string; workItemId: string;
};

/** Two Stories that build the same or contradict each other, with the words of each as they stood in that `version`. `change` names the one that `proposal` is about. `tried` says that the model was asked for it and that the two still do not go together. */
export type Clash = { id: string; kind: 'same_work' | 'contradiction'; stories: { id: string; version: number; words: string }[]; because: string; change: string; proposal: string; tried?: boolean };

/** What a Story said before the model changed it, to look at and to put back, with who had approved that text and the pairs of Stories that were settled since. `clash` is the first of them, for those who still read the older name. */
export type StoryBefore = Pick<Story, 'title' | 'role' | 'want' | 'soThat' | 'value' | 'kind' | 'worth' | 'clarity' | 'size' | 'acceptance' | 'outOfScope' | 'systems' | 'covers' | 'evidence' | 'assumes' | 'dependsOn' | 'check'> & { approvedBy?: string; clash?: Clash; clashes?: Clash[] };

/** Where a wish is: worked out and undecided, taken into the scope, or kept for later. */
export type WishState = 'open' | 'taken' | 'later';
/** A check a wish adds to a Story that is there already. */
export type WishChange = { storyId: string; check: string };
/**
 * Something the client asked for on top of the scope, worked out apart from it. Its `stories` have the ids they keep, but
 * stand here and count for nothing until a person takes the wish in; then `took` names them. `epic` is an existing one or
 * one that comes with the wish. `asideId` names the point that was set aside when the wish is about that, as a person or the model said. `question` is
 * what has to be known first, with `options` to choose from and the `answer` a person gave. `already` names the Stories
 * that do what is asked.
 */
export type Wish = {
  id: string; ask: string; asideId: string; title: string; question: string; options: string[]; answer: string;
  epic: Epic | null; stories: Story[]; took: string[]; changes: WishChange[]; already: string[]; state: WishState; by: string; at: string;
};

/** Where a Refinement is, in the order a person goes through it. */
export type RefinementStage = 'material' | 'questions' | 'stories';
/** What the model is doing now: how many parts are done out of how many, the last thing it wrote down with the few before it in `trail`, and how often it went on by itself after Unfold restarted. `storyId` names the Story or the wish it works on. */
export type RefinementWork = { kind: 'read' | 'write' | 'revise' | 'wish'; startedAt: string; done: number; of: number; step: string; latest: string; storyId: string; restarts?: number; trail?: string[]; waiting?: { code: string; until: string } };
/** Why the last piece of model work stopped, in words a person can act on. `storyId` names the Story or the wish it was about. */
export type RefinementFailure = { kind: RefinementWork['kind']; code: string; message: string; at: string; storyId?: string; kept?: number };
/** What the model calls of a Refinement used, as the gateway counted it, and how long the model work took. */
export type RefinementUse = { calls: number; inputTokens: number; outputTokens: number; seconds?: number };

export const heardKinds = ['deadline', 'budget', 'worth'] as const;
/** What the client said about time and money, with the words it rests on. `date` is a day or ''. The amounts are the lowest and highest the client named, for `worth` per year, and null when they named no such amount: Unfold computes none. `firm` says it was settled and no impression. */
export type Heard = { about: typeof heardKinds[number]; says: string; firm: boolean; date: string; fromCents: number | null; toCents: number | null; evidence: Evidence[] };

/** A Story that stands on a tracker as a ticket. `version` is the version of the Story it was made from and `waitsOn` the Stories whose tickets it waits on there. Without an `id` the tracker never answered, so the ticket may exist. */
export type StoryTicket = { storyId: string; version: number; title: string; provider: string; project: string; id: string; url: string; at: string; by: string; waitsOn: string[] };
/** The project on a tracker that takes the Stories, what every ticket there starts with, and the tickets made. `values` holds an option id per field, or `order` for the place in the build order. `former` are tickets of Stories that an earlier division had. */
export type Board = { provider: string; project: string; name: string; type: string; values: Record<string, string>; epicInTitle: boolean; tickets: StoryTicket[]; former?: StoryTicket[] };

/** The material of one prototype on its way to approved Stories, with everything people decided about it. `readAt` is when the model last read the material; what was added later is not in the Stories. `reader` is the name of the model that was chosen for it, and `sameAs` the first Refinement of the same material, when this one was made to compare models. `languageFrom` says whether the language follows the material or somebody chose it. `joined` says the model went through the Stories together for data that one counts on and none fills in. `combed` says how far the prototype was gone through for steps that no Story holds, and is absent when nobody did. `compared` is false until the model went through the written Stories together for their size, their order and what clashes, and absent for Stories from before it did. `clashes` are the pairs of Stories that did not go together, null when that check did not work and absent without a checker. `traced` says its Stories name the points of the core they deliver. */
export type Refinement = {
  id: string; tenant: string; projectId: string; name: string; client: string; language: string; brief: string;
  stage: RefinementStage; work: RefinementWork | null; failure: RefinementFailure | null;
  materials: Material[]; skipped: SkippedMaterial[]; unread: SkippedMaterial[];
  facts: Fact[]; essence: Essence | null; questions: Question[]; epics: Epic[]; stories: Story[];
  readAt: string; model: string; reader?: string; sameAs?: string; languageFrom?: 'material' | 'person'; joined?: boolean; combed?: 'all' | 'part'; compared?: boolean; clashes?: Clash[] | null; traced?: boolean; heard?: Heard[]; board?: Board; wishes?: Wish[]; use: RefinementUse; example: boolean;
  createdAt: string; createdBy: string; updatedAt: string; updatedBy: string;
};

/** A Story as an estimate reads it. `tentative` says it hangs on a question that may change what has to be built, so its hours stay outside the total. */
export type SheetStory = Story & { tentative: boolean; openQuestions: string[] };
/** A wish that is worked out and not in the scope, as an estimate reads it. `why` says why it was set aside, when it was. */
export type SheetWish = Pick<Wish, 'id' | 'title' | 'state' | 'changes' | 'asideId'> & { why: string; epic: Epic; stories: SheetStory[] };
/** A Story that a person or an answer left out, so that the client hears it is not in there. `why` is what that answer says. */
export type LeftOut = Pick<Story, 'id' | 'title' | 'kind' | 'worth' | 'covers' | 'assumes'> & { epic: Epic; why: string };
/** What an estimate reads: the approved Stories in build order with their Epics, and the answers they stand on. `waiting` counts the Stories nobody approved or left out yet, `missing` names what of the prototype is in no Story while nobody left it out, and `unplaced` the questions no Story goes by while nobody looked at them. */
export type StorySheet = {
  refinement: Pick<Refinement, 'id' | 'name' | 'client' | 'language' | 'projectId' | 'updatedAt'>;
  essence: Essence | null; epics: Epic[]; stories: SheetStory[]; questions: Question[]; heard: Heard[]; waiting: number; wishes: SheetWish[];
  leftOut: LeftOut[]; missing: { id: string; what: string }[]; unplaced: string[];
};
/** A model a person can choose to read with, and where the material goes then. */
export type Reader = { name: string; goesTo: string };
/** How many seconds the last whole readings or writings of about as much took: the shortest, the longest, and how many times that was. */
export type TookBefore = { least: number; most: number; times: number };
/** A model to read with, and how long it took before over about as much as one Refinement holds, for the work of which it did that before. */
export type TimedReader = Reader & { took?: { read?: TookBefore; write?: TookBefore } };
/** One of several Refinements of the same material, as the comparison shows it. */
export type RefinementRun = Pick<Refinement, 'id' | 'model' | 'readAt' | 'use'> & {
  reader: string; working: boolean; failed: boolean; screens: string[]; hidden: string[]; setAside: string[]; questions: { ask: string; heavy: boolean }[];
  epics: { title: string; stories: string[] }[]; checks: number; approved: number; missing: string[]; unread: number;
};
/** A Refinement in a list. */
export type RefinementSummary = Pick<Refinement, 'id' | 'name' | 'client' | 'projectId' | 'stage' | 'example' | 'updatedAt' | 'updatedBy'> & { reader: string; working: boolean; failed: boolean; openQuestions: number; stories: number; approved: number; mayEdit: boolean };
