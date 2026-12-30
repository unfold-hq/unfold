import { defaultDocPaths, defaultTestPaths, matcherOf } from '../cards/file-rules.ts';
import type { CardRepositorySettings } from '../cards/settings.ts';
import type { PathRules } from './look-first.ts';

const noSettings: CardRepositorySettings = {};
const compiled = new WeakMap<CardRepositorySettings, PathRules>();

function compile(repository: CardRepositorySettings): PathRules {
  return Object.freeze({
    test: matcherOf('testPaths', repository.shape?.testPaths ?? defaultTestPaths),
    doc: matcherOf('docPaths', repository.shape?.docPaths ?? defaultDocPaths),
    marked: matcherOf('sensitive paths', [...new Set([...repository.rarity?.sensitivePaths ?? [], ...repository.rarity?.attentionPaths ?? []])]),
  });
}

/** The path rules of one repository, compiled once per settings object: its own where `cards.rules.repositories` sets them, the defaults otherwise. */
export function pathRules(repository: CardRepositorySettings | undefined): PathRules {
  const settings = repository ?? noSettings;
  const known = compiled.get(settings);
  if (known) return known;
  const rules = compile(settings);
  compiled.set(settings, rules);
  return rules;
}

/** The path rules of the repository a pull request belongs to. */
export function pathRulesOf(pullRequest: { owner: string; repo: string } | null, repositories: Record<string, CardRepositorySettings> | undefined): PathRules {
  return pathRules(pullRequest ? repositories?.[`${pullRequest.owner}/${pullRequest.repo}`.toLowerCase()] : undefined);
}
