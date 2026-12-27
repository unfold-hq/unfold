import type { ApprovedTokens, DeviceApplication } from '../device-approvals.ts';
import type { AppConfig, RepositoryAccess } from '../types.ts';

/** A person's stored link: the tokens, how they were obtained, and the account they belong to. */
export type LinkRecord = { accessToken: string; refreshToken?: string; expiresAt?: string; verifier?: string; scopes: string[]; login: string; webUrl: string; linkedAt: string; method?: 'oauth' | 'token' };
/** What an adapter is given for one call: the configuration, the fetch to use and its OAuth callback address. */
export type LinkContext = { config: AppConfig; fetch: typeof fetch; redirectUri: string };
/** A token a task source reads with: a Bearer OAuth token, or a personal token sent the provider's own way. */
export type LinkedToken = { token: string; type: 'bearer' | 'private' };
/** Writes one structured log line about a link, never with its token. */
export type LinkLog = (level: 'info' | 'warn', event: string, fields: Record<string, unknown>, message: string) => void;

/** What a linked account says about the provider's repositories: which ones its person maintains there, the right that lets them connect one here. */
export type MaintainerReads = {
  /** The path of every repository the person maintains. */
  all(context: LinkContext, record: LinkRecord, save: (record: LinkRecord) => void): Promise<string[]>;
  /** Whether the person maintains the repository at `path` now. */
  has(context: LinkContext, record: LinkRecord, save: (record: LinkRecord) => void, path: string): Promise<boolean>;
};

/** One file of a pull request with the unified diff the provider gives of it, null when the provider left it out. */
export type ChangedDiff = { path: string; diff: string | null };
/** What a linked account shows of a pull request: the files it changes, unless the provider itself calls a file generated. */
export type ChangeReads = {
  /** The files that pull request `number` of the repository at `path` changes, or undefined when the account may not see it. `complete` is false when it has more files than are read. */
  files(context: LinkContext, record: LinkRecord, save: (record: LinkRecord) => void, path: string, number: number): Promise<{ files: ChangedDiff[]; complete: boolean } | undefined>;
};

/** One provider a person links their own account on. Code outside an adapter never names a provider. */
export interface LinkProviderAdapter {
  /** The name in `/api/links/{name}` and in the store. */
  readonly name: string;
  /** The product name for messages and audit records. */
  readonly label: string;
  /** What this installation calls the provider, where it has a name of its own. */
  named?(config: AppConfig): string;
  /** Whether signing in at the provider is the only way to link, so that no token can be pasted. */
  readonly signInOnly?: boolean;
  /** Whether the provider is listed under Linked accounts. */
  listed(config: AppConfig): boolean;
  /** Whether a person can link at all, by OAuth or a pasted token. */
  configured(config: AppConfig): boolean;
  /** Whether an OAuth application is configured. */
  oauth(config: AppConfig): boolean;
  host(config: AppConfig): string;
  /** The tracker API root a linked token reads, for setting a task source up by name. Absent when the link reads no tracker. */
  trackerApiRoot?(config: AppConfig): string;
  /** The origin of the provider's repositories, when a link also clones them. */
  repositoryOrigin?(config: AppConfig): string | undefined;
  /** Finds out what `authorizeUrl` needs from the provider first. Absent when the configuration says it all. */
  prepare?(context: LinkContext): Promise<void>;
  authorizeUrl(context: LinkContext, state: string, challenge: string): string;
  exchange(context: LinkContext, code: string, verifier: string): Promise<LinkRecord>;
  paste(context: LinkContext, token: string): Promise<LinkRecord>;
  /** The application a person approves with a code, without coming back to an address of this installation. Absent or undefined when the provider has none here. */
  application?(config: AppConfig): DeviceApplication | undefined;
  /** The link an approval of `application` gives. */
  approved?(context: LinkContext, tokens: ApprovedTokens): Promise<LinkRecord>;
  /** Revokes an OAuth link upstream where the provider allows it, and logs when it cannot. */
  revoke(context: LinkContext, record: LinkRecord, log: LinkLog): Promise<void>;
  token(context: LinkContext, record: LinkRecord, save: (record: LinkRecord) => void): Promise<LinkedToken | undefined>;
  /** Git credentials for a repository on the provider, refreshing an OAuth token that is about to expire. */
  repositoryAccess?(context: LinkContext, repositoryUrl: string, record: LinkRecord | undefined, save: (record: LinkRecord) => void): Promise<RepositoryAccess | undefined>;
  /** The provider's page where a person makes the token they paste, with its name and scopes filled in. Absent when it has no such address. */
  tokenPage?(config: AppConfig): string;
  /** Absent when the provider cannot tell Unfold who maintains a repository. */
  readonly maintainer?: MaintainerReads;
  /** Absent when Unfold does not read pull requests at the provider with a linked account. */
  readonly changes?: ChangeReads;
}

const adapters = new Map<string, LinkProviderAdapter>();

/** Registers a link provider adapter; a second adapter under the same name is refused. */
export function registerLinkProvider(adapter: LinkProviderAdapter): void {
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(adapter.name)) throw new Error(`Link provider names are lowercase slugs: ${adapter.name}`);
  if (adapters.has(adapter.name)) throw new Error(`Link provider ${adapter.name} is already registered`);
  adapters.set(adapter.name, adapter);
}

/** The adapter registered under `name`, or undefined. */
export function findLinkProvider(name: string): LinkProviderAdapter | undefined { return adapters.get(name); }

/** Every registered adapter, in registration order. */
export function linkAdapters(): LinkProviderAdapter[] { return [...adapters.values()]; }
