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
export type ActionKind = 'approve' | 'reject' | 'answer' | 'retry' | 'send-back' | 'note' | 'take-over' | 'hand-back' | 'run-here' | 'stop-here' | 'to-cluster' | OwnWorkKind | 'stop';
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
export type ProjectRow = { server?: string; id: string; name: string; waiting: number };
/** Who has a piece of work: the reader, a colleague called `name`, or the agents, with where those are in `chip`. */
export type WorkHolder = { by: 'you' | 'person' | 'agents'; name: string; chip: string; tone: Tone };
/** One piece of a project's work, with who has it and what it waits for when a person has to do something. */
export type ProjectWorkRow = { id: string; title: string; holder: WorkHolder; waitsFor: string; where: string; at: number };
/** The work of a project that needs the same thing, what waits for a person first. */
export type ProjectWorkGroup = { key: 'waiting' | 'review' | 'working' | 'done'; title: string; tone: Tone; rows: ProjectWorkRow[] };
/** A change Unfold put ready in the conversation. `text` is the whole of what a person agrees to, and `title` is empty for a change that starts no work. */
export type ProjectOffer = { kind: 'offer'; id: string; label: string; title: string; brief: string; facts: string; text: string; state: 'open' | 'doing' | 'done' | 'left' | 'failed'; said: string; workItemId: string };
export type ProjectPart = { kind: 'said'; text: string } | { kind: 'problem'; text: string } | { kind: 'news'; id: string; title: string; chip: string; tone: Tone; waitsFor: string } | ProjectOffer;
/** One message with what came of it, or, with an empty `text`, news about work. `doing` is empty once it was answered. */
export type ProjectTurn = { id: string; text: string; stopped: boolean; doing: string; parts: ProjectPart[] };
/** What every agent of a project reads or gets, as a person wrote it down. */
export type ProjectAbout = { brief: string; repositories: string[]; files: { name: string; bytes: number; id?: string; onDemand?: boolean }[]; team: string };
/** A project as a person works in it: their conversation, all its work by what it needs, and what every agent there reads. */
export type ProjectView = { id: string; name: string; page: string; goal: string; notes: string[]; problem: string; about: ProjectAbout; groups: ProjectWorkGroup[]; turns: ProjectTurn[]; older: boolean; answering: boolean; mayTalk: boolean };

/** What Unfold says an app should open for a Work Item. `branchExists` is false for a branch the person starts; `slug` is `owner/repo`. */
export type Change = { workItem: { id: string; title: string; url: string }; repository: { url: string; slug: string }; branch: string; baseBranch: string; branchExists: boolean; pullRequest: { number: number; url: string } | null; prompt: string };

/** What the panel should show next, when a command, the status bar, Unfold itself or a new workspace asked for it. `id` is a Work Item, or empty. `started` says the start form made that Work Item, so the form is empty again. */
export type Asked = { view: 'board' | 'start' | 'work'; id: string; started: boolean; at: number };
/** Everything the panel shows before a person opens a Work Item. `problem` says what could not be read just now. */
export type Space = { connection: ConnectionView; projects: ProjectRow[]; board: Board | null; problem: string };
export type PanelState = { spaces?: Space[]; connection: ConnectionView; suggestedServer: string; board: Board | null; projects: ProjectRow[]; problem: string; asked: Asked | null };

