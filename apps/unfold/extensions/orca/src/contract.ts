/** The colour words Orca's own components share. */
export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

/** How this computer stands to Unfold, as the panel shows it. A password is only asked for by an Unfold without single sign-on. */
export type ConnectionView =
  | { phase: 'signed-out'; server: string; error: string }
  | { phase: 'connecting'; server: string }
  | { phase: 'approving'; server: string; url: string; userCode: string }
  | { phase: 'password'; server: string; error: string }
  | { phase: 'ready'; server: string; user: string; demo: boolean };

/** One line of the board. `chip` is empty where the heading already says it. `at` is when it last changed, or when its Run started, in milliseconds. */
export type BoardRow = { id: string; title: string; chip: string; tone: Tone; where: string; at: number };
/** The rows that share a heading, most urgent group first. */
export type BoardGroup = { key: 'needs' | 'review' | 'own' | 'proposed' | 'running' | 'yours'; title: string; rows: BoardRow[]; more: boolean };
/** What waits for the person and what runs. `here` is the Work Item of the workspace that has the focus. */
export type Board = { groups: BoardGroup[]; needs: number; review: number; running: number; here: BoardRow | null };

/** What a person can say about work they do themselves from start to end. */
export type OwnWorkKind = 'do-myself' | 'own-review' | 'own-pull-request' | 'own-hand-over' | 'own-finish';
export type ActionKind = 'approve' | 'reject' | 'answer' | 'retry' | 'note' | 'take-over' | 'hand-back' | 'run-here' | 'stop-here' | 'to-cluster' | OwnWorkKind | 'stop';
/** One thing a person can do with a Work Item. `text` describes the field it needs, and `why` says why it is off. */
export type WorkAction = { kind: ActionKind; label: string; tone: Tone; primary: boolean; text: { label: string; placeholder: string; required: boolean; max: number } | null; why: string };
/** A question an agent asked, with the answers it offered. */
export type WorkQuestion = { id: string; text: string; from: string; options: { answer: string; consequence: string; advised: boolean }[] };
/** One Run of the latest attempt. */
export type WorkRun = { id: string; title: string; chip: string; tone: Tone; summary: string; at: number };

/** One thing the agent of a running Run did, the newest last. */
export type WorkStep = { id: string; at: number; text: string; tone: Tone };

/**
 * A step that a person's own computer runs, in the cluster's own closed containers. `mine` is true when that person is
 * at this computer. `starting` and `running` are here, `elsewhere` is another computer. `progress` says what a start does
 * now, and `problem` why the last one did not work.
 */
export type OwnStep = { state: 'waiting' | 'starting' | 'running' | 'elsewhere'; mine: boolean; sentence: string; progress: string; problem: string };

/** Work that a person does themselves from start to end. `mine` is true for the person at this computer. */
export type OwnWork = { mine: boolean; stage: 'working' | 'open' | 'reading' | 'turn' };

/** Everything the panel shows of one Work Item. `reviewable` says its pull request waits for a person's review now. */
export type WorkView = {
  id: string; title: string; page: string; state: string; tone: Tone; team: string; repository: string; branch: string;
  sentence: string; next: string; task: string; change: string; notDone: string;
  pullRequest: { url: string; label: string } | null; checks: { label: string; tone: Tone } | null; reviewable: boolean;
  spent: string; question: WorkQuestion | null; moreQuestions: number; runs: WorkRun[]; steps: WorkStep[]; actions: WorkAction[]; ownStep: OwnStep | null; ownWork: OwnWork | null;
  workspace: { state: 'open' | 'can-open' | 'no-branch' | 'no-project'; note: string };
};

/** A change that waits for the person's yes: `message` and the `firstMessage` for their agent, if one starts, are the whole text they agree to, and `token` stands for exactly that change. */
export type Preview = { token: string; message: string; firstMessage: string; confirm: string; tone: Tone };

