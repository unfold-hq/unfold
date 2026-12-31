import { createHash } from 'node:crypto';

/** A read-only request to a forge. */
export type AccountRequest = { url: string; headers: Record<string, string> };

/** One forge whose pull requests Unfold links to and whose connection it checks. */
export type Forge = {
  readonly kind: string;
  readonly label: string;
  /** The page where an administrator connects this forge, where Unfold has one. */
  readonly connectPage?: string;
  /** The request that answers which account `token` belongs to, on the forge a person opens at `address`. */
  accountRequest(address: string, token: string): AccountRequest;
  /** The address of one changed file on the page of a pull request, or null when `pullRequestUrl` is no pull request address. */
  changedFileUrl(pullRequestUrl: string, path: string): string | null;
};

/** `path` below the root address `address`, whether or not that ends in a slash. */
export const underAddress = (address: string, path: string): string => `${address.replace(/\/+$/, '')}${path}`;

/** The address of a changed file: the pull request's own, the page of its changes, and the digest of the path by which that forge marks the file there. */
function changedFileAddress(pullRequestUrl: string, changes: string, algorithm: 'sha1' | 'sha256', path: string): string | null {
  return /^https?:\/\/[^\s?#]+\/\d+$/.test(pullRequestUrl) ? `${pullRequestUrl}${changes}${createHash(algorithm).update(path).digest('hex')}` : null;
}

export const forges: readonly Forge[] = [
  {
    kind: 'forgejo', label: 'Forgejo',
    accountRequest: (address, token) => ({ url: underAddress(address, '/api/v1/user'), headers: { authorization: `token ${token}` } }),
    changedFileUrl: (pullRequestUrl, path) => changedFileAddress(pullRequestUrl, '/files#diff-', 'sha1', path),
  },
  {
    kind: 'github', label: 'GitHub', connectPage: '#settings/connections/github',
    accountRequest: (address, token) => ({ url: new URL(address).hostname === 'github.com' ? 'https://api.github.com/user' : underAddress(address, '/api/v3/user'), headers: { authorization: `Bearer ${token}` } }),
    changedFileUrl: (pullRequestUrl, path) => changedFileAddress(pullRequestUrl, '/files#diff-', 'sha256', path),
  },
  {
    kind: 'gitlab', label: 'GitLab', connectPage: '#settings/connections/gitlab',
    accountRequest: (address, token) => ({ url: underAddress(address, '/api/v4/user'), headers: { 'private-token': token } }),
    changedFileUrl: (pullRequestUrl, path) => changedFileAddress(pullRequestUrl, '/diffs#', 'sha1', path),
  },
];

/** The forge of `kind`, or undefined. */
export const findForge = (kind: string): Forge | undefined => forges.find(forge => forge.kind === kind);