/** A ticket, by the connection Unfold reads it with and its own id there. */
export type TicketRef = { source: string; id: string };
/** An open ticket of a List. `ready` is the Definition of Ready: `missing` names what agents lack, `unread` is a title only. `taken` says who has it, or null. */
export type TicketRow = TicketRef & { identifier: string; title: string; url: string; ready: 'ready' | 'missing' | 'unread'; missing: string[]; due: number; at: number; taken: (WorkHolder & { workItemId: string }) | null };
/** A List of a project. `problem` says why its tickets could not be read. */
export type TicketList = { id: string; name: string; tracker: string; tickets: TicketRow[]; more: boolean; problem: string };
/** A ticket a person reads before they do something with it. `conditions` is its Definition of Done, as far as it is a list. */
export type TicketView = TicketRow & { text: string; facts: { ok: boolean; text: string }[]; conditions: string[]; revision: string };
/** What a person already did on a ticket before agents go on with it: the branch it is on, and its open pull request, 0 for none. */
export type WorkSoFar = { branch: string; pullRequest: number };
/** A Team that can take a ticket, with what it may spend. */
export type TicketTeam = { id: string; spend: string };
export type TicketTeams = { teams: TicketTeam[]; problem: string };
/** A ticket a person does themselves: the Work Item that follows it, '' where nothing is kept, the workspace of its branch, '' when it did not open, and the first message for their agent. */
export type TakenTicket = { workItemId: string; path: string; said: string; message: string };
/** The project of Unfold that a project of the app is. `choices` are the projects it can be when Unfold cannot tell. */
export type ProjectHere = { id: string; choices: { id: string; name: string; server?: string }[]; repository: string };

/** One line of what happened in a Run: what the agent `did` to `text`, what it `said`, what a person `told` it, or a `note` of Unfold. `did` is the verb, empty in the other kinds, and `by` is the person's name, empty for the reader. */
export type LookLine = { id: string; at: number; kind: 'did' | 'said' | 'told' | 'note'; by: string; did: string; text: string; tone: Tone; running: boolean; lines: { added: number; removed: number } | null };
/** What becomes of a person's words: the answer to its question, a correction the running agent goes on with, a note for the next Run, what the next attempt has to do differently, or what is not right yet in the pull request it goes 'back' to. 'later' while the agent still takes in earlier words, and '' where nobody would read them. */
export type SayTo = 'answer' | 'correct' | 'note' | 'retry' | 'back' | 'later' | '';
/** What an agent has in front of it: the `change` it made to a file, as lines that begin with + or -, or the `output` of a command. */
export type LookScene = { id: string; kind: 'change' | 'output'; title: string; lines: string[]; tone: Tone };
/** What the agents of a Work Item do now, or did last, for somebody who looks over their shoulder. `now` is what the working agent is at since `since`, and `plan` the step of its own plan. */
export type WorkLook = Pick<WorkView, 'id' | 'title' | 'page' | 'state' | 'tone' | 'team' | 'sentence' | 'next' | 'change' | 'pullRequest' | 'checks' | 'reviewable' | 'question' | 'spent'> & {
  working: boolean; role: string; since: number; now: string; plan: { number: number; of: number; text: string } | null;
  lines: LookLine[]; scene: LookScene | null; changed: { files: string[]; added: number; removed: number } | null; say: SayTo;
};

/** A line of a changed place: as it `was`, as it `is` now, or one `around` it that stayed. */
export type ChangeLine = { kind: 'was' | 'is' | 'around'; text: string };
/** What led to a changed place, as the agent's own session tells it: what it `said` before it made it, and the words of a person it went on with. `by` is their name, empty for the reader. */
export type ChangeReason = { said: string; told: { by: string; text: string; at: number } | null };
/** One changed place of a file. `at` is the first line of it as the file is now, and `cut` counts the lines left out. */
export type ChangePlace = { id: string; path: string; at: number; lines: ChangeLine[]; cut: number; reason: ChangeReason | null };
/** A changed file. `was` is its earlier path when it moved, and a `made` one is written by a tool, such as a lockfile, so none of its places are given. */
export type ChangedFile = { path: string; was: string; state: 'added' | 'removed' | 'moved' | 'changed'; kind: 'code' | 'test' | 'text' | 'made'; added: number; removed: number };
/** What a reviewer should look at before the rest, with the files it is about. */
export type LookHere = { title: string; detail: string; paths: string[] };
/** A condition of the task, with how the agents say it shows (`proof`, and `where` to see it) and what a browser that followed those steps found. `picture` is the name of a picture of it. */
export type AskedCondition = { text: string; proof: string; where: string; result: 'shown' | 'not_shown' | 'not_tried' | ''; note: string; picture: string };
/** The pictures of the page before and after the change, by name, made at `commit`. `current` is false once the pull request got a newer commit. */
export type ChangeShown = { commit: string; before: string; after: string; film: boolean; making: boolean; current: boolean };
/** A Work Item's change as a person walks through it before it goes in. `project` is the id of the app's project that holds the clone, `into` the branch it goes into and `commit` its newest commit. Files and their places stand in reading order, and `left` counts the places that did not fit. `problem` says why the lines cannot be shown. */
export type WorkChange = Pick<WorkView, 'id' | 'title' | 'page' | 'repository' | 'branch' | 'change' | 'notDone' | 'pullRequest' | 'checks' | 'reviewable'> & {
  project: string; into: string; commit: string; files: ChangedFile[]; places: ChangePlace[]; left: number; problem: string;
  asked: AskedCondition[]; look: LookHere[]; shown: ChangeShown | null; say: SayTo;
};