/** Where a person can do work themselves, with the Team and repository the form starts on. A `target` is the key Ploeg knows a repository by. */
export type OwnWorkForm = { teams: string[]; team: string; targets: { key: string; repository: string; label: string }[]; target: string };
/** What a person can start work in. `problem` says why agents cannot start any. An agent's `label` is how the form names it. `computer` names the agents whose building step may run on the person's own computer, '' for the Team's own choice. `own` is null where Unfold cannot keep work a person does themselves. */
export type StartForm = {
  problem: string;
  projects: { id: string; name: string; repositories: string[]; team: string }[];
  repositories: string[];
  teams: { id: string; agents: { name: string; label: string }[]; computer: string[] }[];
  suggested: { repository: string; project: string };
  own: OwnWorkForm | null;
};
/** What the person filled in to start work. An empty `agent` leaves the choice to the project or the Team, and with `here` the building step runs on this computer. With `mine` they do it themselves in `target`, and `read` asks for a review of their pull request once it is open. */
export type StartInput = { project: string; repository: string; team: string; agent: string; title: string; brief: string; here: boolean; mine: boolean; target: string; read: boolean };

/** A project in the list. */
export type ProjectRow = { id: string; name: string; waiting: number };
/** One piece of a project's work, with what it waits for when a person has to do something. */
export type ProjectWorkRow = { id: string; title: string; waitsFor: string; where: string; at: number };
/** The work of a project that needs the same thing, what waits for a person first. */
export type ProjectWorkGroup = { key: 'waiting' | 'review' | 'working' | 'done'; title: string; tone: Tone; rows: ProjectWorkRow[] };
/** A change Unfold put ready in the conversation. `text` is the whole of what a person agrees to, and `title` is empty for a change that starts no work. */
export type ProjectOffer = { kind: 'offer'; id: string; label: string; title: string; brief: string; facts: string; text: string; state: 'open' | 'doing' | 'done' | 'left' | 'failed'; said: string; workItemId: string };
export type ProjectPart = { kind: 'said'; text: string } | { kind: 'problem'; text: string } | { kind: 'news'; id: string; title: string; chip: string; tone: Tone; waitsFor: string } | ProjectOffer;
/** One message with what came of it, or, with an empty `text`, news about work. `doing` is empty once it was answered. */
export type ProjectTurn = { id: string; text: string; stopped: boolean; doing: string; parts: ProjectPart[] };
/** A project as a person works in it: their conversation, all its work by what it needs, and what every agent there reads. */
export type ProjectView = { id: string; name: string; page: string; goal: string; notes: string[]; problem: string; groups: ProjectWorkGroup[]; turns: ProjectTurn[]; older: boolean; answering: boolean; mayTalk: boolean };

/** What Unfold says an app should open for a Work Item. `branchExists` is false for a branch the person starts; `slug` is `owner/repo`. */
export type Change = { workItem: { id: string; title: string; url: string }; repository: { url: string; slug: string }; branch: string; baseBranch: string; branchExists: boolean; pullRequest: { number: number; url: string } | null; prompt: string };

/** What the panel should show next, when a command, the status bar, Unfold itself or a new workspace asked for it. `id` is a Work Item, or empty. `started` says the start form made that Work Item, so the form is empty again. */
export type Asked = { view: 'board' | 'start' | 'work'; id: string; started: boolean; at: number };
/** Everything the panel shows before a person opens a Work Item. `problem` says what could not be read just now. */
export type PanelState = { connection: ConnectionView; suggestedServer: string; board: Board | null; projects: ProjectRow[]; problem: string; asked: Asked | null };

/** Every request the panel makes of the worker, by name. */
export type Requests = {
  state: { output: PanelState };
  connect: { input: { server: string }; output: PanelState };
  password: { input: { name: string; password: string }; output: PanelState };
  'cancel-sign-in': { output: PanelState };
  'sign-out': { output: PanelState };
  refresh: { output: PanelState };
  work: { input: { id: string }; output: WorkView };
  preview: { input: { id: string; kind: ActionKind; text: string; questionId: string }; output: Preview };
  confirm: { input: { token: string }; output: { said: string; id: string } };
  'start-form': { output: StartForm };
  'start-preview': { input: StartInput; output: Preview };
  'open-workspace': { input: { id: string }; output: { said: string } };
  'agent-preview': { input: { id: string }; output: Preview };
  project: { input: { id: string }; output: ProjectView };
  'project-say': { input: { id: string; text: string }; output: ProjectView };
  'project-stop': { input: { id: string }; output: ProjectView };
  'project-decide': { input: { id: string; offer: string; yes: boolean; agreed: string }; output: ProjectView };
};
/** What the worker tells an open panel. */
export type PanelEvents = { state: PanelState; project: ProjectView; steps: { id: string; steps: WorkStep[] } };
