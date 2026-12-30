import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newCalendar, type Hours } from '../src/cards/calendar.ts';
import { compilePattern, matcherOf, maxPatternLength, maxPatterns } from '../src/cards/file-rules.ts';
import { micros } from '../src/cards/go.ts';
import { resolveCardRules, validateCardRules } from '../src/cards/settings.ts';
import { defaultKind, gatesOf, kindsOf, type Kind, type Kinds } from '../src/cards/statuses.ts';

const hour = 3600;
const amsterdam = (wall: string, offset: '+01:00' | '+02:00') => micros(`${wall.replace(' ', 'T')}:00${offset}`);
const us = (year: number, month: number, day: number, h = 0) => Date.UTC(year, month, day, h) * 1000;

test('a path pattern matches a name at any depth, or a path from the root of the repository', () => {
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
    const matches = matcherOf('paths', [pattern]);
    for (const f of match) assert.ok(matches(f), `${pattern} matches ${f}`);
    for (const f of miss) assert.ok(!matches(f), `${pattern} misses ${f}`);
  }
});

test('a path pattern with a mistake is refused', () => {
  for (const bad of ['', ' a', 'a//b', 'a**/b', '{a,b', 'a}', '{a,{b}}', '[', 'a'.repeat(maxPatternLength + 1), '{a,b}{c,d}{e,f}{g,h}{i,j}{k,l}{m,n}']) {
    assert.throws(() => compilePattern(bad), Error, `${JSON.stringify(bad)} was accepted`);
  }
});

test('the default calendar counts working hours in Amsterdam', () => {
  const c = newCalendar();
  const s = '+02:00';
  const w = '+01:00';
  const cases: [string, number, number, number][] = [
    ['inside one working day', amsterdam('2026-10-05 10:00', s), amsterdam('2026-10-05 12:30', s), 2 * hour + 1800],
    ['before opening and after closing', amsterdam('2026-10-05 06:00', s), amsterdam('2026-10-05 20:00', s), 8 * hour],
    ['over a night', amsterdam('2026-10-05 16:00', s), amsterdam('2026-10-06 10:00', s), 2 * hour],
    ['a whole weekend', amsterdam('2026-10-03 00:00', s), amsterdam('2026-10-05 00:00', s), 0],
    ['Friday afternoon to Monday morning', amsterdam('2026-10-02 16:30', s), amsterdam('2026-10-05 09:30', s), hour],
    ['a full week', amsterdam('2026-10-05 09:00', s), amsterdam('2026-10-12 09:00', s), 40 * hour],
    ['over the spring daylight saving change', amsterdam('2026-03-27 16:00', w), amsterdam('2026-03-30 10:00', s), 2 * hour],
    ['over the autumn daylight saving change', amsterdam('2026-10-23 16:00', s), amsterdam('2026-10-26 10:00', w), 2 * hour],
    ['over a month boundary', amsterdam('2026-09-30 16:00', s), amsterdam('2026-10-01 10:00', s), 2 * hour],
    ['empty', amsterdam('2026-10-05 10:00', s), amsterdam('2026-10-05 10:00', s), 0],
    ['backwards', amsterdam('2026-10-05 12:00', s), amsterdam('2026-10-05 10:00', s), 0],
  ];
  for (const [name, from, to, want] of cases) assert.equal(c.workingSeconds(from, to), want, name);
});

test('a calendar counts UTC instants in its zone', () => {
  const c = newCalendar();
  const from = us(2026, 6, 6, 7);
  const to = us(2026, 6, 6, 8);
  assert.equal(c.workingSeconds(from, to), 3600, '07:00-08:00 UTC is 09:00-10:00 in Amsterdam summer time');
  assert.equal(c.workingSeconds(us(2026, 6, 6, 6), from), 0, '08:00-09:00 in Amsterdam is before opening');
});

test('a calendar counts real time when daylight saving changes inside working hours', () => {
  const c = newCalendar({ days: ['sun'], start: '01:00', end: '04:00' });
  const spring = c.workingSeconds(amsterdam('2026-03-29 00:00', '+01:00'), amsterdam('2026-03-29 12:00', '+02:00'));
  const autumn = c.workingSeconds(amsterdam('2026-10-25 00:00', '+02:00'), amsterdam('2026-10-25 12:00', '+01:00'));
  const normal = c.workingSeconds(amsterdam('2026-10-18 00:00', '+02:00'), amsterdam('2026-10-18 12:00', '+02:00'));
  assert.deepEqual([spring, autumn, normal], [2 * 3600, 4 * 3600, 3 * 3600]);
});

test('a calendar skips configured holidays and days', () => {
  const c = newCalendar({ timezone: 'UTC', days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], start: '08:00', end: '12:00', holidays: ['2026-12-25'] });
  assert.equal(c.workingSeconds(us(2026, 11, 24), us(2026, 11, 28)), 2 * 4 * 3600, 'Thursday and Saturday count, Christmas and Sunday do not');
});

test('newCalendar refuses bad hours', () => {
  const bad: Hours[] = [
    { timezone: 'Mars/Olympus' },
    { timezone: 'Local' },
    { days: [] },
    { days: ['monday'] },
    { days: ['mon', 'mon'] },
    { start: '9:00' },
    { start: '25:00' },
    { end: '17:00:00' },
    { start: '17:00', end: '09:00' },
    { start: '09:00', end: '09:00' },
    { holidays: ['25-12-2026'] },
    { holidays: ['2026-12-25', '2026-12-25'] },
  ];
  for (const hours of bad) assert.throws(() => newCalendar(hours), Error, `${JSON.stringify(hours)} was accepted`);
});

