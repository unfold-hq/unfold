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
export type BoardGroup = { key: 'needs' | 'review' | 'proposed' | 'running' | 'yours'; title: string; rows: BoardRow[]; more: boolean };
/** What waits for the person and what runs. `here` is the Work Item of the workspace that has the focus. */
export type Board = { groups: BoardGroup[]; needs: number; review: number; running: number; here: BoardRow | null };

export type ActionKind = 'approve' | 'reject' | 'answer' | 'retry' | 'note' | 'take-over' | 'hand-back' | 'hand-in' | 'give-to-agent' | 'stop';
/** One thing a person can do with a Work Item. `text` describes the field it needs, and `why` says why it is off. */
export type WorkAction = { kind: ActionKind; label: string; tone: Tone; primary: boolean; text: { label: string; placeholder: string; required: boolean; max: number } | null; why: string };
/** A question an agent asked, with the answers it offered. */
export type WorkQuestion = { id: string; text: string; from: string; options: { answer: string; consequence: string; advised: boolean }[] };
/** One Run of the latest attempt. */
export type WorkRun = { id: string; title: string; chip: string; tone: Tone; summary: string; at: number };

/** A step that a person does on their own computer. `mine` is true for the person at this one; `taken` says they have it now. */
export type OwnStep = { state: 'waiting' | 'taken'; mine: boolean; sentence: string };

/** Everything the panel shows of one Work Item. `reviewable` says its pull request waits for a person's review now. */
export type WorkView = {
  id: string; title: string; page: string; state: string; tone: Tone; team: string; repository: string; branch: string;
  sentence: string; next: string; task: string; change: string; notDone: string;
  pullRequest: { url: string; label: string } | null; checks: { label: string; tone: Tone } | null; reviewable: boolean;
  spent: string; question: WorkQuestion | null; moreQuestions: number; runs: WorkRun[]; actions: WorkAction[]; ownStep: OwnStep | null;
  workspace: { state: 'open' | 'can-open' | 'no-branch' | 'no-project'; note: string };
};

/** A change that waits for the person's yes: `message` and the `firstMessage` for their agent, if one starts, are the whole text they agree to, and `token` stands for exactly that change. */
export type Preview = { token: string; message: string; firstMessage: string; confirm: string; tone: Tone };

/** What a person can start work in. `problem` says why they cannot start any. An agent's `label` is how the form names it. */
export type StartForm = {
  problem: string;
  projects: { id: string; name: string; repositories: string[]; team: string }[];
  repositories: string[];
  teams: { id: string; agents: { name: string; label: string }[] }[];
  suggested: { repository: string; project: string };
};
/** What the person filled in to start work. An empty `agent` leaves the choice to the project or the Team. */
export type StartInput = { project: string; repository: string; team: string; agent: string; title: string; brief: string };

/** What Unfold says an app should open for a Work Item. `branchExists` is false for a branch the person starts; `slug` is `owner/repo`. */
export type Change = { workItem: { id: string; title: string; url: string }; repository: { url: string; slug: string }; branch: string; baseBranch: string; branchExists: boolean; pullRequest: { number: number; url: string } | null; prompt: string };

/** What the panel should show next, when a command, the status bar or Unfold itself asked for it. `id` is a Work Item, or empty. */
export type Asked = { view: 'board' | 'start' | 'work'; id: string; at: number };
/** Everything the panel shows before a person opens a Work Item. `problem` says what could not be read just now. */
export type PanelState = { connection: ConnectionView; suggestedServer: string; board: Board | null; problem: string; asked: Asked | null };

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
  take: { input: { id: string }; output: Preview };
};
/** What the worker tells an open panel. */
export type PanelEvents = { state: PanelState };
