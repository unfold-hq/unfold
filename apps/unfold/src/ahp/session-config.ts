import type { Repository } from '../types.ts';

type Json = Record<string, any>;

/** The directory the host names as `defaultDirectory`: a virtual folder whose subfolders are the configured repositories, so the Agents window's workspace picker offers them. */
export const repositoriesDirectory = 'file:///unfold-repositories';

const repositorySlug = (repository: Repository): string => {
  try {
    const url = new URL(repository.url);
    if (!['http:', 'https:', 'ssh:', 'git:'].includes(url.protocol)) return repository.id;
    return url.pathname.replace(/\/+$/, '').split('/').at(-1)?.replace(/\.git$/i, '') || repository.id;
  } catch { return repository.id; }
};

/**
 * The folder each repository is under `file:///unfold-repositories`, as the folder picker lists it: the forge path's last
 * segment, followed by the id when two repositories share it, so a person can type it. VS Code labels a picked folder
 * `<folder> [<host entry name>]`.
 */
export function repositoryFolderNames(repositories: readonly Repository[]): Map<string, string> {
  const slugs = repositories.map(repository => [repository.id, repositorySlug(repository).replace(/[\\/]/g, '-')] as const);
  const counts = new Map<string, number>();
  for (const [, slug] of slugs) counts.set(slug.toLowerCase(), (counts.get(slug.toLowerCase()) ?? 0) + 1);
  return new Map(slugs.map(([id, slug]) => [id, `${slug}${(counts.get(slug.toLowerCase()) ?? 0) > 1 ? ` (${id})` : ''}`]));
}


/** `sessionConfigCompletions` for an enum property, with the labels the schema gives. */
export function sessionConfigCompletions(schema: Json, property: string): { items: { value: string; label: string; description?: string }[] } {
  const entry = schema.properties?.[property];
  const values: string[] = Array.isArray(entry?.enum) ? entry.enum : [];
  return { items: values.map((value, index) => ({ value, label: entry.enumLabels?.[index] ?? value, ...(entry.enumDescriptions?.[index] ? { description: entry.enumDescriptions[index] } : {}) })) };
}