/** Every request the panel makes of the worker, by name. */
export type Requests = {
  state: { output: PanelState };
  'space-gateway': { input: { server: string; name?: string; value?: string }; output: string[] };
  'space-connect': { input: { server: string }; output: PanelState };
  'space-password': { input: { server: string; name: string; password: string }; output: PanelState };
  'space-remove': { input: { server: string }; output: PanelState };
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
  show: { input: { id: string }; output: PanelState };
  'desktop-chats': { input: { id: string; version: 1; op: string; [key: string]: unknown }; output: Record<string, unknown> };
  'project-here': { input: { path: string; name: string; chosen: string }; output: ProjectHere };
  'project-tickets': { input: { id: string }; output: { lists: TicketList[] } };
  ticket: { input: TicketRef; output: TicketView };
  /** The id is '' for a ticket that is still to be made. */
  'ticket-teams': { input: TicketRef & { project: string }; output: TicketTeams };
  /** `picture` is a PNG, JPEG or WebP in base64, of at most 3 MiB. `problem` says why a ticket that was made has no picture. */
  'ticket-make': { input: { source: string; title: string; text: string; picture?: string }; output: TicketRef & { url: string; problem?: string } };
  /** Adds words, in Markdown, to a ticket that is there already. No agent starts on it. */
  'ticket-add': { input: TicketRef & { text: string }; output: { said: string } };
  'space-desktop-choice': { input: { server: string; user: string; change: Requests['desktop-choice']['input'] }; output: Requests['desktop-choice']['output'] };
  'space-desktop-samples': { input: { server: string; user: string } & Requests['desktop-samples']['input']; output: Requests['desktop-samples']['output'] };
  'desktop-choice': { input: { revision: string; enabled: boolean } | null; output: { enabled: boolean; revision: string } };
  'desktop-samples': { input: { revision: string; samples: { action: string; outcome: string; ms: number }[] }; output: { accepted: number } };
  'ticket-take': { input: TicketRef & { project: string }; output: TakenTicket };
  /** The agents see `picture`, a PNG, JPEG or WebP in base64. */
  'ticket-give': { input: TicketRef & { project: string; team: string; revision: string; doneWhen: string; note?: string; work?: WorkSoFar; picture?: string }; output: { said: string; workItemId: string } };
  'work-bring-back': { input: { id: string }; output: { said: string } };
  'work-look': { input: { id: string }; output: WorkLook };
  /** Says something to the agents of a Work Item, as its `say` tells. `questionId` is the question that was on screen. */
  'work-say': { input: { id: string; text: string; questionId: string }; output: { said: string } };
  'work-change': { input: { id: string }; output: WorkChange };
  /** A piece of a picture, from byte `from` on, in base64. `next` is where the following piece starts, 0 after the last one. */
  'work-picture': { input: { id: string; commit: string; name: string; from: number }; output: { type: string; data: string; next: number } };
  /** Tells every agent of a project something: those at work as a note, and every later one because the project keeps it. `told` are the Work Items that got the note. */
  'project-tell': { input: { id: string; text: string }; output: { said: string; told: string[] } };
  'project-say': { input: { id: string; text: string }; output: ProjectView };
  'project-stop': { input: { id: string }; output: ProjectView };
  'project-decide': { input: { id: string; offer: string; yes: boolean; agreed: string }; output: ProjectView };
};
/** What the worker tells an open panel. */
export type PanelEvents = { state: PanelState; project: ProjectView; steps: { id: string; steps: WorkStep[] } };
