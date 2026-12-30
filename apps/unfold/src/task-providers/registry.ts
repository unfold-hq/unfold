import type { FiledIssue, IssueFile, IssueState, TaskAssignee, TaskPage, TaskSnapshot, TaskSourceConfig } from '../tasks.ts';

/** What an adapter reads from one native task; `tasks.ts` adds the key, revision, link, details and redaction. */
export type ParsedTask = { id: string; title: string; description: string; status: TaskSnapshot['status']; updatedAt?: string; nativeRevision?: string; project: string };
/** The optional task facts an adapter reads for display. */
export type TaskDetails = Pick<TaskSnapshot, 'labels' | 'assignees' | 'priority' | 'dueAt' | 'identifier'>;
/** Readers that redact the source's token, handed to `details`. */
export type DetailReaders = {
  label(entry: unknown, max?: number): string | undefined;
  date(entry: unknown, milliseconds?: boolean): string | undefined;
  labels(list: unknown, name: string, tint: string): { name: string; color?: string }[];
  people(list: unknown, username: string, name: string): TaskAssignee[];
};
/** A GET against the source's API root. */
export type TaskRequest = (path: string, query?: Record<string, string>) => Promise<{ value: unknown; headers: Headers }>;
/** A change against the source's API root with its server credential. */
export type TaskWrite = (method: 'PUT' | 'POST' | 'DELETE', path: string, payload?: unknown) => Promise<void>;
/** A Report a problem request against the source's API root. */
export type FileRequest = (method: 'POST' | 'PUT' | 'PATCH' | 'GET', path: string, body?: unknown) => Promise<unknown>;
/** What `list` and `read` use: the source's request and the snapshot `tasks.ts` builds from a native task. */
export type TaskReading = { request: TaskRequest; snapshot(raw: unknown, truncate?: boolean): TaskSnapshot };
/** One place to look a tracker user up: the path, its query, and how to read the users out of the answer. */
export type UserLookup = [path: string, query: Record<string, string>, users: (value: unknown) => Record<string, unknown>[]];

/** Hand-off to Ploeg: the tracker assigns a team's tracker user, and Ploeg picks the task up. */
export interface TaskHandoff {
  /** The lowercase names a tracker user answers to, from the tracker's user record. */
  handles(user: Record<string, unknown>): string[];
  /** The lowercase names an assignee on a snapshot answers to. */
  personHandles(person: TaskAssignee): string[];
  /** How a hand-off note is written: HTML or plain text. */
  readonly commentFormat: 'html' | 'text';
  /** The project or home List that holds task `id`, or undefined. */
  project(source: TaskSourceConfig, id: string, request: TaskRequest): Promise<string | undefined>;
  /** Where to look a username up, in order. */
  userLookups(source: TaskSourceConfig, username: string): UserLookup[];
  setAssignee(source: TaskSourceConfig, id: string, userId: number, assigned: boolean, write: TaskWrite): Promise<void>;
  comment(source: TaskSourceConfig, id: string, body: string, write: TaskWrite): Promise<void>;
  /** The tracker's webhook event that makes Ploeg queue a Work Item when a team's user is assigned. Present when Ploeg routes this tracker's assignments, which the AHP automation catalogue lists. */
  readonly assignmentEvent?: string;
}

/** Issue filing for Report a problem. */
export interface IssueFiling {
  /** The body format the tracker renders. */
  readonly bodyFormat: 'markdown' | 'html';
  /** The field of the token's own user record that holds its login; a dot steps into a record inside it, as in `user.id`. */
  readonly loginField: string;
  /** Where the token's own user record is read; `/user` when absent. */
  readonly loginPath?: string;
  /** How the report dialog names the target. */
  describe(project: string): string;
  create(source: TaskSourceConfig, project: string, title: string, body: string, call: FileRequest): Promise<FiledIssue>;
  /** Attaches one file and returns its download address when the tracker gives one. Absent when the tracker takes no file uploads through its API; the body then names the files as not attached. */
  attach?(source: TaskSourceConfig, project: string, issue: FiledIssue, file: IssueFile, call: FileRequest): Promise<string | undefined>;
  /** Replaces the filed body, so it can show a screenshot uploaded after it. Absent when the tracker cannot show one. */
  updateBody?(source: TaskSourceConfig, project: string, issue: FiledIssue, body: string, call: FileRequest): Promise<void>;
  /** Whether `issue`, filed under an earlier setting perhaps, is this tracker's own: where numbers repeat between projects or trackers, the number alone names somebody else's issue. */
  holds(source: TaskSourceConfig, project: string, issue: FiledIssue, call: FileRequest): Promise<boolean>;
  state(source: TaskSourceConfig, project: string, issue: FiledIssue, version: string, login: string, call: FileRequest): Promise<IssueState>;
  comment(source: TaskSourceConfig, project: string, issue: FiledIssue, body: string, call: FileRequest): Promise<void>;
  /** Opens a closed issue again. Absent when the tracker has no single open state to go back to. */
  reopen?(source: TaskSourceConfig, project: string, issue: FiledIssue, call: FileRequest): Promise<void>;
}

