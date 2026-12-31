export type User = { id: string; name: string; role: 'admin' | 'operator' | 'viewer' };
export type Bootstrap = {
  user: User; mode: 'demo' | 'live';
  repositories: { id: string; name: string }[];
  taskSources?: TaskSource[];
  trackers?: { name: string; label: string; idMark?: string; handsOffByAssignment?: boolean; fixture?: boolean }[];
};
/** The name of a task provider the server registered, such as `vikunja`; the server's task provider registry is the list. */
export type TaskProvider = string;
export type TaskSource = { id: string; name: string; provider: TaskProvider; repositoryId: string; executionOwner: 'interactive' | 'ploeg'; handoff?: boolean; ploeg?: { target: { forge: string; owner: string; repo: string; baseBranch: string } } };
export type TaskLabel = { name: string; color?: string };
export type TaskAssignee = { username: string; name?: string };
export type TaskSnapshot = { key: string; sourceId: string; provider: TaskProvider; id: string; revision: string; title: string; description: string; url: string; status: 'open' | 'closed' | 'unknown'; updatedAt?: string; repositoryId: string; bindingRevision?: string; nativeRevision?: string; ploeg?: { workItemId: string; expectedTarget: { owner: string; repo: string; baseBranch: string } }; ploegUnavailable?: { code: string; message: string }; labels?: TaskLabel[]; assignees?: TaskAssignee[]; priority?: number; dueAt?: string; identifier?: string; descriptionTruncated?: true };
/** A task as the preview endpoint returns it: the snapshot plus its description as Markdown, which an import does not store. */
export type TaskPreview = TaskSnapshot & { descriptionMarkdown?: string };
export type TaskPloegTeam = { id: string; assignee: string; queueDepth: number; paused: boolean | null; roles: string[] };
export type TaskPloegItem = { id: string; team: string; state: string; attempts: number; updatedAt: string; prUrl?: string; branch?: string; spentUsd?: number; budgetUsd?: number };
export type TaskPloegStatus = { available: boolean; message?: string; demo: boolean; handoff: { allowed: boolean; reason?: string }; teams: TaskPloegTeam[]; assignedTeams: string[]; workItems: TaskPloegItem[]; fetchedAt: string; warnings?: string[] };
export type TaskPage = { tasks: TaskSnapshot[]; nextPage?: number };
/** The name of a link provider the server registered, such as `gitlab`. */
export type LinkProvider = string;
export type AccountLink = { provider: LinkProvider; host: string; configured: boolean; oauth?: boolean; method?: 'oauth' | 'token'; linked: boolean; login?: string; webUrl?: string; scopes?: string[]; linkedAt?: string; expiresAt?: string };
