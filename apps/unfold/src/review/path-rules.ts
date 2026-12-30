import { compileFileRules } from '../cards/file-rules.ts';
import { compileShapeRules } from '../cards/playkpi-shape.ts';
import type { CardRepositorySettings } from '../cards/settings.ts';
import type { PathRules } from './look-first.ts';

/** The path rules of one repository: its own where `cards.rules.repositories` sets them, the defaults otherwise. */
export function pathRules(repository: CardRepositorySettings | undefined): PathRules {
  const shape = compileShapeRules(repository?.shape);
  const marked = compileFileRules({ sensitivePaths: repository?.rarity?.sensitivePaths ?? [], attentionPaths: repository?.rarity?.attentionPaths ?? [] });
  return { test: shape.test, doc: shape.doc, marked: marked.sensitive };
}

/** The path rules of the repository a pull request belongs to. */
export function pathRulesOf(pullRequest: { owner: string; repo: string } | null, repositories: Record<string, CardRepositorySettings> | undefined): PathRules {
  return pathRules(pullRequest ? repositories?.[`${pullRequest.owner}/${pullRequest.repo}`.toLowerCase()] : undefined);
}
