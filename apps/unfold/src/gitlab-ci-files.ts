const pathPattern = /^[A-Za-z0-9_.-]{1,255}(?:\/[A-Za-z0-9_.-]{1,255}){1,20}$/;
const text = (value: unknown): string => typeof value === 'string' ? value : '';
const entryOf = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const escaped = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function componentProject(location: string): string {
  const [address] = location.split('@');
  return address.split('/').slice(1, -1).join('/');
}

function includedProjects(value: unknown): string[] {
  const include = entryOf(value);
  const extra = entryOf(include.extra);
  return [text(include.context_project), text(extra.project), include.type === 'component' ? componentProject(text(include.location)) : ''];
}

/**
 * The other GitLab projects a project's CI uses, from GitLab's answer to `GET /projects/:id/ci/lint`: the ones its
 * configuration includes files or components from, at any depth, and the ones its jobs clone or fetch packages from.
 * A project a job names by a variable of its own is not found. Projects come by path, or by id where the
 * configuration names only that.
 */
export function projectsOfCi(lint: unknown, project: string, host: string): string[] {
  const answer = entryOf(lint);
  const merged = text(answer.merged_yaml);
  const server = `(?:${escaped(host)}|\\$\\{?CI_SERVER_(?:HOST|FQDN|URL)\\}?)(?::(?:\\d+|\\$\\{?CI_SERVER_PORT\\}?))?`;
  const cloned = [...merged.matchAll(new RegExp(`${server}/([A-Za-z0-9_./-]+?)\\.git(?![A-Za-z0-9_-])`, 'g'))].map(([, path]) => path);
  const packaged = [...merged.matchAll(/\/projects\/(\d{1,19})\/packages\//g)].map(([, id]) => id);
  const named = [...(Array.isArray(answer.includes) ? answer.includes.flatMap(includedProjects) : []), ...cloned].filter(path => pathPattern.test(path) && !path.includes('..') && path.toLowerCase() !== project.toLowerCase());
  return [...new Map([...named, ...packaged].map(name => [name.toLowerCase(), name])).values()];
}
