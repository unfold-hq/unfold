import { parse } from 'yaml';

const methods = ['get', 'post', 'put', 'patch', 'delete'];

const readers = {
  openapi: ({ path, repository }, files) =>
    Object.entries(parse(files.file({ repository, path })).paths).flatMap(([route, operations]) =>
      methods.filter((method) => operations[method]).map((method) => `${method.toUpperCase()} ${route}`),
    ),
  files: ({ path, repository, only }, files) => files.names({ repository, path }).filter((name) => new RegExp(only).test(name)),
  matches: ({ path, repository, only, find }, files) =>
    files
      .names({ repository, path })
      .filter((name) => new RegExp(only).test(name))
      .flatMap((name) => [...files.file({ repository, path: `${path}/${name}` }).matchAll(new RegExp(find, 'gm'))].map(([, found]) => found)),
};

const matcher = (pattern) => new RegExp(`^${pattern.split('*').map(RegExp.escape).join('.*')}$`);

export function readEntries(kinds, files) {
  return kinds.map((kind) => {
    const found = [...new Set(kind.from.flatMap((origin) => readers[origin.reader](origin, files)))].sort();
    const rules = kind.rules.map((rule) => ({ ...rule, matches: matcher(rule.entries), entries: [] }));
    const unmapped = found.filter((entry) => {
      const rule = rules.find((candidate) => candidate.matches.test(entry));
      rule?.entries.push(entry);
      return !rule;
    });
    return { title: kind.title, intro: kind.intro, found, unmapped, rules: rules.map(({ matches, ...rule }, index) => ({ ...rule, pattern: kind.rules[index].entries })) };
  });
}

export function entryProblems(entries, processes) {
  const steps = new Set(processes.flatMap((process) => process.parts.flatMap((part) => part.steps.map((step) => step.id))));
  return entries.flatMap(({ title, found, unmapped, rules }) => [
    found.length === 0 && `${title}: nothing was found, so the reader no longer fits the code`,
    ...unmapped.map((entry) => `${title}: ${entry} belongs to no step. Add it to entries.json`),
    ...rules.filter((rule) => rule.entries.length === 0).map((rule) => `${title}: the rule ${rule.pattern} matches nothing any more`),
    ...rules.filter((rule) => !rule.outside && !steps.has(rule.step)).map((rule) => `${title}: ${rule.pattern} points at ${rule.step}, which is not a step`),
  ].filter(Boolean));
}
