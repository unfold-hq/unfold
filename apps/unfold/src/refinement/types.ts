/** What a piece of material is: text the model reads, a picture it looks at, or a file kept out of its reach with the reason. */
export type MaterialKind = 'text' | 'picture';
/** Where material came from: the prototype itself, or what explains it, such as notes, a design or a conversation. */
export type MaterialOrigin = 'prototype' | 'context';
/** One file of a Refinement as people see it, without its content. */
export type Material = { path: string; origin: MaterialOrigin; kind: MaterialKind; mediaType: string; bytes: number; sha256: string; addedBy: string; addedAt: string };
/** A file that was dropped but is not read, and why. */
export type SkippedMaterial = { path: string; why: string };
/** Where something was found: a file of the material, and the words in it when the model quoted them exactly. */
export type Evidence = { path: string; quote: string };

/** A screen of the prototype, or another part a person can point at. */
export type EssenceScreen = { id: string; name: string; does: string; evidence: Evidence[] };
/** Something the prototype shows that the first version can do without, and why. A person may put it back. */
export type SetAside = { id: string; what: string; why: string; evidence: Evidence[]; keep: boolean };
/** Something the product needs that no screen shows, such as an integration, mail, rights or an import. */
export type HiddenWork = { id: string; what: string; why: string; evidence: Evidence[] };
/** The prototype reduced to what it is for. `core` holds the few things without which it is worth nothing. */
export type Essence = { purpose: string; people: { name: string; needs: string }[]; core: string[]; screens: EssenceScreen[]; hidden: HiddenWork[]; setAside: SetAside[] };

/** How a question ended: still open, answered by a person, settled on the proposed answer, or left for the client. */
export type QuestionState = 'open' | 'answered' | 'assumed' | 'for_client';
/** One thing the material does not say. `proposal` is the answer the stories use until a person gives another. */
export type Question = { id: string; ask: string; why: string; proposal: string; options: string[]; weight: 'high' | 'normal'; evidence: Evidence[]; state: QuestionState; answer: string; answeredBy: string };

/** The kinds of work a Story can be, in the terms an estimate is calibrated on. */
export const storyKinds = ['foundation', 'screen', 'logic', 'dashboard', 'data_sync', 'integration', 'external_write', 'import', 'notification', 'access', 'operations', 'research'] as const;
export type StoryKind = typeof storyKinds[number];
/** How much the client's goal depends on a Story. */
export const storyWorths = ['must', 'should', 'could'] as const;
export type StoryWorth = typeof storyWorths[number];
/** Where a Story is: proposed by the model or a person, approved by a person, or left out of the scope. */
export type StoryState = 'proposed' | 'approved' | 'left_out';
/** A group of Stories that together give the client one result. */
export type Epic = { id: string; title: string; outcome: string };
/**
 * One piece of work the client would recognise: a proposed Work Item. `version` rises with every change to what it says,
 * so an estimate can tell which text it was made for. `assumes` names the questions its text depends on.
 */
export type Story = {
  id: string; epicId: string; title: string; role: string; want: string; soThat: string;
  kind: StoryKind; worth: StoryWorth; acceptance: string[]; outOfScope: string[]; systems: string[];
  screens: string[]; evidence: Evidence[]; assumes: string[]; dependsOn: string[];
  state: StoryState; version: number; changedBy: string; approvedBy: string;
};

/** Where a Refinement is, in the order a person goes through it. */
export type RefinementStage = 'material' | 'questions' | 'stories';
/** What the model is doing now: how many parts are done out of how many. */
export type RefinementWork = { kind: 'read' | 'outline' | 'write'; startedAt: string; done: number; of: number; now: string };
/** Why the last piece of model work stopped, in words a person can act on. */
export type RefinementFailure = { kind: RefinementWork['kind']; code: string; message: string; at: string };
/** What the model calls of a Refinement used, as the gateway counted it. */
export type RefinementUse = { calls: number; inputTokens: number; outputTokens: number };

/** The material of one prototype on its way to approved Stories, with everything people decided about it. */
export type Refinement = {
  id: string; tenant: string; projectId: string; name: string; client: string; language: string; brief: string;
  stage: RefinementStage; work: RefinementWork | null; failure: RefinementFailure | null;
  materials: Material[]; skipped: SkippedMaterial[]; unread: string[];
  essence: Essence | null; questions: Question[]; epics: Epic[]; stories: Story[];
  model: string; use: RefinementUse; example: boolean;
  createdAt: string; createdBy: string; updatedAt: string; updatedBy: string;
};

/** What an estimate reads: the approved Stories in build order with their Epics, and the answers they stand on. */
export type StorySheet = {
  refinement: Pick<Refinement, 'id' | 'name' | 'client' | 'language' | 'projectId' | 'updatedAt'>;
  essence: Essence | null; epics: Epic[]; stories: Story[]; questions: Question[]; waiting: number;
};
