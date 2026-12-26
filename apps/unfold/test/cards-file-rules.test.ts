import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compileFileRules, compilePattern, maxPatternLength, maxPatterns, type FileLines, type FileRules } from '../src/cards/file-rules.ts';

test('patterns match as Ploeg rarity.Pattern does', () => {
  const cases: [string, string[], string[]][] = [
    ['**/migrations/**', ['migrations/0001.sql', 'services/engine/pkg/store/migrations/0031_card_rarity.sql'], ['pkg/migration.go', 'docs/migrations.md']],
    ['migrations/**', ['migrations/0001.sql'], ['services/engine/migrations/0001.sql']],
    ['**/*.sql', ['a.sql', 'db/seed/b.sql'], ['a.sqlx', 'sql/readme.md']],
    ['**/schema*.json', ['schema.json', 'docs/contracts/schema-v2.json'], ['docs/schemas/a.json']],
    ['**/openapi*.{yml,yaml,json}', ['openapi.yaml', 'api/openapi-v1.yml', 'api/openapi.json'], ['api/openapi.toml', 'openapi/x.yaml']],
    ['Dockerfile', ['Dockerfile', 'apps/console/Dockerfile'], ['Dockerfile.dev', 'docs/Dockerfile.md']],
    ['**/helm/**', ['ops/helm/ploeg/values.yaml'], ['helmfile.yaml']],
    ['**/.forgejo/workflows/**', ['.forgejo/workflows/on_push.yml'], ['.forgejo/actions/x.yml']],
    ['*.lock', ['yarn.lock', 'deep/Cargo.lock'], ['lock.go']],
    ['ops/', ['ops/a', 'ops/b/c'], ['apps/ops/a']],
    ['/pkg/rarity/*.go', ['pkg/rarity/paths.go'], ['pkg/rarity/sub/x.go', 'apps/pkg/rarity/x.go']],
    ['pkg/store/card_?arity.go', ['pkg/store/card_rarity.go'], ['pkg/store/card_grade.go']],
  ];
  for (const [pattern, match, miss] of cases) {
    const p = compilePattern(pattern);
    for (const f of match) assert.ok(p.match(f), `${pattern} matches ${f}`);
    for (const f of miss) assert.ok(!p.match(f), `${pattern} misses ${f}`);
  }
});

test('compiling refuses bad patterns', () => {
  for (const bad of ['', ' a', 'a//b', 'a**/b', '{a,b', 'a}', '{a,{b}}', '[', 'a'.repeat(maxPatternLength + 1), '{a,b}{c,d}{e,f}{g,h}{i,j}{k,l}{m,n}']) {
    assert.throws(() => compilePattern(bad), Error, `Compile(${JSON.stringify(bad)}) accepted a bad pattern`);
  }
});

test('the default rules mark sensitive and size-excluded paths', () => {
  const m = compileFileRules({});
  for (const f of ['services/engine/pkg/store/migrations/0031_card_rarity.sql', 'db/schema.json', 'api/v1/service.proto', 'openapi.yaml', 'Dockerfile', 'services/engine/ops/helm/ploeg/values.yaml', '.github/workflows/ci.yml', '.forgejo/workflows/on_push.yml']) {
    assert.ok(m.sensitive(f), `${f} is sensitive by default`);
  }
  for (const f of ['pkg/store/card.go', 'README.md', 'docs/helmet.md']) assert.ok(!m.sensitive(f), `${f} is not sensitive by default`);
  for (const f of ['package-lock.json', 'apps/console/package-lock.json', 'go.sum', 'services/engine/go.sum', 'pnpm-lock.yaml', 'api/v1/service.pb.go', 'vendor/github.com/x/y.go', 'web/node_modules/a/index.js', 'public/app.min.js', 'test/__snapshots__/a.snap', 'mise.lock']) {
    assert.ok(m.excluded(f), `${f} is left out of size by default`);
  }
  for (const f of ['pkg/store/card.go', 'go.mod', 'package.json', 'docs/vendor-notes.md']) assert.ok(!m.excluded(f), `${f} counts in size by default`);
});

test('rules replace the defaults and add attention paths', () => {
  let m = compileFileRules({ sensitivePaths: [], attentionPaths: ['pkg/store/**', '**/budget*.go'], sizeExclude: ['docs/**'] });
  assert.ok(!m.sensitive('migrations/0001.sql') && m.sensitive('pkg/store/card.go') && m.sensitive('pkg/worker/budget_test.go'), 'an empty sensitivePaths keeps no default; attentionPaths are sensitive');
  assert.ok(!m.excluded('go.sum') && m.excluded('docs/index.md'), 'sizeExclude replaces the default list');
  m = compileFileRules({ attentionPaths: ['pkg/httpapi/**'] });
  assert.ok(m.sensitive('migrations/0001.sql') && m.sensitive('pkg/httpapi/server.go') && m.excluded('go.sum'), 'attentionPaths add to the defaults');
  const bad: FileRules[] = [{ attentionPaths: ['a', 'a'] }, { sizeExclude: ['['] }, { sensitivePaths: Array.from({ length: maxPatterns + 1 }, () => '') }];
  for (const rules of bad) assert.throws(() => compileFileRules(rules), Error);
});

test('counted lines leave excluded files out', () => {
  const m = compileFileRules();
  const lock: FileLines = { path: 'go.sum', additions: 40, deletions: 10 };
  const code: FileLines = { path: 'a.go', additions: 12, deletions: 3 };
  const uncounted: FileLines = { path: 'b.go' };
  const cases: [string, FileLines[], number | null, boolean, number | null][] = [
    ['excluded files count nothing', [lock, code], 65, false, 15],
    ['a truncated list takes the excluded lines off the total', [lock], 100, true, 50],
    ['an uncounted file falls back to the total without exclusions', [code, uncounted], 30, false, 30],
    ['an uncounted file next to an excluded one is unknown', [lock, uncounted], 30, false, null],
    ['a truncated list without a total is unknown', [code], null, true, null],
  ];
  for (const [name, files, total, truncated, want] of cases) assert.equal(m.countedLines(files, total, truncated), want, name);
});

type Golden = { name: string; kind: string; input: Record<string, unknown>; output: unknown };

function rulesOutput(kind: string, input: Record<string, unknown>): unknown {
  const attempt = (run: () => unknown) => {
    try {
      return { value: run(), error: null };
    } catch (error) {
      return { value: null, error: (error as Error).message };
    }
  };
  switch (kind) {
    case 'match':
      return attempt(() => {
        const p = compilePattern(input.pattern as string);
        return (input.files as string[]).map(f => p.match(f));
      });
    case 'rules':
      return attempt(() => {
        const m = compileFileRules(input.rules as FileRules);
        const files = input.files as string[];
        return { excluded: files.map(f => m.excluded(f)), sensitive: files.map(f => m.sensitive(f)) };
      });
    case 'counted': {
      const m = compileFileRules(input.rules as FileRules);
      return m.countedLines(input.files as FileLines[], input.total as number | null, input.truncated as boolean);
    }
    default:
      throw new Error(`unknown fixture kind ${kind}`);
  }
}

test('golden fixtures written by the real Go path rules match', () => {
  const fixtures = JSON.parse(readFileSync(new URL('./fixtures/cards/file-rules.json', import.meta.url), 'utf8')) as Golden[];
  assert.ok(fixtures.length > 200, `only ${fixtures.length} fixtures`);
  for (const fixture of fixtures) assert.equal(JSON.stringify(rulesOutput(fixture.kind, fixture.input)), JSON.stringify(fixture.output), fixture.name);
});