/** A field of a project that every new ticket can start with. `choice` takes one of its options, `number` a number. */
export type BoardField = { id: string; name: string; kind: 'choice' | 'number'; required: boolean; options: { id: string; name: string }[] };
/** What a new ticket in one project can hold: the status it starts in, its fields and its ticket types. `elsewhere` names required fields that a person fills in on the tracker itself. */
export type BoardShape = { name: string; path: string[]; archived: boolean; status: string; fields: BoardField[]; types: { id: string; name: string }[]; elsewhere: string[] };
/** One ticket to make. `values` holds an option id for a choice and a number for a number field. */
export type BoardTicket = { title: string; body: string; hours: number | null; type: string; values: { field: BoardField; value: string | number }[] };

/** Putting written-out work in a project as tickets, with the account of the person who does it. Nobody is assigned: in a List that Ploeg reads, that would start work. */
export interface TaskBoard {
  shape(project: string, request: TaskRequest): Promise<BoardShape>;
  create(project: string, ticket: BoardTicket, call: FileRequest): Promise<FiledIssue>;
  /** The ticket made since `since` whose text holds `mark`, for a create whose answer never came. */
  find(project: string, mark: string, since: string, request: TaskRequest): Promise<FiledIssue | undefined>;
  waitsOn(ticket: string, other: string, call: FileRequest): Promise<void>;
  /** The tasks `ticket` already waits on. */
  waits(ticket: string, request: TaskRequest): Promise<string[]>;
}

/** The app identity a source authenticates as instead of a static token: the app, its installation when configured, and where its private key is read. */
export type SourceApp = { id: string; installationId?: string; privateKey: { env: string } | { file: string } };

/** Authenticating as an app that mints its own short-lived tokens, configured under `field` on a task source or a reports connection. */
export interface AppAuthentication {
  /** The configuration key that holds the app credential. */
  readonly field: string;
  /** Checks a configured app credential and throws an error naming `label` when it is malformed. */
  parse(raw: unknown, label: string): SourceApp;
  /** Why the private key cannot be used now, or undefined when it can. */
  keyProblem(app: SourceApp): string | undefined;
  /** A token for the source's repository, minted when none is cached or `fresh` asks for a new one. */
  token(source: TaskSourceConfig, fresh: boolean): Promise<string>;
  /** The cached token of the source, for redaction, without minting. */
  cached(source: TaskSourceConfig): string | undefined;
  /** The login the app's own comments carry. */
  login(source: TaskSourceConfig): Promise<string>;
}

/** One container a person picks on the way to a project, such as a ClickUp Workspace, Space, Folder or List. `project` marks one a task source can read; `children` one that holds more containers. */
export type ScopeEntry = { kind: string; id: string; name: string; project: boolean; children: boolean };
/** What a tracker says about one project before it becomes a task source: its name, the containers above it, whether it is archived and its statuses. */
export type ScopeDescription = { name: string; path: string[]; archived: boolean; statuses: { name: string; closed: boolean }[] };

/** Setting a source up by name with a person's linked account: the hierarchy to pick through and what a picked project holds. */
export interface TaskSetup {
  /** The container kinds from the top down, the last being the project a source reads. */
  readonly levels: readonly { kind: string; label: string }[];
  /** The containers under `parent`, or the top level when it is undefined. Archived containers are left out. */
  children(parent: { kind: string; id: string } | undefined, request: TaskRequest): Promise<ScopeEntry[]>;
  describe(project: string, request: TaskRequest): Promise<ScopeDescription>;
  /** The name of the account a token belongs to. */
  account(request: TaskRequest): Promise<string | undefined>;
  /** How to make the tracker account Unfold hands tasks off with, when people may add a connection from the screen. */
  readonly serviceAccount?: ServiceAccountGuide;
}