test('a status says by its name and stage whether somebody works on it, it waits, it is blocked or it is done', () => {
  const cases: [string, string, Kind][] = [
    ['Doing', 'development', 'active'],
    ['In test', 'test', 'active'],
    ['In review', 'test', 'active'],
    ['Ready for test', 'test', 'waiting'],
    ['Waiting for client', 'development', 'waiting'],
    ['To review', 'test', 'waiting'],
    ['Merge queue', 'development', 'waiting'],
    ['Blocked', 'development', 'blocked'],
    ['On hold', '', 'blocked'],
    ['Blocked by legal', 'acceptance', 'blocked'],
    ['UAT', 'acceptance', 'waiting'],
    ['Done', 'done', 'done'],
    ['Shipped', 'done', 'done'],
    ['Closed', '', 'done'],
    ['Backlog', '', 'waiting'],
    ['Refinement', '', 'waiting'],
    ['Ready', '', 'waiting'],
    ['Open', '', 'waiting'],
    ['In progress', '', 'active'],
    ['Code review', '', 'active'],
    ['QA', '', 'active'],
    ['Something else', '', 'waiting'],
    ['  DOING  ', 'development', 'active'],
  ];
  for (const [status, gate, want] of cases) assert.equal(defaultKind(status, gate), want, `defaultKind(${status}, ${gate})`);
});

test('a board maps its own statuses, and the rest are read by name', () => {
  const kindOf = kindsOf({ active: ['UAT', 'Refinement'], waiting: ['In test'], blocked: ['Parked'], done: ["Won't do"] });
  const cases: [string, string, Kind][] = [['uat', 'acceptance', 'active'], [' Refinement ', '', 'active'], ['IN TEST', 'test', 'waiting'], ['Parked', '', 'blocked'], ["Won't do", '', 'done'], ['Doing', 'development', 'active'], ['Blocked', 'development', 'blocked']];
  for (const [status, gate, want] of cases) assert.equal(kindOf(status, gate), want, `${status} in ${gate}`);
  const gateOf = gatesOf({ test: ['In review'], done: ['Shipped'] });
  assert.deepEqual(['in review', 'Shipped', 'Doing'].map(gateOf), ['test', 'done', null]);
  const bad: Kinds[] = [{ active: [''] }, { active: [' Doing'] }, { active: ['Doing', 'doing'] }, { active: ['Doing'], waiting: ['DOING'] }];
  for (const kinds of bad) assert.throws(() => kindsOf(kinds), Error, `${JSON.stringify(kinds)} was accepted`);
  assert.throws(() => gatesOf({}), /maps no status to any gate/);
});

test('a list of path patterns is refused when it is too long or names one twice', () => {
  assert.throws(() => matcherOf('testPaths', ['a', 'a']), /testPaths: pattern "a" is listed twice/);
  assert.throws(() => matcherOf('testPaths', Array.from({ length: maxPatterns + 1 }, (_, index) => `a${index}`)), /at most 100 patterns/);
});

test('card settings are read strictly, and each rule falls back on its own', () => {
  const settings = validateCardRules({
    bots: ['renovate[bot]'], flow: false,
    repositories: { 'Acme/Shop': { releaseEnvironment: 'live', rarity: { sensitivePaths: ['db/**'], attentionPaths: ['pay/**'] }, shape: { testPaths: ['spec/**'] } } },
    boards: { 'vikunja:10': { gates: { test: ['Review'] } }, 'clickup:*': { statusKinds: { blocked: ['Parked'] } } },
    teams: { silver: { workingHours: { timezone: 'UTC', start: '08:00', end: '12:00' } } },
  });
  const rules = resolveCardRules(settings);
  assert.deepEqual([rules.bots, rules.flow, rules.releaseEnvironment('acme/SHOP'), rules.releaseEnvironment('acme/site')], [['renovate[bot]'], false, 'live', 'production']);
  assert.deepEqual([rules.gateOf('vikunja', '10')('review'), rules.gateOf('vikunja', '11')('review'), rules.kindOf('clickup', 'anything')('parked', ''), rules.kindOf('vikunja', '10')('parked', '')], ['test', null, 'blocked', 'waiting']);
  const morning: [number, number] = [us(2026, 9, 5, 7), us(2026, 9, 5, 15)];
  assert.deepEqual([rules.calendar('silver').workingSeconds(...morning), rules.calendar('gold').workingSeconds(...morning)], [4 * hour, 8 * hour]);
  const refused: [unknown, RegExp][] = [
    [{ grade: true }, /cards\.rules\.grade is not a setting/], [{ bots: ['not a login'] }, /cards\.rules\.bots/], [{ flow: 'yes' }, /cards\.rules\.flow must be true or false/],
    [{ repositories: { shop: {} } }, /keyed owner\/name/], [{ repositories: { 'acme/shop': { shape: { testPaths: ['['] } } } }, /testPaths: pattern/], [{ boards: { ten: {} } }, /keyed <provider>:<board id>/],
    [{ boards: { 'vikunja:10': { gates: {} } } }, /maps no status/], [{ teams: { silver: { workingHours: { timezone: 'Mars\/Olympus' } } } }, /Mars/],
  ];
  for (const [value, why] of refused) assert.throws(() => validateCardRules(value), why, JSON.stringify(value));
  assert.deepEqual(validateCardRules(undefined), {});
});