/** The tracker's own steps for making the account Unfold acts as, and what its token looks like. */
export type ServiceAccountGuide = {
  /** What people call that account in this tracker, such as `ClickUp user`. */
  readonly noun: string;
  /** The steps to create the account and its token, in order, as plain sentences. */
  readonly steps: readonly string[];
  /** Where the tracker documents its tokens. */
  readonly docs: string;
  /** The field label for the token. */
  readonly tokenLabel: string;
  /** A token this tracker issues matches it; a value that does not is refused before Unfold sends it anywhere. */
  readonly tokenPattern: RegExp;
  /** What a token looks like, for the message when one does not match. */
  readonly tokenShape: string;
  /** How the token is sent: `bearer` adds the Bearer scheme; otherwise the token is the whole Authorization header. */
  readonly tokenType?: 'bearer';
  /** The member guide of the onboarding's connect step, in plain words: why the tracker needs a dedicated member, how to make it and copy its token, and the last step instead where the installation signs in to the tracker. */
  readonly member?: { readonly why: string; readonly steps: readonly string[]; readonly signInStep: string };
};

/** A tracker's reference format: `prefix` and the native id, such as `ABC-12` for prefix `ABC`, or `native` when the native id is already the reference people write, such as a Jira issue key. */
export type ReferenceFormat = { prefix: string; ploegDefault?: true } | { native: true };

/** One task tracker. Code outside an adapter asks for a capability and never names a provider. */
export interface TaskProviderAdapter {
  /** The name a task source's `provider` uses. */
  readonly name: string;
  /** The product name for messages. */
  readonly label: string;
  /** The page of Unfold that connects this tracker through Ploeg, for one people connect from the screen. */
  readonly connectPage?: string;
  /** A fixture that only demo mode may configure. */
  readonly fixture?: true;
  /** `html` when the tracker sends descriptions as HTML, which the browser shows as Markdown. */
  readonly descriptionFormat: 'html' | 'markdown';
  /** The reference people write for a task. `ploegDefault` marks the tracker Ploeg means by an empty provider. */
  readonly reference?: ReferenceFormat;
  /** What the tracker's own git integration writes before a native task id in branch names and commit messages, such as `CU-`. Absent when it has no such convention. */
  readonly markPrefix?: string;
  /** The mark the tracker shows before a native task id that is not a number, such as `#` in `#86c0abc12`. Absent when it shows the id bare. */
  readonly idMark?: string;
  /** The tracker's priority words by the number it stores (index 0 unused), and whether 1 is the highest. Absent when the tracker has no named priorities. */
  readonly priorities?: { readonly names: readonly string[]; readonly oneIsHighest: boolean };
  /** Present when Ploeg reads people's comments on a task as the answer to an agent's question, once the task is assigned to the Team again. */
  readonly commentsAnswerQuestions?: true;
  /** The link provider whose personal token a source without its own token reads with. */
  readonly linkedAccount?: string;
  readonly handoff?: TaskHandoff;
  readonly issues?: IssueFiling;
  readonly setup?: TaskSetup;
  readonly board?: TaskBoard;
  /** Present when a source may authenticate as an app instead of with a token. */
  readonly appAuth?: AppAuthentication;
  /** One sentence on how often the tracker lets one account ask, for a rate-limit message. */
  readonly rateLimit?: string;
  /** Tidies a description for the browser's Markdown renderer without changing the snapshot or its revision. */
  displayDescription?(text: string): string;
  /** The native task id. */
  readonly taskId: RegExp;
  /** Throws unless `url` is this tracker's API root; `path` has no trailing slash. */
  apiRoot(url: URL, path: string): void;
  /** Checks and normalizes a configured project, list or repository. */
  project(value: string): string;
  webRoot(source: TaskSourceConfig): string;
  taskUrl(source: TaskSourceConfig, id: string, value: Record<string, unknown>, webRoot: string): string;
  /** Adds the tracker's media type and credential header. */
  headers(source: TaskSourceConfig, headers: Record<string, string>): void;
  parse(source: TaskSourceConfig, value: Record<string, unknown>, limit: number): ParsedTask;
  details(source: TaskSourceConfig, value: Record<string, unknown>, read: DetailReaders): TaskDetails;
  list(source: TaskSourceConfig, page: number, reading: TaskReading): Promise<TaskPage>;
  read(source: TaskSourceConfig, id: string, truncate: boolean, reading: TaskReading): Promise<{ task: TaskSnapshot; value: Record<string, unknown> }>;
  /**
   * The task of `source` that `candidate` names, or undefined when it names none there. `webHost` is the lowercase host of
   * the source's web root, or empty when unknown. `request` reads the tracker with the source's credential, for a
   * reference only the tracker can resolve, such as a ClickUp custom task id. Absent when people write no reference
   * Unfold recognises for this tracker.
   */
  resolveReference?(source: TaskSourceConfig, candidate: TaskCandidate, webHost: string, request: TaskRequest): Promise<ResolvedTask | undefined>;
  /**
   * The id under which Ploeg keeps the task that `candidate` names on its own, without a source or a read of the tracker,
   * or undefined when it names none. Absent when Ploeg takes no work from this tracker.
   */
  ploegTaskId?(candidate: TaskCandidate): string | undefined;
}

/**
 * An id-shaped mention of a tracker task, never surrounding text: an uppercase key such as `OPS-12`, a native id written
 * with a tracker mark such as `#86c1abcde`, an issue of a repository such as `acme/shop#12` (from an issue address too,
 * with its host), or another task address split into host and path.
 */
export type TaskCandidate =
  | { kind: 'key'; key: string }
  | { kind: 'mark'; id: string }
  | { kind: 'issue'; path: string; number: string; host?: string }
  | { kind: 'url'; host: string; path: string };
/** The native task a candidate names in one source, and the `owner/repo` its Work Items must target when the reference names a repository. */
export type ResolvedTask = { externalId: string; repository?: string };

const adapters = new Map<string, TaskProviderAdapter>();

/** Registers a task provider adapter; a second adapter under the same name is refused. */
export function registerTaskProvider(adapter: TaskProviderAdapter): void {
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(adapter.name)) throw new Error(`Task provider names are lowercase slugs: ${adapter.name}`);
  if (adapters.has(adapter.name)) throw new Error(`Task provider ${adapter.name} is already registered`);
  adapters.set(adapter.name, adapter);
}

/** The adapter registered under `name`; throws for a provider no adapter registered. */
export function taskProvider(name: string): TaskProviderAdapter {
  const adapter = adapters.get(name);
  if (!adapter) throw new Error('Unsupported task source provider');
  return adapter;
}

/** The adapter registered under `name`, or undefined. */
export function findTaskProvider(name: string): TaskProviderAdapter | undefined { return adapters.get(name); }

/** Every registered adapter, in registration order. */
export function taskProviders(): TaskProviderAdapter[] { return [...adapters.values()]; }

/** The adapter whose reference prefix is `prefix`, ignoring case. */
export function providerByPrefix(prefix: string): TaskProviderAdapter | undefined {
  const wanted = prefix.toLowerCase();
  return taskProviders().find(adapter => adapter.reference && 'prefix' in adapter.reference && adapter.reference.prefix.toLowerCase() === wanted);
}

/** `A`, `A and B`, `A, B and C`. */
export function andList(names: string[]): string { return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`; }
/** `A`, `A or B`, `A, B or C`. */
export function orList(names: string[]): string { return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`; }

/** The labels of the adapters that hand off to Ploeg, in registration order. */
export function handoffLabels(): string[] { return taskProviders().filter(adapter => adapter.handoff).map(adapter => adapter.label); }
/** The configuration keys of every adapter's app credential, once each. */
export function appCredentialFields(): string[] { return [...new Set(taskProviders().flatMap(adapter => adapter.appAuth ? [adapter.appAuth.field] : []))]; }
/** The labels of the adapters that file Report a problem issues, in registration order. */
export function issueLabels(): string[] { return taskProviders().filter(adapter => adapter.issues).map(adapter => adapter.label); }
